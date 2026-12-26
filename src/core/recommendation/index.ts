import { FEATURES } from '../../config/featureFlags';
import { GENERATOR_LIMITS } from '../../config/namingScore';
import { matchesClassicSource, type ClassicPreference } from '../classics/classicRepository';
import { attachNameExplanations } from '../explanation/nameExplanation';
import { isDefaultWeights, normalizeWeights } from '../scoreWeights';
import { resolveSurnamePronunciations } from '../../data/surnamePronunciations';
import { isValidSurname } from '../validators/surnameValidator';
import type { GenerateNamesOptions } from '../naming/nameGenerator';
import type { ClassicWork, GeneratedName, NamingStyle } from '../../types';
import { selectRetrievalCandidates } from '../naming/retrieval/candidateSelector';
import { combinedSelection, compareScores, prepareCombinations } from './combinedNames';
import type { DailyOrder } from './dailyOrder';
import { prepareEverydayPairs } from './everydayPairs';
import { prefersBalancedEndings, usesContemporaryStyle } from './everydayStyle';
import { rankEveryday, type FinalRank } from './finalRanking';
import type { FavoritePreference } from './favoritePreference';
import type { CandidatePair, PairRequest } from './pairPool';
import { createCandidateScorer, type RankingModel } from './scoring';
import { selectNames, STYLE_TAIL_START, type SelectionTrace } from './selectNames';
import type { MasculineOptions } from './masculineQuality';
import { gentleContext, improvesStyle, selectStyleSource, type StyleOptions, type StyleSource } from './gentleStyle';

export type RecommendationMode = 'everyday' | 'combined';

export interface RecommendationResult {
  names: GeneratedName[];
  source: RecommendationMode;
  matchedStyle?: NamingStyle;
}

// The classic repository caches phrase indexes by array identity. Keep a
// single scoped array per source snapshot, never across library reloads.
const scopedWorks = new WeakMap<ClassicWork[], Map<ClassicPreference, ClassicWork[]>>();

function selectWorks({ classicWorks, preference }: GenerateNamesOptions) {
  const selected = preference?.classicPreference;
  if (!classicWorks || !selected || selected === 'none') return classicWorks;
  const groups = scopedWorks.get(classicWorks) ?? new Map<ClassicPreference, ClassicWork[]>();
  const cached = groups.get(selected);
  if (cached) return cached;
  const works = classicWorks.filter(({ source }) => matchesClassicSource(source, selected));
  groups.set(selected, works);
  scopedWorks.set(classicWorks, groups);
  return works;
}

export type RecommendationRequest = PairRequest & { favoritePreference?: FavoritePreference; styleSource?: StyleSource };

export interface EngineConfig extends MasculineOptions, StyleOptions {
  dynamicRetrieval: boolean;
  rankingModel: RankingModel;
  // Experimental ranking is isolated from the public read-aloud examples.
  conversationScoring?: boolean;
  dailyOrder?: DailyOrder;
  fineOrder?: boolean;
  pairedRanking?: boolean;
  masculineAdmission?: boolean;
  masculineSupply?: boolean;
  refineOrder?: boolean;
  protectHead?: boolean;
  synergyOrder?: boolean;
  // Offline control only. Restrict admission before selection and never
  // fall back to an unrestricted combination if this slice is empty.
  candidateSubset?: ReadonlySet<string>;
}

export interface RecommendationDiagnostics {
  retainedOriginal?: boolean;
  config: EngineConfig;
  retrieval?: { input: number; selected: number; expanded: boolean };
  stages: { source: RecommendationMode; candidates: number; selected: number }[];
  rows: SelectionTrace[];
}

// The original V3 generator has already truncated and diversified its output.
// Use its character quotas before pair selection, never its final display list.
function retrieve(request: PairRequest) {
  const classicCharacters = new Set<string>();
  for (const work of request.classicWorks ?? []) {
    for (const line of work.lines) for (const char of line) classicCharacters.add(char);
    for (const { givenName } of work.imageryNames ?? []) for (const char of givenName) classicCharacters.add(char);
  }
  return selectRetrievalCandidates({ ...request, classicCharacters }).candidates;
}

function run(
  { favoritePreference, styleSource, ...options }: RecommendationRequest, mode: RecommendationMode,
  config: EngineConfig, diagnostics?: RecommendationDiagnostics, replay?: readonly string[],
): RecommendationResult {
  const surname = options.surname.trim();
  const reference = favoritePreference?.surname === surname ? favoritePreference : undefined;
  const limit = options.limit ?? GENERATOR_LIMITS.defaultResultLimit;
  const weights = options.scoreWeights && normalizeWeights(options.scoreWeights);
  const scoreWeights = weights && !isDefaultWeights(weights) ? weights : undefined;
  const expand = config.masculineFit && mode === 'everyday' && !scoreWeights
    ? selectStyleSource(styleSource, options.preference, config) : undefined;
  const infer = (config.warmInference && expand?.style === '温润') ||
    (config.maleCohort && config.familyFit && expand?.gender === 'masculine' && !reference && !options.preferDistinct);
  if (!isValidSurname(surname) || (infer ? expand.eligible.length < 2 : options.characters.length < (expand ? 1 : 2)) || limit <= 0) {
    return { names: [], source: mode };
  }
  // Scope works before the phrase index keeps only the strongest reference.
  // Otherwise a match from another book can hide the requested source.
  const classicWorks = selectWorks(options);
  const pronunciations = config.synergyOrder
    ? resolveSurnamePronunciations(surname, options.pronunciations)
    : options.pronunciations?.filter(({ char }) => surname.includes(char));
  const ending = [...surname].at(-1);
  const surnameChar = options.surnameChar ?? options.characters.find(({ char }) => char === surname);
  const request = {
    ...options, surname, surnameChar, pronunciations, classicWorks, scoreWeights,
    synergyOrder: config.synergyOrder,
  };
  const required = new Set(request.preference?.includeCharacters).size;
  const shortlist = config.dynamicRetrieval && !replay && required < 2 ? retrieve(request) : undefined;
  const scorer = createCandidateScorer(request, config.rankingModel, config.conversationScoring,
    config.dailyOrder && required < 2, Boolean(config.synergyOrder));
  if (diagnostics && shortlist) {
    diagnostics.retrieval = { input: request.characters.length, selected: shortlist.length, expanded: false };
  }

  const styleContext = expand &&
    gentleContext(expand.library, expand.style, config, pronunciations?.find((c) => c.char === ending), expand.gender,
      !!reference || !!request.preferDistinct);
  function select(source: RecommendationMode) {
    const gentle = source === 'everyday' ? styleContext : undefined;
    // Keep the completion policy for a requested character. Charging its
    // naturalness or repeated tone here would penalize the user's choice.
    const rerank = source === 'everyday' && !scoreWeights && required === 0 && usesContemporaryStyle(request.preference);
    const regular = rerank && !reference && !request.preferDistinct;
    const masculine = regular && prefersBalancedEndings(request.preference);
    // A style filter must not erase the requested gender. Keep this
    // independent of optional band ranking, including automatic fallback.
    const guard = mode === 'everyday' && !scoreWeights && !required &&
      request.preference?.genderExpression === 'masculine' && config.masculineFit;
    const everydayLimit = rerank ? Math.max(limit, GENERATOR_LIMITS.defaultResultLimit) : limit;
    const { target, policy } = source === 'combined'
      ? combinedSelection(required, limit) : { target: everydayLimit, policy: undefined };
    // An automatic fallback must not bring back rejected phrases.
    const allow = styleContext?.allowFallback;
    if (policy && allow) {
      const accept = policy.accept;
      policy.accept = (names, name) => allow(name) && accept(names, name);
    }
    function choose(input: PairRequest) {
      const pool = source === 'everyday' ? prepareEverydayPairs(input, reference, scorer, masculine && config.masculineAdmission, config.candidateSubset)
        : prepareCombinations(expand?.gender ? { ...input, fallbackGender: expand.gender } : input, scorer, replay);
      if (source === 'combined' && config.candidateSubset) {
        const allowed = config.candidateSubset;
        pool.candidates = pool.candidates.filter(({ first, last }) => allowed.has(first.char + last.char));
      }
      function pick(scope: PairRequest) {
        const rows: SelectionTrace[] | undefined = diagnostics && [];
        const names = selectNames(pool, scope, target, policy, rows, guard ? config : undefined);
        return { names, rows, candidates: pool.candidates.length };
      }
      if (config.styleTail !== 'guarded' || !input.gentle?.tailCost) return pick(input);
      // Both passes use the very same candidates and fixed costs. Only
      // sound spacing and the set of reserved characters can diverge.
      const evaluated = new Map<CandidatePair, number | undefined>();
      const evaluate = pool.evaluate;
      pool.evaluate = (pair) => {
        if (!evaluated.has(pair)) evaluated.set(pair, evaluate(pair));
        return evaluated.get(pair);
      };
      const original = pick({ ...input, gentle: { ...input.gentle, tailCost: undefined } });
      // A nonnegative cost cannot displace a winner whose cost is zero.
      // This also skips the entire second pass for narrow filters.
      const tailCost = input.gentle.tailCost;
      if (original.names.slice(STYLE_TAIL_START).some(({ characters: [firstChar, lastChar], scoreBreakdown }) =>
        tailCost(firstChar.char, lastChar.char, scoreBreakdown.modern ?? 0) > 0)) {
        const alternate = pick(input);
        if (improvesStyle(original.names, alternate.names, input.gentle)) return alternate;
      }
      if (diagnostics) diagnostics.retainedOriginal = true;
      return original;
    }
    let selection = choose(gentle && expand ? { ...request, characters: expand.eligible, gentle }
      : shortlist ? { ...request, characters: shortlist } : request);
    // Retry the original source before falling back to unobserved pairs.
    // Never append two independently diversified lists.
    if (!gentle && shortlist && shortlist.length < request.characters.length && selection.names.length < target) {
      const full = choose(request);
      if (full.names.length >= selection.names.length) selection = full;
      if (diagnostics?.retrieval) diagnostics.retrieval.expanded = true;
    }
    const { names, rows, candidates } = selection;
    if (policy?.sortAfterSelection) names.sort(compareScores);
    const finalRanks = rows && rerank ? new Map<string, FinalRank>() : undefined;
    const ranked = rerank ? rankEveryday(names, request.preference, finalRanks, {
      preferDistinct: request.preferDistinct, pairedRanking: regular && config.pairedRanking,
      refineOrder: masculine && config.refineOrder,
      protectHead: masculine && config.protectHead,
      masculineSupply: masculine && config.masculineSupply,
      dailyOrder: config.dailyOrder,
      fineOrder: regular && Boolean(expand?.gender) && config.fineOrder,
      femaleWarmFine: Boolean(config.synergyOrder),
      toneSandhi: Boolean(config.synergyOrder),
      gentle,
      hasTendencies: Boolean(config.synergyOrder && request.tendencies?.length),
    }) : names;
    const selected = ranked.slice(0, limit);
    if (diagnostics && rows) {
      if (finalRanks) for (const row of rows) row.final = finalRanks.get(row.givenName);
      const retained = new Set(selected.map(({ givenName }) => givenName));
      diagnostics.stages.push({ source, candidates, selected: selected.length });
      diagnostics.rows.push(...rows.filter((row) => retained.has(row.givenName)));
    }
    return selected;
  }

  let source = mode;
  let names = select(source);
  // If the only recorded match was a fixed expression, do not invent a
  // replacement for the same required character from unrecorded pairs.
  if (!names.length && source === 'everyday' && !config.candidateSubset && !(required === 1 && scorer.skippedExpression)) {
    source = 'combined';
    names = select(source);
  }
  return {
    names: attachNameExplanations(names, FEATURES.advancedExplanation, scorer.readings), source,
    ...(source === 'everyday' && expand && { matchedStyle: expand.style }),
  };
}

// Configuration belongs to an engine instance. Offline comparisons cannot
// mutate release flags or leak an experimental model into the next request.
export function createRecommendationEngine(config: EngineConfig) {
  const settings = Object.freeze({ ...config });
  return {
    recommend(request: RecommendationRequest, mode: RecommendationMode = 'everyday') {
      return run(request, mode, settings);
    },
    // Controlled ranking only. Supply spellings, never review labels or
    // their order. Keep every character, pair, safety and diversity check.
    replay(request: RecommendationRequest, givenNames: readonly string[]) {
      const pairs = [...new Set(givenNames)].filter((name) => [...name].length === 2).sort();
      return run(request, 'combined', settings, undefined, pairs);
    },
    inspect(request: RecommendationRequest, mode: RecommendationMode = 'everyday') {
      const diagnostics: RecommendationDiagnostics = { config: settings, stages: [], rows: [] };
      const result = run(request, mode, settings, diagnostics);
      return { ...result, diagnostics };
    },
  };
}

const defaults: EngineConfig = {
  dynamicRetrieval: FEATURES.dynamicRetrieval,
  rankingModel: FEATURES.benchmarkModel ? 'v3' : 'v2',
  pairedRanking: true,
  refineOrder: true,
  masculineFit: true,
  gentleStyle: Object.freeze(['清雅', '书卷', '儒雅'] as const),
  styleContrast: true,
  styleSupply: true,
  styleTail: 'guarded',
  dailyOrder: 'supported',
  styleGeneration: 'supported',
  fineOrder: true,
  warmPeers: true,
  familyFit: 'guarded',
  maleCohort: 'balanced',
  partnerModel: 'contrast',
  literary: 'matched',
  synergyOrder: true,
};
const production = createRecommendationEngine(defaults);
const warmPreview = createRecommendationEngine({ ...defaults, gentleStyle: true, warmInference: true });

function engineFor(request: RecommendationRequest, mode: RecommendationMode) {
  return mode === 'everyday' && request.styleSource?.style === '温润' && request.styleSource.preview
    ? warmPreview : production;
}

export function recommendNames(request: RecommendationRequest, mode: RecommendationMode = 'everyday') {
  return engineFor(request, mode).recommend(request, mode);
}

export function inspectRecommendations(request: RecommendationRequest, mode: RecommendationMode = 'everyday') {
  return engineFor(request, mode).inspect(request, mode);
}

export const replayRecommendations = production.replay;

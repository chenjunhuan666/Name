import { FEATURES } from '../../config/featureFlags';
import { GENERATOR_LIMITS } from '../../config/namingScore';
import { matchesClassicSource, type ClassicPreference } from '../classics/classicRepository';
import { attachNameExplanations } from '../explanation/nameExplanation';
import { isDefaultWeights, normalizeWeights } from '../scoreWeights';
import { surnameReadingContext } from '../../data/surnamePronunciations';
import { isValidSurname } from '../validators/surnameValidator';
import type { GenerateNamesOptions } from '../naming/nameGenerator';
import type { ClassicWork, GeneratedName, NamingStyle } from '../../types';
import { selectRetrievalCandidates } from '../naming/retrieval/candidateSelector';
import { combinedSelection, compareScores, prepareCombinations } from './combinedNames';
import type { DailyOrder } from './dailyOrder';
import { prepareEverydayPairs } from './everydayPairs';
import { prefersBalancedEndings, usesContemporaryStyle } from './everydayStyle';
import { rankEveryday, type FinalRank } from './finalRanking';
import { planStyleOrder } from './styleOrder';
import { distinguishStyles } from './styleContrastOrder';
import { eligibleAlternative, enrichStyle, focusStyle, reserveFilter, type StyleSupply } from './styleEnrichment';
import { exposureStyle } from './styleExposure';
import { bestDiversityPlan, diversityPlans } from './styleDiversity';
import { neutralAnchors, refineStyleChoices, structurePlan, structureStyle } from './structureOrder';
import type { FavoritePreference } from './favoritePreference';
import type { CandidatePair, PairRequest } from './pairPool';
import { createCandidateScorer, type RankingModel } from './scoring';
import { selectNames, STYLE_TAIL_START, type SelectionTrace } from './selectNames';
import type { MasculineOptions } from './masculineQuality';
import { gentleContext, improvesStyle, selectStyleSource, type StyleOptions, type StyleSource } from './gentleStyle';
import { wholeStyleNotes, wholeStyleSource } from './wholeStyle';

export type RecommendationMode = 'everyday' | 'combined';

export interface RecommendationResult {
  names: GeneratedName[];
  alternatives?: GeneratedName[];
  source: RecommendationMode;
  matchedStyle?: NamingStyle;
  wholeStyleNote?: string;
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
  balancedStyles?: boolean;
  wholeMeaning?: boolean;
  surnameOrder?: boolean;
  styleQuality?: boolean;
  firstChoices?: boolean;
  styleImagery?: boolean;
  styleOrder?: boolean;
  classicalReading?: boolean;
  classicalAssociations?: boolean;
  styleDiversity?: true | 'sample';
  structureOrder?: boolean;
  reviewChoices?: boolean;
  enrichStyles?: boolean;
  distinguishStyles?: boolean;
  // Offline control only. Restrict admission before selection and never
  // fall back to an unrestricted combination if this slice is empty.
  candidateSubset?: ReadonlySet<string>;
}

export interface RecommendationDiagnostics {
  retainedOriginal?: boolean;
  reserve?: boolean;
  neutralReference?: GeneratedName[];
  availability?: StyleSupply;
  supply?: StyleSupply & { origins: string[] };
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
  const automatic = config.balancedStyles && mode === 'everyday';
  const whole = automatic ? wholeStyleSource(styleSource, options.preference) : undefined;
  const expand = config.masculineFit && mode === 'everyday' && !scoreWeights
    ? selectStyleSource(styleSource, options.preference, config) : undefined;
  const infer = (config.warmInference && expand?.style === '温润') ||
    (config.maleCohort && config.familyFit && expand?.gender === 'masculine' && !reference && !options.preferDistinct);
  if (!isValidSurname(surname) || (whole ? whole.eligible.length < 2 :
      infer ? expand.eligible.length < 2 : options.characters.length < (expand ? 1 : 2)) || limit <= 0) {
    return { names: [], source: mode };
  }
  // Scope works before the phrase index keeps only the strongest reference.
  // Otherwise a match from another book can hide the requested source.
  const classicWorks = selectWorks(options);
  const { known: pronunciations, ending } = surnameReadingContext(
    surname, options.pronunciations, Boolean(config.synergyOrder),
  );
  const surnameChar = options.surnameChar ?? options.characters.find(({ char }) => char === surname);
  const required = new Set(options.preference?.includeCharacters).size;
  const gender = options.preference?.genderExpression;
  const regularOrder = config.balancedStyles && !required && !scoreWeights && (!reference || mode === 'combined') &&
    !options.preferDistinct &&
    (!options.preference?.classicPreference || options.preference.classicPreference === 'none');
  const styleQuality = config.styleQuality && regularOrder && config.rankingModel === 'v2' && !styleSource?.preview && !replay;
  const request = {
    ...options, surname, surnameChar, pronunciations, classicWorks, scoreWeights,
    requiredGender: automatic && required < 2 && gender !== 'neutral' ? gender : undefined,
    balanceGender: automatic && gender === 'neutral' && !required && !scoreWeights && !reference &&
      !options.preferDistinct && whole?.style !== '中性' &&
      (!options.preference?.classicPreference || options.preference.classicPreference === 'none'),
    synergyOrder: config.synergyOrder,
    wholeMeaning: config.wholeMeaning && config.rankingModel === 'v2',
    surnameOrder: config.surnameOrder && automatic && regularOrder,
    styleQuality,
    firstChoices: config.firstChoices && styleQuality && automatic,
    styleImagery: config.styleImagery && config.firstChoices && styleQuality && automatic &&
      (options.preference?.styles.length ?? 0) <= 1,
    classicalReading: config.classicalReading && config.styleOrder && config.styleImagery && config.firstChoices &&
      styleQuality && whole?.style === '古典' && Boolean(classicWorks?.length),
    surnamePronunciationsResolved: Boolean(config.synergyOrder),
  };
  const shortlist = config.dynamicRetrieval && !replay && required < 2 ? retrieve(request) : undefined;
  const scorer = createCandidateScorer(request, config.rankingModel, config.conversationScoring,
    config.dailyOrder && required < 2, Boolean(config.synergyOrder));
  if (diagnostics && shortlist) {
    diagnostics.retrieval = { input: request.characters.length, selected: shortlist.length, expanded: false };
  }

  const styleContext = expand &&
    gentleContext(expand.library, expand.style, config, ending, expand.gender,
      !!reference || !!request.preferDistinct);
  let additional: GeneratedName[] = [];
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
    // Classical lists skip contemporary ranking, but need their full
    // reserve before a five-name preview can be sliced consistently.
    const everydayLimit = rerank || request.classicalReading ? Math.max(limit, GENERATOR_LIMITS.defaultResultLimit) : limit;
    const { target, policy } = source === 'combined'
      ? combinedSelection(required, limit) : { target: everydayLimit, policy: undefined };
    // An automatic fallback must not bring back rejected phrases.
    const allow = styleContext?.allowFallback;
    if (policy && allow) {
      const accept = policy.accept;
      policy.accept = (names, name) => allow(name) && accept(names, name);
    }
    const style = regular && request.styleImagery && config.styleOrder && config.styleDiversity && !config.candidateSubset
      ? exposureStyle(request.preference) : undefined;
    function choose(input: PairRequest) {
      const pool = source === 'everyday' ? prepareEverydayPairs(input, reference, scorer, masculine && config.masculineAdmission, config.candidateSubset)
        : prepareCombinations(expand?.gender ? { ...input, requiredGender: expand.gender } : input, scorer, replay);
      if (source === 'combined' && config.candidateSubset) {
        const allowed = config.candidateSubset;
        pool.candidates = pool.candidates.filter(({ first, last }) => allowed.has(first.char + last.char));
      }
      function pick(scope: PairRequest, include?: (pair: CandidatePair) => boolean, size = target) {
        const rows: SelectionTrace[] | undefined = diagnostics && [];
        const sourcePool = include ? { ...pool, candidates: pool.candidates.filter(include) } : pool;
        const names = selectNames(sourcePool, scope, size, policy, rows, guard ? config : undefined);
        return { names, rows, candidates: pool.candidates.length, retainedOriginal: false };
      }
      if (style || (config.styleTail === 'guarded' && input.gentle?.tailCost)) {
        // The two searches share the expensive context and eligibility checks.
        const evaluated = new Map<CandidatePair, number | undefined>();
        const evaluate = pool.evaluate;
        pool.evaluate = (pair) => {
          if (!evaluated.has(pair)) evaluated.set(pair, evaluate(pair));
          return evaluated.get(pair);
        };
      }
      function search(reserve = false, anchors?: ReadonlySet<string>) {
        const scope = anchors ? { ...input, neutralAnchors: anchors } : reserve ? { ...input, reserveStyle: style } : input;
        if (config.styleTail !== 'guarded' || !scope.gentle?.tailCost) return pick(scope);
        // Both passes use the very same candidates and fixed costs. Only
        // sound spacing and the set of reserved characters can diverge.
        const original = pick({ ...scope, gentle: { ...scope.gentle, tailCost: undefined } });
        // A nonnegative cost cannot displace a winner whose cost is zero.
        // This also skips the entire second pass for narrow filters.
        const tailCost = scope.gentle.tailCost;
        if (original.names.slice(STYLE_TAIL_START).some(({ characters: [firstChar, lastChar], scoreBreakdown }) =>
          tailCost(firstChar.char, lastChar.char, scoreBreakdown.modern ?? 0) > 0)) {
          const alternate = pick(scope);
          if (improvesStyle(original.names, alternate.names, scope.gentle)) return alternate;
        }
        return { ...original, retainedOriginal: true };
      }
      return Object.assign(search, { subset: (include: (pair: CandidatePair) => boolean, size = target) =>
        pick(input, include, size) });
    }
    let search = choose(whole ? { ...request, characters: whole.eligible, wholeStyle: whole.style }
      : gentle && expand ? { ...request, characters: expand.eligible, gentle }
      : shortlist ? { ...request, characters: shortlist } : request);
    const sampling = Boolean(style && config.styleDiversity === 'sample');
    let selection = search(sampling);
    // Retry the original source before falling back to unobserved pairs.
    // Never append two independently diversified lists.
    if (!whole && !gentle && shortlist && shortlist.length < request.characters.length && selection.names.length < target) {
      const retry = choose(request);
      const full = retry(sampling);
      if (full.names.length >= selection.names.length) {
        search = retry;
        selection = full;
      }
      if (diagnostics?.retrieval) diagnostics.retrieval.expanded = true;
    }
    function rank({ names, rows, candidates, retainedOriginal }: typeof selection) {
      if (policy?.sortAfterSelection) names.sort(compareScores);
      const finalRanks = rows && rerank ? new Map<string, FinalRank>() : undefined;
      const ranked = rerank ? rankEveryday(names, request.preference, finalRanks, {
        preferDistinct: request.preferDistinct, pairedRanking: regular && config.pairedRanking,
        balanceGender: request.balanceGender,
        firstChoices: request.firstChoices,
        styleImagery: request.styleImagery,
        refineOrder: masculine && config.refineOrder,
        protectHead: masculine && config.protectHead,
        masculineSupply: masculine && config.masculineSupply,
        dailyOrder: config.dailyOrder,
        fineOrder: regular && Boolean(expand?.gender) && config.fineOrder,
        femaleWarmFine: Boolean(config.synergyOrder),
        gentle,
        hasTendencies: Boolean(config.synergyOrder && request.tendencies?.length),
      }) : names;
      const order = source === 'everyday' && config.styleOrder && request.styleImagery
        ? planStyleOrder(ranked, request.preference, request.classicalReading,
          config.classicalAssociations ? { ending } : undefined) : undefined;
      return { ranked, rows, candidates, finalRanks, order, retainedOriginal };
    }
    let result = rank(selection);
    let reserve = sampling;
    if (style && !sampling && result.order && result.order.length >= 5) {
      const alternate = rank(search(true));
      const balance = request.preference?.genderExpression === 'neutral';
      const best = bestDiversityPlan(diversityPlans(result.ranked, result.order, style, balance, ending),
        alternate.order && alternate.order.length >= result.order.length
          ? diversityPlans(alternate.ranked, alternate.order, style, balance, ending) : [], style);
      reserve = best.reserve;
      result = { ...(reserve ? alternate : result), order: best.order };
    }
    const structure = regular && request.styleImagery && config.styleOrder && config.styleDiversity === true &&
      config.structureOrder && !config.candidateSubset ? structureStyle(request.preference) : undefined;
    if (structure && result.order && result.order.length >= 5) {
      const balance = request.preference?.genderExpression === 'neutral';
      const normal = structurePlan(result.ranked, result.order, structure, balance, ending);
      const reference = result.order.slice(0, 5).map((i) => result.ranked[i]);
      result = { ...result, order: normal.order };
      if (structure === '中性') {
        const extra = rank(search(false, neutralAnchors(reference)));
        if (extra.order && extra.order.length >= normal.order.length) {
          const plan = structurePlan(extra.ranked, extra.order, structure, balance, ending, reference);
          if (plan.value > normal.value) {
            result = { ...extra, order: plan.order };
            reserve = false;
            if (diagnostics) diagnostics.neutralReference = reference;
          }
        }
      }
      if (config.reviewChoices && result.order) {
        result.order = refineStyleChoices(result.ranked, result.order, structure, balance, ending);
        if (config.enrichStyles && focusStyle(structure) && result.order.length >= 10) {
          const previous = result.order.map((i) => result.ranked[i]);
          const pool = search.subset(reserveFilter(structure, previous), GENERATOR_LIMITS.defaultResultLimit).names;
          if (diagnostics) diagnostics.availability = { previous, alternatives: pool };
          const alternatives = pool.filter((n) => eligibleAlternative(n, structure));
          const supply = { previous, alternatives };
          const proposed = enrichStyle(supply, structure, balance, ending);
          const replaced = proposed.some((n) => alternatives.includes(n));
          if (proposed.some((n, i) => n !== previous[i])) {
            const accepted = new Set(proposed.map((n) => n.givenName));
            // Re-admit the proposed spellings as a single batch. If the
            // original constraints cannot fill it, keep V34 unchanged.
            const next = replaced ? rank(search.subset((p) => accepted.has(p.first.char + p.last.char))) : result;
            const positions = new Map(next.ranked.map((n, i) => [n.givenName, i]));
            if (positions.size === accepted.size && proposed.every((n) => positions.has(n.givenName))) {
              result = { ...next, order: proposed.map((n) => positions.get(n.givenName)!) };
              if (replaced) {
                reserve = false;
                if (diagnostics) delete diagnostics.neutralReference;
              }
              if (diagnostics) diagnostics.supply = { ...supply, origins: next.ranked.map((n) => n.givenName) };
            }
          }
          const retained = new Set(result.ranked.map((n) => n.givenName));
          additional = alternatives.filter((n) => !retained.has(n.givenName));
          if (config.distinguishStyles && structure !== '中性' && result.order) {
            result.order = distinguishStyles(result.ranked, result.order, structure, balance, ending);
          }
        }
      }
    }
    const { order, ranked, rows, candidates, finalRanks } = result;
    const selected = order ? order.slice(0, limit).map((i) => ranked[i]) : ranked.slice(0, limit);
    if (diagnostics && rows) {
      if (result.retainedOriginal) diagnostics.retainedOriginal = true;
      if (reserve) diagnostics.reserve = true;
      if (finalRanks) for (const row of rows) row.final = finalRanks.get(row.givenName);
      if (order) {
        const positions = new Map(rows.map((row) => [row.givenName, row]));
        order.forEach((from, i) => {
          if (from === i) return;
          const row = positions.get(ranked[from].givenName)!;
          row.styleFrom = from + 1;
          if (row.final) row.final.rank = i + 1;
        });
      }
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
  if (!names.length && source === 'everyday' && !whole && !config.candidateSubset && !(required === 1 && scorer.skippedExpression)) {
    source = 'combined';
    names = select(source);
  }
  return {
    names: attachNameExplanations(names, FEATURES.advancedExplanation, scorer.readings), source,
    ...(additional.length && { alternatives: attachNameExplanations(additional, FEATURES.advancedExplanation, scorer.readings) }),
    ...(source === 'everyday' && (whole || expand) && { matchedStyle: whole?.style ?? expand?.style }),
    ...(whole && { wholeStyleNote: wholeStyleNotes[whole.style] }),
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
  balancedStyles: true,
  wholeMeaning: true,
  surnameOrder: true,
  styleQuality: true,
  firstChoices: true,
  styleImagery: true,
  styleOrder: true,
  classicalReading: true,
  classicalAssociations: true,
  styleDiversity: true,
  structureOrder: true,
  reviewChoices: true,
  enrichStyles: true,
  distinguishStyles: true,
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

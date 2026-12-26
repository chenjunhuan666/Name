import { PHONETIC_SCORE, RARITY_LIMITS } from '../../config/namingScore';
import { surnameReadingContext } from '../../data/surnamePronunciations';
import type { ScoreWeights } from '../scoreWeights';
import { createClassicPhraseIndex } from '../classics/classicRepository';
import { filterCharacterPool } from '../naming/filters/characterFilter';
import { passesPairFilter } from '../naming/filters/pairFilter';
import { assessPhonetics, normalizePinyin, splitPinyin } from '../naming/phonetic';
import { createCandidateScorer, type CandidateScorer } from './scoring';
import type { GenerateNamesOptions } from '../naming/nameGenerator';
import type { NamingCharacter } from '../../types';
import { everydayStyle, masculineBalance, prefersBalancedEndings, strokePenalty, usesContemporaryStyle } from './everydayStyle';
import { spokenPosition } from './dialogueContext';
import { alternativeAffinity, favoriteAffinity, type FavoritePreference, type StyleExamples } from './favoritePreference';
import { readLanguage } from './languageContext';
import { nameUsagePriority, reversesPhrase } from './nameUsage';
import { assessNameContext } from './nameContext';
import { naturalnessAdjustment } from './naturalness';
import { eraPenalty } from './eraContext';
import { pairContext, pairUsage, positionPreference, soundKey } from './pairCatalog';
import { createPairFit } from './pairFit';
import type { GentleContext } from './gentleStyle';
import type { StyleGender } from './styleEvidence';
import { surnameFit, surnameScore } from './surnameUsage';

// The strongest collocation alone cannot cancel a usage warning.
const AMBIGUOUS_PHRASE_PENALTY = 7.5;

export interface CandidatePair {
  first: NamingCharacter;
  last: NamingCharacter;
  upperBound: number;
  styleMatch?: number;
  order: number;
}

type PairRejection = 'popularity' | 'everyday' | 'reversed' | 'pairFilter' | 'styleConflict';

export interface PairPool {
  candidates: CandidatePair[];
  masculineAdmission?: boolean;
  scorer?: CandidateScorer;
  details?(pair: CandidatePair): PairDetails | undefined;
  // Exhaustive offline review uses the same first rejection as the lazy search.
  assess?(pair: CandidatePair): PairDetails | PairRejection;
  evaluate(pair: CandidatePair): number | undefined;
}

// Keep the variation below one adjacent tone repeat in the weighted score.
// It depends only on the full name, so filtering never shifts score bands.
function tieBreak(fullName: string): number {
  let hash = 2166136261;
  for (const char of fullName) {
    hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  }
  return (hash >>> 0) / 0x100000000 * (PHONETIC_SCORE.repeatedTonePenalty / 2);
}

export interface PairRequest extends GenerateNamesOptions {
  scoreWeights?: ScoreWeights;
  surnameChar?: NamingCharacter;
  preferDistinct?: boolean;
  styleExamples?: StyleExamples;
  gentle?: GentleContext;
  fallbackGender?: StyleGender;
  synergyOrder?: boolean;
  surnamePronunciationsResolved?: boolean;
}

export interface PairDetails {
  context: ReturnType<typeof assessNameContext>;
  usageCost: number;
  styleCost: number;
  gentle?: ReturnType<GentleContext['assess']>;
  distinctCost: number;
  styleDiscount: number;
  naturalnessCost: number;
  priority: number;
}

export function createPairPool(
  request: PairRequest, source: 'everyday' | 'combined', favorites?: FavoritePreference, scorer = createCandidateScorer(request),
  masculineAdmission = false,
  candidateSubset?: ReadonlySet<string>,
) {
  const { characters, preference, tendencies, surname, surnameChar, pronunciations = [], classicWorks = [], preferDistinct } = request;
  const reference = favorites?.surname === surname ? favorites : undefined;
  const allowed = filterCharacterPool(characters, preference);
  const required = [...new Set(preference?.includeCharacters)];
  const usageIndex = required.length < 2 ? pairUsage() : undefined;
  const examples = preferDistinct && usageIndex && request.styleExamples?.surname === surname ? request.styleExamples : undefined;
  const allowRare = preference?.rarityPreference === 'distinctive';
  const byChar = new Map(allowed.map((item) => [item.char, item]));
  if (required.length > 2 || required.some((char) => !byChar.has(char))) {
    byChar.clear();
  }

  const levels = new Map(tendencies?.map(({ element, level }) => [element, level]));
  const { known, connected, ending: surnameEnd } = surnameReadingContext(
    surname, pronunciations, Boolean(request.synergyOrder && !request.surnamePronunciationsResolved),
  );
  const surnamePinyin = new Set(known.map(({ pinyin }) => normalizePinyin(pinyin)));
  const endingSound = surnameEnd && splitPinyin(surnameEnd.pinyin);
  const preferred = preference?.genderExpression ?? 'neutral';
  const classicIndex = preference?.classicPreference && preference.classicPreference !== 'none'
    ? createClassicPhraseIndex(classicWorks) : undefined;
  const contemporary = usesContemporaryStyle(preference);
  const checkEmphasis = contemporary && required.length < 2;
  const balance = source === 'everyday' && !request.scoreWeights && prefersBalancedEndings(preference);
  const pairFit = createPairFit(preferred, required, contemporary);

  function describe(item: NamingCharacter) {
    const elements = Array.isArray(item.element) ? item.element : [item.element];
    const level = Math.max(...elements.map((element) => levels.get(element) ?? 3));
    const sound = splitPinyin(item.pinyin);
    const base = everydayStyle(item) - (surnamePinyin.has(sound.plain) ? 6 : 0);
    const position = positionPreference(item.char);
    // The existing phonetic score checks adjacent syllables. Also compare the
    // surname's final syllable with the end of the given name, once per character.
    const repetition = Number(Boolean(sound.initial) && sound.initial === endingSound?.initial)
      + Number(sound.final === endingSound?.final)
      + Number(item.tone === surnameEnd?.tone) / 2;
    return {
      level,
      firstAffinity: reference ? favoriteAffinity(reference, 'first', item) : 0,
      lastAffinity: reference ? favoriteAffinity(reference, 'last', item) : 0,
      firstStyle: examples ? alternativeAffinity(examples, 'first', item, allowRare) : 0,
      lastStyle: examples ? alternativeAffinity(examples, 'last', item, allowRare) : 0,
      first: base + pairContext.position(item.char, 'first') + position / 2
        - strokePenalty(surnameEnd?.strokes, item.strokes)
        - (item.meaning.includes('姓氏') ? 2 : 0),
      last: base + pairContext.position(item.char, 'last') - position / 2 - repetition,
    };
  }

  const features = new Map<NamingCharacter, ReturnType<typeof describe>>();
  function featuresOf(item: NamingCharacter) {
    const cached = features.get(item);
    if (cached) return cached;
    const result = describe(item);
    features.set(item, result);
    return result;
  }

  const candidates: CandidatePair[] = [];
  function add(first: NamingCharacter, last: NamingCharacter, knownStrength?: number) {
    if (first.char === last.char) return;
    const given = first.char + last.char;
    if (candidateSubset && !candidateSubset.has(given)) return;
    // Falling back after a narrow style search must not reintroduce
    // the same rejected spelling. Explicit free combinations are unchanged.
    if (request.fallbackGender) {
      const direct = pairContext.expression(first.char, last.char);
      if (direct && direct !== 'neutral' && direct !== request.fallbackGender) return;
    }
    if (request.gentle && !request.gentle.accepts(first.char, last.char)) return;
    if (examples?.sounds.has(soundKey(given))) return;
    if (classicIndex && !classicIndex.has(given)) return;
    const evidence = pairFit(first.char, last.char, knownStrength, request.gentle?.isExtra(first.char, last.char));
    if (evidence === undefined) return;
    const a = featuresOf(first);
    const b = featuresOf(last);
    const affinity = reference?.names.has(given) ? -4 : a.firstAffinity + b.lastAffinity;
    // Reward a match across both positions. Matching only a popular opening
    // or ending should not overwhelm the evidence for the whole name.
    const styleMatch = a.firstStyle + b.lastStyle + Math.min(a.firstStyle, b.lastStyle);
    // Apply the fixed costs before sorting. This keeps candidates with a
    // costly reading out of the expensive context and repetition checks.
    const rhythm = assessPhonetics([...connected, first, last], {
      toneSandhi: Boolean(request.synergyOrder),
    });
    const upperBound = rhythm.score / 2 + Math.max(a.level, b.level) + evidence
      + surnameFit(surname, first.char, last.char).total
      + a.first + b.last - strokePenalty(first.strokes, last.strokes)
      - tieBreak(surname + given) + affinity + styleMatch - scorer.citationCost(given);
    candidates.push({ first, last, upperBound, styleMatch, order: candidates.length });
  }

  function rank(item: NamingCharacter, slot: 'first' | 'last') {
    const value = featuresOf(item);
    // The final pair uses the higher of its two element levels. Applying
    // that preference to each shortlist would discard suitable partners
    // before seeing the other character, especially across elements.
    return value[slot] + surnameScore(surname, item.char, slot)
      + pairContext.tendency(item.char, slot, preferred) - spokenPosition(item.char, slot) * 0.35;
  }

  function assess({ first, last, upperBound, styleMatch = 0 }: CandidatePair): PairDetails | PairRejection {
    const given = first.char + last.char;
    const popularity = usageIndex?.popularity(given, preferDistinct, required.length === 1);
    const softHomophone = Boolean(
      request.synergyOrder &&
      request.gentle &&
      !preferDistinct &&
      popularity?.reason === 'homophone' &&
      usageIndex &&
      (popularity.surnames ?? 0) <= usageIndex.median,
    );
    if (popularity?.reason && !softHomophone) return 'popularity';
    const reading = readLanguage(surname, given);
    const usage = nameUsagePriority(surname, given, required, [first, last], reading);
    if (usage === 'skip') return 'everyday';
    // Do not turn a phrase into an unsupported reversal such as 卫生 → 生卫.
    if (required.length < 2 && !pairContext.expression(first.char, last.char) && reversesPhrase(surname, first.char, last.char)) {
      return 'reversed';
    }
    const semantic = scorer.assessSemantic(first, last);
    if (!passesPairFilter(first, last, semantic, preference)) return 'pairFilter';
    const context = assessNameContext(surname, first, last, surnameChar, {
      reading, checkEmphasis, ending: surnameEnd?.pinyin, conversationScoring: scorer.conversationScoring,
    });
    const usageCost = usage === 'lower' ? AMBIGUOUS_PHRASE_PENALTY : 0;
    // Prefer a distinctive pairing of ordinary characters. Do not charge
    // the user's own letter, classical requests or an explicit rarity choice.
    // Keep a familiar spelling competitive when a strongly marked pair
    // drops back. A rarer character must earn its place on other evidence.
    const rarityCost = contemporary && !required.length && !allowRare
      ? (balance ? 3 : 1) * Math.max(0, Math.max(first.rarity, last.rarity) / RARITY_LIMITS.common - 1) : 0;
    const styleCost = semantic.overlyPopular || semantic.overlyWebNovel ? 5 : rarityCost;
    // Reuse the leave-one-out estimate and avoid doing a full affinity lookup
    // for every combination before the lazy selection can prune the pool.
    const baseDistinctCost = usageIndex && (preferDistinct || (contemporary && !required.length))
      ? usageIndex.penalty(given, context.affinity, Boolean(preferDistinct), popularity) : 0;
    const distinctCost = baseDistinctCost + (softHomophone ? 2.5 : 0);
    // Matching the reference style should not cancel the preference for
    // uncommon combinations. Retain 1 / (1 + cost) of the positive bonus.
    const styleDiscount = Math.max(0, styleMatch) * distinctCost / (1 + distinctCost);
    // Completions already price the free character in pairFit. Do not
    // reintroduce the user's fixed character's era through a second route.
    // A confirmed semantic overlap still concerns the proposed pairing.
    const support = !required.length && contemporary ? usageIndex?.supportCost(given, context.affinity) : undefined;
    const balanceCost = balance && usageIndex && popularity
      ? masculineBalance(first, last, context.affinity)
        + usageIndex.balanceCost(given, popularity.peak, Boolean(preferDistinct)) : 0;
    const naturalnessCost = checkEmphasis && (!required.length || context.emphasis > 0)
      ? naturalnessAdjustment(context, surnameFit(surname, first.char, last.char).total,
        eraPenalty(first.char, last.char, required), context.penalty + usageCost + styleCost,
        request.scoreWeights?.modern, support === undefined ? undefined : support + balanceCost)
      : 0;
    const gentle = request.gentle?.assess(surname, first.char, last.char, reading);
    if (gentle?.conflict) return 'styleConflict';
    return { context, usageCost, styleCost, distinctCost, styleDiscount, naturalnessCost, gentle,
      priority: upperBound - context.penalty - usageCost - styleCost - naturalnessCost - distinctCost - styleDiscount - (gentle?.cost ?? 0) };
  }

  function details(pair: CandidatePair) {
    const result = assess(pair);
    return typeof result === 'string' ? undefined : result;
  }

  function finish(): PairPool {
    return { candidates: candidates.sort((a, b) => b.upperBound - a.upperBound),
      scorer, details, assess, masculineAdmission, evaluate: (pair) => details(pair)?.priority };
  }

  return { byChar, required, classicIndex, add, rank, finish };
}

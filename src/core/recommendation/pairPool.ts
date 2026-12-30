import { PHONETIC_SCORE, RARITY_LIMITS } from '../../config/namingScore';
import { assessSemanticRoleRelation, assessSemanticRoleRelationMask, semanticRoleMask } from '../../data/semanticRoles';
import { surnameReadingContext } from '../../data/surnamePronunciations';
import type { ScoreWeights } from '../scoreWeights';
import { createClassicPhraseLookup } from '../classics/classicRepository';
import { filterCharacterPool } from '../naming/filters/characterFilter';
import { passesPairFilter } from '../naming/filters/pairFilter';
import { assessPhoneticScore, normalizePinyin, splitPinyin, type PhoneticSyllable } from '../naming/phonetic';
import { createCandidateScorer, type CandidateScorer } from './scoring';
import type { GenerateNamesOptions } from '../naming/nameGenerator';
import type { GeneratedName, NamingCharacter, SemanticPairAssessment } from '../../types';
import { everydayStyle, masculineBalance, prefersBalancedEndings, strokePenalty, usesContemporaryStyle } from './everydayStyle';
import { spokenPosition } from './dialogueContext';
import { alternativeAffinity, favoriteAffinity, type FavoritePreference, type StyleExamples } from './favoritePreference';
import { readLanguage, type LanguageReading } from './languageContext';
import { classifyNameUsage, competingMeaning, reversesPhrase } from './nameUsage';
import { assessNameContext, meaningRoles } from './nameContext';
import { modernScoreUpperBound, naturalnessAdjustment, type assessNameReading } from './naturalness';
import type { assessWholeMeaning } from './wholeMeaning';
import { eraEndLevel, eraPenalty, eraStartLevel } from './eraContext';
import { pairContext, pairUsage, positionPreference, soundKey } from './pairCatalog';
import { createPairFit } from './pairFit';
import type { GentleContext } from './gentleStyle';
import type { StyleGender } from './styleEvidence';
import type { ExposureStyle } from './styleExposure';
import { createSurnameFitter, surnameScore } from './surnameUsage';
import { wholeStyleFit, type WholeStyle } from './wholeStyle';
import { isStatusChar, isTitleChar, styleEvidence } from './styleQuality';
import { familyContrast } from './firstChoices';
import { imageryAdjustment } from './styleImagery';

// The strongest collocation alone cannot cancel a usage warning.
const AMBIGUOUS_PHRASE_PENALTY = 7.5;

export interface AssessHints {
  semantic: SemanticPairAssessment;
  reading: LanguageReading;
  context?: ReturnType<typeof assessNameContext>;
  family: { total: number; bonus: number };
  era?: number;
  phrase?: boolean;
  ambiguousUsage?: boolean;
  modernUpper?: number;
  wholeMeaning?: ReturnType<typeof assessWholeMeaning>;
  meaningUpper?: number;
}

export interface VerifiedBaseEntry {
  raw: GeneratedName;
  reading: ReturnType<typeof assessNameReading>;
  finalRaw: GeneratedName;
}

export interface RecommendationMemo {
  source: 'everyday' | 'combined';
  characterCount?: number;
  poolCandidates?: CandidatePair[];
  evalDeltas: Map<string, number | undefined>;
  evalHints: Map<string, AssessHints>;
  verifiedBase: Map<string, VerifiedBaseEntry | null>;
}

export function createRecommendationMemo(source: 'everyday' | 'combined'): RecommendationMemo {
  return {
    source,
    evalDeltas: new Map(),
    evalHints: new Map(),
    verifiedBase: new Map(),
  };
}

export interface CandidatePair {
  first: NamingCharacter;
  last: NamingCharacter;
  upperBound: number;
  searchBound?: number;
  rhythmScore?: number;
  family?: { total: number; bonus: number };
  styleMatch?: number;
  evidence?: ReturnType<typeof styleEvidence>;
  contrast?: number;
  imageryAdjustment?: number;
  supplemental?: boolean;
  order: number;
}

type PairRejection = 'popularity' | 'everyday' | 'reversed' | 'pairFilter' | 'styleConflict';

export interface PairPool {
  candidates: CandidatePair[];
  sortedBySearchBound?: boolean;
  masculineAdmission?: boolean;
  scorer?: CandidateScorer;
  details?(pair: CandidatePair): PairDetails | undefined;
  hints?(pair: CandidatePair): AssessHints | undefined;
  // Exhaustive offline review uses the same first rejection as the lazy search.
  assess?(pair: CandidatePair): PairDetails | PairRejection;
  evaluate(pair: CandidatePair): number | undefined;
}

// Keep the variation below one adjacent tone repeat in the weighted score.
// It depends only on the full name, so filtering never shifts score bands.
const TIE_BREAK_SCALE = (PHONETIC_SCORE.repeatedTonePenalty / 2) / 0x100000000;

function fnvPrefix(text: string): number {
  let hash = 2166136261;
  for (const char of text) {
    hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  }
  return hash;
}

function tieBreakPair(surnameHash: number, firstCp: number, lastCp: number): number {
  const h1 = Math.imul(surnameHash ^ firstCp, 16777619);
  const h2 = Math.imul(h1 ^ lastCp, 16777619);
  return (h2 >>> 0) * TIE_BREAK_SCALE;
}

export interface PairRequest extends GenerateNamesOptions {
  scoreWeights?: ScoreWeights;
  surnameChar?: NamingCharacter;
  preferDistinct?: boolean;
  styleExamples?: StyleExamples;
  gentle?: GentleContext;
  requiredGender?: StyleGender;
  balanceGender?: boolean;
  wholeStyle?: WholeStyle;
  synergyOrder?: boolean;
  wholeMeaning?: boolean;
  surnameOrder?: boolean;
  styleQuality?: boolean;
  firstChoices?: boolean;
  styleImagery?: boolean;
  classicalReading?: boolean;
  reserveStyle?: ExposureStyle;
  neutralAnchors?: ReadonlySet<string>;
  surnamePronunciationsResolved?: boolean;
  memo?: RecommendationMemo;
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
  const { known, connected, ending: surnameEnd, complete: surnameComplete } = surnameReadingContext(
    surname, pronunciations, Boolean(request.synergyOrder && !request.surnamePronunciationsResolved),
  );
  const surnamePinyin = new Set(known.map(({ pinyin }) => normalizePinyin(pinyin)));
  const endingSound = surnameEnd && splitPinyin(surnameEnd.pinyin);
  const personalize = source === 'everyday' && request.surnameOrder;
  // Broad pools have many near ties. Limit how much a surname profile can
  // displace a strong general reading or undo the gender balance window.
  const familyWeight = !preference?.styles.length ? 0.5 : request.balanceGender ? 0.75 : 1;
  const nature = request.wholeMeaning && source === 'everyday' && !required.length && !request.scoreWeights &&
    !reference && !preferDistinct && preference?.styles.length === 1 && preference.styles[0] === '自然' &&
    (!preference.classicPreference || preference.classicPreference === 'none');
  const preferred = preference?.genderExpression ?? 'neutral';
  const classicIndex = preference?.classicPreference && preference.classicPreference !== 'none'
    ? createClassicPhraseLookup(classicWorks) : undefined;
  const contemporary = usesContemporaryStyle(preference);
  const checkEmphasis = contemporary && required.length < 2;
  const balance = source === 'everyday' && !request.scoreWeights && prefersBalancedEndings(preference);
  const pairFit = createPairFit(preferred, required, contemporary);
  const targetStyle = source === 'everyday' && request.styleQuality && preference?.styles.length === 1 ? preference.styles[0] : undefined;
  const references = request.wholeStyle === '古典' || targetStyle ? createClassicPhraseLookup(classicWorks) : undefined;
  const activeMemo = request.memo && request.memo.source === source && !candidateSubset ? request.memo : undefined;
  const canCachePool = Boolean(activeMemo && !classicIndex && !references && !scorer.hasCitationCost);
  const hintsByPair = new WeakMap<CandidatePair, AssessHints>();
  const surnameTrimmed = surname === surname.trim();
  const fitSurname = createSurnameFitter(surname);
  const surnameTieHash = fnvPrefix(surname);
  const surnameRoles = surnameChar?.char === surname ? meaningRoles(surnameChar) : undefined;
  const surnameCannotHarmonize = !surnameRoles || surnameRoles.includes('abstract');
  const chargeDistinctInBound = Boolean(usageIndex && (preferDistinct || (contemporary && !required.length)));
  const chargeRarityInBound = contemporary && !required.length && !allowRare;
  const rarityScale = balance ? 3 : 1;

  function describe(item: NamingCharacter) {
    const elements = Array.isArray(item.element) ? item.element : [item.element];
    const level = Math.max(...elements.map((element) => levels.get(element) ?? 3));
    const sound = splitPinyin(item.pinyin);
    const base = everydayStyle(item) - (surnamePinyin.has(sound.plain) ? 6 : 0);
    const position = positionPreference(item.char);
    const roles = meaningRoles(item);
    const canHarmonize = !surnameCannotHarmonize && !roles.includes('abstract')
      && assessSemanticRoleRelation(surnameRoles!, roles) === 'coherent';
    // The existing phonetic score checks adjacent syllables. Also compare the
    // surname's final syllable with the end of the given name, once per character.
    const repetition = Number(Boolean(sound.initial) && sound.initial === endingSound?.initial)
      + Number(sound.final === endingSound?.final)
      + Number(item.tone === surnameEnd?.tone) / 2;
    return {
      level,
      sound,
      roleMask: semanticRoleMask(roles),
      canHarmonize,
      inSurname: surname.includes(item.char),
      eraStart: eraStartLevel(item.char),
      eraEnd: eraEndLevel(item.char),
      status: isStatusChar(item),
      title: isTitleChar(item),
      codePoint: item.char.length === 1 ? item.char.charCodeAt(0) : item.char.codePointAt(0)!,
      repetition,
      scenery: nature && /山|川|风|云|水|雨|雪|海|河|湖|泉|溪|洲|树|草|花|竹|木|蝶|鸟|日光|朝霞|天空|天穹|星辰|月亮|晨|天晓|航|帆|飞翔|季节|珊瑚|美景|冰清|盛夏/u.test(item.meaning),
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
  const connectedLen = connected.length;
  const useSandhi = Boolean(request.synergyOrder);
  const singleConnected = connectedLen === 1 ? connected[0] : undefined;
  const singleConnectedSound = singleConnected ? splitPinyin(singleConnected.pinyin) : undefined;
  const sandhiAllPenalty = Math.round(PHONETIC_SCORE.allSameTonePenalty / 2);
  const sandhiRepeatPenalty = Math.round(PHONETIC_SCORE.repeatedTonePenalty / 2);
  const rhythmSyllables: PhoneticSyllable[] = [...connected, undefined as unknown as PhoneticSyllable, undefined as unknown as PhoneticSyllable];
  const phoneticOptions = { toneSandhi: useSandhi };
  function add(first: NamingCharacter, last: NamingCharacter, knownStrength?: number, supplemental = false) {
    if (first.char === last.char) return;
    const given = first.char + last.char;
    if (candidateSubset && !candidateSubset.has(given)) return;
    // Enforce the same ordered-pair evidence before and after an automatic fallback.
    const direct = supplemental ? request.requiredGender
      : request.requiredGender || request.wholeStyle ? pairContext.expression(first.char, last.char) : undefined;
    if (request.requiredGender && direct && direct !== 'neutral' && direct !== request.requiredGender) return;
    const match = request.wholeStyle
      ? wholeStyleFit(request.wholeStyle, first, last, direct, references?.get(given)) : 0;
    if (match === undefined) return;
    if (request.gentle && !request.gentle.accepts(first.char, last.char)) return;
    if (examples?.sounds.has(soundKey(given))) return;
    if (classicIndex && !classicIndex.has(given)) return;
    const evidence = pairFit(first.char, last.char, knownStrength, supplemental || request.gentle?.isExtra(first.char, last.char));
    if (evidence === undefined) return;
    const a = featuresOf(first);
    const b = featuresOf(last);
    const affinity = reference?.names.has(given) ? -4 : a.firstAffinity + b.lastAffinity;
    // Reward a match across both positions. Matching only a popular opening
    // or ending should not overwhelm the evidence for the whole name.
    const styleMatch = a.firstStyle + b.lastStyle + Math.min(a.firstStyle, b.lastStyle);
    // Apply the fixed costs before sorting. This keeps candidates with a
    // costly reading out of the expensive context and repetition checks.
    let rhythmScore: number;
    if (singleConnected && singleConnectedSound) {
      let sc = PHONETIC_SCORE.base;
      const t0 = singleConnected.tone;
      const t1 = first.tone;
      const t2 = last.tone;
      if (t0 === t1 && t1 === t2) {
        sc -= useSandhi && t0 === 3 ? sandhiAllPenalty : PHONETIC_SCORE.allSameTonePenalty;
      } else {
        if (t0 === t1) sc -= useSandhi && t1 === 3 ? sandhiRepeatPenalty : PHONETIC_SCORE.repeatedTonePenalty;
        if (t1 === t2) sc -= useSandhi && t2 === 3 ? sandhiRepeatPenalty : PHONETIC_SCORE.repeatedTonePenalty;
      }
      const s0 = singleConnectedSound;
      const s1 = a.sound;
      const s2 = b.sound;
      if (s1.initial && s1.initial === s0.initial) sc -= PHONETIC_SCORE.repeatedInitialPenalty;
      if (s2.initial && s2.initial === s1.initial) sc -= PHONETIC_SCORE.repeatedInitialPenalty;
      if (s1.final === s0.final) sc -= PHONETIC_SCORE.repeatedFinalPenalty;
      if (s2.final === s1.final) sc -= PHONETIC_SCORE.repeatedFinalPenalty;
      if (s1.plain === s0.plain) sc -= PHONETIC_SCORE.repeatedSyllablePenalty;
      if (s2.plain === s1.plain) sc -= PHONETIC_SCORE.repeatedSyllablePenalty;
      rhythmScore = sc < PHONETIC_SCORE.minimum ? PHONETIC_SCORE.minimum : sc;
    } else {
      rhythmSyllables[connectedLen] = first;
      rhythmSyllables[connectedLen + 1] = last;
      rhythmScore = assessPhoneticScore(rhythmSyllables, phoneticOptions);
    }
    const familyFitResult = fitSurname(first.char, last.char);
    const family = familyFitResult.total;
    // Prefer the two positions actually supported for this surname. Bound
    // the adjustment and use only the connected final syllable of a compound
    // surname. Unknown profiles and missing syllables give no extra votes.
    const fit = personalize ? Math.max(-3, Math.min(2.5, 3.5 * family)) : 0;
    const cadence = personalize && surnameEnd
      ? 1.5 * Number((surnameEnd.tone <= 2) !== (first.tone <= 2)) - 2 * b.repetition
        - Math.min(2, 4 * strokePenalty(surnameEnd.strokes, first.strokes)) : 0;
    // A nature tag can refer to disposition alone. Keep the extra
    // surname preference from displacing concrete landscape imagery.
    const imagery = nature && !a.scenery && !b.scenery ? -3 : 0;
    const profile = targetStyle && styleEvidence(first, last, targetStyle, !!references?.get(given), surnameEnd, family);
    const upperBound = rhythmScore / 2 + Math.max(a.level, b.level) + evidence
      + family + (fit + cadence) * familyWeight + imagery
      + a.first + b.last - strokePenalty(first.strokes, last.strokes)
      - tieBreakPair(surnameTieHash, a.codePoint, b.codePoint) + affinity + styleMatch - scorer.citationCost(given) + match;
    const contrast = request.firstChoices && source === 'everyday'
      ? familyContrast(first, last, targetStyle, surnameEnd, family, profile?.distance, !!tendencies?.length) : undefined;
    const theme = request.styleImagery && targetStyle
      ? imageryAdjustment(first, last, targetStyle, family, !!references?.get(given)) : undefined;
    const fullUpper = upperBound + (profile ? profile.cadence - profile.distance : 0) + (contrast ?? 0) + (theme ?? 0);
    // Strict policy-independent lower bound of assess() + styleQuality costs
    // so selectNames can stop scanning candidates much earlier without
    // changing pair.upperBound or pair.order.
    let staticLB = 0;
    if (a.inSurname || b.inSurname) {
      staticLB += 4.75; // wholeName >= 4 and harmony === 0 -> (1 - 0) * 0.75
    } else if (surnameCannotHarmonize || (!a.canHarmonize && !b.canHarmonize)) {
      staticLB += 0.75;
    }
    const rel = assessSemanticRoleRelationMask(a.roleMask, b.roleMask);
    if (rel === 'conflicting') {
      staticLB += 3;
    } else if (rel === 'fragment' && knownStrength === undefined && !pairContext.evidence(first.char, last.char)) {
      staticLB += 2;
    }
    if (chargeRarityInBound) {
      const maxRarity = first.rarity > last.rarity ? first.rarity : last.rarity;
      if (maxRarity > RARITY_LIMITS.common) {
        const rc = rarityScale * (maxRarity / RARITY_LIMITS.common - 1);
        staticLB += rc < 5 ? rc : 5;
      }
    }
    if (chargeDistinctInBound) {
      const minDist = usageIndex!.minPenalty(given, Boolean(preferDistinct));
      staticLB += minDist;
      if (styleMatch > 0 && minDist > 0) {
        staticLB += styleMatch * minDist / (1 + minDist);
      }
    }
    if (request.styleQuality) {
      if (b.title) {
        staticLB += 6;
      } else {
        const endRaw = 2 * b.eraEnd;
        const endingSup = endRaw <= 0 ? 0 : endRaw >= 1 ? 1 : endRaw;
        const maxEra = a.eraStart > b.eraEnd ? a.eraStart : b.eraEnd;
        const eitherSup = maxEra <= 0 ? 0 : maxEra >= 0.375 ? 1 : maxEra / 0.375;
        const period = (1 - endingSup) * 1.75 + (1 - eitherSup);
        const q = period * 0.5;
        const quality = q < 4 ? q : 4;
        const marked = a.status + b.status;
        if (marked) {
          const extraStrokes = (first.strokes ?? 0) + (last.strokes ?? 0) - 22;
          const p = 2 * marked + (extraStrokes > 0 ? extraStrokes / 4 : 0);
          const pressure = p < 5 ? p : 5;
          staticLB += pressure > quality ? pressure : quality;
        } else {
          staticLB += quality;
        }
      }
    }
    const searchBound = staticLB > 1e-9 ? fullUpper - (staticLB - 1e-9) : fullUpper;
    candidates.push({ first, last, rhythmScore, family: familyFitResult, contrast, supplemental, imageryAdjustment: theme,
      upperBound: fullUpper, searchBound,
      styleMatch, evidence: profile, order: candidates.length });
  }

  function rank(item: NamingCharacter, slot: 'first' | 'last') {
    const value = featuresOf(item);
    // The final pair uses the higher of its two element levels. Applying
    // that preference to each shortlist would discard suitable partners
    // before seeing the other character, especially across elements.
    return value[slot] + surnameScore(surname, item.char, slot)
      + pairContext.tendency(item.char, slot, preferred) - spokenPosition(item.char, slot) * 0.35;
  }

  function assess(pair: CandidatePair): PairDetails | PairRejection {
    const { first, last, upperBound, styleMatch = 0 } = pair;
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
    const { priority: usage, kind: usageKind } = classifyNameUsage(surname, given, required, [first, last], reading, request.wholeMeaning);
    if (usage === 'skip') return 'everyday';
    // Do not turn a phrase into an unsupported reversal such as 卫生 → 生卫.
    if (required.length < 2 && !pairContext.expression(first.char, last.char) && (reversesPhrase(surname, first.char, last.char) ||
        (request.wholeMeaning && competingMeaning(last.char + first.char) === 'office'))) {
      return 'reversed';
    }
    const semantic = scorer.assessSemantic(first, last);
    if (!passesPairFilter(first, last, semantic, preference)) return 'pairFilter';
    const familyFitResult = pair.family ?? fitSurname(first.char, last.char);
    const context = assessNameContext(surname, first, last, surnameChar, {
      reading, checkEmphasis, ending: surnameEnd?.pinyin, conversationScoring: scorer.conversationScoring,
      familyBonus: familyFitResult.bonus,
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
    const computeNaturalness = checkEmphasis && (!required.length || context.emphasis > 0);
    const era = computeNaturalness ? eraPenalty(first.char, last.char, required) : undefined;
    const naturalnessCost = computeNaturalness
      ? naturalnessAdjustment(context, familyFitResult.total,
        era!, context.penalty + usageCost + styleCost,
        request.scoreWeights?.modern, support === undefined ? undefined : support + balanceCost)
      : 0;
    const gentle = request.gentle?.assess(surname, first.char, last.char, reading, familyFitResult.total);
    if (gentle?.conflict) return 'styleConflict';
    const hintContext = checkEmphasis && surnameComplete && !scorer.conversationScoring ? context : undefined;
    const hintEra = required.length === 0 ? era : undefined;
    const modernUpper = scorer.isV2 && hintContext && hintEra !== undefined
      ? modernScoreUpperBound(semantic, hintContext, familyFitResult.total, hintEra) : undefined;
    const hintsEntry: AssessHints = {
      semantic,
      reading,
      context: hintContext,
      family: familyFitResult,
      era: hintEra,
      phrase: surnameTrimmed ? usageKind === 'phrase' : undefined,
      ambiguousUsage: surnameTrimmed ? usageKind === 'ambiguous' : undefined,
      modernUpper,
    };
    hintsByPair.set(pair, hintsEntry);
    if (activeMemo) activeMemo.evalHints.set(given, hintsEntry);
    return { context, usageCost, styleCost, distinctCost, styleDiscount, naturalnessCost, gentle,
      priority: upperBound - context.penalty - usageCost - styleCost - naturalnessCost - distinctCost - styleDiscount - (gentle?.cost ?? 0) };
  }

  function details(pair: CandidatePair) {
    const result = assess(pair);
    return typeof result === 'string' ? undefined : result;
  }

  function evaluatePair(pair: CandidatePair): number | undefined {
    if (!activeMemo) return details(pair)?.priority;
    const given = pair.first.char + pair.last.char;
    if (activeMemo.evalDeltas.has(given)) {
      const delta = activeMemo.evalDeltas.get(given);
      return delta === undefined ? undefined : pair.upperBound + delta;
    }
    const result = details(pair);
    activeMemo.evalDeltas.set(given, result ? result.priority - pair.upperBound : undefined);
    return result?.priority;
  }

  function getHints(pair: CandidatePair): AssessHints | undefined {
    return hintsByPair.get(pair) ?? (activeMemo ? activeMemo.evalHints.get(pair.first.char + pair.last.char) : undefined);
  }

  function buildPool(list: CandidatePair[]): PairPool {
    return {
      candidates: list,
      sortedBySearchBound: true,
      scorer,
      details,
      hints: getHints,
      assess,
      masculineAdmission,
      evaluate: evaluatePair,
    };
  }

  const reusedPool = canCachePool && activeMemo?.poolCandidates && activeMemo.characterCount === characters.length
    ? buildPool(activeMemo.poolCandidates)
    : undefined;

  function finish(): PairPool {
    const sorted = candidates.sort((a, b) => (b.searchBound ?? b.upperBound) - (a.searchBound ?? a.upperBound));
    if (canCachePool && activeMemo && !activeMemo.poolCandidates) {
      activeMemo.characterCount = characters.length;
      activeMemo.poolCandidates = sorted;
    }
    return buildPool(sorted);
  }

  return { byChar, required, classicIndex, add, rank, finish, reusedPool };
}

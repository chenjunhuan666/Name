import { PHONETIC_SCORE } from '../../config/namingScore';
import { createClassicPhraseIndex } from '../classics/classicRepository';
import { filterCharacterPool } from '../naming/filters/characterFilter';
import { passesPairFilter } from '../naming/filters/pairFilter';
import { assessPhonetics, normalizePinyin, splitPinyin } from '../naming/phonetic';
import { assessSemanticPair } from '../naming/semanticPair';
import type { GenerateNamesOptions } from '../naming/nameGenerator';
import type { NamingCharacter } from '../../types';
import { everydayStyle, strokePenalty } from './everydayStyle';
import { spokenPosition } from './dialogueContext';
import { favoriteAffinity, type FavoritePreference } from './favoritePreference';
import { readLanguage } from './languageContext';
import { nameUsagePriority, reversesPhrase } from './nameUsage';
import { assessNameContext } from './nameContext';
import { minimumPairSamples, pairContext, pairUsage, positionPreference, surnameScore } from './pairCatalog';

// The strongest collocation alone cannot cancel a usage warning.
const AMBIGUOUS_PHRASE_PENALTY = 7.5;

export interface CandidatePair {
  first: NamingCharacter;
  last: NamingCharacter;
  upperBound: number;
  order: number;
}

export interface PairPool {
  candidates: CandidatePair[];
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
  surnameChar?: NamingCharacter;
  preferDistinct?: boolean;
}

export function createPairPool({
  characters, preference, tendencies, surname, surnameChar, pronunciations = [], classicWorks = [], preferDistinct,
}: PairRequest, favorites?: FavoritePreference) {
  const reference = favorites?.surname === surname ? favorites : undefined;
  const allowed = filterCharacterPool(characters, preference);
  const required = [...new Set(preference?.includeCharacters)];
  const usagePenalty = preferDistinct && required.length < 2 ? pairUsage().penalty : undefined;
  const byChar = new Map(allowed.map((item) => [item.char, item]));
  if (required.length > 2 || required.some((char) => !byChar.has(char))) {
    byChar.clear();
  }

  const levels = new Map(tendencies?.map(({ element, level }) => [element, level]));
  const readings = new Map(pronunciations.map((item) => [item.char, item]));
  const surnameSounds = [...surname].flatMap((char) => readings.get(char) ?? []);
  const surnamePinyin = new Set(surnameSounds.map(({ pinyin }) => normalizePinyin(pinyin)));
  const surnameEnd = readings.get([...surname].at(-1) ?? '');
  const endingSound = surnameEnd && splitPinyin(surnameEnd.pinyin);
  const preferred = preference?.genderExpression ?? 'neutral';
  const classicIndex = preference?.classicPreference && preference.classicPreference !== 'none'
    ? createClassicPhraseIndex(classicWorks) : undefined;

  function describe(item: NamingCharacter) {
    const elements = Array.isArray(item.element) ? item.element : [item.element];
    const level = Math.max(...elements.map((element) => levels.get(element) ?? 3));
    const sound = splitPinyin(item.pinyin);
    const base = everydayStyle(item) - (surnamePinyin.has(sound.plain) ? 6 : 0);
    const position = positionPreference(item.char);
    const connection = surnameScore(surname, item.char, 'first');
    // The existing phonetic score checks adjacent syllables. Also compare the
    // surname's final syllable with the end of the given name, once per character.
    const repetition = Number(Boolean(sound.initial) && sound.initial === endingSound?.initial)
      + Number(sound.final === endingSound?.final)
      + Number(item.tone === surnameEnd?.tone) / 2;
    return {
      level,
      firstAffinity: reference ? favoriteAffinity(reference, 'first', item) : 0,
      lastAffinity: reference ? favoriteAffinity(reference, 'last', item) : 0,
      first: base + pairContext.position(item.char, 'first') + position / 2
        + connection - strokePenalty(surnameEnd?.strokes, item.strokes)
        - (item.meaning.includes('姓氏') ? 2 : 0),
      last: base + pairContext.position(item.char, 'last') - position / 2 - repetition
        + surnameScore(surname, item.char, 'last'),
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
  function usageFit(first: string, last: string, knownStrength?: number) {
    const pair = pairContext.evidence(first, last);
    if (pair) {
      const match = preferred === 'neutral' || preferred === pair.gender;
      // Free combinations also consult the observed pairing, but leave
      // room for names whose support comes from similar partners alone.
      const strength = knownStrength ?? (pair.strength ?? 0) * 0.4;
      if (!match) return strength + (pair.gender === 'neutral' ? 0 : -10);
      if (preferred === 'neutral' || pair.surnames >= 2 * minimumPairSamples) return strength + 2;
      // At the inclusion threshold, a handful of labels can earn the full
      // match bonus. Check other partners before granting it. This adjustment
      // fades as direct evidence grows and cannot turn a bonus into a veto.
      const left = pairContext.tendency(first, 'first', preferred, last);
      const right = pairContext.tendency(last, 'last', preferred, first);
      const uncertainty = 2 - pair.surnames / minimumPairSamples;
      return strength + 2 * (1 + uncertainty * Math.min(0, left, right));
    }
    // For a previously unseen pair, use the two positions independently.
    const left = pairContext.tendency(first, 'first', preferred);
    const right = pairContext.tendency(last, 'last', preferred);
    return left + right + 3 * Math.min(0, left, right);
  }

  function add(first: NamingCharacter, last: NamingCharacter, knownStrength?: number) {
    if (first.char === last.char) return;
    const given = first.char + last.char;
    if (classicIndex && !classicIndex.has(given)) return;
    const a = featuresOf(first);
    const b = featuresOf(last);
    const evidence = usageFit(first.char, last.char, knownStrength);
    const affinity = reference?.names.has(given) ? -4 : a.firstAffinity + b.lastAffinity;
    // Include every bonus. The slower context and rhythm checks only deduct.
    const upperBound = PHONETIC_SCORE.base / 2 + Math.max(a.level, b.level) + evidence
      + a.first + b.last - strokePenalty(first.strokes, last.strokes)
      - tieBreak(surname + given) + affinity;
    candidates.push({ first, last, upperBound, order: candidates.length });
  }

  function rank(item: NamingCharacter, slot: 'first' | 'last') {
    const value = featuresOf(item);
    // The final pair uses the higher of its two element levels. Applying
    // that preference to each shortlist would discard suitable partners
    // before seeing the other character, especially across elements.
    return value[slot]
      + pairContext.tendency(item.char, slot, preferred) - spokenPosition(item.char, slot) * 0.35;
  }

  function evaluate({ first, last, upperBound }: CandidatePair) {
    const given = first.char + last.char;
    const reading = readLanguage(surname, given);
    const usage = nameUsagePriority(surname, given, required, [first, last], reading);
    if (usage === 'skip') return undefined;
    // Do not turn a phrase into an unsupported reversal such as 卫生 → 生卫.
    if (!pairContext.expression(first.char, last.char) && reversesPhrase(surname, first.char, last.char)) {
      return undefined;
    }
    const semantic = assessSemanticPair(first, last);
    if (!passesPairFilter(first, last, semantic, preference)) return undefined;
    const context = assessNameContext(surname, first, last, surnameChar, reading);
    const rhythm = assessPhonetics([...surnameSounds, first, last]);
    return upperBound - (PHONETIC_SCORE.base - rhythm.score) / 2 - context.penalty
      - (usagePenalty?.(given) ?? 0)
      - (usage === 'lower' ? AMBIGUOUS_PHRASE_PENALTY : 0)
      - (semantic.overlyPopular || semantic.overlyWebNovel ? 5 : 0);
  }

  function finish(): PairPool {
    return { candidates: candidates.sort((a, b) => b.upperBound - a.upperBound), evaluate };
  }

  return { byChar, required, classicIndex, add, rank, finish };
}

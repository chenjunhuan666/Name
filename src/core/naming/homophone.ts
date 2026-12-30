import { HOMOPHONE_SCORE, PINYIN_CACHE_LIMIT } from '../../config/namingScore';
import { BAD_HOMOPHONES } from '../../data/badHomophones';
import type { HomophoneAssessment, HomophoneMatch } from '../../types';
import { normalizePinyin } from './phonetic';

const approxCache = new Map<string, string>();
function approximatePinyin(value: string): string {
  const cached = approxCache.get(value);
  if (cached !== undefined) return cached;
  const approx = value
    .replaceAll('zh', 'z')
    .replaceAll('ch', 'c')
    .replaceAll('sh', 's')
    .replaceAll('eng', 'en')
    .replaceAll('ing', 'in');
  if (approxCache.size >= PINYIN_CACHE_LIMIT) approxCache.clear();
  approxCache.set(value, approx);
  return approx;
}

// Preserve source order and exact-over-approximate precedence while looking up
// only matching rules, instead of scanning every rule for every candidate pair.
const exactGiven = new Map<string, number[]>();
const exactFull = new Map<string, number[]>();
const exactSurnameFirst = new Map<string, number[]>();
const approxGiven = new Map<string, number[]>();
const approxFull = new Map<string, number[]>();
const approxSurnameFirst = new Map<string, number[]>();

const exactByScope = { given: exactGiven, full: exactFull, 'surname-first': exactSurnameFirst } as const;
const approxByScope = { given: approxGiven, full: approxFull, 'surname-first': approxSurnameFirst } as const;

BAD_HOMOPHONES.forEach((entry, index) => {
  const exactMap = exactByScope[entry.scope];
  const existing = exactMap.get(entry.pinyin);
  if (existing) existing.push(index);
  else exactMap.set(entry.pinyin, [index]);
  if (entry.approximate) {
    const approxMap = approxByScope[entry.scope];
    const approxKey = approximatePinyin(entry.pinyin);
    const existingApprox = approxMap.get(approxKey);
    if (existingApprox) existingApprox.push(index);
    else approxMap.set(approxKey, [index]);
  }
});

export function assessHomophone(
  surnamePinyin: string[],
  givenNamePinyin: string[],
): HomophoneAssessment {
  let normalizedSurname = '';
  for (let i = 0; i < surnamePinyin.length; i += 1) {
    normalizedSurname += normalizePinyin(surnamePinyin[i]);
  }
  const firstGiven = givenNamePinyin[0] ? normalizePinyin(givenNamePinyin[0]) : '';
  let normalizedGivenName = firstGiven;
  for (let i = 1; i < givenNamePinyin.length; i += 1) {
    normalizedGivenName += normalizePinyin(givenNamePinyin[i]);
  }
  const normalizedFullName = normalizedSurname + normalizedGivenName;
  const normalizedSurnameFirst = normalizedSurname + firstGiven;

  const approxGivenKey = approximatePinyin(normalizedGivenName);
  const approxFullKey = approximatePinyin(normalizedFullName);
  const approxSurnameFirstKey = approximatePinyin(normalizedSurnameFirst);

  const aGiven = approxGiven.get(approxGivenKey);
  const eGiven = exactGiven.get(normalizedGivenName);
  const aFull = approxFull.get(approxFullKey);
  const eFull = exactFull.get(normalizedFullName);
  const aSF = approxSurnameFirst.get(approxSurnameFirstKey);
  const eSF = exactSurnameFirst.get(normalizedSurnameFirst);

  if (!aGiven && !eGiven && !aFull && !eFull && !aSF && !eSF) {
    return {
      safe: true,
      score: HOMOPHONE_SCORE.safe,
      normalizedFullName,
      matches: [],
      details: [],
    };
  }

  const matched = new Map<number, HomophoneMatch['matchType']>();
  if (aGiven) for (let i = 0; i < aGiven.length; i += 1) matched.set(aGiven[i], 'approximate');
  if (eGiven) for (let i = 0; i < eGiven.length; i += 1) matched.set(eGiven[i], 'exact');
  if (aFull) for (let i = 0; i < aFull.length; i += 1) matched.set(aFull[i], 'approximate');
  if (eFull) for (let i = 0; i < eFull.length; i += 1) matched.set(eFull[i], 'exact');
  if (aSF) for (let i = 0; i < aSF.length; i += 1) matched.set(aSF[i], 'approximate');
  if (eSF) for (let i = 0; i < eSF.length; i += 1) matched.set(eSF[i], 'exact');

  const details: HomophoneMatch[] = [...matched]
    .sort(([left], [right]) => left - right)
    .map(([index, matchType]) => {
      const entry = BAD_HOMOPHONES[index];
      return { label: entry.label, scope: entry.scope, category: entry.category ?? 'negative', matchType };
    });
  let hasExact = false;
  let hasApproximate = false;
  const matches = new Array<string>(details.length);
  for (let i = 0; i < details.length; i += 1) {
    const { label, matchType } = details[i];
    if (matchType === 'exact') hasExact = true;
    else hasApproximate = true;
    matches[i] = matchType === 'approximate' ? `${label}（近音）` : label;
  }

  return {
    safe: !hasExact,
    score: hasExact
      ? HOMOPHONE_SCORE.exact
      : hasApproximate
        ? HOMOPHONE_SCORE.approximate
        : HOMOPHONE_SCORE.safe,
    normalizedFullName,
    matches,
    details,
  };
}

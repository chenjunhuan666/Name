import { HOMOPHONE_SCORE } from '../../config/namingScore';
import { BAD_HOMOPHONES } from '../../data/badHomophones';
import type { HomophoneAssessment, HomophoneMatch } from '../../types';
import { normalizePinyin } from './phonetic';

function approximatePinyin(value: string): string {
  return value
    .replaceAll('zh', 'z')
    .replaceAll('ch', 'c')
    .replaceAll('sh', 's')
    .replaceAll('eng', 'en')
    .replaceAll('ing', 'in');
}

// Preserve source order and exact-over-approximate precedence while looking up
// only matching rules, instead of scanning every rule for every candidate pair.
const exactIndex = new Map<string, number[]>();
const approximateIndex = new Map<string, number[]>();
BAD_HOMOPHONES.forEach((entry, index) => {
  const key = `${entry.scope}\u0000${entry.pinyin}`;
  exactIndex.set(key, [...(exactIndex.get(key) ?? []), index]);
  if (entry.approximate) {
    const approximateKey = `${entry.scope}\u0000${approximatePinyin(entry.pinyin)}`;
    approximateIndex.set(approximateKey, [...(approximateIndex.get(approximateKey) ?? []), index]);
  }
});

export function assessHomophone(
  surnamePinyin: string[],
  givenNamePinyin: string[],
): HomophoneAssessment {
  const normalizedSurname = surnamePinyin.map(normalizePinyin).join('');
  const normalizedGivenName = givenNamePinyin.map(normalizePinyin).join('');
  const normalizedFullName = normalizedSurname + normalizedGivenName;
  const normalizedSurnameFirst =
    normalizedSurname + normalizePinyin(givenNamePinyin[0] ?? '');
  const candidates = {
    given: normalizedGivenName,
    full: normalizedFullName,
    'surname-first': normalizedSurnameFirst,
  } as const;

  const matched = new Map<number, HomophoneMatch['matchType']>();
  for (const scope of ['given', 'full', 'surname-first'] as const) {
    const candidate = candidates[scope];
    for (const index of approximateIndex.get(`${scope}\u0000${approximatePinyin(candidate)}`) ?? []) {
      matched.set(index, 'approximate');
    }
    for (const index of exactIndex.get(`${scope}\u0000${candidate}`) ?? []) matched.set(index, 'exact');
  }
  const details: HomophoneMatch[] = [...matched].sort(([left], [right]) => left - right)
    .map(([index, matchType]) => {
      const entry = BAD_HOMOPHONES[index];
      return { label: entry.label, scope: entry.scope, category: entry.category ?? 'negative', matchType };
    });
  const exactMatches = details.filter(({ matchType }) => matchType === 'exact');
  const approximateMatches = details.filter(
    ({ matchType }) => matchType === 'approximate',
  );

  return {
    safe: exactMatches.length === 0,
    score: exactMatches.length
      ? HOMOPHONE_SCORE.exact
      : approximateMatches.length
        ? HOMOPHONE_SCORE.approximate
        : HOMOPHONE_SCORE.safe,
    normalizedFullName,
    matches: details.map(
      ({ label, matchType }) =>
        `${label}${matchType === 'approximate' ? '（近音）' : ''}`,
    ),
    details,
  };
}

import { describe, expect, it } from 'vitest';
import { BAD_HOMOPHONES } from '../../data/badHomophones';
import { assessHomophone } from './homophone';
import { normalizePinyin } from './phonetic';

const approximate = (value: string) => value.replaceAll('zh', 'z').replaceAll('ch', 'c')
  .replaceAll('sh', 's').replaceAll('eng', 'en').replaceAll('ing', 'in');

// Reference linear scan is intentionally kept in this regression test only.
function referenceDetails(surname: string[], given: string[]) {
  const prefix = surname.map(normalizePinyin).join('');
  const givenPlain = given.map(normalizePinyin).join('');
  const candidates = { full: prefix + givenPlain, given: givenPlain,
    'surname-first': prefix + normalizePinyin(given[0] ?? '') };
  return BAD_HOMOPHONES.flatMap((entry) => {
    const exact = candidates[entry.scope] === entry.pinyin;
    const near = !exact && entry.approximate && approximate(candidates[entry.scope]) === approximate(entry.pinyin);
    return exact || near ? [{ label: entry.label, scope: entry.scope, category: entry.category ?? 'negative',
      matchType: exact ? 'exact' : 'approximate' }] : [];
  });
}

describe('indexed homophone parity', () => {
  it('matches linear rules for every exact/approximate entry and each scope without changing ordering', () => {
    for (const entry of BAD_HOMOPHONES) {
      for (const spelling of [entry.pinyin, approximate(entry.pinyin)]) {
        for (const [surname, given] of [[[], [spelling]], [[spelling], ['']], [[spelling.slice(0, 2)], [spelling.slice(2), '']]]) {
          expect(assessHomophone(surname, given).details).toEqual(referenceDetails(surname, given));
        }
      }
    }
    expect(assessHomophone(['shǐ'], ['zhēn', 'xiāng']).safe).toBe(false);
    expect(assessHomophone(['chén'], ['qīng', 'yáng']).details).toEqual(referenceDetails(['chén'], ['qīng', 'yáng']));
  });
});

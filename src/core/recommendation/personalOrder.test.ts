import { describe, expect, it } from 'vitest';
import { personalOrder, startReview } from './personalOrder';

const names = Array.from({ length: 12 }, (_, i) =>
  ({ fullName: String(i), scoreBreakdown: { modern: i === 4 ? undefined : 95 - i } }));

describe('V34 个人盲选', () => {
  it('只比较前十、每名一次，短名单不虚构配对，左右交替', () => {
    const deck = startReview(12, () => 0.25);
    expect(deck).toHaveLength(5);
    expect(deck.map((c) => c.left < 5)).toEqual([false, true, false, true, false]);
    expect(new Set(deck.flatMap(({ left, right }) => [left, right]))).toEqual(new Set([0,1,2,3,4,5,6,7,8,9]));
    expect(startReview(1)).toEqual([]);
    expect(startReview(5)).toHaveLength(2);
  });

  it('允许选低分，其他同档保持原序，前十之外、原始对象和分数不变', () => {
    const original = structuredClone(names);
    const result = personalOrder(names, [
      { left: 0, right: 5, choice: 'right' }, { left: 6, right: 1, choice: 'right' },
      { left: 2, right: 7, choice: 'tie' }, { left: 8, right: 3, choice: 'neither' },
      { left: 4, right: 9, choice: 'skip' },
    ]);
    expect(result.names.map((n) => names.indexOf(n))).toEqual([1,5,2,4,7,9,0,6,3,8,10,11]);
    expect(result.conflicts).toEqual([{ preferred: names[5], other: names[0] }]);
    expect(result).toMatchObject({ comparable: 2, wins: 2, neither: 1 });
    expect(names).toEqual(original);
  });

  it('同分或缺分可以选边，但不计入一致率，全跳过保持顺序', () => {
    const same = names.map((n) => ({ ...n, scoreBreakdown: { modern: n.scoreBreakdown.modern && 91 } }));
    expect(personalOrder(same, [{ left: 0, right: 1, choice: 'left' }]).comparable).toBe(0);
    expect(personalOrder(names, startReview(10).map((card) => ({ ...card, choice: 'left' })))).toMatchObject({
      wins: 5, comparable: 4,
    });
    expect(personalOrder(names, startReview(10)).names).toEqual(names);
  });
});

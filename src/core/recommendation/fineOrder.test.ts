import { expect, it } from 'vitest';
import { fineOrderEnabled, MAX_SPACING_SHIFT, planFineOrder } from './fineOrder';

const sequence = ['ān', 'bó', 'chén', 'dǐng', 'ér', 'fēng', 'guāng', 'hǎi', 'yī', 'jūn', 'án', 'kǎi', 'lín'];
const names = sequence.map((pinyin) => ({ characters: [{ pinyin, char: pinyin }] }));
const head = sequence.slice(0, 10).map((_, i) => ({
  order: i === 1 ? 2 : -i, naturalness: 90, rare: 0, genderFit: 0.3, marked: 0, neutral: false,
  voice: 0, writing: 0, direction: 1, association: 0,
}));

it('首屏交换可同时顺延同音项，末组没有补位空间时维持合法顺序', () => {
  expect(planFineOrder(names, head)).toEqual([1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 11, 10, 12]);
  expect(planFineOrder(names.slice(0, 11), head)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

it('多组连锁同音仍留在各自十名内，后续每项最多位移四位，短名单不补造位置', () => {
  const chain = Array.from({ length: 6 }, () => names.slice(0, 10)).flat();
  for (const size of [0, 1, 3, 9, 12, 19, 31, 60]) {
    const order = planFineOrder(chain.slice(0, size), head.slice(0, size));
    expect(new Set(order).size).toBe(size);
    for (const [rank, source] of order.entries()) {
      expect(Math.floor(rank / 10)).toBe(Math.floor(source / 10));
      if (rank >= 10) expect(Math.abs(source - rank)).toBeLessThanOrEqual(MAX_SPACING_SHIFT);
      if (source >= 10) expect(rank - order.indexOf(source - 10)).toBeGreaterThanOrEqual(10);
    }
  }
});

it('只有连姓优势时可以打破平局，不能以整名语感、叫法或搭配退步换位', () => {
  const compare = (change: Partial<typeof head[number]>) => planFineOrder(names.slice(0, 2), [
    { ...head[0], order: 0, familyCost: 1 },
    { ...head[1], order: 1, familyCost: 0, ...change },
  ]);
  expect(compare({})).toEqual([1, 0]);
  for (const risk of [{ naturalness: 89 }, { marked: 1 }, { voice: 0.5 }]) expect(compare(risk)).toEqual([0, 1]);
  expect(compare({ order: 2, voice: 0.5 })).toEqual([1, 0]);
});

it('轻微的连读特点不构成障碍，明确的性别、听写和整名风险不得靠加分抵消', () => {
  const compare = (change: Partial<typeof head[number]>) =>
    planFineOrder(names.slice(0, 2), [head[0], { ...head[1], ...change }]);
  expect(compare({ voice: 0.5 })).toEqual([1, 0]);
  for (const risk of [{ order: 0.2 }, { neutral: true }, { voice: 1.5 }, { writing: 1.5 },
    { genderFit: -0.1 }, { marked: 5 }, { naturalness: 86 }]) expect(compare(risk)).toEqual([0, 1]);
});

it('男女儒雅与男女温润在开启扩展后均启用首屏细排，旧版默认仅男宝温润启用', () => {
  expect(fineOrderEnabled({ styles: ['温润'], genderExpression: 'masculine', rarityPreference: 'balanced' }, true)).toBe(true);
  expect(fineOrderEnabled({ styles: ['温润'], genderExpression: 'feminine', rarityPreference: 'balanced' }, true, false)).toBe(false);
  expect(fineOrderEnabled({ styles: ['温润'], genderExpression: 'feminine', rarityPreference: 'balanced' }, true, true)).toBe(true);
  expect(fineOrderEnabled({ styles: ['儒雅'], genderExpression: 'feminine', rarityPreference: 'balanced' }, true)).toBe(true);
  expect(fineOrderEnabled({ styles: ['温润'], genderExpression: 'neutral', rarityPreference: 'balanced' }, true, true)).toBe(false);
  expect(fineOrderEnabled({ styles: ['温润'], genderExpression: 'feminine', rarityPreference: 'balanced' }, false, true)).toBe(false);
});

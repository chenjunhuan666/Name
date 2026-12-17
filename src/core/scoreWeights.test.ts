import { describe, expect, it } from 'vitest';
import { NAMING_SCORE_WEIGHTS } from '../config/namingScore';
import { defaultWeights, normalizeWeights, weightTotal, type ScoreWeights } from './scoreWeights';

describe('综合评分权重', () => {
  const zero = Object.fromEntries(Object.keys(defaultWeights).map((key) => [key, 0])) as ScoreWeights;

  it('八项默认值与生成器权重一致，已合计 100% 的设置原样保留', () => {
    for (const [key, value] of Object.entries(NAMING_SCORE_WEIGHTS)) {
      expect(defaultWeights[key as keyof ScoreWeights]).toBeCloseTo(value * 100);
    }
    expect(normalizeWeights(defaultWeights)).toEqual(defaultWeights);
    const custom = { ...defaultWeights, meaning: 35, element: 10 };
    expect(normalizeWeights(custom)).toEqual(custom);
  });

  it('按 0.5% 分配舍入余量，保持零值和合计，并拒绝非法输入', () => {
    const parts = { ...zero, meaning: 1, phonetic: 1, element: 1 };
    const weights = normalizeWeights(parts)!;
    expect(weights).toEqual({ ...zero, element: 33.5, meaning: 33.5, phonetic: 33 });
    expect(weightTotal(weights)).toBe(100);
    expect(normalizeWeights(weights)).toEqual(weights);
    expect(normalizeWeights(zero)).toBeUndefined();
    for (const value of [-1, 101, NaN, Infinity]) {
      expect(normalizeWeights({ ...defaultWeights, element: value })).toBeUndefined();
    }
  });
});

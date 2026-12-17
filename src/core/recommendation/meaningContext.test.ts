import { describe, expect, it } from 'vitest';
import { createMeaningContext } from './meaningContext';

describe('同类含义在真实搭配中的重复程度', () => {
  function measure(...names: string[]) {
    return createMeaningContext(['甲乙丙丁戊', '甲乙己庚'], (a, b) => names.includes(a + b));
  }

  it('当前组合、倒序以及同一个中间字都不能独立证明重复', () => {
    expect(measure('甲乙', '乙甲')('甲', '乙')).toBe(0);
    expect(measure('甲丙', '丙乙')('甲', '乙')).toBe(0);
    expect(measure('甲丙', '甲丁', '甲戊')('甲', '乙')).toBe(0);
    expect(measure('甲丙', '己乙')('甲', '乙')).toBe(0);
  });

  it('两侧都要有其他搭配，证据按字序区分，跨组只取最大值', () => {
    const sample = measure('甲丙', '丁乙', '甲己', '庚乙');
    expect(sample('甲', '乙')).toBeCloseTo(2 / 3);
    expect(sample('乙', '甲')).toBe(0);
    expect(sample('甲', '陌')).toBe(0);
    expect(measure('甲乙', '甲丙', '甲丁', '戊乙')('甲', '乙')).toBe(1);
  });
});

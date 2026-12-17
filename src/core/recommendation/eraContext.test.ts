import { describe, expect, it } from 'vitest';
import { eraPenalty } from './eraContext';
import { createEraPenalty } from './eraRanking';
import { createPairContext } from './pairContext';

describe('两字的年代倾向', () => {
  it('只收敛真实搭配的正向加分，两个方向都有相同倾向时才进一步调整', () => {
    const discount = (endings: number | undefined, beginnings: number | undefined, strength: number) => {
      const context = { partnerMean: (_: string, pos: 'first' | 'last') => pos === 'first' ? endings : beginnings };
      const cost = createEraPenalty(context, new Map(), new Map());
      return cost('甲', '乙', [], strength) - cost('甲', '乙', []);
    };
    expect(discount(-1, -1, -3)).toBe(0);
    expect(discount(-1, undefined, 4)).toBe(0);
    expect(discount(undefined, 1, 4)).toBe(0);
    expect(discount(0, 0, 2)).toBe(0);
    expect(discount(-1, 1, 4)).toBeCloseTo(0.5);
    expect(discount(0, 0, 4)).toBeCloseTo(0.5);
    expect(discount(-1, -0.0625, 4)).toBeCloseTo(1.25);
    expect(discount(0.5, 1, 4)).toBeCloseTo(1.25);
    expect(discount(-1, -1, 4)).toBeCloseTo(2);
    expect(discount(1, 1, 4)).toBeCloseTo(2);
  });

  it('增加当前组合的跨姓记录不会改变其他搭档的年代判断，指定用字时不折减搭配加分', () => {
    const sample = (count: number) => {
      const context = createPairContext([{
        gender: 'neutral', rows: [['甲', '辰春'], ['乙', '辰']], coverage: [count, 9, 9].join(','),
      }]);
      return createEraPenalty(context, new Map([['乙', -1]]), new Map([['春', -1]]));
    };
    const cost = sample(1);
    expect(cost('甲', '辰', [], 4)).toBeCloseTo(sample(400)('甲', '辰', [], 4));
    expect(cost('甲', '辰', [], 4)).toBeGreaterThan(cost('甲', '辰', []));
    for (const fixed of [['甲'], ['辰'], ['辰', '甲']]) {
      expect(cost('甲', '辰', fixed, 4)).toBe(cost('甲', '辰', fixed));
    }
  });

  it('首尾单字档位相同时，用其他真实搭档区分原组合与交换组合', () => {
    const context = createPairContext([{
      gender: 'neutral', rows: [['甲', '春'], ['乙', '秋'], ['丙', '辰'], ['丁', '巳']],
      coverage: '36,36,36,36',
    }]);
    const cost = createEraPenalty(context, new Map([['丙', 1], ['丁', -1]]), new Map([['春', 1], ['秋', -1]]));
    const aligned = cost('甲', '辰', []) + cost('乙', '巳', []);
    const swapped = cost('甲', '巳', []) + cost('乙', '辰', []);
    expect(swapped - aligned).toBeCloseTo(1);
    expect(cost('甲', '巳', ['甲'])).toBe(cost('乙', '巳', ['乙']));
    expect(cost('乙', '辰', ['辰'])).toBe(cost('乙', '巳', ['巳']));
  });

  it('孤立名字不自证，只有一侧有依据时保留该侧信号，不补算差距', () => {
    const context = createPairContext([{
      gender: 'neutral', rows: [['甲', '辰春'], ['乙', '辰'], ['丙', '午']], coverage: '100,3600,3600,100',
    }]);
    const cost = createEraPenalty(context, new Map([['乙', 1]]), new Map([['春', -1]]));
    const baseline = cost('陌', '生', []);
    expect(cost('丙', '午', [])).toBe(baseline);
    expect(cost('甲', '生', []) - baseline).toBeCloseTo(0.5);
    expect(cost('甲', '辰', []) - baseline).toBeCloseTo(1.5);
  });

  it('同一位置只比较未指定的字，不因填写的字带有时代色彩而降权', () => {
    expect(eraPenalty('礼', '君', ['礼'])).toBe(eraPenalty('思', '君', ['思']));
    expect(eraPenalty('书', '英', ['英'])).toBe(eraPenalty('书', '瑶', ['瑶']));
    expect(eraPenalty('礼', '香', ['香', '礼'])).toBe(0);
    expect(eraPenalty('香', '礼', ['香', '礼'])).toBe(0);
    expect(eraPenalty('礼', '君', ['礼'])).toBeLessThan(eraPenalty('礼', '香', ['礼']));
    expect(eraPenalty('𠀀', '𠀁', [])).toBe(eraPenalty('𠀁', '𠀀', []));
  });

  it('同样四个字交叉搭配时，保留相近用字习惯的组合更自然', () => {
    const cost = ([a, b]: string) => eraPenalty(a, b, []);
    expect(cost('梦瑶') + cost('桂花')).toBeLessThan(cost('桂瑶') + cost('梦花'));
    expect(cost('思言')).toBeLessThan(cost('礼香'));
    expect(cost('思远')).toBeGreaterThanOrEqual(0);
    expect(cost('晓晴')).not.toBe(cost('晴晓'));
  });
});

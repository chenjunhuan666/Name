import { describe, expect, it } from 'vitest';
import { eraPenalty } from './eraContext';

describe('两字的年代倾向', () => {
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

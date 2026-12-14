import { describe, expect, it } from 'vitest';
import { createPairContext } from './pairContext';

describe('有序搭配的邻近关系', () => {
  const rows: [string, string][] = [
    ['甲', '辰巳'], ['乙', '辰巳午'], ['丙', '未申酉'], ['丁', '未申酉'],
  ];
  const build = (input = rows) => createPairContext([{ rows: input, gender: 'feminine' }]);

  it('能用其他搭配推断未收录的字序，计算时不让当前搭配给自身加分', () => {
    const unseen = build();
    const observed = build([...rows, ['甲', '午']]);
    expect(unseen.expression('甲', '午')).toBeUndefined();
    expect(observed.expression('甲', '午')).toBe('feminine');
    expect(unseen.affinity('甲', '午')).toBeGreaterThan(unseen.affinity('甲', '酉'));
    expect(observed.affinity('甲', '午')).toBeCloseTo(unseen.affinity('甲', '午'));
    expect(build([...rows, ...rows].reverse()).affinity('甲', '午'))
      .toBeCloseTo(unseen.affinity('甲', '午'));
  });

  it('跨姓使用范围影响相邻搭配，去掉待判断的边后，其自身的覆盖范围和标签都不影响推断', () => {
    const sample = (count: number, extra = '') => createPairContext([
      { rows, gender: 'feminine', coverage: [count, 5, count, 5, count, 5, 5, 5, 5, 5, 5].join(',') },
      ...(extra ? [{ rows: [['甲', '午'] as [string, string]], gender: 'masculine', coverage: extra }] : []),
    ], 5);
    const unweighted = sample(5);
    const stable = sample(25);
    const direct = sample(25, '150');
    expect(unweighted.affinity('甲', '午')).toBeCloseTo(build().affinity('甲', '午'));
    expect(stable.affinity('甲', '午')).not.toBeCloseTo(unweighted.affinity('甲', '午'), 6);
    expect(direct.affinity('甲', '午')).toBeCloseTo(stable.affinity('甲', '午'), 9);
    expect(direct.tendency('甲', 'first', 'feminine', '午')).toBe(stable.tendency('甲', 'first', 'feminine'));
    expect(direct.tendency('午', 'last', 'feminine', '甲')).toBe(stable.tendency('午', 'last', 'feminine'));
    expect(direct.tendency('甲', 'first', 'neutral', '午')).toBe(0);
  });

  it('紧凑索引不允许跨姓数量错位或缺失', () => {
    for (const coverage of ['6', '6,0', '6,7,8', '6,NaN']) {
      expect(() => createPairContext([{ rows: [['甲', '辰巳']], gender: 'neutral', coverage }])).toThrow('姓氏数量');
    }
  });

  it('首尾方向独立，孤立搭配和陌生字不推断关联', () => {
    const context = build([...rows, ['戊', '戌']]);
    expect(context.affinity('戊', '戌')).toBe(0);
    expect(context.affinity('甲', '陌')).toBe(0);
    expect(context.expression('辰', '甲')).toBeUndefined();
    expect(context.position('甲', 'first')).toBeGreaterThan(context.position('甲', 'last'));
    expect(context.position('陌', 'first')).toBe(0);
    expect(context.tendency('甲', 'first', 'feminine')).toBeGreaterThan(0);
    expect(context.tendency('甲', 'first', 'neutral')).toBe(0);
    expect(context.tendency('甲', 'last', 'feminine')).toBe(0);
  });

  it('识别两个字常占同一位置的情况，扣除自身搭配并区分方向', () => {
    const alternatives: [string, string][] = [...'甲乙丙丁戊己庚辛壬癸'].map((ch) => [ch, '春秋']);
    const context = build(alternatives);
    expect(context.substitutes('春', '秋')).toBeGreaterThan(0);
    expect(context.substitutes('甲', '春')).toBe(0);
    expect(context.substitutes('春', '陌')).toBe(0);
    expect(build([...alternatives, ['春', '秋']]).substitutes('春', '秋'))
      .toBeCloseTo(context.substitutes('春', '秋'));
    const directed = build([...alternatives, ['春', '子丑寅卯辰巳午未申酉戌亥']]);
    expect(directed.substitutes('春', '秋')).toBe(0);
    expect(directed.substitutes('秋', '春')).toBeGreaterThan(0);
  });

  it('用其他搭配推断同姓偏好，不跨姓、不拆复姓，不能盖过直接观察', () => {
    const first = { more: '', less: '' };
    const usage = {
      欧阳: { first, last: { more: '辰巳午', less: '' } },
      阳: { first, last: { less: '辰巳午', more: '' } },
      王: { first: { more: '', less: '甲' }, last: { more: '辰巳午', less: '' } },
    };
    const { direct, score } = build().surnameContext(usage);
    expect(direct('欧阳', '甲')).toBe(0);
    expect(score('欧阳', '甲', 'first')).toBeGreaterThan(0);
    expect(score('阳', '甲', 'first')).toBeLessThan(0);
    expect(score('王', '甲', 'first')).toBeLessThan(0);
    expect(score('陈', '甲', 'first')).toBe(0);
    expect(score('欧阳', '甲', 'last')).toBe(0);
    expect(score('欧阳', '甲', 'first')).toBeCloseTo(build([...rows].reverse())
      .surnameContext(usage).score('欧阳', '甲', 'first'));
  });
});

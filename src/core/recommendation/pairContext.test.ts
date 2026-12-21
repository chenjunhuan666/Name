import { describe, expect, it } from 'vitest';
import { createPairContext } from './pairContext';
import { fitCost } from './masculineQuality';

describe('有序搭配的邻近关系', () => {
  const rows: [string, string][] = [
    ['甲', '辰巳'], ['乙', '辰巳午'], ['丙', '未申酉'], ['丁', '未申酉'],
  ];
  const build = (input = rows) => createPairContext([{ rows: input, gender: 'feminine' }]);

  it('两端各按不同搭档计票，排除当前搭配、重复关系和未知标签', () => {
    const graph = createPairContext([
      { gender: 'masculine', rows: [['甲', '辰巳巳'], ['乙', '辰']], coverage: '100,5,5,10' },
      { gender: 'feminine', rows: [['甲', '申'], ['丙', '辰']] },
      { gender: 'neutral', rows: [['甲', '午'], ['丁', '辰']] },
    ]);
    expect(graph.genderHistory('甲', '辰')).toEqual({
      direct: 'masculine', start: { male: 1, female: 1 }, end: { male: 1, female: 1 },
    });
    expect(graph.genderHistory('甲', '午').start).toEqual({ male: 2, female: 1 });
    expect(graph.genderHistory('戊', '申').start).toEqual({ male: 0, female: 0 });
  });

  it('性别协调需要两端一致，单端、稀疏、相反或已有明确男名证据均不推断', () => {
    const start = { male: 19, female: 24 }, end = { male: 28, female: 43 };
    const history = { direct: 'neutral', start, end };
    expect(fitCost(history)).toBeGreaterThan(0);
    expect(fitCost({ ...history, direct: 'masculine' })).toBe(0);
    expect(fitCost({ ...history, direct: undefined })).toBe(0);
    expect(fitCost({ ...history, start: { male: 0, female: 4 } })).toBe(0);
    expect(fitCost({ ...history, start: { male: 10, female: 9 } })).toBe(0);
    expect(fitCost({ ...history, end: start })).toBe(0);
  });

  it('位置分布排除当前组合，小样本向中间收缩，两边缺少旁证时不推断', () => {
    const a = build(), b = build([...rows, ['甲', '午']]);
    expect(a.slotHistory('甲', '午')).toEqual(b.slotHistory('甲', '午'));
    expect(b.slotHistory('甲', '午')).toEqual({ left: 2, right: 1, start: 5 / 8, end: 4 / 7 });
    expect(build([['甲', '辰']]).slotHistory('甲', '辰')).toBeUndefined();
  });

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

  it('搭档均值按跨姓范围加权，扣掉当前搭配后可复用不同的参照和先验', () => {
    const { partnerMean } = createPairContext([{
      gender: 'neutral', rows: [['甲', '辰巳午'], ['乙', '辰']], coverage: '500,20,5,5',
    }], 5);
    const endings = new Map([['辰', -1], ['巳', 1], ['午', -1]]);
    const starts = new Map([['甲', 1], ['乙', -1]]);
    // The weights are 10, 2 and 1. A different excluded edge must
    // change both the numerator and the denominator of the cached sum.
    expect(partnerMean('甲', 'first', '辰', endings, 6)).toBeCloseTo(1 / 9);
    expect(partnerMean('甲', 'first', '午', endings, 6)).toBeCloseTo(-8 / 18);
    expect(partnerMean('甲', 'first', '辰', endings, 12)).toBeCloseTo(1 / 15);
    expect(partnerMean('辰', 'last', '甲', starts, 6)).toBeCloseTo(-1 / 7);
    expect(partnerMean('甲', 'first', '辰', new Map([['巳', -1]]), 6)).toBeCloseTo(-2 / 9);
    expect(partnerMean('乙', 'first', '辰', endings, 6)).toBeUndefined();
    expect(partnerMean('陌', 'first', '辰', endings, 6)).toBeUndefined();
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

  it('比较同位置的搭档时扣除两组原名与交换组合，兼顾权重及小样本', () => {
    const sample = (direct: number) => createPairContext([{
      gender: 'neutral', rows: [['甲', '辰巳午未'], ['乙', '辰巳午申']],
      coverage: [direct, direct, 5, 5, direct, direct, 20, 5].join(','),
    }], 5);
    const { partnerSimilarity } = sample(5);
    // 午 is shared with weights 1 and 2. 未 and 申 each have weight 1.
    const value = partnerSimilarity('first', '甲', '乙', '辰', '巳');
    expect(value).toBeCloseTo(2 / 15);
    expect(partnerSimilarity('first', '乙', '甲', '巳', '辰')).toBeCloseTo(value);
    expect(sample(500).partnerSimilarity('first', '甲', '乙', '辰', '巳')).toBeCloseTo(value);
    expect(partnerSimilarity('first', '甲', '乙', '辰', '辰')).toBeCloseTo(4 / 17);
    expect(partnerSimilarity('last', '辰', '巳', '甲', '乙')).toBe(0);
    expect(partnerSimilarity('last', '辰', '巳', '丙', '丁')).toBeCloseTo(4 / 14);
    expect(partnerSimilarity('first', '甲', '陌', '辰', '巳')).toBe(0);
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

  it('微弱的同姓用字提示只影响本字排序，不传给搭档或连读判断', () => {
    const first = { more: '', less: '', hintMore: '甲陌', hintLess: '乙', slightMore: '丙' };
    const { direct, score } = build().surnameContext({ 欧阳: { first, last: { more: '', less: '' } } });
    expect(direct('欧阳', '甲')).toBe(0);
    expect(direct('欧阳', '乙')).toBe(0);
    expect(score('欧阳', '甲', 'first')).toBeGreaterThan(0);
    expect(score('欧阳', '甲', 'first')).toBeLessThan(score('欧阳', '丙', 'first'));
    expect(score('欧阳', '乙', 'first')).toBeLessThan(0);
    expect(score('欧阳', '陌', 'first')).toBe(score('欧阳', '甲', 'first'));
    expect(score('欧阳', '午', 'last')).toBe(0);
    expect(score('欧阳', '甲', 'last')).toBe(0);
    expect(score('阳', '甲', 'first')).toBe(0);
  });

  it('按搭档的跨姓范围加权，去掉当前组合后不重复计算另一字的偏好', () => {
    const usage = {
      欧阳: {
        first: { more: '', less: '', levels: { 1: '甲' } },
        last: { more: '', less: '', levels: { 2: '辰', '-2': '巳' } },
      },
    };
    function sample(count: number) {
      return createPairContext([{
        gender: 'neutral', rows: [['甲', '辰巳']], coverage: count + ',5',
      }], 5).surnameContext(usage);
    }
    const { direct, score } = sample(20);
    expect(direct('欧阳', '甲')).toBe(0);
    expect(direct('欧阳', '辰', 'last')).toBe(0);
    const prior = score('欧阳', '甲', 'first');
    const withoutChen = score('欧阳', '甲', 'first', '辰');
    const withoutSi = score('欧阳', '甲', 'first', '巳');
    expect(prior).toBeGreaterThan(sample(5).score('欧阳', '甲', 'first'));
    expect(withoutChen).toBeLessThan(prior);
    expect(withoutSi).toBeGreaterThan(prior);
    expect(withoutChen).toBeCloseTo(sample(500).score('欧阳', '甲', 'first', '辰'));
    expect(score('欧阳', '辰', 'last', '甲')).toBeCloseTo(0.75 / 3);
    expect(score('欧阳', '甲', 'first', '陌')).toBe(prior);
    expect(score('阳', '甲', 'first', '巳')).toBe(0);
  });

  it('孤立的搭配不能互相加分，未知字位中性，搭档支持最多增加一档', () => {
    const first = { more: '', less: '', levels: {} };
    const last = { more: '', less: '', levels: { 6: '辰' } };
    const { score } = createPairContext([{
      gender: 'neutral', rows: [['甲', '辰']], coverage: '500',
    }], 5).surnameContext({ 王: { first, last } });
    expect(score('王', '甲', 'first')).toBeCloseTo(1.25 / 6);
    expect(score('王', '甲', 'first', '辰')).toBe(0);
    expect(score('王', '辰', 'first', '甲')).toBe(0);
    expect(score('王', '陌', 'first')).toBe(0);
  });

  it('整名只在当前字序有足够记录时加强姓氏影响，重复意象只能抵消正向部分', () => {
    const first = { more: '', less: '', levels: { 6: '甲乙' } };
    const last = { more: '', less: '', levels: { '-6': '辰巳' } };
    const { fit } = createPairContext([{
      gender: 'neutral', rows: [['甲', '辰'], ['乙', '巳']], coverage: '9,10',
    }], 5).surnameContext({ 陈: { first, last } });
    expect(fit('陈', '甲', '辰')).toEqual({ total: 0.5, bonus: 1.25 });
    expect(fit('陈', '乙', '巳')).toEqual({ total: 0.8, bonus: 2 });
    expect(fit('陈', '巳', '乙')).toEqual({ total: 0, bonus: 0 });
    expect(fit('李', '乙', '巳')).toEqual({ total: 0, bonus: 0 });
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

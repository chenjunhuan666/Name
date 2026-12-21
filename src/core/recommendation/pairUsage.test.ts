import { describe, expect, it } from 'vitest';
import { pairUsage, soundKey } from './pairCatalog';
import { createPairContext } from './pairContext';
import { createPairUsage } from './pairUsage';

describe('双字名的使用范围与同音写法', () => {
  it('复用普通搭配统计时仍区分指定字和低频偏好，保留扩展汉字边界', () => {
    const usage = createPairUsage([['甲乙', 5], ['丁戊', 6], ['丙丁', 7], ['乙丙', 8], ['庚辛', 20]],
      (name) => name === '甲乙' ? '庚辛' : name);
    const ordinary = usage.popularity('甲乙');
    expect(ordinary.reason).toBe('homophone');
    expect(usage.popularity('甲乙', false, true).reason).toBeUndefined();
    expect(usage.popularity('乙丙', true).reason).toBe('widespread');
    expect(usage.popularity('乙丙').reason).toBeUndefined();
    expect(usage.popularity('甲乙')).toBe(ordinary);
    expect(soundKey('𠀀')).toBe('𠀀');
    expect(soundKey('𠀀甲')).toBe('𠀀 ' + soundKey('甲'));
  });

  it('工作交流只比较最强的同音写法，未收录、差距不足或只有自身时不推断听写困难', () => {
    const usage = createPairUsage([['甲乙', 6], ['丙丁', 12], ['戊己', 24], ['庚辛', 9]], () => 'same');
    expect(usage.spellingPressure('甲乙', 'same')).toBe(0.5);
    expect(usage.spellingPressure('丙丁', 'same')).toBe(0);
    expect(usage.spellingPressure('戊己', 'same')).toBe(0);
    expect(usage.spellingPressure('甲丙', 'same')).toBe(0);
  });

  it('两端搭档悬殊或同音写法更常见才降低补位顺序，未知搭配不推断稀有度', () => {
    const isolated = createPairUsage([['甲乙', 5], ['甲丙', 6], ['甲丁', 8]], (given) => given);
    expect(isolated.balanceCost('甲乙', 5, false)).toBeGreaterThan(0);
    expect(isolated.balanceCost('乙甲', 50, false)).toBe(0);
    const even = createPairUsage([['甲乙', 5], ['丙丁', 30], ['戊己', 6]], () => 'a b');
    const { peak } = even.popularity('甲乙');
    expect(even.balanceCost('甲乙', peak, false)).toBeGreaterThan(0);
    expect(even.balanceCost('甲乙', peak, true)).toBe(0);
    expect(even.balanceCost('丙丁', peak, false)).toBe(0);
  });

  it('按字序读取各行的跨姓数，同音写法跨组查找，排除自身并按覆盖范围排序', () => {
    const context = createPairContext([
      { gender: 'neutral', rows: [['思', '言远'], ['言', '思']], coverage: '11,120,6' },
      { gender: 'feminine', rows: [['斯', '妍'], ['思', '妍']], coverage: '9,13' },
    ]);
    const usage = createPairUsage(context.entries(), (given) => given.replace('斯', '思').replace('妍', '言'));
    expect(usage.describe('思言')).toEqual({
      surnames: 11,
      alternatives: [{ given: '思妍', surnames: 13 }, { given: '斯妍', surnames: 9 }],
    });
    expect(usage.describe('言思')).toEqual({ surnames: 6, alternatives: [] });
    expect(usage.describe('思远')).toEqual({ surnames: 120, alternatives: [] });
    expect(usage.describe('斯言').surnames).toBeUndefined();
    expect(usage.describe('斯言').alternatives).toHaveLength(3);
    expect(usage.describe('思言远').alternatives).toEqual([]);
  });

  it('低于中位数不额外奖励，未收录不当作罕见，重复读音只取最广的另一种写法', () => {
    const entries: [string, number][] = [['书初', 5], ['书宁', 10], ['书言', 10], ['书妍', 20], ['书远', 100]];
    const base = createPairUsage(entries, (given) => given);
    expect(base.penalty('书初')).toBe(base.penalty('书宁'));
    expect(base.penalty('书宁')).toBe(0);
    expect(base.penalty('书妍')).toBeGreaterThan(base.penalty('书宁'));
    expect(base.penalty('书远')).toBeGreaterThan(base.penalty('书妍'));
    expect(base.penalty('未见')).toBeGreaterThan(base.penalty('书宁'));
    const sameSound = createPairUsage(entries, soundKey);
    const extra = createPairUsage([...entries, ['舒言', 7]], soundKey);
    expect(sameSound.penalty('书言')).toBeGreaterThan(base.penalty('书言'));
    expect(sameSound.penalty('书言')).toBe(extra.penalty('书言'));
  });

  it('只在两个位置都能广泛搭配时降低优先级，不因单个常用字一概降权', () => {
    const usage = pairUsage();
    const book = usage.familiarity('书恒');
    expect(book).toMatchObject({ firstPartners: 146, lastPartners: 64 });
    expect(book.pattern).toBeGreaterThan(0);
    expect(usage.familiarity('书恒', 1).pattern).toBe(0);
    expect(usage.familiarity('景初').pattern).toBe(0);
    expect(usage.familiarity('思言').pattern).toBe(0);
    expect(usage.penalty('思远')).toBeGreaterThan(usage.penalty('书恒'));
    expect(usage.penalty('书恒')).toBeGreaterThan(usage.penalty('景初'));
    expect(usage.orderCost('书恒', true)).toBeGreaterThan(usage.orderCost('书恒', false));
  });

  it('常规排序不展开同音索引，小样本中扣除本名后不夸大首尾字搭配数量', () => {
    let calls = 0;
    const usage = createPairUsage([['书恒', 8], ['舒恒', 8]], () => { calls++; return 'same'; });
    expect(usage.familiarity('书恒')).toMatchObject({ firstPartners: 0, lastPartners: 1, pattern: 0 });
    expect(usage.orderCost('书恒', false)).toBe(0);
    expect(calls).toBe(0);
    expect(usage.orderCost('书恒', true)).toBeGreaterThan(0);
    expect(calls).toBeGreaterThan(0);
  });

  it('低频搭配需要两端都有旁证，单侧搭配稀少时不放大相关性', () => {
    const usage = pairUsage();
    expect(usage.supportCost('逸舟', 0.3)).toBe(0);
    expect(usage.supportCost('逸舟', 0)).toBeGreaterThan(0);
    expect(usage.supportCost('家湖', 0.3)).toBeGreaterThan(usage.supportCost('逸舟', 0.3));
  });

  it('区分高频书写、整名热门读音与未直接上榜但两个位置都流行的搭配', () => {
    const usage = pairUsage();
    expect(usage.popularity('思远').reason).toBe('widespread');
    expect(usage.popularity('家钰').reason).toBe('homophone');
    expect(usage.popularity('皓然').reason).toBe('reported');
    expect(usage.popularity('锦程').recorded).toMatchObject({ local: 2 });
    for (const name of ['逸轩', '梓铭', '奕霖']) {
      const signals = usage.popularity(name);
      expect(signals.recorded).toBeUndefined();
      expect(signals.reason).toBe('trend');
    }
    expect(usage.popularity('书恒').reason).toBe('formulaic');
    expect(usage.popularity('书恒', true).reason).toBe('formulaic');
    for (const name of ['景初', '逸舟', '秉谦', '舒然']) {
      expect(usage.popularity(name, true).reason).toBeUndefined();
    }
  });

  it('单个字流行、只出现一次的地方读音和声调不同的读音不能单独触发拦截', () => {
    const rows: [string, number][] = Array.from('甲乙丙丁戊己庚辛壬癸', (char, i) => ['雨' + char, i + 5]);
    const usage = createPairUsage(rows, (name) => 'yu3 ' + (name === '雨甲' ? 'tong2' : 'tong3'), undefined, {
      first: { 雨: 4 }, last: {}, firstSound: {}, lastSound: {},
      readings: { 'yu3 tong2': { national: 1, local: 0 }, 'yu3 tong3': { national: 0, local: 1 } },
    });
    expect(usage.popularity('雨甲').reason).toBe('reported');
    expect(usage.popularity('雨乙', false, true).reason).toBeUndefined();
    expect(usage.popularity('雨乙').joint).toBe(0);
  });

  it('真实索引区分思言与思妍，保留思远与思源的声调差异', () => {
    const usage = pairUsage();
    expect(usage.describe('思言').alternatives).toContainEqual({ given: '思妍', surnames: 13 });
    expect(usage.describe('思远').alternatives.map(({ given }) => given)).not.toContain('思源');
    expect(['思远', '景初', '书恒', '思言'].map((given) => usage.describe(given).surnames))
      .toEqual([131, 5, 13, 11]);
  });
});

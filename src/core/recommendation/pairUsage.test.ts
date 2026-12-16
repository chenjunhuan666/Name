import { describe, expect, it } from 'vitest';
import { pairUsage, soundKey } from './pairCatalog';
import { createPairContext } from './pairContext';
import { createPairUsage } from './pairUsage';

describe('双字名的使用范围与同音写法', () => {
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

  it('真实索引区分思言与思妍，保留思远与思源的声调差异', () => {
    const usage = pairUsage();
    expect(usage.describe('思言').alternatives).toContainEqual({ given: '思妍', surnames: 13 });
    expect(usage.describe('思远').alternatives.map(({ given }) => given)).not.toContain('思源');
    expect(['思远', '景初', '书恒', '思言'].map((given) => usage.describe(given).surnames))
      .toEqual([131, 5, 13, 11]);
  });
});

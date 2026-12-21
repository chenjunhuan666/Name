import { describe, expect, it } from 'vitest';
import { aggregatePopularity, parseRegional } from './build-name-popularity.mjs';

describe('分期流行程度统计', () => {
  it('按完整字段读取两组地区统计，忽略文中其他名字', () => {
    const html = '其他人名。女宝入户用名前十位是甲乙、甲丙，随后。男宝入户用名前十位分别是<strong>乙丙</strong>、丁甲。';
    expect(parseRegional(html)).toEqual([['甲乙', '甲丙'], ['乙丙', '丁甲']]);
  });

  it('保留候选库外的原始读音证据，不向候选字库补字', () => {
    const sounds = { 'zǐ3': '梓', 'xuān1': '轩' };
    const stats = aggregatePopularity(sounds, { recentPeriods: [['子轩', '梓轩']], cities: [] }, []);
    expect(stats.readings['zǐ3 xuān1'].national).toBe(1);
    expect(stats.unresolvedPairs).toBe(0);
    expect(sounds['zǐ3']).toBe('梓');
  });

  it('同一时期去重，跨期保留，单字不推断字位或整名读音，缺音不猜读法', () => {
    const stats = aggregatePopularity({ a: '甲丁', b: '乙' }, {
      recentPeriods: [['甲乙', '甲乙', '丁乙', '乙', '甲丙'], ['丁乙']],
      cities: [['甲'], ['丁']],
    }, [['甲乙', '甲乙'], ['乙甲']]);
    expect(stats.readings).toEqual({ 'a b': { national: 2, local: 1 }, 'b a': { national: 0, local: 1 } });
    expect(stats.firstSound).toEqual({ a: 2.5, b: 0.5 });
    expect(stats.lastSound).toEqual({ b: 2.5, a: 0.5 });
    expect(stats.first).toEqual({ 甲: 2, 丁: 2.5, 乙: 1.5 });
    expect(stats.last).toEqual({ 甲: 1, 丁: 0.5, 乙: 2.5, 丙: 1 });
    expect(stats.unresolvedPairs).toBe(1);
    expect(() => aggregatePopularity({}, { recentPeriods: [['不合法']], cities: [] }, [])).toThrow('用字字段无效');
  });
});

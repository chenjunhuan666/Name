import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildEraProfile, inferEra } from './build-name-era-profile.mjs';
import { reportFields, reportHashes } from './lib/name-era-reports.mjs';

const reports = { earlier: ['冬'], recent: ['夏'], cities: [] };
const fixture = (pairs, coverage) => ({
  minSamples: 5,
  groups: [{ gender: 'neutral', pairs, coverage }],
});

describe('按首尾搭档估计年代倾向', () => {
  it('不需要目标字上榜，区分字序，剔除对照边，不凭独立单字给自身加分', () => {
    const data = fixture({ 甲: '冬', 乙: '夏', 夏: '甲', 冬: '乙' }, '5,5,5,5');
    const [first, last] = inferEra(data, reports);
    expect(first.get('甲')).toBeLessThan(0);
    expect(first.get('乙')).toBeGreaterThan(0);
    expect(last.get('甲')).toBeGreaterThan(0);
    expect(last.get('乙')).toBeLessThan(0);
    expect(first.get('冬')).toBeCloseTo(0);
    expect(last.get('夏')).toBeCloseTo(0);
    expect(inferEra(data, reports, new Set(['乙夏']))[0].has('乙')).toBe(false);
    const listed = { ...reports, recent: ['夏', '乙夏'] };
    expect(inferEra(data, listed)[0].has('乙')).toBe(false);
  });

  it('不累计重复榜单，不同年代都有的字保持中性，城市之间均分权重', () => {
    const data = fixture({ 甲: '冬', 乙: '夏' }, '5,5');
    const duplicate = { ...reports, recent: ['夏', '夏'], cities: [['夏'], ['夏']] };
    expect(inferEra(data, duplicate)).toEqual(inferEra(data, reports));
    const shared = { earlier: ['冬', '夏'], recent: ['夏', '冬'], cities: [] };
    expect(inferEra(data, shared)[0].get('甲')).toBeCloseTo(0);
    const city = { earlier: [], recent: [], cities: [['夏', '夏'], []] };
    const single = { earlier: [], recent: [], cities: [['夏']] };
    const value = inferEra(data, city)[0].get('乙');
    expect(value).toBeGreaterThan(0);
    expect(value).toBeLessThan(inferEra(data, single)[0].get('乙'));
  });

  it('按标签分别计算预期，单一分组内无差异时不能凭性别区分年代', () => {
    const data = { minSamples: 5, groups: [
      { gender: 'masculine', pairs: { 甲: '夏' }, coverage: '200' },
      { gender: 'feminine', pairs: { 乙: '冬' }, coverage: '5' },
    ] };
    const [first] = inferEra(data, reports);
    expect(first.get('甲')).toBeCloseTo(0);
    expect(first.get('乙')).toBeCloseTo(0);
    expect(() => inferEra(fixture({ 甲: '夏冬' }, '5'), reports)).toThrow('覆盖数');
    expect(() => inferEra(fixture({ 甲: '夏' }, '5,6'), reports)).toThrow('字序');
  });

  it('校验网页字段和发布索引，首尾分开压缩，Windows 换行不改变来源摘要', () => {
    expect(reportFields('<table><tr><td>1</td><td><a>甲</a></td></tr></table>', 1)).toEqual([['1', '甲']]);
    expect(reportFields('使用频率最高的20个字&nbsp;，甲、乙。', 3)).toEqual(['甲', '乙']);
    const read = (file) => readFileSync(new URL('../src/core/recommendation/' + file, import.meta.url), 'utf8');
    const text = read('name-pairs.json').replaceAll('\r\n', '\n');
    const profile = JSON.parse(read('era-profile.json'));
    expect(profile.pairsSha256).toBe(createHash('sha256').update(text).digest('hex'));
    expect(profile.reportHashes).toEqual(reportHashes);
    const sample = JSON.stringify(fixture({ 甲: '夏', 乙: '冬' }, '5,5'), null, 2);
    expect(buildEraProfile(sample.replaceAll('\n', '\r\n'), reports)).toEqual(buildEraProfile(sample, reports));
    for (const rows of [profile.first, profile.last]) {
      const chars = rows.flatMap(({ chars }) => [...chars]);
      expect(chars.length).toBeGreaterThan(0);
      expect(new Set(chars).size).toBe(chars.length);
      expect(rows.every(({ level }) => Number.isInteger(level) && Math.abs(level) <= 8 && level !== 0)).toBe(true);
    }
  });
});

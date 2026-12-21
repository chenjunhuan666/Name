import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildMeaningGroups, pairedExamples } from './build-meaning-profile.mjs';
import { SOURCES } from './audit-third-source-character-expansion.mjs';

describe('取名义项分组', () => {
  const meanings = new Map([
    ['甲', '甲山、清和'], ['乙', '乙水'], ['丙', '舒朗'], ['丁', '清和'],
    ['戊', '清和'], ['己', '明朗'], ['庚', '和美'], ['寅', '美好'],
  ]);
  const members = (definitions) => buildMeaningGroups(definitions, meanings)
    .find((group) => group.includes('丁') && group.includes('戊'));

  it('只从取名释义实际用到的例词定位义项，排除异义、否定和跨标点片段', () => {
    const definitions = { 乙: '平静：乙水。乙溪（气象清和）。；舒朗：乙木。' };
    expect(new Set(members(definitions))).toEqual(new Set('甲乙丁戊'));
    for (const text of ['清和：乙木。；平静：乙水。', '清和：乙水天。', '并不清和：乙水。', '清，和：乙水。']) {
      expect(members({ 乙: text })).toBeUndefined();
    }
  });

  it('需要两个独立字头在同一义项中联用，不能跨义项、重复计票或继续传播', () => {
    const first = '清和：辛山（和美）。辛海（和美）。';
    expect(members({ 辛: first })).toBeUndefined();
    expect(members({ 辛: first, 壬: '清和：壬山。；和美：壬海。' })).toBeUndefined();
    const definitions = {
      辛: first, 壬: '清和、和美：壬山。', 癸: '清和、明朗：癸水。', 子: '清和、明朗：子水。',
      丑: '和美、美好：丑山。', 卯: '和美、美好：卯山。',
    };
    const groups = buildMeaningGroups(definitions, meanings);
    // 清和 and 和美 have overlapping but distinct immediate neighbors.
    expect(groups).toContain([...'甲丁戊庚'].sort().join(''));
    expect(groups).toContain([...'甲丁戊庚寅'].sort().join(''));
    expect(groups).toEqual(
      buildMeaningGroups(Object.fromEntries(Object.entries(definitions).reverse()), new Map([...meanings].reverse())),
    );
  });

  it('完整例词需两个字头各自举例，单侧重复、孤例或截取片段均不计', () => {
    const left = { 甲: '示例：甲乙。甲丙。；另一义：甲乙。甲丁。' };
    expect(pairedExamples(left, meanings)).toBe('');
    expect(pairedExamples({ ...left, 乙: '示例：甲乙。', 丙: '示例：甲丙丁。丙丁。' }, meanings)).toBe('');
    expect(pairedExamples({ ...left, 乙: '示例：乙丙。甲乙。' }, meanings)).toBe('甲乙');
  });

  it('不收录过于宽泛或成员过少的概念，生成文件保留去重的字组和来源摘要', () => {
    const entries = [...'甲乙丙丁戊己庚辛壬癸子丑寅'].map((char) => [char, '相似']);
    expect(buildMeaningGroups({}, new Map(entries))).toEqual([]);
    expect(buildMeaningGroups({}, new Map(entries.slice(0, 3)))).toEqual([]);
    const url = new URL('../src/core/recommendation/meaning-profile.json', import.meta.url);
    const profile = JSON.parse(readFileSync(url, 'utf8'));
    expect(profile.definitionsSha256).toBe(SOURCES.kangxi.definitionsSha256);
    expect(profile.groups).toEqual([...new Set(profile.groups)].sort());
    for (const row of profile.groups) {
      expect(row).toMatch(/^\p{Script=Han}{4,12}$/u);
      expect([...row]).toEqual([...new Set(row)].sort());
    }
  });
});

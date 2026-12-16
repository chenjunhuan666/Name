import { describe, expect, it } from 'vitest';
import { buildNamePairIndex, MIN_PAIR_SAMPLES, soundClasses } from './build-name-pair-index.mjs';
import { SOURCE } from './audit-second-source-name-corpus.mjs';
import { readFileSync } from 'node:fs';

describe('日常搭配索引', () => {
  it('只收录达到样本下限的有序双字名，去掉姓氏、单字名、叠字和未准入用字', () => {
    const allowed = new Set('清扬');
    const text = '欧阳清扬,男\n'.repeat(5) + '陈扬清,女\n'.repeat(4)
      + '陈清清,女\n陈清,未知\n陈清风,男\n'.repeat(6);
    const result = buildNamePairIndex(text, allowed);
    expect(result.pairCount).toBe(1);
    expect(result.bySurname).toEqual({});
    expect(result.positions).toEqual({ first: '', last: '' });
    expect(result.groups).toEqual([
      { gender: 'masculine', strength: expect.any(Number), pairs: { 清: '扬' }, coverage: '1' },
    ]);
    expect(buildNamePairIndex(text.trim().split('\n').reverse().join('\n'), allowed)).toEqual(result);
  });

  it('分别汇总名字位置和姓氏偏好，复姓不拆开，小样本不作推断', () => {
    const allowed = new Set('清宁扬');
    const text = '欧阳清扬,男\n'.repeat(460) + '欧阳宁扬,女\n'.repeat(40)
      + '陈宁扬,女\n'.repeat(475) + '陈清扬,男\n'.repeat(25)
      + '李清扬,女\n'.repeat(40) + '陈文扬,男\n'.repeat(80);
    const result = buildNamePairIndex(text, allowed);
    expect(result.positions).toEqual({ first: '宁清', last: '扬' });
    const last = { more: '', less: '' };
    expect(result.bySurname).toEqual({
      欧阳: { first: { more: '清', less: '宁' }, last },
      陈: { first: { more: '宁', less: '清' }, last },
    });
    expect(buildNamePairIndex(text.trim().split('\n').reverse().join('\n'), allowed)).toEqual(result);
  });

  it('轻微的组内偏差只作排序提示，低于样本下限的字不推断', () => {
    const input = '王清宁,男\n'.repeat(50) + '王扬宁,男\n'.repeat(442) + '王思宁,女\n'.repeat(8)
      + '陈清宁,男\n'.repeat(30) + '陈扬宁,男\n'.repeat(469) + '陈思宁,女\n';
    const { bySurname } = buildNamePairIndex(input, new Set('清宁扬思'));
    expect(bySurname['王'].first).toEqual({ more: '', less: '', hintMore: '清' });
    expect(bySurname['陈'].first).toEqual({ more: '', less: '', hintLess: '清' });
    expect(bySurname['王'].last).toEqual({ more: '', less: '' });
  });

  it('排序分档细分同姓偏差，稀疏样本限制幅度，连读判断仍用较高门槛', () => {
    const input = '欧阳思宁,男\n'.repeat(9) + '欧阳禾宁,女\n'.repeat(4) + '欧阳清宁,女\n'.repeat(487)
      + '陈松宁,男\n'.repeat(500) + '林欢宁,女\n'.repeat(500);
    const allowed = new Set('思禾宁');
    const { rankedSurnames } = buildNamePairIndex(input, allowed);
    const { first, last } = rankedSurnames['欧阳'];
    expect(first.levels).toEqual({ 2: '思' });
    expect(first.more).toBe('');
    expect(first.slightMore).toBeUndefined();
    expect(last.levels).toEqual({});
    expect(rankedSurnames['阳']).toBeUndefined();
    expect(buildNamePairIndex(input.trim().split('\n').reverse().join('\n'), allowed).rankedSurnames)
      .toEqual(rankedSurnames);
  });

  it('在预期样本足够时保留零观察信号，尾字单独统计', () => {
    const input = '高清远,男\n'.repeat(500) + '陈兴平,男\n'.repeat(499) + '陈兴扬,男\n';
    const { bySurname } = buildNamePairIndex(input, new Set('清远兴平扬'));
    expect(bySurname['高']).toEqual({
      first: { more: '清', less: '兴' },
      last: { more: '远', less: '平' },
    });
    expect(bySurname['陈'].last).toEqual({ more: '平', less: '远' });
  });

  it('同样的出现次数，跨姓使用比集中在单姓中的搭配更有说服力', () => {
    const diverse = [...'王陈赵周郑徐金林何程江董'].map((s) => s + '清宁,女\n').join('');
    const text = diverse + '王雨桐,女\n'.repeat(12) + '欧阳思远,男\n'.repeat(400);
    const result = buildNamePairIndex(text, new Set('清宁雨桐'));
    const strength = (first, last) => result.groups.find(({ pairs }) => pairs[first]?.includes(last)).strength;
    expect(strength('清', '宁')).toBeGreaterThan(strength('雨', '桐'));
    expect(strength('清', '宁')).toBeLessThanOrEqual(2);
  });

  it('按字库标音分组，保留声调、韵母，缺音或未启用的字不推断', () => {
    const item = (char, pinyin, tone, suitable = true) => ({ char, pinyin, tone, naming: { suitable } });
    const input = [
      item('思', 'sī', 1), item('斯', 'si\u0304', 1), item('四', 'sì', 4),
      item('远', 'yuan', 3), item('源', 'yuan', 2), item('吕', 'lǚ', 3), item('鲁', 'lǔ', 3),
      item('丝', 'sī', 1, false), item('甲', '', 1), item('乙', '', 1),
    ];
    const expected = { sī1: '思斯', sì4: '四', yuan3: '远', yuan2: '源', lǚ3: '吕', lǔ3: '鲁' };
    expect(soundClasses(input)).toEqual(expected);
    expect(soundClasses(input.reverse())).toEqual(expected);
  });

  it('按跨姓使用范围分组后，不将大姓拥有更多孤例当成偏好', () => {
    const text = '王清扬,男\n'.repeat(500) + '王思远,男\n'.repeat(500) + '陈思远,男\n'.repeat(500);
    const result = buildNamePairIndex(text, new Set('清扬思远'));
    expect(result.bySurname).toEqual({});
    expect(result.rankedSurnames).toEqual({});
  });

  it('发布的每个搭配仅出现一次，两个字都在当前启用字库内', () => {
    const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
    const library = read('../public/data/characters/recommended-v2.json');
    const allowed = new Set(library.filter(({ naming }) => naming.suitable).map(({ char }) => char));
    const index = read('../src/core/recommendation/name-pairs.json');
    const surnames = read('../src/core/recommendation/surname-usage.json');
    expect(surnames.sourceSha256).toBe(index.sourceSha256);
    expect(Object.keys(surnames.bySurname).length).toBeGreaterThan(0);
    const pairs = new Set();
    expect(index.sourceSha256).toBe(SOURCE.corpusSha256);
    expect(index.sampleSize).toBe(1_144_226);
    expect(index.minSamples).toBe(MIN_PAIR_SAMPLES);
    expect(index.soundClasses).toEqual(soundClasses(library));
    const partners = new Set();
    for (const row of index.partnerSpread) {
      expect([1, 2, 3]).toContain(row.level);
      for (const char of row.chars) {
        if (!allowed.has(char) || partners.has(char)) throw new Error('无效的搭配统计 ' + char);
        partners.add(char);
      }
    }
    for (const { levels, ...slot } of Object.values(surnames.bySurname).flatMap(({ first, last }) => [first, last])) {
      const chars = [...Object.values(slot).join('')];
      if (new Set(chars).size !== chars.length || chars.some((char) => !allowed.has(char))) {
        throw new Error('姓氏偏好存在重复或未准入用字');
      }
      expect(Object.keys(levels).every((key) => /^-?[1-6]$/.test(key))).toBe(true);
      const ranked = [...Object.values(levels).join('')];
      if (new Set(ranked).size !== ranked.length || ranked.some((char) => !allowed.has(char))) {
        throw new Error('排序分档存在重复或未准入用字');
      }
    }
    for (const group of index.groups) {
      const coverage = group.coverage.split(',').map(Number);
      expect(coverage.length).toBe(Object.values(group.pairs).join('').length);
      expect(coverage.every((n) => Number.isInteger(n) && n >= 5)).toBe(true);
      expect(['neutral', 'masculine', 'feminine']).toContain(group.gender);
      expect(Number.isInteger(group.strength)).toBe(true);
      for (const [first, endings] of Object.entries(group.pairs)) {
        for (const last of endings) {
          if (first === last || !allowed.has(first) || !allowed.has(last) || pairs.has(first + last)) {
            throw new Error('无效或重复搭配 ' + first + last);
          }
          pairs.add(first + last);
        }
      }
    }
    expect(pairs.size).toBe(index.pairCount);
    expect(pairs.size).toBeGreaterThan(0);
  });
});

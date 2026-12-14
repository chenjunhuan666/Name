import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildLanguageProfile, measureSentences } from './build-language-profile.mjs';
import { SOURCE } from './audit-second-source-name-corpus.mjs';
import { collectTurns, dialogueSources, userTurns } from './lib/dialogue-corpus.mjs';
import { buildDialogueProfile } from './lib/dialogue-profile.mjs';
import { buildSenseProfile } from './lib/sense-profile.mjs';
import { SOURCES } from './audit-third-source-character-expansion.mjs';

describe('现代释义中的搭配语境', () => {
  const meanings = new Map([...'甲乙丙丁戊己庚'].map((char) => [char, '清澈']));
  const group = (gloss, counts = [], prose = [], definitions = {}) => buildSenseProfile(
    { 甲: gloss, ...definitions }, meanings, new Map(counts), new Set(prose),
  ).groups.find(({ pairs }) => pairs.match(/../gu)?.includes('甲乙'));

  it('只采纳独立的完整例词，不截取释义、长词、读音和别的义项', () => {
    expect(group('甲乙：甲乙丙。丙甲乙。甲丙（甲乙）。')).toBeUndefined();
    expect(group('新义：甲乙。；余义：甲丙。甲丁。甲戊。')).toBeUndefined();
    expect(group('新义：甲乙。甲丙。甲丙。甲丁。')).toBeUndefined();
    expect(group('新义：甲乙。', [], ['甲乙'])).toMatchObject({ unusual: false, alternative: false });
  });

  it('比较同一义项的其他搭配，去重并排除当前名字，保留意义相符或有充分使用依据的组合', () => {
    const sample = '新义：甲乙（器具）。甲丙。甲丁。甲戊。甲己。';
    const weak = [['甲乙', 6], ['甲丙', 5]];
    expect(group(sample, weak)).toMatchObject({ unusual: true, alternative: true });
    expect(group(sample, [['甲丙', 5]])).toEqual(group(sample, weak));
    expect(group(sample, [...weak, ['甲丁', 10]])).toBeUndefined();
    expect(group(sample, [['甲乙', 10]], ['甲乙'])).toBeUndefined();
    expect(group(sample.replace('新义', '清澈'))).toBeUndefined();
    expect(group(sample.replace('器具', '清澈'))).toBeUndefined();
    const plain = sample.replace('（器具）', '');
    expect(group(plain)).toMatchObject({ unusual: true, alternative: false });
    expect(group(plain, [], [], { 乙: '另一释义：甲乙。' })).toMatchObject({ alternative: true });
  });
});

describe('姓名和正文的统计口径', () => {
  it('句子去重，句内重复只投一次，不跨标点、不拆代理对', () => {
    const data = measureSentences([' 甲乙丙，甲乙丙。 ', '甲乙丙，甲乙丙。', '丙、甲𠀀乙', '']);
    expect(data.sentences).toBe(2);
    expect(data.adjacent.get('甲乙')).toBe(1);
    expect(data.adjacent.get('𠀀乙')).toBe(1);
    expect(data.adjacent.has('丙甲')).toBe(false);
    expect(data.gap.get('甲丙')).toBe(1);
    expect(data.gap.get('甲乙')).toBe(1);
    expect(data.gap.has('丙乙')).toBe(false);
  });

  it('记录两个方向的上下文集中程度，单次出现不决定词界', () => {
    const data = measureSentences(['甲乙丙上', '甲乙丙中', '甲乙丙下', '丁乙丙']);
    expect(data.boundRight.has('甲乙')).toBe(true);
    expect(data.boundLeft.has('乙丙')).toBe(true);
    expect(data.boundRight.has('乙丙')).toBe(false);
    expect(data.boundLeft.has('丙上')).toBe(false);
    expect(data.peak.get('乙丙')).toBe(3);
  });

  it('更换输入顺序不改变统计，同一对字在姓名中出现越多，姓名证据越强', () => {
    const sentences = [...'甲乙丙丁戊己庚辛壬癸'].map((ch) => ch + '晨光山河' + ch);
    const allowed = new Set('晨光山河');
    const names = '王晨光,男\n'.repeat(30) + '欧阳山河,男\n';
    const profile = buildLanguageProfile(names, sentences, allowed);
    const usage = (pair) => profile.adjacent.find((group) => group.pairs.includes(pair))?.usage;
    expect(usage('晨光')).toBeGreaterThan(usage('山河'));
    expect(buildLanguageProfile(names, [...sentences].reverse(), new Set('河山光晨'))).toEqual(profile);
    expect(() => buildLanguageProfile(names, [], allowed)).toThrow('缺少');
  });

  it('发布数据只包含计数档位及单字、两字的统计，不重复展开同一条转移', () => {
    const url = new URL('../src/core/recommendation/language-profile.json', import.meta.url);
    const data = JSON.parse(readFileSync(url, 'utf8'));
    expect(data.sourceSha256).toBe(SOURCE.corpusSha256);
    expect(data.senses.sourceSha256).toBe(SOURCES.kangxi.definitionsSha256);
    const examples = data.senses.groups.flatMap(({ pairs }) => pairs.match(/../gu));
    expect(new Set(examples).size).toBe(examples.length);
    expect(examples).toContain('礼花');
    expect([data.samples, data.sentences]).toEqual([965530, 51364]);
    expect(data.dialogue.sources).toEqual(dialogueSources);
    expect([data.dialogue.chatTurns, data.dialogue.travelTurns]).toEqual([21765, 33478]);
    for (const kind of ['positions', 'adjacent', 'gap']) {
      const seen = new Set();
      const width = kind === 'positions' ? 1 : 2;
      for (const { chars, ...values } of data.dialogue[kind]) {
        const letters = [...chars];
        expect(letters.length % width).toBe(0);
        expect(Object.values(values).every((v) => Number.isInteger(v) && v >= 0 && v <= 5)).toBe(true);
        for (let i = 0; i < letters.length; i += width) {
          const key = letters.slice(i, i + width).join('');
          if (seen.has(key)) throw new Error('重复的对话统计 ' + key);
          seen.add(key);
        }
      }
      expect(seen.size).toBeGreaterThan(0);
    }
    for (const groups of [data.adjacent, data.gap]) {
      const seen = new Set();
      for (const { link, usage, pairs } of groups) {
        expect(link).toBeGreaterThanOrEqual(2);
        expect(usage).toBeLessThanOrEqual(9);
        const chars = [...pairs];
        expect(chars.length % 2).toBe(0);
        for (let i = 0; i < chars.length; i += 2) {
          const pair = chars[i] + chars[i + 1];
          if (seen.has(pair)) throw new Error('重复转移 ' + pair);
          seen.add(pair);
        }
      }
      expect(seen.size).toBeGreaterThan(0);
    }
  });
});

describe('对话语料', () => {
  it('只取用户发言，跨轮遮盖标注地名，不把地名两边拼成新词', () => {
    const turns = userTurns({ messages: [
      { role: 'sys', content: '系统回复', dialog_act: [['Inform', '景点', '名称', '朝阳公园']] },
      { role: 'usr', content: '去朝阳公园玩', dialog_act: [] },
      { role: 'usr', content: '明天到朝阳公园', dialog_act: [] },
    ] });
    const stats = measureSentences(collectTurns([turns]).lines);
    for (const pair of ['朝阳', '系统', '去玩', '玩明']) expect(stats.adjacent.has(pair)).toBe(false);
    expect(stats.adjacent.get('明天')).toBe(1);
  });

  it('去掉标点差异、跨集合重叠和重复请求，每段对话只能投一次票', () => {
    const train = collectTurns([['你好！', '明天去', '明天来'], ['你好。', '再见']]);
    expect(train.turns.size).toBe(4);
    const stats = measureSentences(train.lines);
    expect(stats.adjacent.get('明天')).toBe(1);
    expect(stats.gap.has('好天')).toBe(false);
    expect(collectTurns([['你好', '晚上好']], train.turns).lines).toEqual(['晚上好']);
  });

  it('区分固定长词和独立用法，单一重复模板不能主导对话判断', () => {
    const contexts = [...'甲乙丙丁戊己庚辛壬癸'];
    const common = contexts.map((c) => c + '生日快乐，天气晴朗');
    const other = contexts.slice(0, 6).map((c) => '生日' + c);
    const stats = {
      samples: 1000, starts: new Map(), ends: new Map(), namesByPair: new Map(), surnames: new Set(),
    };
    const build = (lines) => buildDialogueProfile({
      chat: measureSentences(lines), travel: measureSentences(['周末好']),
    }, stats, new Set('生日'));
    expect(build(common).adjacent[0].chat).toBe(1);
    expect(build([...common, ...other]).adjacent[0].chat).toBeGreaterThan(1);
  });
});

/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CharacterPronunciation, ClassicWork, NamingCharacter } from '../../types';
import { createClassicPhraseIndex, createClassicPhraseLookup } from '../classics/classicRepository';
import { recommendNames } from './index';
import { createRecommendationMemo } from './pairPool';
import { initialNameFilters, prepareRecommendation } from './presentation';

const characters = (
  JSON.parse(
    readFileSync(new URL('../../../public/runtime/recommended-characters.json', import.meta.url), 'utf8'),
  ) as Omit<NamingCharacter, 'negative'>[]
).map((entry) => ({ ...entry, negative: false }));

const pronunciations = JSON.parse(
  readFileSync(new URL('../../../public/data/characters/pronunciations.json', import.meta.url), 'utf8'),
) as CharacterPronunciation[];

const sampleClassicWorks: ClassicWork[] = [
  {
    id: 'shijing-test-1',
    source: 'shijing',
    book: '诗经',
    title: '野有蔓草',
    author: '佚名',
    chapter: '国风·郑风',
    lines: ['有美一人，清扬婉兮。邂逅相遇，适我愿兮。', '零露瀼瀼，有美一人，婉如清扬。'],
    display: '《诗经·国风·郑风·野有蔓草》',
    imageryNames: [{ givenName: '澄和', explanation: '取全篇清雅和悦的整体意象。' }],
  },
  {
    id: 'chuci-test-2',
    source: 'chuci',
    book: '楚辞',
    title: '九歌',
    author: '屈原',
    lines: ['吉日兮辰良，穆将愉兮上皇。', '载云旗之委蛇，思扬清风。', '含𠀀扩展字与〇符号测试清宁。'],
    display: '《楚辞·九歌》',
    imageryNames: [{ givenName: '清扬', explanation: '不应覆盖先前的 A 级出处。' }],
  },
];

describe('P0 性能优化等价性验证', () => {
  it('createClassicPhraseLookup 与 createClassicPhraseIndex 的键顺序、命中与引用完全一致', () => {
    const fullIndex = createClassicPhraseIndex(sampleClassicWorks);
    const lookup = createClassicPhraseLookup(sampleClassicWorks);

    expect(createClassicPhraseLookup(sampleClassicWorks)).toBe(lookup);
    expect([...lookup.keys()]).toEqual([...fullIndex.keys()]);
    for (const [givenName, expected] of fullIndex.entries()) {
      expect(lookup.has(givenName)).toBe(true);
      expect(lookup.get(givenName)).toEqual(expected);
    }
    expect(lookup.has('扬清')).toBe(true);
    expect(lookup.has('宁清')).toBe(false);
    expect(lookup.get('宁清')).toBeUndefined();
    expect(lookup.get('清宁')?.level).toBe('A');
  });

  it('Pass 1 -> Pass 2 增量 Memo 复用与无缓存全量重算输出完全一致', () => {
    const libCore = { characters, pronunciations, classicWorks: [] as ClassicWork[] };
    const libFull = { characters, pronunciations, classicWorks: sampleClassicWorks };
    const filters = { ...initialNameFilters, gender: 'male' as const };

    const unmemo = recommendNames(prepareRecommendation(libFull, '陈', undefined, filters), 'everyday');

    const memo = createRecommendationMemo('everyday');
    recommendNames({ ...prepareRecommendation(libCore, '陈', undefined, filters), memo }, 'everyday');
    const memoized = recommendNames({ ...prepareRecommendation(libFull, '陈', undefined, filters), memo }, 'everyday');

    expect(memoized).toEqual(unmemo);
  }, 20_000);
});

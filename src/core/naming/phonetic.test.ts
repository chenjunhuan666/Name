import { describe, expect, it } from 'vitest';
import type { CharacterPronunciation } from '../../types';
import { resolveSurnamePronunciations } from '../../data/surnamePronunciations';
import { assessPhonetics, splitPinyin } from './phonetic';

describe('splitPinyin', () => {
  it('拆分带声调拼音的声母和韵母', () => {
    expect(splitPinyin('chén')).toEqual({
      plain: 'chen',
      initial: 'ch',
      final: 'en',
    });
  });
});

describe('assessPhonetics', () => {
  it('声调有变化且声韵不重复时得分更高', () => {
    const varied = assessPhonetics([
      { pinyin: 'chén', tone: 2 },
      { pinyin: 'jǐng', tone: 3 },
      { pinyin: 'hé', tone: 2 },
    ]);
    const repeated = assessPhonetics([
      { pinyin: 'lín', tone: 2 },
      { pinyin: 'líng', tone: 2 },
      { pinyin: 'líng', tone: 2 },
    ]);

    expect(varied.score).toBeGreaterThan(repeated.score);
    expect(repeated.notes.join('')).toContain('同声调');
  });

  it('三声连读开启变调选项时按上声变调口径减轻扣分，默认保持 V2 基线', () => {
    const allThird = assessPhonetics(
      [
        { pinyin: 'lǐ', tone: 3 },
        { pinyin: 'yǔ', tone: 3 },
        { pinyin: 'hǎi', tone: 3 },
      ],
      { toneSandhi: true },
    );
    const allThirdV2 = assessPhonetics([
      { pinyin: 'lǐ', tone: 3 },
      { pinyin: 'yǔ', tone: 3 },
      { pinyin: 'hǎi', tone: 3 },
    ]);
    const allSecond = assessPhonetics(
      [
        { pinyin: 'chén', tone: 2 },
        { pinyin: 'míng', tone: 2 },
        { pinyin: 'hé', tone: 2 },
      ],
      { toneSandhi: true },
    );
    const pairThird = assessPhonetics(
      [
        { pinyin: 'lǐ', tone: 3 },
        { pinyin: 'yǔ', tone: 3 },
        { pinyin: 'hé', tone: 2 },
      ],
      { toneSandhi: true },
    );
    const pairSecond = assessPhonetics(
      [
        { pinyin: 'chén', tone: 2 },
        { pinyin: 'míng', tone: 2 },
        { pinyin: 'ān', tone: 1 },
      ],
      { toneSandhi: true },
    );

    expect(allThird.score).toBeGreaterThan(allSecond.score);
    expect(allThirdV2.score).toBe(allSecond.score);
    expect(allThird.notes.join('')).toContain('上声变调');
    expect(pairThird.score).toBeGreaterThan(pairSecond.score);
    expect(pairThird.notes.join('')).toContain('相邻上声');
  });
});

describe('resolveSurnamePronunciations', () => {
  it('优先使用单姓与复姓专用读音，同时保留笔画字段与调用方显式自定义读音', () => {
    const base: CharacterPronunciation[] = [
      { char: '单', pinyin: 'dān', tone: 1, strokes: 8 },
      { char: '解', pinyin: 'jiě', tone: 3, strokes: 13 },
      { char: '尉', pinyin: 'wèi', tone: 4, strokes: 11 },
      { char: '迟', pinyin: 'chí', tone: 2, strokes: 7 },
    ];
    expect(resolveSurnamePronunciations('单', base)).toEqual([
      { char: '单', pinyin: 'shàn', tone: 4, strokes: 8 },
    ]);
    expect(resolveSurnamePronunciations('单', [{ char: '单', pinyin: 'chán', tone: 2, strokes: 8 }])).toEqual([
      { char: '单', pinyin: 'chán', tone: 2, strokes: 8 },
    ]);
    expect(resolveSurnamePronunciations('解', base)).toEqual([
      { char: '解', pinyin: 'xiè', tone: 4, strokes: 13 },
    ]);
    expect(resolveSurnamePronunciations('尉迟', base)).toEqual([
      { char: '尉', pinyin: 'yù', tone: 4, strokes: 11 },
      { char: '迟', pinyin: 'chí', tone: 2, strokes: 7 },
    ]);
  });
});

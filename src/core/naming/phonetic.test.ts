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

  it('复姓全名同声调时按实际音节数说明节奏', () => {
    const sameTone = assessPhonetics([
      { pinyin: 'huáng', tone: 2 },
      { pinyin: 'fú', tone: 2 },
      { pinyin: 'míng', tone: 2 },
      { pinyin: 'hé', tone: 2 },
    ], { toneSandhi: true });
    expect(sameTone.notes.join('')).toContain('连续 4 个音节为同声调');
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
    expect(allThird.notes.join('')).toContain('连续 3 个音节均为上声');
    expect(allSecond.notes.join('')).toContain('连续 3 个音节为同声调');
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

  it('炔姓读 guì，保留原笔画，通用读音或缺失读音时也使用第四声', () => {
    const surname = { char: '炔', pinyin: 'guì', tone: 4, strokes: 8 } as const;
    expect(resolveSurnamePronunciations('炔', [surname])).toEqual([surname]);
    expect(resolveSurnamePronunciations('炔', [{ ...surname, pinyin: 'quē', tone: 1 }])).toEqual([surname]);
    expect(resolveSurnamePronunciations('炔', [])).toEqual([{ char: '炔', pinyin: 'guì', tone: 4 }]);
  });

  it('在读音表缺失字头或为空时仍回退到专用姓氏读音，并覆盖翟、薄、阚、乜、诸葛、子车等多音姓', () => {
    expect(resolveSurnamePronunciations('单', [])).toEqual([
      { char: '单', pinyin: 'shàn', tone: 4 },
    ]);
    expect(
      resolveSurnamePronunciations('子车', [
        { char: '车', pinyin: 'chē', tone: 1, strokes: 4 },
      ]),
    ).toEqual([
      { char: '子', pinyin: 'zǐ', tone: 3 },
      { char: '车', pinyin: 'jū', tone: 1, strokes: 4 },
    ]);
    const dictReadings: CharacterPronunciation[] = [
      { char: '翟', pinyin: 'dí', tone: 2, strokes: 14 },
      { char: '薄', pinyin: 'báo', tone: 2, strokes: 16 },
      { char: '阚', pinyin: 'hǎn', tone: 3, strokes: 14 },
      { char: '乜', pinyin: 'miē', tone: 1, strokes: 2 },
      { char: '诸', pinyin: 'zhū', tone: 1, strokes: 10 },
      { char: '葛', pinyin: 'gé', tone: 2, strokes: 12 },
      { char: '宰', pinyin: 'zǎi', tone: 3, strokes: 10 },
      { char: '父', pinyin: 'fù', tone: 4, strokes: 4 },
      { char: '段', pinyin: 'duàn', tone: 4, strokes: 9 },
      { char: '干', pinyin: 'gàn', tone: 4, strokes: 3 },
    ];
    expect(resolveSurnamePronunciations('翟', dictReadings)[0]?.pinyin).toBe('zhái');
    expect(resolveSurnamePronunciations('薄', dictReadings)[0]?.pinyin).toBe('bó');
    expect(resolveSurnamePronunciations('阚', dictReadings)[0]).toMatchObject({ pinyin: 'kàn', tone: 4 });
    expect(resolveSurnamePronunciations('乜', dictReadings)[0]).toMatchObject({ pinyin: 'niè', tone: 4 });
    expect(resolveSurnamePronunciations('诸葛', dictReadings).map((r) => r.pinyin)).toEqual(['zhū', 'gě']);
    expect(resolveSurnamePronunciations('宰父', dictReadings).map((r) => r.pinyin)).toEqual(['zǎi', 'fǔ']);
    expect(resolveSurnamePronunciations('段干', dictReadings).map((r) => r.pinyin)).toEqual(['duàn', 'gān']);
  });
});

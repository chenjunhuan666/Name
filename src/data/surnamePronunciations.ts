import type { CharacterPronunciation } from '../types';

interface SurnameSyllableOverride {
  pinyin: string;
  tone: CharacterPronunciation['tone'];
  dictionaryPinyin?: string;
}

/**
 * 常见多音姓氏专用读音映射表（普通话姓氏规范读音）。
 * 当传入的通用单字读音表为字典常规非姓氏读音（或缺失）时，切换为姓氏读音；
 * 若调用方显式传入了其他自定义读音，则保留调用方指定值。
 */
export const SINGLE_SURNAME_PRONUNCIATIONS: Readonly<
  Record<string, SurnameSyllableOverride>
> = {
  单: { pinyin: 'shàn', tone: 4, dictionaryPinyin: 'dān' },
  解: { pinyin: 'xiè', tone: 4, dictionaryPinyin: 'jiě' },
  仇: { pinyin: 'qiú', tone: 2, dictionaryPinyin: 'chóu' },
  区: { pinyin: 'ōu', tone: 1, dictionaryPinyin: 'qū' },
  查: { pinyin: 'zhā', tone: 1, dictionaryPinyin: 'chá' },
  朴: { pinyin: 'piáo', tone: 2, dictionaryPinyin: 'pǔ' },
  盖: { pinyin: 'gě', tone: 3, dictionaryPinyin: 'gài' },
  繁: { pinyin: 'pó', tone: 2, dictionaryPinyin: 'fán' },
  任: { pinyin: 'rén', tone: 2, dictionaryPinyin: 'rèn' },
  华: { pinyin: 'huà', tone: 4, dictionaryPinyin: 'huá' },
  纪: { pinyin: 'jǐ', tone: 3, dictionaryPinyin: 'jì' },
  燕: { pinyin: 'yān', tone: 1, dictionaryPinyin: 'yàn' },
  曾: { pinyin: 'zēng', tone: 1, dictionaryPinyin: 'céng' },
  缪: { pinyin: 'miào', tone: 4, dictionaryPinyin: 'móu' },
  员: { pinyin: 'yùn', tone: 4, dictionaryPinyin: 'yuán' },
  秘: { pinyin: 'bì', tone: 4, dictionaryPinyin: 'mì' },
  冼: { pinyin: 'xiǎn', tone: 3, dictionaryPinyin: 'xǐ' },
  折: { pinyin: 'shé', tone: 2, dictionaryPinyin: 'zhé' },
  乐: { pinyin: 'yuè', tone: 4, dictionaryPinyin: 'lè' },
  覃: { pinyin: 'qín', tone: 2, dictionaryPinyin: 'tán' },
  柏: { pinyin: 'bǎi', tone: 3, dictionaryPinyin: 'bó' },
  宁: { pinyin: 'nìng', tone: 4, dictionaryPinyin: 'níng' },
  盛: { pinyin: 'shèng', tone: 4, dictionaryPinyin: 'chéng' },
  都: { pinyin: 'dū', tone: 1, dictionaryPinyin: 'dōu' },
  种: { pinyin: 'chóng', tone: 2, dictionaryPinyin: 'zhǒng' },
  祭: { pinyin: 'zhài', tone: 4, dictionaryPinyin: 'jì' },
  召: { pinyin: 'shào', tone: 4, dictionaryPinyin: 'zhào' },
  臧: { pinyin: 'zāng', tone: 1, dictionaryPinyin: 'cáng' },
  隗: { pinyin: 'kuí', tone: 2, dictionaryPinyin: 'wěi' },
  句: { pinyin: 'gōu', tone: 1, dictionaryPinyin: 'jù' },
  黑: { pinyin: 'hè', tone: 4, dictionaryPinyin: 'hēi' },
};

export const COMPOUND_SURNAME_PRONUNCIATIONS: Readonly<
  Record<string, readonly SurnameSyllableOverride[]>
> = {
  尉迟: [
    { pinyin: 'yù', tone: 4, dictionaryPinyin: 'wèi' },
    { pinyin: 'chí', tone: 2, dictionaryPinyin: 'chí' },
  ],
  长孙: [
    { pinyin: 'zhǎng', tone: 3, dictionaryPinyin: 'cháng' },
    { pinyin: 'sūn', tone: 1, dictionaryPinyin: 'sūn' },
  ],
  万俟: [
    { pinyin: 'mò', tone: 4, dictionaryPinyin: 'wàn' },
    { pinyin: 'qí', tone: 2, dictionaryPinyin: 'sì' },
  ],
  单于: [
    { pinyin: 'chán', tone: 2, dictionaryPinyin: 'dān' },
    { pinyin: 'yú', tone: 2, dictionaryPinyin: 'yú' },
  ],
  澹台: [
    { pinyin: 'tán', tone: 2, dictionaryPinyin: 'dàn' },
    { pinyin: 'tái', tone: 2, dictionaryPinyin: 'tái' },
  ],
  令狐: [
    { pinyin: 'líng', tone: 2, dictionaryPinyin: 'lìng' },
    { pinyin: 'hú', tone: 2, dictionaryPinyin: 'hú' },
  ],
  乐正: [
    { pinyin: 'yuè', tone: 4, dictionaryPinyin: 'lè' },
    { pinyin: 'zhèng', tone: 4, dictionaryPinyin: 'zhèng' },
  ],
};

function applyOverride(
  char: string,
  base: CharacterPronunciation | undefined,
  override: SurnameSyllableOverride,
): CharacterPronunciation {
  if (
    base &&
    base.pinyin !== override.pinyin &&
    override.dictionaryPinyin &&
    base.pinyin !== override.dictionaryPinyin
  ) {
    return base;
  }
  return {
    char,
    pinyin: override.pinyin,
    tone: override.tone,
    ...(base?.strokes !== undefined ? { strokes: base.strokes } : {}),
  };
}

/**
 * 解析姓氏逐字读音：优先匹配复姓/单姓专用读音表，同时保留原读音表中的笔画字段及显式自定义读音。
 */
export function resolveSurnamePronunciations(
  surname: string,
  pronunciations: readonly CharacterPronunciation[] = [],
): CharacterPronunciation[] {
  const trimmed = surname.trim();
  if (!trimmed) {
    return [];
  }
  const byChar = new Map(pronunciations.map((item) => [item.char, item]));
  const chars = [...trimmed];
  const compound = COMPOUND_SURNAME_PRONUNCIATIONS[trimmed];
  if (compound && compound.length === chars.length) {
    return chars
      .map((char, index) => {
        const base = byChar.get(char);
        return base ? applyOverride(char, base, compound[index]) : undefined;
      })
      .filter((item): item is CharacterPronunciation => Boolean(item));
  }

  const resolved: CharacterPronunciation[] = [];
  for (const char of chars) {
    const base = byChar.get(char);
    const single =
      chars.length === 1 && pronunciations.length > 0
        ? SINGLE_SURNAME_PRONUNCIATIONS[char]
        : undefined;
    if (single && base) {
      resolved.push(applyOverride(char, base, single));
    } else if (base) {
      resolved.push(base);
    }
  }
  return resolved;
}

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
  翟: { pinyin: 'zhái', tone: 2, dictionaryPinyin: 'dí' },
  薄: { pinyin: 'bó', tone: 2, dictionaryPinyin: 'báo' },
  阚: { pinyin: 'kàn', tone: 4, dictionaryPinyin: 'hǎn' },
  乜: { pinyin: 'niè', tone: 4, dictionaryPinyin: 'miē' },
  炔: { pinyin: 'guì', tone: 4, dictionaryPinyin: 'quē' },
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
  诸葛: [
    { pinyin: 'zhū', tone: 1, dictionaryPinyin: 'zhū' },
    { pinyin: 'gě', tone: 3, dictionaryPinyin: 'gé' },
  ],
  子车: [
    { pinyin: 'zǐ', tone: 3, dictionaryPinyin: 'zǐ' },
    { pinyin: 'jū', tone: 1, dictionaryPinyin: 'chē' },
  ],
  宰父: [
    { pinyin: 'zǎi', tone: 3, dictionaryPinyin: 'zǎi' },
    { pinyin: 'fǔ', tone: 3, dictionaryPinyin: 'fù' },
  ],
  段干: [
    { pinyin: 'duàn', tone: 4, dictionaryPinyin: 'duàn' },
    { pinyin: 'gān', tone: 1, dictionaryPinyin: 'gàn' },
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

/** 保留姓氏中的缺音位置，只有从末字起连续已知的音节才与名字连读。 */
export function surnameReadingContext(
  surname: string,
  pronunciations: readonly CharacterPronunciation[] = [],
  useOverrides = true,
) {
  const trimmed = surname.trim();
  const byChar = new Map(pronunciations.map((item) => [item.char, item]));
  const chars = [...trimmed];
  const compound = useOverrides ? COMPOUND_SURNAME_PRONUNCIATIONS[trimmed] : undefined;
  const single = useOverrides && chars.length === 1 ? SINGLE_SURNAME_PRONUNCIATIONS[trimmed] : undefined;
  const positions = chars.map((char, index) => {
    const base = byChar.get(char);
    const override = compound?.[index] ?? single;
    return override ? applyOverride(char, base, override) : base;
  });
  const lastGap = positions.lastIndexOf(undefined);
  const known = positions.filter((item) => item !== undefined);
  const connected = lastGap < 0 ? known : positions.slice(lastGap + 1).filter((item) => item !== undefined);
  return { known, connected, ending: positions.at(-1), complete: lastGap < 0 };
}

export function resolveSurnamePronunciations(
  surname: string,
  pronunciations: readonly CharacterPronunciation[] = [],
): CharacterPronunciation[] {
  return surnameReadingContext(surname, pronunciations).known;
}

import { RARITY_LIMITS } from '../../config/namingScore';
import type { ClassicReference, NamingCharacter, NamingPreference, NamingStyle } from '../../types';
import type { StyleSource } from './gentleStyle';

export type WholeStyle = '中性' | '简约' | '古典' | '大气' | '书卷';
export const CLASSICAL_MINIMUM = 84;

export const wholeStyleNotes: Record<WholeStyle, string> = {
  中性: '选用有实际搭配记录、未标为偏男或偏女的双字名。语料中有性别未知的记录，不能据此推断男女使用人数相当。',
  简约: '选用常用字，每字不超过 9 画，名字两字合计不超过 15 画。',
  古典: '优先参考典籍关联，也保留带古典意象的用字。标有出处的名字可以核对原文。',
  大气: '至少一个字带有大气风格，优先考虑开阔、明朗的意象。',
  书卷: '优先选择两字都带书卷风格的名字，也参考实际女名中与清雅、儒雅或温润用字的搭配。',
};

export function isWholeStyle(style: NamingStyle, gender: NamingPreference['genderExpression']): style is WholeStyle {
  return style === '中性' || style === '简约' || style === '古典' ||
    (style === '大气' && gender !== 'masculine') || (style === '书卷' && gender === 'feminine');
}

export function wholeStyleSource(source?: StyleSource, preference?: NamingPreference) {
  if (!source || !preference || !isWholeStyle(source.style, preference.genderExpression) ||
      preference.styles.length !== 1 || preference.styles[0] !== source.style ||
      preference.excludeStyles?.includes(source.style) || (preference.includeCharacters?.length ?? 0) >= 2) return;
  return { style: source.style, eligible: source.eligible };
}

// The character importer's catch-all 古典 + 中性 carries no evidence of
// classical imagery. A verified reference can still qualify such a pair.
function classicalImage(c: NamingCharacter) {
  return c.styleTags.includes('古典') && !c.styleTags.includes('中性');
}

// Only called for recorded, ordered pairs. Undefined means ineligible.
// The adjustment affects retrieval, never the eight public scores.
export function wholeStyleFit(
  style: WholeStyle, a: NamingCharacter, b: NamingCharacter,
  expression: string | undefined, reference?: ClassicReference,
) {
  switch (style) {
    case '中性':
      return expression === 'neutral' ? 0 : undefined;
    case '简约':
      if (!a.strokes || !b.strokes || Math.max(a.strokes, b.strokes) > 9 ||
          a.strokes + b.strokes > 15 || Math.max(a.rarity, b.rarity) > RARITY_LIMITS.common) return;
      return 0;
    case '古典': {
      const image = classicalImage(a) || classicalImage(b);
      // A long prose passage or a lament is weak evidence even when the
      // characters are adjacent. Keep the actual source on the detail page.
      const readable = reference && reference.text.length <= 96 &&
        !/死|亡|病|哀|悲|恨|怨|孤|苦|凶|杀|殺|鬼|愁|伤|傷|断魂|斷魂|谗|讒/u.test(reference.text);
      if (!image && !readable) return;
      return (image ? 1 : 0) + (readable ? reference.level === 'B' ? 2 : 4 : 0);
    }
    case '大气':
      if (!a.styleTags.includes('大气') && !b.styleTags.includes('大气')) return;
      return /开阔|广|远|浩|辽|高|天|海|云|光|明|辉|盛|卓|博/u.test(a.meaning + b.meaning) ? 2 : 0;
    case '书卷': {
      const left = a.styleTags.includes('书卷'), right = b.styleTags.includes('书卷');
      if (left && right) return 0;
      if ((!left && !right) || expression !== 'feminine') return;
      const partner = left ? b : a;
      if (partner.rarity > RARITY_LIMITS.common ||
          !partner.styleTags.some((tag) => ['清雅', '儒雅', '温润'].includes(tag))) return;
      // Favour double matches by more than a repeated tone, but let a
      // substantially stronger recorded reading compete in the same pool.
      return -6;
    }
  }
}

import { SHAPE_SCORE } from '../../config/namingScore';
import { HIGH_FREQUENCY_NAMING_CHARACTERS } from '../../data/namingConstraints';
import type { NamingCharacter, NamingPreference } from '../../types';
import { partnerSpread } from './pairCatalog';

export function usesContemporaryStyle(preference?: NamingPreference) {
  return !preference?.styles.includes('古典')
    && (!preference?.classicPreference || preference.classicPreference === 'none');
}

export function strokePenalty(left: number | undefined, right: number | undefined): number {
  if (!left || !right) return 0;
  return Math.max(0, Math.abs(left - right) - SHAPE_SCORE.freeStrokeDifference) / 10;
}

export function everydayStyle(item: NamingCharacter) {
  const simple = item.styleTags.some((tag) => ['简约', '清雅', '温润', '书卷'].includes(tag));
  const familiar = item.recommendationTier === 'core' ? 2 : 0;
  const popular = HIGH_FREQUENCY_NAMING_CHARACTERS.has(item.char) ? 2 : 0;
  // Unusual partners alone are not a reason to prefer a character.
  const routine = partnerSpread(item.char);
  return familiar + Number(simple) - item.rarity / 2 - popular - routine * 0.5;
}

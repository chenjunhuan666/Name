import { SHAPE_SCORE } from '../../config/namingScore';
import { HIGH_FREQUENCY_NAMING_CHARACTERS } from '../../data/namingConstraints';
import type { NamingCharacter, NamingPreference } from '../../types';
import { contemporarySupport } from './eraContext';
import { pairContext, partnerSpread } from './pairCatalog';

export function usesContemporaryStyle(preference?: NamingPreference) {
  return !preference?.styles.includes('古典')
    && (!preference?.classicPreference || preference.classicPreference === 'none');
}

export function prefersBalancedEndings(preference?: NamingPreference) {
  return preference?.genderExpression === 'masculine' && !preference.styles.length &&
    !preference.includeCharacters?.length && usesContemporaryStyle(preference);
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

// For an automatic masculine request, one strongly marked slot usually
// suffices. Check the other names at each position, excluding this pair.
// Positive evidence for the particular order softens the entire adjustment.
export function masculineBalance(first: NamingCharacter, last: NamingCharacter, affinity: number) {
  const left = pairContext.tendency(first.char, 'first', 'masculine', last.char);
  const right = pairContext.tendency(last.char, 'last', 'masculine', first.char);
  // Do not trade a forced ending for one predominantly used the other way.
  // With no observations the tendency is neutral and neither branch charges.
  if (right <= 0) return Math.max(0, -4 * right);
  const marked = Math.min(1, 2 * right);
  const doubled = first.styleTags.includes('大气') ? Math.max(0, Math.min(1, 2 * left)) : 0;
  const recent = contemporarySupport(first.char, last.char);
  const strongEnding = last.styleTags.includes('大气') ? Math.max(doubled, 1 - recent.ending) : 0;
  const pressure = Math.max(4 * strongEnding, 2.5 * (1 - recent.ending)) + 1.5 * (1 - recent.either);
  return marked * (1 - Math.max(0, affinity)) * pressure;
}

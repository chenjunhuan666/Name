import type { NamingCharacter } from '../../types';
import { soundKey } from './pairCatalog';
import { collectStyleInput, type FavoritePreference } from './preferenceInput';

export { collectFavoritePreference, parseStyleExamples, type FavoritePreference } from './preferenceInput';

export function collectStyleExamples(
  surname: string, names: readonly string[], library: readonly NamingCharacter[],
) {
  const preference = collectStyleInput(surname, names, library);
  return preference && { ...preference, sounds: new Set([...preference.names].map(soundKey)) };
}

export type StyleExamples = NonNullable<ReturnType<typeof collectStyleExamples>>;

function matches(preference: FavoritePreference, position: 'first' | 'last', item: NamingCharacter) {
  const { characters, tones, styles } = preference[position];
  const shared = item.styleTags.reduce((sum, tag) => sum + (styles.get(tag) ?? 0), 0);
  return { style: shared / Math.max(1, item.styleTags.length),
    tone: tones.get(item.tone) ?? 0, reuse: characters.get(item.char) ?? 0 };
}

// Up to two points per slot, independent of how many names were saved.
export function favoriteAffinity(preference: FavoritePreference, position: 'first' | 'last', item: NamingCharacter) {
  const { style, tone, reuse } = matches(preference, position, item);
  return (reuse + 0.6 * tone + 0.4 * style) / preference.names.size;
}

export function alternativeAffinity(
  examples: StyleExamples, position: 'first' | 'last', item: NamingCharacter, allowRare = false,
) {
  const { style, tone, reuse } = matches(examples, position, item);
  // Prefer similar cadence without copying the example or rewarding a
  // switch to less familiar characters than the user actually supplied.
  const match = (1.6 * style + 0.4 * tone - 2 * reuse) / examples.names.size;
  return match > 0 && !allowRare && item.rarity > examples.rarity ? match * examples.rarity / item.rarity : match;
}

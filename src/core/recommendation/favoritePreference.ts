import type { FavoriteNameRecord, NamingCharacter } from '../../types';

interface Preferences {
  characters: Map<string, number>;
  tones: Map<number, number>;
  styles: Map<string, number>;
}

// A snapshot contains only the given names and counts needed for ranking.
// It is never attached to a generated name or written to the record store.
export interface FavoritePreference {
  surname: string;
  names: Set<string>;
  first: Preferences;
  last: Preferences;
}

function emptyPreferences(): Preferences {
  return { characters: new Map(), tones: new Map(), styles: new Map() };
}

function increment<T>(counts: Map<T, number>, value: T) {
  counts.set(value, (counts.get(value) ?? 0) + 1);
}

function observe(counts: Preferences, item: NamingCharacter) {
  increment(counts.characters, item.char);
  increment(counts.tones, item.tone);
  for (const tag of new Set(item.styleTags)) increment(counts.styles, tag);
}

export function collectFavoritePreference(
  surname: string,
  favorites: readonly FavoriteNameRecord[],
): FavoritePreference | undefined {
  const scope = surname.trim();
  if (!scope) return undefined;
  const names = new Set<string>();
  const first = emptyPreferences();
  const last = emptyPreferences();
  for (const { name } of favorites) {
    if (name.surname !== scope || names.has(name.givenName)) continue;
    names.add(name.givenName);
    observe(first, name.characters[0]);
    observe(last, name.characters[1]);
  }
  return names.size ? { surname: scope, names, first, last } : undefined;
}

// Up to two points per slot, independent of how many names were saved.
// Compare tones and styles in their original positions even for unseen text.
export function favoriteAffinity(
  preference: FavoritePreference,
  position: 'first' | 'last',
  item: NamingCharacter,
) {
  const { characters, tones, styles } = preference[position];
  const shared = item.styleTags.reduce((sum, tag) => sum + (styles.get(tag) ?? 0), 0);
  const style = shared / Math.max(1, item.styleTags.length);
  return ((characters.get(item.char) ?? 0) + 0.6 * (tones.get(item.tone) ?? 0) + 0.4 * style)
    / preference.names.size;
}

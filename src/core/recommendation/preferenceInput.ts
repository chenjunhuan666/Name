import { RARITY_LIMITS } from '../../config/namingScore';
import type { FavoriteNameRecord, GeneratedName, NamingCharacter } from '../../types';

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

function observe(counts: Preferences, item: NamingCharacter, styles = item.styleTags) {
  increment(counts.characters, item.char);
  increment(counts.tones, item.tone);
  for (const tag of new Set(styles)) increment(counts.styles, tag);
}

export function collectFavoritePreference(
  surname: string,
  favorites: readonly FavoriteNameRecord[],
  library?: readonly NamingCharacter[],
): FavoritePreference | undefined {
  if (!favorites.length) return undefined;
  // Older snapshots may use retired tags. Only refresh styles for ranking,
  // keeping saved pronunciations and characters missing from the new library.
  const styles = library && new Map(library.map(({ char, styleTags }) => [char, styleTags]));
  return summarize(surname, favorites.map(({ name }) => name), styles);
}

function summarize(
  surname: string,
  examples: Pick<GeneratedName, 'surname' | 'givenName' | 'characters'>[],
  styles?: ReadonlyMap<string, NamingCharacter['styleTags']>,
) {
  const scope = surname.trim();
  if (!scope) return undefined;
  const names = new Set<string>();
  const first = emptyPreferences();
  const last = emptyPreferences();
  for (const name of examples) {
    if (name.surname !== scope || names.has(name.givenName)) continue;
    names.add(name.givenName);
    const [a, b] = name.characters;
    observe(first, a, styles?.get(a.char));
    observe(last, b, styles?.get(b.char));
  }
  return names.size ? { surname: scope, names, first, last } : undefined;
}

export function parseStyleExamples(text: string, surname: string) {
  const scope = surname.trim();
  const names = new Set<string>();
  for (const token of text.split(/[\s,，、;；]+/).filter(Boolean)) {
    const given = [...token].length === 2 ? token : token.startsWith(scope) ? token.slice(scope.length) : '';
    if (!/^\p{Script=Han}{2}$/u.test(given)) return undefined;
    names.add(given);
  }
  return [...names];
}

export function collectStyleInput(
  surname: string, names: readonly string[], library: readonly NamingCharacter[],
) {
  if (!names.length) return undefined;
  // Resolve examples before filtering by gender, element, rarity or excluded
  // characters. The examples need not be eligible for recommendation.
  const byChar = new Map(library.map((item) => [item.char, item]));
  const examples: Pick<GeneratedName, 'surname' | 'givenName' | 'characters'>[] = [];
  for (const givenName of names) {
    const [a, b] = [...givenName].map((char) => byChar.get(char));
    if (!a || !b || [...givenName].length !== 2) return undefined;
    examples.push({ surname: surname.trim(), givenName, characters: [a, b] });
  }
  const preference = summarize(surname, examples);
  const rarity = examples.reduce<number>((limit, { characters: [a, b] }) =>
    Math.max(limit, a.rarity, b.rarity), RARITY_LIMITS.common);
  return preference && { ...preference, rarity };
}

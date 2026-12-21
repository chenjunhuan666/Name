import { RARITY_LIMITS } from '../../config/namingScore';
import type { FavoriteNameRecord, GeneratedName, NamingCharacter } from '../../types';
import { soundKey } from './pairCatalog';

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
  return summarize(surname, favorites.map(({ name }) => name));
}

function summarize(surname: string, examples: Pick<GeneratedName, 'surname' | 'givenName' | 'characters'>[]) {
  const scope = surname.trim();
  if (!scope) return undefined;
  const names = new Set<string>();
  const first = emptyPreferences();
  const last = emptyPreferences();
  for (const name of examples) {
    if (name.surname !== scope || names.has(name.givenName)) continue;
    names.add(name.givenName);
    observe(first, name.characters[0]);
    observe(last, name.characters[1]);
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

export function collectStyleExamples(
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
  return preference && { ...preference, rarity, sounds: new Set([...preference.names].map(soundKey)) };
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

import type {
  CharacterGender,
  CharacterPronunciation,
  FiveElement,
  NamingCharacter,
  NamingCharacterV2,
} from '../../types';
import { NAMING_STYLE_OPTIONS, normalizeNamingStyles } from '../../config/namingStyles';

export interface CharacterFilters {
  elements?: FiveElement[];
  gender?: CharacterGender;
  styleTags?: string[];
  excludedStyleTags?: string[];
  maxRarity?: number;
  query?: string;
}

const searchTextCache = new WeakMap<NamingCharacter, string>();

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();
}

function searchableTextOf(character: NamingCharacter): string {
  let cached = searchTextCache.get(character);
  if (cached === undefined) {
    cached = normalizeSearchText(
      `${character.char} ${character.pinyin} ${character.meaning}`,
    );
    searchTextCache.set(character, cached);
  }
  return cached;
}

function matchesElement(
  character: NamingCharacter,
  elements: FiveElement[],
): boolean {
  const characterElements = Array.isArray(character.element)
    ? character.element
    : [character.element];

  return elements.some((element) => characterElements.includes(element));
}

export function filterCharacters(
  characters: NamingCharacter[],
  filters: CharacterFilters,
): NamingCharacter[] {
  const normalizedQuery = filters.query
    ? normalizeSearchText(filters.query)
    : '';

  return characters.filter((character) => {
    if (character.negative) {
      return false;
    }

    if (
      filters.elements?.length &&
      !matchesElement(character, filters.elements)
    ) {
      return false;
    }

    if (
      filters.gender &&
      character.gender !== 'neutral' &&
      character.gender !== filters.gender
    ) {
      return false;
    }

    if (
      filters.styleTags?.length &&
      !filters.styleTags.some((tag) => character.styleTags.includes(tag))
    ) {
      return false;
    }

    if (
      filters.excludedStyleTags?.length &&
      filters.excludedStyleTags.some((tag) => character.styleTags.includes(tag))
    ) {
      return false;
    }

    if (
      filters.maxRarity !== undefined &&
      character.rarity > filters.maxRarity
    ) {
      return false;
    }

    if (normalizedQuery) {
      if (!searchableTextOf(character).includes(normalizedQuery)) {
        return false;
      }
    }

    return true;
  });
}

const LIBRARY_FETCH_TIMEOUT_MS = 15_000;
const currentStyles = new Set<string>(NAMING_STYLE_OPTIONS);

class LibraryNotFoundError extends Error {}

async function fetchLibraryJson(path: string, label: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIBRARY_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}${path}`, {
      signal: controller.signal,
    });
    if (!response.ok) {
      const message = `${label}加载失败（HTTP ${response.status}）`;
      if (response.status === 404 || response.status === 410) {
        throw new LibraryNotFoundError(message);
      }
      throw new Error(message);
    }
    return await response.json();
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`${label}加载超时`, { cause: error });
    }
    if (error instanceof SyntaxError) {
      throw new Error(`${label}格式错误`, { cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function isCompactRuntimeCharacter(
  entry: unknown,
): entry is Omit<NamingCharacter, 'negative'> {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    'meaning' in entry &&
    !('naming' in entry)
  );
}

function hasOutdatedStyles(characters: unknown) {
  if (!Array.isArray(characters) || !isCompactRuntimeCharacter(characters[0])) return false;
  return characters.some((item) =>
    !isCompactRuntimeCharacter(item) ||
    !Array.isArray(item.styleTags) ||
    item.styleTags.some((tag) => !currentStyles.has(tag)),
  );
}

export async function loadCharacterLibrary(): Promise<NamingCharacter[]> {
  let characters: unknown;
  const version = import.meta.env.RUNTIME_CHARACTER_VERSION;
  try {
    characters = await fetchLibraryJson(
      `runtime/recommended-characters.json?v=${version}`,
      '汉字库',
    );
  } catch (error) {
    if (!(error instanceof LibraryNotFoundError)) {
      throw error;
    }
  }

  // A stale compact file may arrive even on a versioned URL. Only the
  // original V2 records have enough information to recover missing tags.
  if (characters === undefined || hasOutdatedStyles(characters)) {
    characters = await fetchLibraryJson(
      `data/characters/recommended-v2.json?v=${version}`,
      '汉字库',
    );
  }

  if (!Array.isArray(characters)) {
    throw new Error('汉字库格式错误：根节点必须是数组');
  }

  if (characters.length > 0 && isCompactRuntimeCharacter(characters[0])) {
    return (characters as Omit<NamingCharacter, 'negative'>[]).map(
      (character) => ({
        ...character,
        negative: false,
      }),
    );
  }

  return (characters as NamingCharacterV2[])
    .filter((character) => character.naming.suitable)
    .map((character) => ({
      char: character.char,
      pinyin: character.pinyin,
      tone: character.tone,
      element: character.elements.alternatives?.length
        ? [character.elements.primary, ...character.elements.alternatives]
        : character.elements.primary,
      elementConfidence: character.elements.confidence,
      elementBasis: character.elements.basis,
      radical: character.radical,
      strokes: character.strokes,
      traditionalStrokes: character.traditionalStrokes,
      meaning:
        character.meanings.modern ?? character.meanings.classical ?? '释义待补充',
      gender: character.naming.gender,
      rarity: character.naming.rarity,
      recommendationTier: character.naming.tier,
      styleTags: normalizeNamingStyles(character.naming.styleTags),
      negative: false,
    }));
}

export async function loadPronunciationLibrary(): Promise<
  CharacterPronunciation[]
> {
  const pronunciations = await fetchLibraryJson(
    'data/characters/pronunciations.json',
    '读音索引',
  );

  if (!Array.isArray(pronunciations)) {
    throw new Error('读音索引格式错误：根节点必须是数组');
  }

  return pronunciations as CharacterPronunciation[];
}

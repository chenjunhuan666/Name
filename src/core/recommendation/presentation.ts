import { RARITY_LIMITS } from '../../config/namingScore';
import { filterCharacters } from '../characters/characterRepository';
import { collectStyleExamples } from './favoritePreference';
import { gentleStyles } from './gentleStyle';
import { isWholeStyle } from './wholeStyle';
import type { RecommendationRequest } from './index';
import { parseCharacterInput, type NameFilters } from './filters';
import type { CharacterPronunciation, ClassicWork, ElementTendency, Gender, GeneratedName, NamingCharacter } from '../../types';

export { defaultSort, initialNameFilters } from './filters';

export type RecommendationFilters = Omit<NameFilters, 'sortBy' | 'visibleLimit' | 'mode' | 'gender'> & {
  gender: Gender | 'all';
};

export interface RecommendationLibrary {
  characters: NamingCharacter[];
  pronunciations: CharacterPronunciation[];
  classicWorks: ClassicWork[];
}

// Production and offline runs must agree on who can enter the candidate pool.
// Keep the original library for the surname, even when a name filter excludes it.
export function prepareRecommendation(
  library: RecommendationLibrary, surname: string, tendencies: ElementTendency[] | undefined,
  filters: RecommendationFilters,
): RecommendationRequest {
  const { element, gender, style, excludedStyles, rarityPreference, query } = filters;
  const styles = style === '全部' ? [] : [style];
  const eligible = filterCharacters(library.characters, {
    elements: element === 'all' ? undefined : [element],
    gender: gender === 'all' ? undefined : gender,
    excludedStyleTags: excludedStyles,
    maxRarity: RARITY_LIMITS[rarityPreference],
    query,
  });
  const includeCharacters = parseCharacterInput(filters.includeCharacters);
  const genderExpression = gender === 'male' ? 'masculine' : gender === 'female' ? 'feminine' : 'neutral';
  const usePartners = style !== '全部' && (isWholeStyle(style, genderExpression)
    ? includeCharacters.length < 2
    : !includeCharacters.length && filters.classicPreference === 'none' &&
      ((gender === 'male' && gentleStyles.includes(style)) ||
        (gender === 'female' && (style === '儒雅' || style === '温润'))));
  return {
    ...library,
    surname,
    surnameChar: library.characters.find((entry) => entry.char === surname.trim()),
    tendencies,
    characters: style === '全部' ? eligible : eligible.filter((c) => c.styleTags.includes(style)),
    styleSource: usePartners ? { library: library.characters, eligible, style,
      preview: gender === 'male' && style === '温润' && filters.warmPreview } : undefined,
    favoritePreference: filters.favoritePreference,
    preferDistinct: filters.preferDistinct,
    styleExamples: filters.preferDistinct && filters.styleExamples?.length
      ? collectStyleExamples(surname, filters.styleExamples, library.characters) : undefined,
    scoreWeights: filters.scoreWeights,
    preference: {
      styles, excludeStyles: excludedStyles, rarityPreference,
      includeCharacters,
      excludeCharacters: parseCharacterInput(filters.excludeCharacters),
      genderExpression,
      classicPreference: filters.classicPreference,
    },
  };
}

export function sortNames(names: GeneratedName[], sortBy: NameFilters['sortBy']): GeneratedName[] {
  if (sortBy === 'recommended') return names;
  return [...names].sort((left, right) => {
    const scoreDifference =
      sortBy === 'score'
        ? right.score - left.score
        : (right.scoreBreakdown[sortBy] ?? 0) - (left.scoreBreakdown[sortBy] ?? 0);

    return (
      scoreDifference ||
      right.score - left.score ||
      left.givenName.localeCompare(right.givenName, 'zh-CN')
    );
  });
}

export function visibleRecommendations(names: GeneratedName[], { sortBy, visibleLimit }: Pick<NameFilters, 'sortBy' | 'visibleLimit'>) {
  return sortNames(names, sortBy).slice(0, visibleLimit);
}

import type { RecommendationMode } from './index';
import type { FavoritePreference } from './favoritePreference';
import type { ScoreWeights } from '../scoreWeights';
import type { FiveElement, Gender, NamingPreference, NamingStyle } from '../../types';

// Session only. An unset gender follows the input form, including restored history.
export interface NameFilters {
  mode: RecommendationMode;
  warmPreview?: boolean;
  scoreWeights?: ScoreWeights;
  preferDistinct: boolean;
  styleExamples?: string[];
  favoritePreference?: FavoritePreference;
  element: FiveElement | 'all';
  gender?: Gender | 'all';
  style: NamingStyle | '全部';
  excludedStyles: NamingStyle[];
  query: string;
  rarityPreference: NamingPreference['rarityPreference'];
  classicPreference: NonNullable<NamingPreference['classicPreference']>;
  includeCharacters: string;
  excludeCharacters: string;
  sortBy: 'recommended' | 'score' | 'modern' | 'element' | 'phonetic' | 'rarity';
  visibleLimit: 30 | 60;
}

export function parseCharacterInput(value: string) {
  return [...new Set(Array.from(value).filter((char) => /\p{Script=Han}/u.test(char)))];
}

export const EXCLUDE_INPUT_MAX_LENGTH = 16;

export function buildKeepFilters(excluded: string, keep: string, exclude: string) {
  const excludeCharacters = parseCharacterInput(excluded + exclude)
    .filter((char) => char !== keep).join('');
  // Match the input's maxLength, including characters outside the BMP.
  if (excludeCharacters.length > EXCLUDE_INPUT_MAX_LENGTH) return undefined;
  return { includeCharacters: keep, excludeCharacters };
}

export function canPreviewWarm(filters: Pick<NameFilters, 'mode' | 'style' | 'classicPreference' | 'scoreWeights' | 'includeCharacters'>,
  gender: Gender | 'all') {
  return filters.mode === 'everyday' && gender === 'male' && filters.style === '温润' &&
    filters.classicPreference === 'none' && !filters.scoreWeights && !filters.includeCharacters.trim();
}

export function defaultSort(mode: RecommendationMode, weights?: ScoreWeights): NameFilters['sortBy'] {
  return mode === 'everyday' && !weights ? 'recommended' : 'score';
}

export const initialNameFilters: NameFilters = {
  mode: 'everyday',
  preferDistinct: false,
  element: 'all',
  style: '全部',
  excludedStyles: [],
  query: '',
  rarityPreference: 'balanced',
  classicPreference: 'none',
  includeCharacters: '',
  excludeCharacters: '',
  sortBy: 'recommended',
  visibleLimit: 30,
};

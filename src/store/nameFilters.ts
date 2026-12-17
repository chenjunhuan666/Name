import type { RecommendationMode } from '../core/recommendation';
import type { FavoritePreference } from '../core/recommendation/favoritePreference';
import type { ScoreWeights } from '../core/scoreWeights';
import type { FiveElement, Gender, NamingPreference, NamingStyle } from '../types';

// Session only. An unset gender follows the input form, including restored history.
export interface NameFilters {
  mode: RecommendationMode;
  scoreWeights?: ScoreWeights;
  preferDistinct: boolean;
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
  sortBy: 'recommended' | 'score' | 'element' | 'phonetic' | 'rarity';
  visibleLimit: 30 | 60;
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

import { FEATURES } from '../../config/featureFlags';
import { GENERATOR_LIMITS } from '../../config/namingScore';
import { attachNameExplanations } from '../explanation';
import { isDefaultWeights, normalizeWeights } from '../scoreWeights';
import type { GenerateNamesOptions } from '../naming/nameGenerator';
import type { ClassicSource, ClassicWork, GeneratedName, NamingPreference } from '../../types';
import { combinedNames } from './combinedNames';
import { prepareEverydayPairs } from './everydayPairs';
import type { FavoritePreference } from './favoritePreference';
import type { PairRequest } from './pairPool';
import { selectNames } from './selectNames';

export type RecommendationMode = 'everyday' | 'combined';

export interface RecommendationResult {
  names: GeneratedName[];
  source: RecommendationMode;
}

type ClassicPreference = Exclude<NamingPreference['classicPreference'], 'none' | undefined>;
const classicGroups: Record<ClassicSource, ClassicPreference> = {
  shijing: 'shijing', chuci: 'chuci', tang: 'tang', songci: 'song',
  lunyu: 'confucian', mengzi: 'confucian', zhouyi: 'confucian', zhuangzi: 'taoist',
};

// The classic repository caches phrase indexes by array identity. Keep a
// single scoped array per source snapshot, never across library reloads.
const scopedWorks = new WeakMap<ClassicWork[], Map<ClassicPreference, ClassicWork[]>>();

function selectWorks({ classicWorks, preference }: GenerateNamesOptions) {
  const selected = preference?.classicPreference;
  if (!classicWorks || !selected || selected === 'none') return classicWorks;
  const groups = scopedWorks.get(classicWorks) ?? new Map<ClassicPreference, ClassicWork[]>();
  const cached = groups.get(selected);
  if (cached) return cached;
  const works = classicWorks.filter(({ source }) => classicGroups[source] === selected);
  groups.set(selected, works);
  scopedWorks.set(classicWorks, groups);
  return works;
}

export function recommendNames(
  { favoritePreference, ...options }: PairRequest & { favoritePreference?: FavoritePreference },
  mode: RecommendationMode = 'everyday',
): RecommendationResult {
  const surname = options.surname.trim();
  const limit = options.limit ?? GENERATOR_LIMITS.defaultResultLimit;
  if (!surname || options.characters.length < 2 || limit <= 0) {
    return { names: [], source: mode };
  }
  // Scope works before the phrase index keeps only the strongest reference.
  // Otherwise a match from another book can hide the requested source.
  const classicWorks = selectWorks(options);
  const pronunciations = options.pronunciations?.filter(({ char }) => surname.includes(char));
  const surnameChar = options.surnameChar ?? options.characters.find(({ char }) => char === surname);
  const weights = options.scoreWeights && normalizeWeights(options.scoreWeights);
  const scoreWeights = weights && !isDefaultWeights(weights) ? weights : undefined;
  const request = { ...options, surname, surnameChar, pronunciations, classicWorks, scoreWeights };
  if (mode === 'everyday') {
    const names = selectNames(prepareEverydayPairs(request, favoritePreference), request, limit);
    if (names.length) {
      return { names: attachNameExplanations(names, FEATURES.advancedExplanation), source: mode };
    }
  }

  // Do not silently label unobserved pairs as corpus-backed recommendations.
  return { names: combinedNames(request, limit), source: 'combined' };
}

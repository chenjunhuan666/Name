import type { FavoritePreference } from './favoritePreference';
import { matchingEndings, pairGroups } from './pairCatalog';
import { additionalPairs, expandedStyle } from './firstChoices';
import { styleSupplements } from './styleImagery';
import { createClassicPhraseLookup } from '../classics/classicRepository';
import { classicalPairs } from './classicalReading';
import { createPairPool, type PairPool, type PairRequest } from './pairPool';
import type { CandidateScorer } from './scoring';

export function prepareEverydayPairs(
  request: PairRequest, favorites?: FavoritePreference, scorer?: CandidateScorer, masculineAdmission = false,
  candidateSubset?: ReadonlySet<string>,
): PairPool {
  const { byChar, required, add, finish, reusedPool } = createPairPool(request, 'everyday', favorites, scorer, masculineAdmission, candidateSubset);
  if (reusedPool) return reusedPool;
  if (byChar.size < 2) return finish();
  for (const group of pairGroups) {
    for (const [start, endings] of group.rows) {
      const first = byChar.get(start);
      if (!first) continue;
      for (const end of matchingEndings(start, endings, required)) {
        const last = byChar.get(end);
        if (last) add(first, last, group.strength);
      }
    }
  }
  // Keep secondary evidence out of global position, frequency and
  // affinity statistics. The style context checks both positions separately.
  if (request.gentle?.extra) {
    for (const [start, endings] of request.gentle.extra) {
      const first = byChar.get(start);
      if (!first) continue;
      for (const end of endings) {
        const last = byChar.get(end);
        if (last) add(first, last);
      }
    }
  }
  // Gentle styles already have a dedicated supplemental pool. Never
  // reinterpret a gender-specific observation as a neutral spelling.
  if (request.firstChoices && request.requiredGender && !request.gentle && expandedStyle(request.preference?.styles[0])) {
    const pairs = request.classicalReading ? classicalPairs(request.requiredGender, createClassicPhraseLookup(request.classicWorks ?? []))
      : request.styleImagery ? styleSupplements(request.requiredGender, request.preference?.styles[0])
      : additionalPairs(request.requiredGender);
    for (const [a, b] of pairs) {
      const first = byChar.get(a), last = byChar.get(b);
      if (first && last) add(first, last, undefined, true);
    }
  }
  return finish();
}

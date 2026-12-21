import type { FavoritePreference } from './favoritePreference';
import { matchingEndings, pairGroups } from './pairCatalog';
import { createPairPool, type PairPool, type PairRequest } from './pairPool';
import type { CandidateScorer } from './scoring';

export function prepareEverydayPairs(
  request: PairRequest, favorites?: FavoritePreference, scorer?: CandidateScorer, masculineAdmission = false,
  candidateSubset?: ReadonlySet<string>,
): PairPool {
  const { byChar, required, add, finish } = createPairPool(request, 'everyday', favorites, scorer, masculineAdmission, candidateSubset);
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
  return finish();
}

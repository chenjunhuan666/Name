import type { FavoritePreference } from './favoritePreference';
import { matchingEndings, pairGroups } from './pairCatalog';
import { createPairPool, type PairPool, type PairRequest } from './pairPool';

export function prepareEverydayPairs(request: PairRequest, favorites?: FavoritePreference): PairPool {
  const { byChar, required, add, finish } = createPairPool(request, favorites);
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
  return finish();
}

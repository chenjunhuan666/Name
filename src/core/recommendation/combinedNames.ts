import { DIVERSITY_LIMITS, GENERATOR_LIMITS } from '../../config/namingScore';
import type { GeneratedName } from '../../types';
import { rerankForDiversity } from '../naming/diversity';
import { createPairPool, type PairRequest } from './pairPool';
import type { CandidateScorer } from './scoring';
import type { SelectionPolicy } from './selectNames';

// Match V2 order after joining the separately verified pairs.
export function compareScores(a: GeneratedName, b: GeneratedName) {
  return b.score - a.score
    || b.scoreBreakdown.phonetic - a.scoreBreakdown.phonetic
    || b.scoreBreakdown.element - a.scoreBreakdown.element
    || a.givenName.localeCompare(b.givenName, 'zh-CN');
}

export function prepareCombinations(request: PairRequest, scorer: CandidateScorer, replay?: readonly string[]) {
  const { byChar, required, classicIndex, add, rank, finish, reusedPool } = createPairPool(request, 'combined', undefined, scorer);
  if (reusedPool) return reusedPool;
  if (byChar.size < 2) return finish();

  // Both replay and a preferred work have a finite set of ordered spellings.
  const spellings = replay ?? (!required.length ? classicIndex?.keys() : undefined);
  if (spellings) {
    for (const given of spellings) {
      const [start, end] = [...given];
      const first = byChar.get(start);
      const last = byChar.get(end);
      if (first && last) add(first, last);
    }
  } else if (required.length === 2) {
    const first = byChar.get(required[0])!;
    const last = byChar.get(required[1])!;
    add(first, last);
    add(last, first);
  } else if (required.length === 1) {
    const fixed = byChar.get(required[0])!;
    for (const other of byChar.values()) {
      add(fixed, other);
      add(other, fixed);
    }
  } else {
    function shortlist(slot: 'first' | 'last', limit: number) {
      return [...byChar.values()].map((item) => ({ item, score: rank(item, slot) }))
        .sort((a, b) => b.score - a.score || a.item.char.localeCompare(b.item.char, 'zh-CN'))
        .slice(0, limit);
    }
    const starts = shortlist('first', GENERATOR_LIMITS.firstCharacterTopK);
    const ends = shortlist('last', GENERATOR_LIMITS.secondCharacterTopK);
    for (const first of starts) {
      for (const last of ends) add(first.item, last.item);
    }
  }
  return finish();
}

export function combinedSelection(required: number, limit: number): { target: number; policy: SelectionPolicy } {
  // Compare both requested orders before applying a display limit of one.
  if (required === 2) {
    return { target: 2, policy: {
      maxVerified: 2, sortAfterSelection: true, keepBothOrders: true, accept: () => true,
    } };
  }
  const target = required
    ? Math.min(limit, DIVERSITY_LIMITS.firstCharacter + DIVERSITY_LIMITS.secondCharacter)
    : limit;
  return { target, policy: {
    maxVerified: Math.max(GENERATOR_LIMITS.defaultResultLimit, limit * 3),
    sortAfterSelection: true,
    accept: (names, name) => rerankForDiversity([...names, name], target).length > names.length,
  } };
}

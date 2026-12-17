import { FEATURES } from '../../config/featureFlags';
import { DIVERSITY_LIMITS, GENERATOR_LIMITS } from '../../config/namingScore';
import type { GeneratedName } from '../../types';
import { attachNameExplanations } from '../explanation';
import { rerankForDiversity } from '../naming/diversity';
import { generateNames } from '../naming/nameGenerator';
import { withScoreWeights } from '../scoreWeights';
import { createPairPool, type PairRequest } from './pairPool';
import { selectNames } from './selectNames';

// Match V2 order after joining the separately verified pairs.
function compareScores(a: GeneratedName, b: GeneratedName) {
  return b.score - a.score
    || b.scoreBreakdown.phonetic - a.scoreBreakdown.phonetic
    || b.scoreBreakdown.element - a.scoreBreakdown.element
    || a.givenName.localeCompare(b.givenName, 'zh-CN');
}

function prepareCombinations(request: PairRequest) {
  const { byChar, required, classicIndex, add, rank, finish } = createPairPool(request);
  if (byChar.size < 2) return finish();

  if (required.length === 1) {
    const fixed = byChar.get(required[0])!;
    for (const other of byChar.values()) {
      add(fixed, other);
      add(other, fixed);
    }
  } else if (classicIndex) {
    // A chosen work may only have a few possible matches in the whole library.
    for (const given of classicIndex.keys()) {
      const [start, end] = [...given];
      const first = byChar.get(start);
      const last = byChar.get(end);
      if (first && last) add(first, last);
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

export function combinedNames(request: PairRequest, limit: number): GeneratedName[] {
  const required = new Set(request.preference?.includeCharacters);
  if (required.size > 2) return [];
  // Keep both requested orders available, subject to every generator filter.
  if (required.size === 2) {
    const { scoreWeights } = request;
    if (!scoreWeights) return generateNames(request);
    const names = generateNames({ ...request, limit: 2 })
      .map((name) => withScoreWeights(name, scoreWeights)).sort(compareScores).slice(0, limit);
    return attachNameExplanations(names, FEATURES.advancedExplanation);
  }

  // Reserve extra partners before applying the original per-position,
  // element and source caps.
  const pool = prepareCombinations(request);
  const target = required.size
    ? Math.min(limit, DIVERSITY_LIMITS.firstCharacter + DIVERSITY_LIMITS.secondCharacter)
    : limit;
  const selected = selectNames(pool, request, target, {
    maxVerified: Math.max(GENERATOR_LIMITS.defaultResultLimit, limit * 3),
    sortAfterSelection: true,
    accept: (names, name) => rerankForDiversity([...names, name], target).length > names.length,
  });
  return attachNameExplanations(selected.sort(compareScores), FEATURES.advancedExplanation);
}

import type { GeneratedName } from '../../types';
import { meaningTerms, sharedImage } from './nameContext';
import { pairContext } from './pairCatalog';
import type { CandidatePair } from './pairPool';

// Only influence close choices. Similarity never changes the score shown
// on a name, or the upper bound used to stop searching.
export function stylePenalty(
  { first, last }: Pick<CandidatePair, 'first' | 'last'>,
  [otherFirst, otherLast]: GeneratedName['characters'],
  required: ReadonlySet<string>,
) {
  if (required.size >= 2) return 0;
  if (required.size) {
    // Compare the completions, even if the fixed character changed sides.
    const a = required.has(first.char) ? last : first;
    const b = required.has(otherFirst.char) ? otherLast : otherFirst;
    return sharedImage(a, b) === 1 ? 0.5 : 0;
  }

  const start = pairContext.partnerSimilarity('first', first.char, otherFirst.char, last.char, otherLast.char);
  const end = pairContext.partnerSimilarity('last', last.char, otherLast.char, first.char, otherFirst.char);
  // Both positions must have similar partners before the pattern alone
  // counts. A shared image also matters if it moves to the opposite slot.
  const pattern = 4 * (Math.min(start, end) - 0.4);
  const image = Math.max(
    sharedImage(first, otherFirst) * (0.4 + start),
    sharedImage(last, otherLast) * (0.4 + end),
    0.5 * sharedImage(first, otherLast),
    0.5 * sharedImage(last, otherFirst),
  );
  // A repeated image can matter even across different naming patterns.
  // Keep the same ceiling and never add the two signals together.
  return Math.min(1, Math.max(pattern, 1.5 * image));
}

// A deferred candidate often competes in several consecutive rounds.
// Keep its comparison only for the lifetime of the accepted neighbor.
export function createStyleWindow(required: ReadonlySet<string>, size: number, trackTerms = true) {
  const recent: { characters: GeneratedName['characters']; costs: Map<CandidatePair, number> }[] = [];
  const owners = new Map<string, Set<string>>();

  function accept({ characters }: GeneratedName) {
    recent.push({ characters, costs: new Map() });
    if (recent.length > size) recent.shift();
    if (!trackTerms || required.size) return;

    // Count distinct accepted names, not occurrences in a definition. Rebuild
    // only when the short window moves, never while comparing candidates.
    owners.clear();
    for (const { characters: [first, last] } of recent) {
      const given = first.char + last.char;
      for (const term of [...meaningTerms(first), ...meaningTerms(last)]) {
        const names = owners.get(term) ?? new Set<string>();
        names.add(given);
        owners.set(term, names);
      }
    }
  }

  function penalty(pair: CandidatePair) {
    let strongest = 0;
    // A second independent repetition matters more than a single echo.
    // Do not stack costs for multiple glosses or penalize a requested letter.
    if (owners.size) {
      for (const item of [pair.first, pair.last]) {
        for (const term of meaningTerms(item)) {
          strongest = Math.max(strongest, owners.get(term)?.size ?? 0);
        }
      }
      if (strongest) return Math.min(2, strongest);
    }
    for (const { characters, costs } of recent) {
      let value = costs.get(pair);
      if (value === undefined) {
        value = stylePenalty(pair, characters, required);
        costs.set(pair, value);
      }
      strongest = Math.max(strongest, value);
      if (strongest === 1) break;
    }
    return strongest;
  }

  return { accept, penalty };
}

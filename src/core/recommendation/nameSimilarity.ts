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
  const recent: { givenName: string; characters: GeneratedName['characters']; uniqueTerms?: string[]; costs: Map<CandidatePair, number> }[] = [];
  const nameCounts = new Map<string, number>();
  const owners = new Map<string, number>();

  function accept({ givenName, characters }: GeneratedName) {
    let uniqueTerms: string[] | undefined;
    if (trackTerms && !required.size) {
      const seen = new Set<string>();
      const t0 = meaningTerms(characters[0]);
      for (let i = 0; i < t0.length; i += 1) seen.add(t0[i]);
      const t1 = meaningTerms(characters[1]);
      for (let i = 0; i < t1.length; i += 1) seen.add(t1[i]);
      uniqueTerms = [...seen];
      const prevCount = nameCounts.get(givenName) ?? 0;
      nameCounts.set(givenName, prevCount + 1);
      if (prevCount === 0) {
        for (let i = 0; i < uniqueTerms.length; i += 1) {
          const term = uniqueTerms[i];
          owners.set(term, (owners.get(term) ?? 0) + 1);
        }
      }
    }
    recent.push({ givenName, characters, uniqueTerms, costs: new Map() });
    if (recent.length > size) {
      const evicted = recent.shift()!;
      if (evicted.uniqueTerms) {
        const nextNameCount = (nameCounts.get(evicted.givenName) ?? 1) - 1;
        if (nextNameCount <= 0) {
          nameCounts.delete(evicted.givenName);
          for (let i = 0; i < evicted.uniqueTerms.length; i += 1) {
            const term = evicted.uniqueTerms[i];
            const next = (owners.get(term) ?? 1) - 1;
            if (next <= 0) owners.delete(term);
            else owners.set(term, next);
          }
        } else {
          nameCounts.set(evicted.givenName, nextNameCount);
        }
      }
    }
  }

  function penalty(pair: CandidatePair) {
    let strongest = 0;
    // A second independent repetition matters more than a single echo.
    // Do not stack costs for multiple glosses or penalize a requested letter.
    if (owners.size) {
      const firstTerms = meaningTerms(pair.first);
      for (let i = 0; i < firstTerms.length; i += 1) {
        const count = owners.get(firstTerms[i]) ?? 0;
        if (count > strongest) strongest = count;
      }
      const lastTerms = meaningTerms(pair.last);
      for (let i = 0; i < lastTerms.length; i += 1) {
        const count = owners.get(lastTerms[i]) ?? 0;
        if (count > strongest) strongest = count;
      }
      if (strongest) return strongest > 2 ? 2 : strongest;
    }
    for (let i = 0; i < recent.length; i += 1) {
      const { characters, costs } = recent[i];
      let value = costs.get(pair);
      if (value === undefined) {
        value = stylePenalty(pair, characters, required);
        costs.set(pair, value);
      }
      if (value > strongest) strongest = value;
      if (strongest === 1) break;
    }
    return strongest;
  }

  return { accept, penalty };
}

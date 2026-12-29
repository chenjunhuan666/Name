import type { NamingCharacter } from '../../types';
import profile from './meaning-profile.json';
import { hasRecordedPair } from './pairCatalog';
import { indexProfile } from './profileIndex';

const examples = indexProfile([{ pairs: profile.pairedExamples }], 2);

export function hasPairedExamples(given: string) {
  return examples.has(given);
}

// The groups describe related senses, not preferred or rejected names.
// Require other names in both directions before inferring an accumulation
// of the same idea. A single versatile character cannot supply both votes.
export function createMeaningContext(groups: readonly string[], recorded: (a: string, b: string) => boolean) {
  const index = new Map<string, string[]>();
  for (const group of groups) {
    for (const char of group) {
      const row = index.get(char) ?? [];
      row.push(group);
      index.set(char, row);
    }
  }

  return (first: string, last: string) => {
    const row = index.get(first);
    if (!row || first === last) return 0;
    let strongest = 0;
    for (const group of row) {
      if (!group.includes(last)) continue;
      let starts = 0;
      let ends = 0;
      let alternatives = 0;
      for (const other of group) {
        if (other === first || other === last) continue;
        const left = recorded(first, other);
        const right = recorded(other, last);
        if (left) ends++;
        if (right) starts++;
        if (left || right) alternatives++;
      }
      if (!starts || !ends || alternatives < 2) continue;
      strongest = Math.max(strongest, Math.min(1, alternatives / 3));
    }
    return strongest;
  };
}

export const meaningOverlap = createMeaningContext(profile.groups, hasRecordedPair);

// A shared style alone says nothing about repetition. Only scale a sense
// already supported by other names in both positions. Independent evidence
// that the two characters go well together moderates the adjustment.
export function emphasisCost(first: NamingCharacter, last: NamingCharacter, affinity: number) {
  const overlap = meaningOverlap(first.char, last.char);
  if (!overlap) return 0;
  const shorter = Math.min(first.styleTags.length, last.styleTags.length);
  if (!shorter) return 0;
  let shared = 0;
  for (const tag of first.styleTags) {
    if (tag !== '中性' && last.styleTags.includes(tag)) shared++;
  }
  return 4 * overlap * (shared / shorter) ** 2 * (1 - Math.max(0, affinity));
}

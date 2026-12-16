import type { GeneratedName } from '../../types';
import { generateNamesV2, type GenerateNamesOptions } from '../naming/nameGenerator';
import { normalizePinyin } from '../naming/phonetic';
import { createStyleWindow } from './nameSimilarity';
import type { CandidatePair, PairPool } from './pairPool';

const READING_GAP = 10;
const MAX_READING_USES = 3;

interface Proposal {
  pair: CandidatePair;
  reading: string;
  freeSounds: string[];
  priority: number;
}

interface SelectionPolicy {
  maxVerified: number;
  sortAfterSelection?: boolean;
  accept(names: readonly GeneratedName[], name: GeneratedName): boolean;
}

export function selectNames(
  { candidates, evaluate }: PairPool,
  request: GenerateNamesOptions,
  limit: number,
  policy?: SelectionPolicy,
): GeneratedName[] {
  const required = new Set(request.preference?.includeCharacters);
  // The window only makes sense when selection order is preserved.
  const styles = policy?.sortAfterSelection || required.size >= 2
    ? undefined : createStyleWindow(required, READING_GAP - 1);
  const usage = new Map<string, { position: number; count: number }>();
  const usedReadings = new Set<string>();
  // Reuse the scored proposals. Spacing can only reduce a priority, so once
  // a whole score band is below the current winner there is no need to scan it.
  const pending = new Map<number, Set<Proposal>>();
  const names: GeneratedName[] = [];
  let verified = 0;
  let cursor = 0;

  function nextProposal(): Proposal | undefined {
    let best: Proposal | undefined;
    let bestPriority = -Infinity;
    function consider(proposal: Proposal, band: Set<Proposal>) {
      const { pair, reading, freeSounds } = proposal;
      if (usedReadings.has(reading)) {
        band.delete(proposal);
        return;
      }
      let priority = proposal.priority;
      for (const sound of freeSounds) {
        const previous = usage.get(sound);
        if (!previous) continue;
        if (previous.count >= MAX_READING_USES) {
          band.delete(proposal);
          return;
        }
        const distance = names.length - previous.position;
        if (distance < READING_GAP) return;
        priority -= previous.count + READING_GAP / distance;
      }
      if (priority < bestPriority) return;
      priority -= styles?.penalty(pair) ?? 0;
      if (!best || priority > bestPriority || (priority === bestPriority && pair.order < best.pair.order)) {
        best = proposal;
        bestPriority = priority;
      }
    }

    // Only repetition costs change between slots. Keep the earlier checks and readings
    // for candidates that can still return later.
    for (const key of [...pending.keys()].sort((a, b) => b - a)) {
      if (key + 1 <= bestPriority) break;
      const band = pending.get(key)!;
      for (const proposal of band) consider(proposal, band);
      if (!band.size) pending.delete(key);
    }
    while (cursor < candidates.length && candidates[cursor].upperBound >= bestPriority) {
      const pair = candidates[cursor++];
      const priority = evaluate(pair);
      if (priority === undefined) continue;
      const characters = [pair.first, pair.last];
      const sounds = characters.map(({ char, pinyin }) => normalizePinyin(pinyin) || char);
      const reading = [...sounds].sort().join('-');
      const freeSounds = sounds.filter((_, i) => !required.has(characters[i].char));
      const proposal = { pair, priority, reading, freeSounds };
      const key = Math.floor(priority);
      const band = pending.get(key) ?? new Set<Proposal>();
      band.add(proposal);
      pending.set(key, band);
      consider(proposal, band);
    }
    return best;
  }

  while (names.length < limit && (!policy || verified < policy.maxVerified)) {
    const proposal = nextProposal();
    if (!proposal) break;
    const { pair, reading, freeSounds } = proposal;
    pending.get(Math.floor(proposal.priority))!.delete(proposal);
    const { first, last } = pair;
    // Only a verified pair in the requested order can consume a display slot.
    const name = generateNamesV2({ ...request, characters: [first, last], limit: 2 })
      .find(({ givenName }) => givenName === first.char + last.char);
    if (!name) continue;
    verified++;
    if (policy && !policy.accept(names, name)) continue;
    styles?.accept(name);
    usedReadings.add(reading);
    for (const sound of new Set(freeSounds)) {
      usage.set(sound, { position: names.length, count: (usage.get(sound)?.count ?? 0) + 1 });
    }
    names.push(name);
  }
  return names;
}

import index from './name-pairs.json';
import popularityProfile from './popularity-profile.json';
import { createPairContext } from './pairContext';
import { createPairUsage } from './pairUsage';

// Decode the compact corpus once. Both context statistics and retrieval use
// the same ordered rows, including the order used for exact ties.
export const pairGroups = index.groups.map(({ gender, strength, pairs, coverage }) => ({
  gender, strength, rows: Object.entries(pairs), coverage,
}));

// The small character classes are also used for everyday readings. Only
// the optional frequency comparison needs the full name-to-name index.
const syllables = new Map<string, string>();
for (const [key, row] of Object.entries(index.soundClasses)) {
  for (const char of row) syllables.set(char, key);
}

export function charSoundKey(char: string) {
  return syllables.get(char) ?? char;
}

export function soundKey(given: string) {
  if (given.length === 2 && given.charCodeAt(0) < 0xd800) {
    return (syllables.get(given[0]) ?? given[0]) + ' ' + (syllables.get(given[1]) ?? given[1]);
  }
  return Array.from(given, (char) => syllables.get(char) ?? char).join(' ');
}

let usage: ReturnType<typeof createPairUsage> | undefined;
export function pairUsage() {
  usage ??= createPairUsage(pairContext.entries(), soundKey, pairContext.affinity, popularityProfile, charSoundKey);
  return usage;
}

const firstPosition = new Set(index.positions.first);
const lastPosition = new Set(index.positions.last);
const spread = new Map<string, number>();
for (const { level, chars } of index.partnerSpread) {
  for (const char of chars) spread.set(char, level);
}

export function partnerSpread(char: string) {
  return spread.get(char) ?? 0;
}

export function positionPreference(char: string) {
  return Number(firstPosition.has(char)) - Number(lastPosition.has(char));
}

export const minimumPairSamples = index.minSamples;
export const pairContext = createPairContext(pairGroups, minimumPairSamples);

export function hasRecordedPair(first: string, last: string) {
  return pairContext.expression(first, last) !== undefined;
}

// At most one required character can still be missing from this row.
export function matchingEndings(start: string, endings: string, required: readonly string[]) {
  if (!required.length) return endings;
  if (required.length === 2 && !required.includes(start)) return '';
  const missing = required.find((char) => char !== start);
  if (!missing) return endings;
  return endings.includes(missing) ? missing : '';
}

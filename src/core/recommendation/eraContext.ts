import profile from './era-profile.json';
import { createEraPenalty } from './eraRanking';
import { pairContext } from './pairCatalog';
import { indexProfile } from './profileIndex';

function levels(rows: typeof profile.first) {
  return new Map([...indexProfile(rows, 1)].map(([char, row]) => [char, row.level / 8]));
}

const beginnings = levels(profile.first);
const endings = levels(profile.last);

export function contemporaryRole(char: string, slot: 'first' | 'last') {
  return ((slot === 'first' ? beginnings : endings).get(char) ?? 0) >= 0.25;
}

export function eraStartLevel(char: string) {
  return beginnings.get(char) ?? 0;
}

export function eraEndLevel(char: string) {
  return endings.get(char) ?? 0;
}

export function contemporarySupport(first: string, last: string) {
  const start = beginnings.get(first) ?? 0;
  const end = endings.get(last) ?? 0;
  return {
    ending: Math.max(0, Math.min(1, 2 * end)),
    either: Math.min(1, Math.max(0, start, end) / 0.375),
  };
}

export const eraPenalty = createEraPenalty(pairContext, beginnings, endings);

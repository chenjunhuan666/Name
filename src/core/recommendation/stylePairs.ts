import supplement from './style-pairs.json';
import sparse from './style-sparse.json';

// Deliberately outside the main catalogue. These observations should
// neither change its frequency distribution nor count as their own peers.
export const stylePairs: ReadonlyMap<string, string> = new Map(Object.entries(supplement.pairs));

const male = new Map(stylePairs);
for (const [start, endings] of Object.entries(sparse.pairs.masculine)) {
  male.set(start, (male.get(start) ?? '') + endings);
}
export const supportedPairs = {
  masculine: male as ReadonlyMap<string, string>,
  feminine: new Map(Object.entries(sparse.pairs.feminine)) as ReadonlyMap<string, string>,
};

export function hasSparsePair(a: string, b: string) {
  return !!supportedPairs.feminine.get(a)?.includes(b) ||
    (!!supportedPairs.masculine.get(a)?.includes(b) && !stylePairs.get(a)?.includes(b));
}

export function hasStylePair(given: string) {
  return given.length === 2 && !!stylePairs.get(given[0])?.includes(given[1]);
}

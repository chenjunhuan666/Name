import profile from './era-profile.json';
import { createEraPenalty } from './eraRanking';
import { pairContext } from './pairCatalog';
import { indexProfile } from './profileIndex';

function levels(rows: typeof profile.first) {
  return new Map([...indexProfile(rows, 1)].map(([char, row]) => [char, row.level / 8]));
}

export const eraPenalty = createEraPenalty(pairContext, levels(profile.first), levels(profile.last));

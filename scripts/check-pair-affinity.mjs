// Test the partner estimate alone. Keep both orders in one fold and preserve
// the four characters when swapping endings. No individual names are needed.
import { readFile } from 'node:fs/promises';
import { createEraPenalty } from '../src/core/recommendation/eraRanking.ts';
import { createPairContext } from '../src/core/recommendation/pairContext.ts';
import { inferEra } from './build-name-era-profile.mjs';
import { loadEraReports } from './lib/name-era-reports.mjs';

const url = new URL('../src/core/recommendation/name-pairs.json', import.meta.url);
const index = JSON.parse(await readFile(url, 'utf8'));
const catalogue = createPairContext(index.groups.map(({ pairs, gender, coverage }) => ({
  rows: Object.entries(pairs), gender, coverage,
})));
const examples = [...catalogue.entries()].map(([pair, n]) => {
  const [x, y] = [...pair].sort().map((char) => char.codePointAt(0));
  const hash = Math.imul(Math.imul(2166136261 ^ x, 16777619) ^ y, 16777619) >>> 0;
  const [first, last] = pair;
  const band = Math.floor(Math.log2(n / index.minSamples));
  return { first, last, n, fold: hash % 5, group: catalogue.expression(first, last) + band };
});

const reports = process.argv[2] ? await loadEraReports(process.argv[2]) : undefined;
const totals = { pairs: 0, uniform: 0, weighted: 0, withEra: 0, withPartners: 0 };
const sparse = { ...totals };
for (let fold = 0; fold < 5; fold++) {
  const rows = [];
  const weights = [];
  const groups = new Map();
  for (const item of examples) {
    if (item.fold !== fold) {
      rows.push([item.first, item.last]);
      weights.push(item.n);
      continue;
    }
    const group = groups.get(item.group) ?? [];
    group.push(item);
    groups.set(item.group, group);
  }
  const uniform = createPairContext([{ rows, gender: 'neutral' }]);
  const weighted = createPairContext([{ rows, gender: 'neutral', coverage: weights.join(',') }], index.minSamples);
  const held = new Set(examples.filter((item) => item.fold === fold)
    .flatMap(({ first, last }) => [first + last, last + first]));
  const available = (name) => !held.has(name);
  const periods = reports && inferEra(index, {
    earlier: reports.earlier.filter(available), recent: reports.recent.filter(available), cities: reports.cities,
  }, held);
  // On swapping endings all single-position costs cancel. Expanding
  // -0.1125 * (a-b)^2 leaves +0.225 ab vs 2.25 for pair affinity.
  const level = (table, char) => Math.round((table.get(char) ?? 0) * 8) / 8;
  const withEra = periods && {
    affinity: (a, b) => weighted.affinity(a, b) + 0.1 * level(periods[0], a) * level(periods[1], b),
  };
  // Rebuild the runtime adjustment using only this fold's training graph.
  const rounded = (table) => new Map([...table.keys()].map((char) => [char, level(table, char)]));
  const penalty = periods && createEraPenalty(weighted, rounded(periods[0]), rounded(periods[1]));
  const withPartners = penalty && {
    affinity: (a, b) => weighted.affinity(a, b) - penalty(a, b, []) / 2.25,
  };
  let seed = 1024;
  for (const group of groups.values()) {
    for (const { first: a, last: b, n } of group) {
      for (let i = 0; i < 6; i++) {
        seed = seed * 16807 % 2147483647;
        const { first: c, last: d } = group[seed % group.length];
        if (new Set([a, b, c, d]).size !== 4 || catalogue.evidence(a, d) || catalogue.evidence(c, b)) continue;
        function compare({ affinity }) {
          const delta = affinity(a, b) + affinity(c, d) - affinity(a, d) - affinity(c, b);
          return Math.abs(delta) < 1e-8 ? 0.5 : Number(delta > 0);
        }
        const before = compare(uniform);
        const after = compare(weighted);
        const combined = withEra ? compare(withEra) : 0;
        const adjusted = withPartners ? compare(withPartners) : 0;
        for (const stats of n < 2 * index.minSamples ? [totals, sparse] : [totals]) {
          stats.pairs++;
          stats.uniform += before;
          stats.weighted += after;
          stats.withEra += combined;
          stats.withPartners += adjusted;
        }
        break;
      }
    }
  }
}

for (const [label, { pairs, uniform, weighted, withEra, withPartners }] of Object.entries({ totals, sparse })) {
  const percent = (score) => (100 * score / pairs).toFixed(2) + '%';
  console.log(label, {
    pairs, uniform: percent(uniform), weighted: percent(weighted),
    ...(reports && { withEra: percent(withEra), withPartners: percent(withPartners) }),
  });
}

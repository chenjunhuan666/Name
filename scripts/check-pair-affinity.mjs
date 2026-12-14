// Test the partner estimate alone. Keep both orders in one fold and preserve
// the four characters when swapping endings. No individual names are needed.
import { readFile } from 'node:fs/promises';
import { createPairContext } from '../src/core/recommendation/pairContext.ts';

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

const totals = { pairs: 0, uniform: 0, weighted: 0 };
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
        for (const stats of n < 2 * index.minSamples ? [totals, sparse] : [totals]) {
          stats.pairs++;
          stats.uniform += before;
          stats.weighted += after;
        }
        break;
      }
    }
  }
}

for (const [label, { pairs, uniform, weighted }] of Object.entries({ totals, sparse })) {
  const percent = (score) => (100 * score / pairs).toFixed(2) + '%';
  console.log(label, { pairs, uniform: percent(uniform), weighted: percent(weighted) });
}

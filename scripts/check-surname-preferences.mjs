// Diagnostic for the surname signal alone. The two surnames and the two
// given names stay fixed. Only the assignment of names to surnames changes.
import { parseNameCorpus } from './audit-second-source-name-corpus.mjs';
import { buildNamePairIndex, loadPairSources } from './build-name-pair-index.mjs';
import { createPairContext } from '../src/core/recommendation/pairContext.ts';

const [input, fold = '2', ...extra] = process.argv.slice(2);
if (!input || !/^[0-4]$/.test(fold) || extra.length) {
  throw new Error('请指定本地姓名语料路径或 --download，可选填分组编号 0 至 4');
}
const { text, allowed } = await loadPairSources(input);
const training = [];
const held = new Map();
const local = new Map();
const overall = [new Map(), new Map()];
let samples = 0;
function add(counts, key) {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

parseNameCorpus(text, (name, gender, surname) => {
  if (name.length !== 2) return;
  // Keep both orders of every name in a single fold.
  const [x, y] = [...name].sort().map((c) => c.codePointAt(0));
  if ((x * 173 + y * 31) % 5 === Number(fold)) {
    if (x === y || !allowed.has(name[0]) || !allowed.has(name[1])) return;
    const families = held.get(name) ?? new Map();
    families.set(surname, gender);
    held.set(name, families);
    return;
  }
  training.push(surname + name + ',' + gender);
  const row = local.get(surname) ?? { total: 0, slots: [new Map(), new Map()] };
  local.set(surname, row);
  row.total++;
  samples++;
  for (let i = 0; i < 2; i++) {
    add(row.slots[i], name[i]);
    add(overall[i], name[i]);
  }
});

const { bySurname, rankedSurnames, groups: pairs, minSamples } = buildNamePairIndex(training.join('\n'), allowed);
const graph = createPairContext(pairs.map(({ gender, strength, pairs, coverage }) =>
  ({ gender, strength, coverage, rows: Object.entries(pairs) })), minSamples);
const context = graph.surnameContext(bySurname);
const ranked = graph.surnameContext(rankedSurnames);
function withoutHints({ more, less, slightMore, slightLess }) {
  return { more, less, slightMore, slightLess };
}
const coarse = graph.surnameContext(Object.fromEntries(Object.entries(bySurname).map(([surname, { first, last }]) =>
  [surname, { first: withoutHints(first), last: withoutHints(last) }])));
// Previous baseline with no matching on the number of surnames per name.
function baseline(surname, char, i) {
  const { slots, total } = local.get(surname);
  const observed = slots[i].get(char) ?? 0;
  const expected = total * (overall[i].get(char) ?? 0) / samples;
  const ratio = (observed + 10) / (expected + 10);
  if (observed >= 10 && ratio >= 1.4) return 3;
  if (expected >= 10 && ratio <= 1 / 1.4) return -3;
  return 0;
}

function previous(surname, name) {
  return 5 * baseline(surname, name[0], 0) + 3 * baseline(surname, name[1], 1);
}

function adjusted(surname, name) {
  return 5 * context.direct(surname, name[0], 'first') + 3 * context.direct(surname, name[1], 'last');
}

function withPartners(surname, name) {
  return coarse.score(surname, name[0], 'first') + coarse.score(surname, name[1], 'last');
}

function withHints(surname, name) {
  return context.score(surname, name[0], 'first') + context.score(surname, name[1], 'last');
}

function withOtherPartners(surname, [first, last]) {
  return ranked.fit(surname, first, last).total;
}

const groups = new Map();
for (const [given, families] of held) {
  for (const [surname, gender] of families) {
    if ((local.get(surname)?.total ?? 0) < 500) continue;
    const key = gender + Math.floor(Math.log2(families.size));
    const group = groups.get(key) ?? [];
    group.push([given, surname]);
    groups.set(key, group);
  }
}

for (const group of groups.values()) {
  let seed = 567;
  for (let i = group.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = Math.floor(seed / 2 ** 32 * (i + 1));
    [group[i], group[j]] = [group[j], group[i]];
  }
}

const result = {};
for (const score of [previous, adjusted, withPartners, withHints, withOtherPartners]) {
  let wins = 0;
  let ties = 0;
  let losses = 0;
  for (const group of groups.values()) {
    for (let i = 1; i < group.length; i += 2) {
      const [a, s] = group[i - 1];
      const [b, t] = group[i];
      // Ambiguous controls cannot establish a preference in either direction.
      if (s === t || held.get(a).has(t) || held.get(b).has(s)) continue;
      const original = score(s, a) + score(t, b);
      const swapped = score(t, a) + score(s, b);
      if (Math.abs(original - swapped) < 1e-9) ties++;
      else if (original > swapped) wins++;
      else losses++;
    }
  }
  const total = wins + ties + losses;
  if (!total) throw new Error('没有可用的换姓对照组');
  result[score.name] = { total, wins, ties, losses, halfCredit: (wins + 0.5 * ties) / total };
}
console.log(JSON.stringify(result, null, 2));

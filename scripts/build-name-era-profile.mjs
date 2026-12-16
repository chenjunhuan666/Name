import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEraReports, reportHashes } from './lib/name-era-reports.mjs';

const input = new URL('../src/core/recommendation/name-pairs.json', import.meta.url);
const output = new URL('../src/core/recommendation/era-profile.json', import.meta.url);
const prior = 6;

// Single characters provide no information about position. Paired names do.
// The same character gets at most one vote per period and position. Regional
// observations share that vote, regardless of the number of published births.
function references({ earlier, recent, cities }) {
  const excluded = new Set([...earlier, ...recent].filter((word) => word.length === 2));
  const local = new Map();
  for (const chars of cities) {
    for (const char of new Set(chars)) local.set(char, (local.get(char) ?? 0) + 1 / cities.length);
  }
  const markers = [0, 1].map((position) => {
    const slot = (names) => new Set(names.map((name) => name[position] ?? name[0]));
    const old = slot(earlier);
    const young = slot(recent);
    return (char) => (young.has(char) ? 1 : local.get(char) ?? 0) - Number(old.has(char));
  });
  return { excluded, markers };
}

function counts() {
  return { earlier: 0, recent: 0, expectedEarlier: 0, expectedRecent: 0 };
}

// Compare similar samples within the same gender label and position. At
// each step subtract the returning edge, including its expected counts.
function contrast(total, omit = counts()) {
  const earlier = (prior + total.earlier - omit.earlier) / (prior + total.expectedEarlier - omit.expectedEarlier);
  const recent = (prior + total.recent - omit.recent) / (prior + total.expectedRecent - omit.expectedRecent);
  return Math.log2(recent / earlier);
}

export function inferEra(index, reports, held = new Set()) {
  const { excluded, markers } = references(reports);
  const slots = [new Map(), new Map()];
  function node(char, pos) {
    const table = slots[pos];
    if (!table.has(char)) table.set(char, { ...counts(), marker: markers[pos](char), neighbors: new Map() });
    return table.get(char);
  }

  const populations = new Map();
  function connect(a, b, weight, population) {
    const earlier = weight * Math.max(0, -b.marker);
    const recent = weight * Math.max(0, b.marker);
    population.earlier += earlier;
    population.recent += recent;
    population.mass += weight;
    a.neighbors.set(b, { weight, population, earlier, recent });
  }

  for (const { gender, pairs, coverage } of index.groups) {
    const totals = populations.get(gender) ?? [0, 1].map(() => ({ mass: 0, earlier: 0, recent: 0 }));
    populations.set(gender, totals);
    const samples = coverage.split(',').map(Number);
    let cursor = 0;
    for (const [first, endings] of Object.entries(pairs)) {
      for (const last of endings) {
        const n = samples[cursor++];
        if (!Number.isInteger(n) || n < index.minSamples) throw new Error('年代统计缺少有效的搭配覆盖数');
        if (excluded.has(first + last) || held.has(first + last)) continue;
        const a = node(first, 0);
        const b = node(last, 1);
        const weight = Math.sqrt(n / index.minSamples);
        connect(a, b, weight, totals[0]);
        connect(b, a, weight, totals[1]);
      }
    }
    if (cursor !== samples.length) throw new Error('年代统计与搭配字序未对齐');
  }

  for (const table of slots) {
    for (const a of table.values()) {
      for (const edge of a.neighbors.values()) {
        const { population, weight } = edge;
        edge.expectedEarlier = weight * population.earlier / population.mass;
        edge.expectedRecent = weight * population.recent / population.mass;
        a.earlier += edge.earlier;
        a.recent += edge.recent;
        a.expectedEarlier += edge.expectedEarlier;
        a.expectedRecent += edge.expectedRecent;
      }
    }
  }

  // A character's own presence in a report is never a ranking feature.
  // Combine its partners with the other characters occupying its position.
  return slots.map((table) => {
    const scores = new Map();
    for (const [char, a] of table) {
      let sum = 0;
      let mass = prior;
      for (const [b, { weight }] of a.neighbors) {
        sum += weight * contrast(b, b.neighbors.get(a));
        mass += weight;
      }
      const estimate = (contrast(a) + sum / mass) / 2;
      scores.set(char, Math.max(-1, Math.min(1, estimate)));
    }
    return scores;
  });
}

function compact(scores) {
  const bins = new Map();
  for (const char of [...scores.keys()].sort()) {
    const level = Math.round(scores.get(char) * 8);
    if (level) bins.set(level, (bins.get(level) ?? '') + char);
  }
  return [...bins].sort(([a], [b]) => a - b).map(([level, chars]) => ({ level, chars }));
}

export function buildEraProfile(text, reports) {
  const [first, last] = inferEra(JSON.parse(text), reports);
  return {
    pairsSha256: createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex'),
    reportHashes, first: compact(first), last: compact(last),
  };
}

async function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--check');
  if (args.length !== 1) throw new Error('请指定统计网页目录或 --download');
  const data = buildEraProfile(await readFile(input, 'utf8'), await loadEraReports(args[0]));
  const json = JSON.stringify(data, null, 2) + '\n';
  if (process.argv.includes('--check')) {
    if ((await readFile(output, 'utf8')).replaceAll('\r\n', '\n') !== json) throw new Error('年代统计有变化');
  } else {
    await writeFile(output, json);
  }
  const size = (rows) => rows.reduce((n, { chars }) => n + [...chars].length, 0);
  console.log({ first: size(data.first), last: size(data.last), bytes: Buffer.byteLength(json) });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseNameCorpus, SOURCE } from './audit-second-source-name-corpus.mjs';
import { loadPairSources, MIN_PAIR_SAMPLES } from './build-name-pair-index.mjs';

// A separate small-sample index. Do not expose source surnames, exact
// counts, singletons, mixed labels or records from the main catalogue.
export function supplementalPairs(text, allowed, sparse = false) {
  const rows = new Map();
  parseNameCorpus(text, (name, gender, surname) => {
    const [a, b] = name;
    if (!b || a === b || !allowed.has(a) || !allowed.has(b)) return;
    const row = rows.get(name) ?? { count: 0, gender, families: new Set() };
    row.count++;
    if (gender === row.gender && gender !== '未知') row.families.add(surname);
    rows.set(name, row);
  });
  const groups = {};
  const secondary = { masculine: {}, feminine: {} };
  for (const name of [...rows.keys()].sort()) {
    const { count, gender, families } = rows.get(name);
    if (count >= MIN_PAIR_SAMPLES || count < 2 || families.size !== count) continue;
    const [a, b] = name;
    const table = gender === '女' ? secondary.feminine : count === 2 ? secondary.masculine : groups;
    table[a] = (table[a] ?? '') + b;
  }
  return sparse ? secondary : groups;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const input = process.argv[2];
  if (!input) throw new Error('请指定本地语料路径或 --download');
  const { text, allowed } = await loadPairSources(input);
  const sparse = process.argv.includes('--sparse');
  const pairs = supplementalPairs(text, allowed, sparse);
  const output = new URL('../src/core/recommendation/' + (sparse ? 'style-sparse' : 'style-pairs') + '.json', import.meta.url);
  const json = JSON.stringify({ sourceSha256: SOURCE.corpusSha256, pairs }, null, 2) + '\n';
  if (process.argv.includes('--check')) {
    if ((await readFile(output, 'utf8')).replaceAll('\r\n', '\n') !== json) throw new Error('风格补充索引不同');
  } else await writeFile(output, json, { flag: 'wx' });
  console.log('匿名有序搭配', (sparse ? Object.values(pairs) : [pairs]).map((table) => Object.values(table).join('').length));
}

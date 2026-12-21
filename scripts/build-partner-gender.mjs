import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseNameCorpus, SOURCE } from './audit-second-source-name-corpus.mjs';
import { loadPairSources, MIN_PAIR_SAMPLES } from './build-name-pair-index.mjs';

// Complement the searchable catalogue with disjoint evidence. Count each
// ordered spelling once, including occurrences with unknown labels in the
// eligibility test. Never export spellings, surnames or individual records.
export function collectGenderSlots(text, allowed) {
  const counts = new Map();
  parseNameCorpus(text, (given, gender) => {
    if (given.length !== 2 || given[0] === given[1]) return;
    const row = counts.get(given) ?? { count: 0, male: 0, female: 0 };
    row.count++;
    if (gender === '男') row.male++;
    if (gender === '女') row.female++;
    counts.set(given, row);
  });
  const slots = [new Map(), new Map()];
  const total = [0, 0];
  for (const [given, row] of counts) {
    if (row.count >= MIN_PAIR_SAMPLES) continue;
    const direction = row.male >= 0.75 * row.count ? 0 : row.female >= 0.75 * row.count ? 1 : -1;
    if (direction < 0) continue;
    total[direction]++;
    slots.forEach((table, i) => {
      if (!allowed.has(given[i])) return;
      const counter = table.get(given[i]) ?? [0, 0];
      counter[direction]++;
      table.set(given[i], counter);
    });
  }
  const compact = (table) => {
    const keys = [...table.keys()].sort();
    return { letters: keys.join(''), counts: keys.map((key) => table.get(key).join(',')).join(',') };
  };
  return { total, start: compact(slots[0]), end: compact(slots[1]) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2).filter((arg) => arg !== '--check');
  if (args.length !== 1) throw new Error('请指定本地语料路径或 --download');
  const { text, allowed } = await loadPairSources(args[0]);
  const report = { sourceSha256: SOURCE.corpusSha256, below: MIN_PAIR_SAMPLES, ...collectGenderSlots(text, allowed) };
  const output = new URL('../src/core/recommendation/partner-gender.json', import.meta.url);
  const json = JSON.stringify(report, null, 2) + '\n';
  if (process.argv.includes('--check')) {
    if ((await readFile(output, 'utf8')).replaceAll('\r\n', '\n') !== json) throw new Error('搭档性别统计与固定语料不一致');
  } else await writeFile(output, json);
  console.log(report.total, report.start.letters.length, report.end.letters.length);
}

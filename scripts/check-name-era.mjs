// Small direction check, not a population-level measure of name quality.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { loadEraReports } from './lib/name-era-reports.mjs';
import { inferEra } from './build-name-era-profile.mjs';

if (process.argv.length !== 3) throw new Error('请指定统计网页目录或 --download');
const { earlier, recent, examples } = await loadEraReports(process.argv[2], true);
const index = JSON.parse(await readFile(new URL('../src/core/recommendation/name-pairs.json', import.meta.url), 'utf8'));
const historical = new Map(earlier.map((name, i) => [name, i % 2]).filter(([name]) => name.length === 2));
const contemporary = new Map(examples);
const names = [...historical.keys(), ...contemporary.keys()];
// Exclude all example characters from the two reference sets. Remove the
// complete pairs (both orders) and learn from other partners only.
const letters = new Set(names.join(''));
const held = new Set(names.flatMap((name) => [name, [...name].reverse().join('')]));
const eligible = (name) => name.length === 1 && !letters.has(name);
const [first, last] = inferEra(index, {
  earlier: earlier.filter(eligible), recent: recent.filter(eligible), cities: [],
}, held);
function direction([a, b]) {
  return Math.round((first.get(a) ?? 0) * 8) + Math.round((last.get(b) ?? 0) * 8);
}

let wins = 0;
let ties = 0;
let losses = 0;
for (const [oldName, gender] of historical) {
  for (const [newName, other] of contemporary) {
    if (gender !== other) continue;
    const delta = direction(newName) - direction(oldName);
    if (delta > 0) wins++;
    else if (delta < 0) losses++;
    else ties++;
  }
}
console.log({ historical: historical.size, contemporary: contemporary.size, wins, ties, losses });

// These two reports contributed single characters, never their example
// pairs. Separate sounds also observed in other reports from new sounds.
const server = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)), appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, watch: null, hmr: false },
});
try {
  const { pairUsage, soundKey } = await server.ssrLoadModule('/src/core/recommendation/pairCatalog.ts');
  const usage = pairUsage();
  const eligiblePairs = [...contemporary.keys()].filter((given) => !/\p{Script=Han}/u.test(soundKey(given)));
  for (const preferDistinct of [false, true]) {
    const rows = eligiblePairs.map((given) => usage.popularity(given, preferDistinct));
    const unseen = rows.filter((row) => !row.recorded);
    console.log({
      preferDistinct, examples: contemporary.size, resolved: rows.length, screened: rows.filter((row) => row.reason).length,
      unseenReadings: unseen.length, screenedUnseen: unseen.filter((row) => row.reason).length,
    });
  }
} finally {
  await server.close();
}

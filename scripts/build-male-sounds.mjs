import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { parseNameCorpus, SOURCE } from './audit-second-source-name-corpus.mjs';
import { loadPairSources } from './build-name-pair-index.mjs';
import { associations } from './build-recent-names.mjs';

// Estimate ordered sound transitions for male names. Each cell pools
// many spellings. Only aggregate, smoothed levels leave the build.
const { text, allowed } = await loadPairSources(process.argv[2]);
const server = await createServer({ appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, watch: null, hmr: false } });
try {
  const { splitPinyin } = await server.ssrLoadModule('/src/core/naming/phonetic.ts');
  const raw = JSON.parse(await readFile(new URL('../public/data/characters/pronunciations.json', import.meta.url), 'utf8'));
  const readings = new Map(raw.map((c) => [c.char, { ...splitPinyin(c.pinyin), tone: c.tone }]));
  const opening = associations(), vowel = associations(), closing = associations(), rhythm = associations();
  let count = 0;
  parseNameCorpus(text, (given, gender, surname) => {
    const [a, b] = given;
    if (gender !== '男' || !b || a === b || !allowed.has(a) || !allowed.has(b)) return;
    const s = readings.get(surname.at(-1)), x = readings.get(a), y = readings.get(b);
    if (!s || !x || !y) return;
    count++;
    opening.add(s.initial, x.initial);
    vowel.add(s.final, x.final);
    closing.add(s.initial, y.initial);
    rhythm.add(String(s.tone), x.initial + '/' + y.final);
  });
  const data = { corpus: SOURCE.corpusSha256, count, opening: opening.compact(), vowel: vowel.compact(),
    closing: closing.compact(), rhythm: rhythm.compact() };
  const target = new URL('../src/core/recommendation/male-sounds.json', import.meta.url);
  const json = JSON.stringify(data) + '\n';
  if (process.argv.includes('--check')) {
    if ((await readFile(target, 'utf8')).replaceAll('\r\n', '\n') !== json) throw new Error('男名连读统计漂移');
  } else await writeFile(target, json, { flag: 'wx' });
  console.log(count, json.length);
} finally {
  await server.close();
}

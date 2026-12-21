import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEraReports, reportHashes } from './lib/name-era-reports.mjs';

const regional = [
  {
    file: 'chongqing-2023.html', url: 'https://m.12371.gov.cn/content/2024-03/14/content_460189.html',
    sha256: 'a5cbc07583120f796e773d2ee477d711e2606c0e955372c3916105f439f5f5a5',
  },
  {
    file: 'chongqing-2024.html', url: 'https://gaj.cq.gov.cn/sy_245/bmdt/202501/t20250123_14202140.html',
    sha256: 'eb1b715aa17dd5553d8810dcdf22de4844631a35f60d08fb0a176ba3d17950c4',
  },
];

const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function parseRegional(html) {
  const text = html.replace(/<[^>]*>|\s|&nbsp;/gu, '');
  return [...text.matchAll(/(?:女|男)宝入户用名前十位(?:分别)?是([、\p{Script=Han}]+)/gu)]
    .map((match) => match[1].split('、'));
}

async function loadRegional(folder, { file, url, sha256 }) {
  let html;
  if (folder === '--download') {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(file + ' HTTP ' + response.status);
    html = await response.text();
  } else {
    html = await readFile(path.join(folder, file), 'utf8');
  }
  const groups = parseRegional(html);
  if (digest(groups) !== sha256) throw new Error(file + ' 统计字段与登记版本不一致');
  return groups.flat();
}

// Only release aggregate observations. Each period votes once per position
// and reading, even across gender groups and alternate spellings.
export function aggregatePopularity(soundClasses, { recentPeriods, cities }, localPeriods) {
  // 子 is outside the candidate library but occurs in the reports. Supply
  // its full-tone reading for those inputs only (https://www.zdic.net/hans/子).
  const sounds = new Map([['子', 'zǐ3']]);
  for (const [key, chars] of Object.entries(soundClasses)) {
    for (const char of chars) sounds.set(char, key);
  }
  const first = new Map();
  const last = new Map();
  const firstSound = new Map();
  const lastSound = new Map();
  let unresolvedPairs = 0;
  const readings = new Map();
  function vote(map, key, weight) {
    map.set(key, (map.get(key) ?? 0) + weight);
  }
  function observe(names, weight, region) {
    const slots = [new Set(), new Set()];
    const syllables = [new Set(), new Set()];
    const pairs = new Set();
    for (const word of names) {
      const [a, b] = [...word];
      if (!/^\p{Script=Han}{1,2}$/u.test(word)) throw new Error('用字字段无效');
      slots[0].add(a);
      slots[1].add(b ?? a);
      if (b) {
        if (sounds.has(a)) syllables[0].add(sounds.get(a));
        if (sounds.has(b)) syllables[1].add(sounds.get(b));
        if (sounds.has(a) && sounds.has(b)) pairs.add(sounds.get(a) + ' ' + sounds.get(b));
        else unresolvedPairs++;
      }
    }
    for (const char of slots[0]) vote(first, char, weight);
    for (const char of slots[1]) vote(last, char, weight);
    for (const sound of syllables[0]) vote(firstSound, sound, weight);
    for (const sound of syllables[1]) vote(lastSound, sound, weight);
    for (const key of pairs) {
      const row = readings.get(key) ?? { national: 0, local: 0 };
      row[region]++;
      readings.set(key, row);
    }
  }
  for (const names of recentPeriods) observe(names, 1, 'national');
  for (const names of localPeriods) observe(names, 0.5, 'local');
  for (const chars of cities) observe(chars, 1 / cities.length, 'local');
  const sorted = (table) => Object.fromEntries([...table].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  return { first: sorted(first), last: sorted(last), firstSound: sorted(firstSound),
    lastSound: sorted(lastSound), readings: sorted(readings), unresolvedPairs };
}

async function main() {
  const folder = process.argv[2];
  if (!folder || folder === '--check') throw new Error('请指定统计网页目录或 --download');
  const base = new URL('../src/core/recommendation/', import.meta.url);
  const output = new URL('popularity-profile.json', base);
  const { soundClasses } = JSON.parse(await readFile(new URL('name-pairs.json', base), 'utf8'));
  const [reports, locals] = await Promise.all([
    loadEraReports(folder), Promise.all(regional.map((source) => loadRegional(folder, source))),
  ]);
  const profile = {
    reportHashes: [...reportHashes, ...regional.map((r) => r.sha256)], soundHash: digest(soundClasses),
    ...aggregatePopularity(soundClasses, reports, locals),
  };
  if (profile.unresolvedPairs) throw new Error('公开统计仍有无法核对读音的搭配');
  const json = JSON.stringify(profile, null, 2) + '\n';
  if (process.argv.includes('--check')) {
    if ((await readFile(output, 'utf8')).replaceAll('\r\n', '\n') !== json) throw new Error('流行程度统计有变化');
  } else {
    await writeFile(output, json);
  }
  console.log({ readings: Object.keys(profile.readings).length, bytes: Buffer.byteLength(json) });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

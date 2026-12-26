import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { createServer } from 'vite';
import { COMPOUND_SURNAMES, parseNameCorpus, SOURCE } from './audit-second-source-name-corpus.mjs';
import { loadPairSources } from './build-name-pair-index.mjs';

const snapshot = {
  url: 'https://exports.worldcubeassociation.org/results/WCA_export_v2_357_20261223T003006Z.tsv.zip',
  member: 'WCA_export_persons.tsv',
  sha256: '4dd490fa5d8c2093afbc2858f36fb281bfdca378c5e71adc35f9e10505bc5706',
  corpus: SOURCE.corpusSha256,
};

export async function readPeople(path) {
  // Only retrieve the deflated persons member of this exact ZIP snapshot.
  // Check the extracted bytes for both remote and offline builds.
  let bytes;
  if (path === '--download') {
    const start = 5219439, end = start + 4905445 - 1;
    const res = await fetch(snapshot.url, { headers: { Range: `bytes=${start}-${end}` } });
    if (res.status !== 206 || !res.headers.get('content-range')?.startsWith(`bytes ${start}-${end}/`)) {
      throw new Error('无法按范围读取固定快照，请传入已解压的 ' + snapshot.member);
    }
    bytes = inflateRawSync(Buffer.from(await res.arrayBuffer()), { maxOutputLength: 12750325 });
  } else bytes = await readFile(path);
  if (createHash('sha256').update(bytes).digest('hex') !== snapshot.sha256) throw new Error('WCA 快照校验失败');
  return bytes.toString('utf8');
}

export function recentRows(tsv, allowed, visit, historical = false) {
  const [header, ...lines] = tsv.split(/\r?\n/u);
  if (header !== 'name\tgender\twca_id\tsub_id\tcountry_id') throw new Error('姓名字段不匹配');
  const seen = new Set();
  for (const line of lines) {
    const [label, gender, id, version, country] = line.split('\t');
    if (country !== 'China' || version !== '1' || !['m', 'f'].includes(gender)) continue;
    const year = Number(id.slice(0, 4));
    if (!(historical ? year >= 2004 && year < 2015 : year >= 2015 && year <= 2026) || seen.has(id)) continue;
    const full = label.match(/\(([\u3400-\u9fff]{3,4})\)$/u)?.[1];
    if (!full) continue;
    const width = COMPOUND_SURNAMES.has(full.slice(0, 2)) ? 2 : 1;
    const given = full.slice(width);
    if (given.length !== 2 || given[0] === given[1] || ![...given].every((c) => allowed.has(c))) continue;
    seen.add(id);
    visit(given, gender, full.slice(0, width));
  }
}

// Smoothed log lift against the marginal, separately for each position.
// Save quantized tendencies only, never an individual's surname or ID.
export function associations() {
  const rows = new Map(), cols = new Map(), cells = new Map();
  let total = 0;
  return {
    add(x, y) {
      const id = x + ':' + y;
      cells.set(id, (cells.get(id) ?? 0) + 1);
      rows.set(x, (rows.get(x) ?? 0) + 1);
      cols.set(y, (cols.get(y) ?? 0) + 1);
      total++;
    },
    compact() {
      const out = {};
      for (const [id, count] of cells) {
        const [x, y] = id.split(':');
        const expected = rows.get(x) * cols.get(y) / total;
        if (expected < 24 || count < 6) continue;
        const level = Math.round(Math.log2((count + 60) / (expected + 60)) * 32);
        if (level) out[id] = Math.max(-12, Math.min(12, level));
      }
      return out;
    },
  };
}

export function aggregate(tsv, allowed, parseBase, readings, historical = false) {
  const maps = [new Map(), new Map()];
  const totals = { m: 0, f: 0 };
  const observed = new Map();
  recentRows(tsv, allowed, (given, label, surname) => {
    const row = observed.get(given) ?? { label, families: new Set() };
    if (row.label !== label) row.label = null;
    row.families.add(surname);
    observed.set(given, row);
    totals[label]++;
    maps.forEach((map, i) => map.set(given[i], (map.get(given[i]) ?? 0) + 1));
  }, historical);
  const tones = associations(), boundary = associations(), onset = associations(), ending = associations();
  // The competition sample skews male. Match its gender mix when
  // estimating the reference rate of each character at each position.
  const background = { m: [new Map(), new Map()], f: [new Map(), new Map()] };
  const base = { m: 0, f: 0 };
  parseBase((given, gender, surname) => {
    const [a, b] = given;
    if (!b || a === b || !allowed.has(a) || !allowed.has(b)) return;
    const found = observed.get(given);
    if (found) {
      if (found.label !== (gender === '男' ? 'm' : gender === '女' ? 'f' : null)) found.label = null;
      found.families.add(surname);
    }
    const label = gender === '男' ? 'm' : gender === '女' ? 'f' : null;
    if (label) {
      background[label].forEach((map, i) => map.set(given[i], (map.get(given[i]) ?? 0) + 1));
      base[label]++;
    }
    const s = readings.get(surname.at(-1)), first = readings.get(a), last = readings.get(b);
    if (!s || !first || !last) return;
    tones.add(String(s.tone), String(first.tone) + last.tone);
    boundary.add(s.final, first.initial);
    onset.add(s.initial, first.final);
    ending.add(s.final, last.final);
  });
  const slots = maps.map((map, i) => {
    const out = {};
    for (const [c, value] of map) {
      if (value < 6) continue;
      const expected = ['m', 'f'].reduce((sum, label) =>
        sum + (background[label][i].get(c) ?? 0) * totals[label] / Math.max(1, base[label]), 0);
      const lift = Math.round(4 * Math.log2((value + 10) / (expected + 10)));
      if (lift) out[c] = Math.max(-8, Math.min(8, lift));
    }
    return out;
  });
  const pairs = { masculine: {}, feminine: {} };
  for (const g of [...observed.keys()].sort()) {
    const { families, label } = observed.get(g);
    if (!label || families.size < 2) continue;
    const table = label === 'm' ? pairs.masculine : pairs.feminine;
    table[g[0]] = (table[g[0]] ?? '') + g[1];
  }
  return { snapshot, totals, spellings: observed.size, slots, pairs, tones: tones.compact(),
    boundary: boundary.compact(), onset: onset.compact(), ending: ending.compact() };
}

async function main() {
  const [wca, names] = process.argv.slice(2);
  if (!wca || !names) throw new Error('请分别传入 WCA 人员 TSV 和原姓名语料路径，或用 --download 替代各路径');
  const [tsv, { text, allowed }] = await Promise.all([readPeople(wca), loadPairSources(names)]);
  const server = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false } });
  try {
    const { splitPinyin } = await server.ssrLoadModule('/src/core/naming/phonetic.ts');
    const pronunciations = JSON.parse(await readFile(new URL('../public/data/characters/pronunciations.json', import.meta.url), 'utf8'));
    const readings = new Map(pronunciations.map((c) => [c.char, { ...splitPinyin(c.pinyin), tone: c.tone }]));
    const validation = process.argv.includes('--validation');
    const summary = aggregate(tsv, allowed, (visit) => parseNameCorpus(text, visit), validation ? new Map() : readings, validation);
    const { totals, spellings, pairs } = summary;
    // A separate cohort for retrieval tests only. Never let earlier
    // competition records update the contemporary slot statistics.
    const data = validation ? { snapshot, totals, spellings, pairs } : summary;
    const target = new URL(validation ? '../docs/naming-benchmark/family-fit-v1/earlier.json'
      : '../src/core/recommendation/recent-names.json', import.meta.url);
    const json = JSON.stringify(data) + '\n';
    if (process.argv.includes('--check')) {
      if ((await readFile(target, 'utf8')).replaceAll('\r\n', '\n') !== json) throw new Error('当代姓名统计不同');
    } else await writeFile(target, json, { flag: 'wx' });
    console.log(data.totals, data.spellings, Object.values(data.pairs).map((t) => Object.values(t).join('').length));
  } finally { await server.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

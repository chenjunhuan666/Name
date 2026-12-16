import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseNameCorpus, SOURCE } from './audit-second-source-name-corpus.mjs';

const output = new URL('../src/core/recommendation/name-pairs.json', import.meta.url);
const surnameOutput = new URL('../src/core/recommendation/surname-usage.json', import.meta.url);
const corpusFile = 'Chinese_Names_Corpus_Gender（120W）.txt';
export const MIN_PAIR_SAMPLES = 5;

// The snapshot contains distinct full names. Count how widely an ordered
// pair travels across surnames and compare with independent draws in the
// SAME slots. Shrink a handful of observations, even for two rare letters.
function pairStrength(spread, starts, ends, samples) {
  const expected = starts * ends / samples;
  const lift = Math.log2((spread + 3) / (expected + 3));
  // Unlock one step of evidence each time the five-surname minimum
  // doubles. A very high lift on five observations is still tentative.
  const support = Math.min(4, 1 + Math.floor(Math.log2(Math.max(1, spread / MIN_PAIR_SAMPLES))));
  const association = Math.max(-3, Math.min(support, Math.round(2 * lift)));
  return association - (spread >= 100 ? 2 : 0);
}

function increment(counts, key, amount = 1) {
  counts.set(key, (counts.get(key) ?? 0) + amount);
}

// Large surname samples contain far more one-off combinations than smaller
// samples. Match on the number of surnames sharing each name (1, 2–3, 4–7,
// ...). Otherwise a preference for a widely used ending can be an artifact
// of the sampling scheme alone.
function summarizeUsage(allowed, counts) {
  const starts = new Map();
  const ends = new Map();
  const buckets = new Map();
  const surnames = new Map();
  let samples = 0;
  for (const [name, { families, total }] of counts) {
    const [first, last] = name;
    const band = Math.floor(Math.log2(families.size));
    const bucket = buckets.get(band) ?? { total: 0, first: new Map(), last: new Map() };
    buckets.set(band, bucket);
    for (const [surname, count] of families) {
      const local = surnames.get(surname) ?? { total: 0, first: new Map(), last: new Map(), bands: new Map() };
      surnames.set(surname, local);
      local.total += count;
      increment(local.first, first, count);
      increment(local.last, last, count);
      increment(local.bands, band, count);
      bucket.total += count;
      increment(bucket.first, first, count);
      increment(bucket.last, last, count);
    }
    increment(starts, first, total);
    increment(ends, last, total);
    samples += total;
  }

  const chars = [...allowed].sort();
  const positions = { first: '', last: '' };
  for (const char of chars) {
    const first = starts.get(char) ?? 0;
    const last = ends.get(char) ?? 0;
    if (first + 50 >= 2 * (last + 50)) positions.first += char;
    if (last + 50 >= 2 * (first + 50)) positions.last += char;
  }

  const bands = [...buckets.keys()].sort((a, b) => a - b);
  function surnameSlots(local, slot) {
    const levels = {};
    let more = '';
    let less = '';
    let slightMore = '';
    let slightLess = '';
    let hintMore = '';
    let hintLess = '';
    for (const char of chars) {
      const observed = local[slot].get(char) ?? 0;
      let expected = 0;
      for (const band of bands) {
        const bucket = buckets.get(band);
        expected += (local.bands.get(band) ?? 0) * (bucket[slot].get(char) ?? 0) / bucket.total;
      }
      const ratio = (observed + 10) / (expected + 10);
      // Ranking can use a small deviation even when it is too weak to
      // disambiguate an everyday phrase. Cap sparse rows at a third.
      const support = Math.max(observed, expected);
      if (support >= MIN_PAIR_SAMPLES) {
        const limit = support < 2 * MIN_PAIR_SAMPLES ? 2 : 6;
        const level = Math.sign(observed - expected) * Math.min(limit, Math.round(6 * Math.abs(Math.log2(ratio))));
        if (level) levels[level] = (levels[level] ?? '') + char;
      }
      // In large samples a smaller but consistent deviation also matters.
      // Bound the inverse-square-root adjustment at both ends.
      const cutoff = Math.min(1.4, Math.max(1.15, 1 + 2 / Math.sqrt(expected + 10)));
      if (observed >= 10 && ratio >= 1.4) more += char;
      else if (observed >= 10 && ratio >= cutoff) slightMore += char;
      else if (expected >= 10 && ratio <= 1 / 1.4) less += char;
      else if (expected >= 10 && ratio <= 1 / cutoff) slightLess += char;
      // Retain the old thresholds only for the offline swap comparison.
      else if (observed >= 10 && ratio >= 2 ** (1 / 6)) hintMore += char;
      else if (expected >= 10 && ratio <= 2 ** (-1 / 6)) hintLess += char;
    }
    const direct = { more, less, ...(slightMore && { slightMore }), ...(slightLess && { slightLess }) };
    return {
      legacy: { ...direct, ...(hintMore && { hintMore }), ...(hintLess && { hintLess }) },
      ranked: { ...direct, levels },
    };
  }

  const bySurname = {};
  const rankedSurnames = {};
  for (const surname of [...surnames.keys()].sort()) {
    const local = surnames.get(surname);
    if (local.total < 500) continue;
    const first = surnameSlots(local, 'first');
    const last = surnameSlots(local, 'last');
    if ([...Object.values(first.legacy), ...Object.values(last.legacy)].some(Boolean)) {
      bySurname[surname] = { first: first.legacy, last: last.legacy };
    }
    if (Object.keys(first.ranked.levels).length || Object.keys(last.ranked.levels).length) {
      rankedSurnames[surname] = { first: first.ranked, last: last.ranked };
    }
  }
  return { positions, bySurname, rankedSurnames, starts, ends, samples };
}

// A character used mostly in very widespread combinations should not also
// win a popularity bonus just for having many partners. Compare its typical
// pairing to the corpus average, shrinking sparse rows towards neutrality.
function partnerSpread(partners, mean) {
  const deviations = new Map();
  for (const [char, { sum, others }] of partners) {
    deviations.set(char, (sum - others.length * mean) / (others.length + 15));
  }
  const levels = new Map();
  for (const [char, { others }] of partners) {
    // A few heavily reused partners can make a relatively rare character
    // part of a very conventional pattern.
    const neighbors = others.reduce((sum, other) => sum + deviations.get(other), 0) / (others.length + 15);
    const level = Math.max(0, Math.min(3, Math.round(6 * (deviations.get(char) + 3 * neighbors))));
    if (level) levels.set(level, (levels.get(level) ?? '') + char);
  }
  return [...levels].map(([level, chars]) => ({ level, chars }));
}

// Include singleton readings so both syllables of an expression can be
// verified against the supplied pronunciation, even with one variant.
export function soundClasses(library) {
  const classes = new Map();
  for (const { char, pinyin, tone, naming } of library) {
    if (!naming.suitable || !pinyin || !tone) continue;
    const key = pinyin.trim().normalize('NFC').toLowerCase() + tone;
    const row = classes.get(key) ?? [];
    row.push(char);
    classes.set(key, row);
  }
  return Object.fromEntries([...classes.keys()].sort().map((key) => [key, classes.get(key).sort().join('')]));
}

export function buildNamePairIndex(text, allowed, readings = {}) {
  const counts = new Map();
  const corpus = parseNameCorpus(text, (name, gender, surname) => {
    if (name.length !== 2) return;
    const entry = counts.get(name) ?? { total: 0, male: 0, female: 0, families: new Map() };
    entry.total++;
    if (gender === '男') entry.male++;
    if (gender === '女') entry.female++;
    increment(entry.families, surname);
    counts.set(name, entry);
  });
  const { positions, bySurname, rankedSurnames, starts, ends, samples } = summarizeUsage(allowed, counts);

  const groups = new Map();
  const partners = new Map();
  let spreadSum = 0;
  let pairCount = 0;
  for (const name of [...counts.keys()].sort()) {
    const { total, male, female, families } = counts.get(name);
    const [first, last] = name;
    if (total < MIN_PAIR_SAMPLES || first === last || !allowed.has(first) || !allowed.has(last)) continue;
    const gender = male / total >= 0.75 ? 'masculine'
      : female / total >= 0.75 ? 'feminine' : 'neutral';
    const strength = pairStrength(families.size, starts.get(first), ends.get(last), samples);
    const spread = Math.log2(families.size);
    spreadSum += spread;
    for (const char of name) {
      const stats = partners.get(char) ?? { sum: 0, others: [] };
      stats.sum += spread;
      stats.others.push(char === first ? last : first);
      partners.set(char, stats);
    }
    const key = gender + '-' + strength;
    const group = groups.get(key) ?? { gender, strength, pairs: {}, coverage: [] };
    group.pairs[first] = (group.pairs[first] ?? '') + last;
    // Sorted pairs keep each first character contiguous. One number per
    // ordered pair, in exactly the same order as the compact rows.
    group.coverage.push(families.size);
    groups.set(key, group);
    pairCount++;
  }
  return {
    sourceSha256: SOURCE.corpusSha256, sampleSize: corpus.counts.names, pairCount, minSamples: MIN_PAIR_SAMPLES,
    positions, bySurname, rankedSurnames, partnerSpread: partnerSpread(partners, spreadSum / (pairCount || 1)),
    soundClasses: readings,
    groups: [...groups.values()].map(({ coverage, ...group }) => ({ ...group, coverage: coverage.join(',') })),
  };
}

export async function loadPairSources(input) {
  let bytes;
  if (input === '--download') {
    const url = 'https://raw.githubusercontent.com/' + SOURCE.project + '/' + SOURCE.commit
      + '/Chinese_Names_Corpus/' + encodeURIComponent(corpusFile);
    const response = await fetch(url);
    if (!response.ok) throw new Error('语料下载失败 HTTP ' + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
  } else {
    bytes = await readFile(input);
  }
  if (createHash('sha256').update(bytes).digest('hex') !== SOURCE.corpusSha256) {
    throw new Error('姓名语料与已登记的固定快照不一致');
  }
  const library = JSON.parse(await readFile(new URL('../public/data/characters/recommended-v2.json', import.meta.url), 'utf8'));
  const meanings = new Map(library.filter(({ naming }) => naming.suitable)
    .map(({ char, meanings }) => [char, meanings.modern ?? meanings.classical ?? '']));
  return { text: bytes.toString('utf8'), allowed: new Set(meanings.keys()), readings: soundClasses(library), meanings };
}

async function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--check');
  if (args.length !== 1) throw new Error('请指定本地语料路径或 --download');
  const { text, allowed, readings } = await loadPairSources(args[0]);
  const { bySurname: legacy, rankedSurnames: bySurname, ...index } = buildNamePairIndex(text, allowed, readings);
  // Only the recommendation route needs surname preferences. A saved name
  // can display frequency and pronunciation warnings without loading them.
  const surnames = { sourceSha256: index.sourceSha256, bySurname };
  for (const [url, data] of [[output, index], [surnameOutput, surnames]]) {
    const json = JSON.stringify(data, null, 2) + '\n';
    if (process.argv.includes('--check')) {
      if (await readFile(url, 'utf8') !== json) throw new Error(path.basename(url.pathname) + ' 索引有变化');
    } else {
      await writeFile(url, json);
    }
  }
  console.log({ sampleSize: index.sampleSize, pairCount: index.pairCount, surnames: Object.keys(bySurname).length,
    previousSurnames: Object.keys(legacy).length });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

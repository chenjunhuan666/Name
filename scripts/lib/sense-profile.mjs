import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { SOURCES } from '../audit-third-source-character-expansion.mjs';
import { MIN_PAIR_SAMPLES } from '../build-name-pair-index.mjs';

const source = SOURCES.kangxi;

export async function loadDefinitions(folder) {
  const file = 'defs.json.gz';
  let bytes;
  if (folder === '--download') {
    const url = ['https://raw.githubusercontent.com', source.project, source.commit, 'packages/kangxi-core/data', file];
    const response = await fetch(url.join('/'));
    if (!response.ok) throw new Error('现代释义下载失败 HTTP ' + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
  } else {
    bytes = await readFile(path.join(folder, file));
  }
  if (createHash('sha256').update(bytes).digest('hex') !== source.definitionsSha256) {
    throw new Error('现代释义与已登记的固定快照不一致');
  }
  return JSON.parse(gunzipSync(bytes));
}

// One vote per complete example in one sense. Never collect substrings of
// idioms, definitions, pronunciation notes or examples for another headword.
export function* definitionSenses(char, gloss, meanings) {
  const clean = gloss.replace(/（[^（）]*）/gu, (note) => note.replace(/[；。：]/gu, '，'));
  for (const sense of clean.split('；')) {
    const split = sense.indexOf('：');
    if (split < 1) continue;
    const examples = new Map();
    for (const item of sense.slice(split + 1).split('。')) {
      const match = item.trim().match(/^(\p{Script=Han}{2})(?:（([^（）]+)）)?$/u);
      if (!match) continue;
      const [, pair, note = ''] = match;
      const [a, b] = pair;
      if (a === b || !pair.includes(char)) continue;
      if (meanings && (!meanings.has(a) || !meanings.has(b))) continue;
      // Repeated examples count once. Retain all notes for the sense check.
      examples.set(pair, [examples.get(pair), note].filter(Boolean).join('，'));
    }
    if (examples.size) yield { meaning: sense.slice(0, split), examples };
  }
}

// Sharing an idea with the approved naming sense is evidence against a
// shift in meaning. Do not count the literal spelling as an explanation.
function sharesMeaning(pair, meaning, meanings) {
  const [a, b] = pair;
  const gloss = meanings.get(a) + meanings.get(b);
  return (meaning.match(/\p{Script=Han}/gu) ?? []).some((c) => c !== a && c !== b && gloss.includes(c));
}

export function buildSenseProfile(definitions, meanings, counts, prose) {
  const candidates = new Map();
  const uses = (pair) => counts.get(pair) ?? 0;
  for (const [char, gloss] of Object.entries(definitions)) {
    if (!meanings.has(char)) continue;
    for (const { meaning, examples } of definitionSenses(char, gloss, meanings)) {
      const peers = examples.size - 1;
      const established = [...examples.keys()].filter((pair) => uses(pair) >= MIN_PAIR_SAMPLES).length;
      for (const [pair, note] of examples) {
        if (uses(pair) >= MIN_PAIR_SAMPLES * 2) continue;
        const evidence = candidates.get(pair) ?? { owners: new Set(), unusual: false, annotated: false };
        evidence.owners.add(char);
        // Leave the target out of both counts. One or two neighbors alone
        // tell us very little about whether this sense occurs in names.
        const otherNames = established - Number(uses(pair) >= MIN_PAIR_SAMPLES);
        if (peers >= 3 && otherNames * 4 <= peers && !sharesMeaning(pair, meaning + note, meanings)) {
          evidence.unusual = true;
          evidence.annotated ||= /\p{Script=Han}{2}/u.test(note);
        }
        candidates.set(pair, evidence);
      }
    }
  }

  // Omit isolated examples with no contrast or corroborating prose.
  const groups = new Map();
  for (const pair of [...candidates.keys()].sort()) {
    const { owners, unusual, annotated } = candidates.get(pair);
    if (!unusual && (uses(pair) > 1 || !prose.has(pair))) continue;
    const alternative = unusual && (annotated || owners.size > 1);
    const key = Number(unusual) + Number(alternative);
    const row = groups.get(key) ?? { unusual, alternative, pairs: '' };
    row.pairs += pair;
    groups.set(key, row);
  }
  return { sourceSha256: source.definitionsSha256, groups: [...groups.values()] };
}

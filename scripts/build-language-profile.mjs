import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseNameCorpus, SOURCE } from './audit-second-source-name-corpus.mjs';
import { loadPairSources } from './build-name-pair-index.mjs';
import { dialogueSources, loadDialogues } from './lib/dialogue-corpus.mjs';
import { buildDialogueProfile } from './lib/dialogue-profile.mjs';
import { buildSenseProfile, loadDefinitions } from './lib/sense-profile.mjs';

const revision = '5c3af468d1480b984b585c29069efae1315c387c';
const files = {
  'cn.txt': 'f2ff2dd62368539d1de60bc6f92c1bd2a55814817afee3772bd7264ffe253f00',
  'sentence-collector.txt': 'c3431534ec4dc0a087546c6e9f254295babec6a42f70bce738da629d41c76ca8',
  'wiki.zh-cn.txt': 'a4ca1650995b070d72cb200123d3bd592c69668cd270870cc994c08c39135050',
};
const output = new URL('../src/core/recommendation/language-profile.json', import.meta.url);

function increment(counts, key) {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

// One vote per sentence. Punctuation always breaks a window. A gap skips
// exactly one character. The gap counts never store the middle character.
export function measureSentences(lines) {
  const chars = new Map();
  const adjacent = new Map();
  const gap = new Map();
  const triples = new Map();
  const seen = new Set();
  let size = 0;
  for (const line of lines) {
    const sentence = line.trim();
    if (!sentence || seen.has(sentence)) continue;
    const runs = sentence.match(/\p{Script=Han}+/gu);
    if (!runs) continue;
    seen.add(sentence);
    const single = new Set();
    const pairs = new Set();
    const outer = new Set();
    const contexts = new Set();
    for (const run of runs) {
      const letters = [...run];
      for (const [i, char] of letters.entries()) {
        single.add(char);
        if (i > 0) pairs.add(letters[i - 1] + char);
        if (i > 1) {
          outer.add(letters[i - 2] + char);
          contexts.add(letters[i - 2] + letters[i - 1] + char);
        }
      }
    }
    size += single.size;
    for (const char of single) increment(chars, char);
    for (const pair of pairs) increment(adjacent, pair);
    for (const pair of outer) increment(gap, pair);
    for (const context of contexts) increment(triples, context);
  }
  // A fragment of a longer expression often has nearly all its occurrences
  // next to the same neighbor. Retain counts, never the trigram itself.
  const boundLeft = new Set();
  const boundRight = new Set();
  const peak = new Map();
  for (const [context, hits] of triples) {
    if (hits < 3) continue;
    const [a, b, c] = [...context];
    if (hits >= 0.6 * adjacent.get(a + b)) {
      boundRight.add(a + b);
      peak.set(a + b, Math.max(peak.get(a + b) ?? 0, hits));
    }
    if (hits >= 0.6 * adjacent.get(b + c)) {
      boundLeft.add(b + c);
      peak.set(b + c, Math.max(peak.get(b + c) ?? 0, hits));
    }
  }
  return { chars, adjacent, gap, boundLeft, boundRight, peak, size, sentences: seen.size };
}

// Estimate how often two characters occur together beyond independent use.
// Store logarithmic support, not a classification. Never infer a link from
// one sentence, even if both characters are rare.
function support(hits, left, right, size) {
  const expected = left * right / size;
  if (hits < 2 || hits < 2 * expected) return 0;
  const excess = hits - expected;
  const concentration = Math.min(1, 8 * excess / (Math.min(left, right) + 10));
  return Math.min(8, Math.floor(Math.log2(1 + excess) + concentration));
}

// Positive values mean the character is more typical of prose than of
// this name position. A weak sample or an unknown character stays neutral.
function positionCost(inText, inSlot, scale) {
  const odds = (inText * scale + 8) / (inSlot + 8);
  return Math.max(0, Math.min(5, Math.round(Math.log2(odds))));
}

// Some frequent name characters form an ordinary word together. Compare
// the share of each character's occurrences spent with the other one,
// conditional on the same position. A rare sentence alone is insufficient.
function concentrated(hits, inText, uses, inSlot) {
  const share = hits / (inText + 10);
  return hits >= 5 && share >= 0.2 && share >= 16 * (uses + 1) / (inSlot + 10);
}

export function measureNames(names) {
  const starts = new Map();
  const ends = new Map();
  const namesByPair = new Map();
  const surnames = new Set();
  const corpus = parseNameCorpus(names, (name, _, surname) => {
    const [first, last] = [...name];
    if (!last) return;
    surnames.add(surname);
    increment(starts, first);
    increment(ends, last);
    increment(namesByPair, name);
  });
  const samples = corpus.counts.twoCharacterGivenNames;
  return { samples, starts, ends, namesByPair, surnames };
}

export function buildLanguageProfile(names, lines, allowed, dialogues, senses) {
  const text = measureSentences(lines);
  const stats = measureNames(names);
  const { samples, starts, ends, namesByPair, surnames } = stats;
  if (!samples || !text.size) throw new Error('缺少双字名或现代汉语样本');
  const scale = samples / text.size;
  const slots = new Map();
  for (const char of [...allowed].sort()) {
    const frequency = text.chars.get(char) ?? 0;
    const first = positionCost(frequency, starts.get(char) ?? 0, scale);
    const last = positionCost(frequency, ends.get(char) ?? 0, scale);
    if (!first && !last) continue;
    const key = first * 10 + last;
    const group = slots.get(key) ?? { first, last, chars: '' };
    group.chars += char;
    slots.set(key, group);
  }

  // Group transitions by equal measurements. No sentences or individual
  // full names are retained. Only the adjacent model uses given-name counts.
  const independentPairs = new Set();
  function transitions(counts, adjacent) {
    const groups = new Map();
    for (const pair of [...counts.keys()].sort()) {
      const [a, b] = [...pair];
      if (!allowed.has(b) || (!surnames.has(a) && !(adjacent && allowed.has(a)))) continue;
      const link = support(counts.get(pair), text.chars.get(a), text.chars.get(b), text.size);
      if (link < 2) continue;
      const uses = adjacent ? namesByPair.get(pair) ?? 0 : 0;
      const usage = Math.min(9, Math.round(Math.log2(1 + uses)));
      const concentratedInText = uses >= 5 && (
        concentrated(counts.get(pair), text.chars.get(a), uses, starts.get(a))
        || concentrated(counts.get(pair), text.chars.get(b), uses, ends.get(b))
      );
      const left = adjacent && text.boundLeft.has(pair);
      const right = adjacent && text.boundRight.has(pair);
      if (adjacent && !left && !right) independentPairs.add(pair);
      const key = [link, usage, left, right, concentratedInText].join('-');
      const group = groups.get(key) ?? { link, usage, left, right, concentratedInText, pairs: '' };
      group.pairs += pair;
      groups.set(key, group);
    }
    return [...groups.values()];
  }

  const dialogue = dialogues && {
    sources: dialogueSources,
    chatTurns: dialogues.chat.turns.size,
    travelTurns: dialogues.travel.turns.size,
    ...buildDialogueProfile({
      chat: measureSentences(dialogues.chat.lines),
      travel: measureSentences(dialogues.travel.lines),
    }, stats, allowed),
  };
  const adjacent = transitions(text.adjacent, true);
  return {
    sourceSha256: SOURCE.corpusSha256, revision, files, samples, sentences: text.sentences,
    slots: [...slots.values()],
    adjacent,
    gap: transitions(text.gap, false),
    dialogue,
    senses: senses && buildSenseProfile(senses.definitions, senses.meanings, namesByPair, independentPairs),
  };
}

async function loadSentences(folder) {
  const lines = [];
  for (const [name, hash] of Object.entries(files)) {
    let bytes;
    if (folder === '--download') {
      const url = 'https://raw.githubusercontent.com/common-voice/common-voice/' + revision + '/server/data/zh-CN/' + name;
      const response = await fetch(url);
      if (!response.ok) throw new Error('句子语料下载失败 HTTP ' + response.status);
      bytes = Buffer.from(await response.arrayBuffer());
    } else {
      bytes = await readFile(path.join(folder, name));
    }
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('句子语料内容已变更 ' + name);
    lines.push(...bytes.toString('utf8').split(/\r?\n/u));
  }
  return lines;
}

export async function loadLanguageSources(args) {
  const download = args.length === 1 && args[0] === '--download';
  if (!download && (args.length !== 2 || args.some((arg) => arg.startsWith('--')))) {
    throw new Error('请指定姓名文件与语料目录，或使用 --download');
  }
  const { text, allowed, meanings } = await loadPairSources(args[0]);
  const folder = download ? '--download' : args[1];
  return { text, allowed, meanings, lines: await loadSentences(folder), folder };
}

async function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--check');
  const { text, allowed, lines, folder, meanings } = await loadLanguageSources(args);
  const definitions = await loadDefinitions(folder);
  const profile = buildLanguageProfile(text, lines, allowed, await loadDialogues(folder), { definitions, meanings });
  const json = JSON.stringify(profile, null, 2) + '\n';
  if (process.argv.includes('--check')) {
    if (await readFile(output, 'utf8') !== json) throw new Error('语境统计有变化');
  } else {
    await writeFile(output, json);
  }
  const { chatTurns, travelTurns } = profile.dialogue;
  console.log({ samples: profile.samples, sentences: profile.sentences, chatTurns, travelTurns, bytes: Buffer.byteLength(json) });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

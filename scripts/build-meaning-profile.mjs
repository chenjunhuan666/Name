import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCES } from './audit-third-source-character-expansion.mjs';
import { definitionSenses, loadDefinitions } from './lib/sense-profile.mjs';

const library = new URL('../public/data/characters/recommended-v2.json', import.meta.url);
const output = new URL('../src/core/recommendation/meaning-profile.json', import.meta.url);

function add(index, key, value) {
  const row = index.get(key) ?? new Set();
  row.add(value);
  index.set(key, row);
}

// Only recognize terms that also occur as entire glosses in the approved
// naming library. Never join across punctuation or use a negated clause.
function termsIn(text, vocabulary) {
  const found = new Set();
  for (const part of text.match(/\p{Script=Han}+/gu) ?? []) {
    if (/[不未无非]/u.test(part)) continue;
    const letters = [...part];
    for (let i = 1; i < letters.length; i++) {
      const term = letters[i - 1] + letters[i];
      if (vocabulary.has(term)) found.add(term);
    }
  }
  return found;
}

export function buildMeaningGroups(definitions, meanings) {
  const vocabulary = new Map();
  for (const [char, gloss] of meanings) {
    for (const term of gloss.match(/\p{Script=Han}+/gu) ?? []) {
      if ([...term].length === 2) add(vocabulary, term, char);
    }
  }
  const groups = new Map();
  const dictionary = new Map();
  const links = new Map();
  for (const [char, gloss] of meanings) {
    for (const term of termsIn(gloss, vocabulary)) {
      if (!term.includes(char)) add(groups, term, char);
    }
  }
  for (const [char, text] of Object.entries(definitions)) {
    const gloss = meanings.get(char);
    for (const { meaning, examples } of definitionSenses(char, text)) {
      const terms = termsIn([meaning, ...examples.values()].join('、'), vocabulary);
      // A polyphonic or polysemous character only inherits the sense
      // illustrated by an example in its own naming gloss.
      const aligned = gloss && [...examples.keys()].some((word) => gloss.includes(word));
      for (const term of terms) {
        add(dictionary, term, char);
        if (aligned && !term.includes(char)) add(groups, term, char);
        for (const other of terms) {
          // Simple co-occurrence also links unrelated modifiers and nouns.
          // Require a shared written component as a second connection.
          if (other !== term && [...term].some((c) => other.includes(c))) add(links, term + other, char);
        }
      }
    }
  }

  // Connect related terms only within a single sense in at least two
  // independent headwords. Transfer original glosses once, never recursively.
  const specific = (term) => (dictionary.get(term)?.size ?? 0) <= 20;
  for (const [key, heads] of links) {
    if (heads.size < 2) continue;
    const letters = [...key];
    const from = letters.slice(0, 2).join('');
    const to = letters.slice(2).join('');
    if (!specific(from) || !specific(to)) continue;
    for (const char of vocabulary.get(from)) {
      if (!to.includes(char)) add(groups, to, char);
    }
  }

  // Retain compact groups, never individual names or raw dictionary text.
  // Two candidates need at least two independent alternatives between them.
  const rows = new Set();
  for (const [term, chars] of groups) {
    if (specific(term) && chars.size >= 4 && chars.size <= 12) rows.add([...chars].sort().join(''));
  }
  return [...rows].sort();
}

// A conventional expression can also be a well established name. Count
// independent headwords, never repeated examples under a single character.
// Keep only examples with other illustrations of the sense on both sides.
export function pairedExamples(definitions, meanings) {
  const owners = new Map();
  for (const [char, text] of Object.entries(definitions)) {
    if (!meanings.has(char)) continue;
    for (const { examples } of definitionSenses(char, text)) {
      if (examples.size < 2) continue;
      for (const pair of examples.keys()) {
        if ([...pair].every((item) => meanings.has(item))) add(owners, pair, char);
      }
    }
  }
  return [...owners.keys()].filter((pair) => owners.get(pair).size === 2).sort().join('');
}

async function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--check');
  if (args.length !== 1) throw new Error('请指定释义目录或 --download');
  const data = JSON.parse(await readFile(library, 'utf8'));
  const meanings = new Map(data.filter(({ naming }) => naming.suitable)
    .map(({ char, meanings }) => [char, meanings.modern ?? meanings.classical ?? '']));
  const definitions = await loadDefinitions(args[0]);
  const profile = {
    definitionsSha256: SOURCES.kangxi.definitionsSha256,
    meaningsSha256: createHash('sha256').update(JSON.stringify([...meanings])).digest('hex'),
    groups: buildMeaningGroups(definitions, meanings),
    pairedExamples: pairedExamples(definitions, meanings),
  };
  const json = JSON.stringify(profile, null, 2) + '\n';
  if (process.argv.includes('--check')) {
    if ((await readFile(output, 'utf8')).replaceAll('\r\n', '\n') !== json) throw new Error('释义分组有变化');
  } else {
    await writeFile(output, json);
  }
  console.log({ groups: profile.groups.length, characters: new Set(profile.groups.join('')).size });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

// Offline diagnostic for the position prior only. No project benchmark data,
// phrase guards, production profile, or individual test examples are used.
import { parseNameCorpus } from './audit-second-source-name-corpus.mjs';
import { buildLanguageProfile, loadLanguageSources, measureSentences } from './build-language-profile.mjs';
import { loadDialogues } from './lib/dialogue-corpus.mjs';

const conversation = process.argv.includes('--dialogue');
const args = process.argv.slice(2).filter((arg) => arg !== '--dialogue');
const { text, lines, allowed, folder } = await loadLanguageSources(args);
const sentences = [...new Set(lines.map((l) => l.trim()).filter(Boolean))];
const train = conversation ? sentences : sentences.filter((_, i) => i % 5 !== 0);
const dialogues = conversation ? await loadDialogues(folder) : undefined;
const validation = dialogues && await loadDialogues(folder, true,
  new Set([...dialogues.chat.turns, ...dialogues.travel.turns]));
const known = new Set(measureSentences(train).adjacent.keys());
if (dialogues) {
  for (const group of [dialogues.chat, dialogues.travel]) {
    for (const pair of measureSentences(group.lines).adjacent.keys()) known.add(pair);
  }
}
const held = measureSentences(validation
  ? [...validation.chat.lines, ...validation.travel.lines]
  : sentences.filter((_, i) => i % 5 === 0)).adjacent;
const counts = new Map();
const training = [];
const excluded = new Set();

parseNameCorpus(text, (name, gender, surname) => {
  if ([...name].length !== 2) return;
  // Keep both orders on the same side of the split.
  const [a, b] = [...name].sort().map((char) => char.codePointAt(0));
  counts.set(name, (counts.get(name) ?? 0) + 1);
  if ((a * 173 + b * 31) % 5 === 0) excluded.add(name);
  else training.push(surname + name + ',' + gender);
});
const profile = buildLanguageProfile(training.join('\n'), train, allowed, dialogues);
function positionCost(rows) {
  const slots = new Map();
  for (const row of rows) {
    for (const char of row.chars) slots.set(char, row);
  }
  return ([a, b]) => (slots.get(a)?.first ?? 0) + (slots.get(b)?.last ?? 0);
}
const written = positionCost(profile.slots);
const spoken = profile.dialogue && positionCost(profile.dialogue.positions);

// Exclude ambiguous pairs: these controls have evidence in one corpus only.
// No adjacent transition or complete name is consulted during comparison.
function eligible(pair) {
  const [a, b] = [...pair];
  return a !== b && allowed.has(a) && allowed.has(b);
}

const names = [...excluded].filter((p) => eligible(p) && !known.has(p) && counts.get(p) >= 5 && !held.has(p));
const windows = [...held.keys()].filter((p) =>
  eligible(p) && (conversation || !known.has(p)) && held.get(p) >= 2 && !counts.has(p));
const used = new Set(names.flatMap((p) => [...p]));

function compare(samples, cost) {
  const scores = names.map(cost);
  let wins = 0;
  let ties = 0;
  for (const sample of samples) {
    const other = cost(sample);
    for (const score of scores) {
      if (score < other) wins++;
      if (score === other) ties++;
    }
  }
  const total = samples.length * scores.length;
  if (!total) throw new Error('留出对照组为空');
  return { names: names.length, windows: samples.length, wins, ties, total, winRate: wins / total };
}

const shared = windows.filter((pair) => [...pair].every((char) => used.has(char)));
if (validation) {
  // Same name controls and dialogue windows for both scores. Compare the
  // position signal before clipping so the top score does not create ties.
  const combined = (pair) => Math.max(9 * written(pair), 7 * spoken(pair));
  const comparison = (test) => ({ written: compare(test, written), withDialogue: compare(test, combined) });
  console.log(JSON.stringify({
    chatTurns: validation.chat.turns.size, travelTurns: validation.travel.turns.size,
    all: comparison(windows), sharedCharacters: comparison(shared),
    unseenPairs: comparison(windows.filter((pair) => !known.has(pair))),
  }, null, 2));
} else {
  console.log({ all: compare(windows, written), sharedCharacters: compare(shared, written) });
}

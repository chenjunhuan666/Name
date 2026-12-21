import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { loadScenarios } from './lib/recommendation-scenarios.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = new URL('../src/core/recommendation/preference-model.json', import.meta.url);
const read = async (file) => JSON.parse(await readFile(new URL('../docs/naming-benchmark/' + file + '.json', import.meta.url), 'utf8'));
const round = (n) => Number(n.toFixed(6));
const gains = { poor: 0, acceptable: 1, good: 2, excellent: 3 };

// Train only on the original development side. Do not read any acceptance
// ratings, orders, votes, or follow-up reviews of a new release.
async function examples(server) {
  const { defaultScenarios } = await loadScenarios(root, server);
  const load = (file) => server.ssrLoadModule('/src/core/recommendation/' + file + '.ts');
  const { createCandidateScorer } = await load('scoring');
  const { pairContext } = await load('pairCatalog');
  const { preferenceFeatures } = await load('preferenceFeatures');
  const allowed = new Set((await read('unseen-v1/split')).development);
  const labels = new Map();
  for (const suffix of ['', '-extra', '-ranking', '-distinct', '-popularity', '-refill', '-conversation']) {
    const review = await read('recommendation-review' + suffix + '-v1');
    for (const { grade, names } of review.groups) {
      for (const name of names) {
        if (labels.has(name) && labels.get(name) !== gains[grade]) throw new Error('开发评阅不一致');
        labels.set(name, gains[grade]);
      }
    }
  }
  const rows = [];
  for (const { request, filters } of defaultScenarios) {
    if (filters.gender !== 'male') continue;
    const { surname, characters } = request;
    const scorer = createCandidateScorer({ ...request, pronunciations: request.pronunciations.filter((c) => surname.includes(c.char)) });
    const chars = new Map(characters.map((c) => [c.char, c]));
    for (const [full, grade] of labels) {
      const given = full.slice(-2);
      if (full.slice(0, -2) !== surname || !allowed.has(given)) continue;
      const [a, b] = given;
      // Avoid treating earlier female and mixed lists as male preferences.
      if (pairContext.expression(a, b) !== 'masculine' || !chars.has(a) || !chars.has(b)) continue;
      const name = scorer.verify(chars.get(a), chars.get(b))?.name;
      if (name) rows.push({ surname, given, grade, x: preferenceFeatures(name) });
    }
  }
  return rows;
}

function comparisons(rows) {
  const pairs = [];
  for (const a of rows) for (const b of rows) {
    if (a.surname === b.surname && a.grade > b.grade) pairs.push([a, b]);
  }
  return pairs;
}

// Pairwise logistic loss with L2 shrinkage. Equal mass per surname keeps
// the largest development list from dominating small ones. Features have
// bounded scales, so unseen values cannot be amplified by a tiny variance.
function fit(rows) {
  const keys = Object.keys(rows[0].x);
  // Correlation among already screened candidates must not teach the
  // model to seek less natural, more ambiguous or less attested readings.
  const positive = new Set(['naturalness', 'pronunciation', 'script', 'support', 'direction', 'fit', 'affinity', 'strength']);
  const negative = new Set(['ambiguity', 'familiarity', 'era', 'emphasis', 'shared', 'expression', 'rarity']);
  const mean = (fn) => rows.reduce((sum, row) => sum + fn(row.x), 0) / rows.length;
  const centre = keys.map((k) => mean((x) => x[k]));
  const scale = keys.map((k, i) => Math.max(0.25, Math.sqrt(mean((x) => (x[k] - centre[i]) ** 2))));
  const pairs = comparisons(rows);
  const counts = new Map();
  for (const [a] of pairs) counts.set(a.surname, (counts.get(a.surname) ?? 0) + 1);
  const differences = pairs.map(([a, b]) => ({
    d: keys.map((k, i) => (a.x[k] - b.x[k]) / scale[i]),
    mass: 1 / (counts.get(a.surname) * counts.size),
  }));
  const w = keys.map(() => 0);
  for (let step = 0; step < 80; step++) {
    const gradient = w.map((v) => -0.2 * v);
    for (const { d, mass } of differences) {
      let margin = 0;
      for (let i = 0; i < w.length; i++) margin += w[i] * d[i];
      const error = mass / (1 + Math.exp(margin));
      for (let i = 0; i < w.length; i++) gradient[i] += error * d[i];
    }
    for (let i = 0; i < w.length; i++) {
      w[i] += 0.25 * gradient[i];
      if (positive.has(keys[i])) w[i] = Math.max(0, w[i]);
      if (negative.has(keys[i])) w[i] = Math.min(0, w[i]);
    }
  }
  const weights = Object.fromEntries(keys.map((key, i) => [key, round(w[i] / scale[i])]));
  const bias = round(-keys.reduce((s, k, i) => s + weights[k] * centre[i], 0));
  return { weights, bias, names: rows.length, comparisons: pairs.length };
}

function crossCheck(rows) {
  for (const surname of new Set(rows.map((r) => r.surname))) {
    const held = rows.filter((r) => r.surname === surname);
    const exclude = new Set(held.map((r) => r.given));
    const model = fit(rows.filter((r) => r.surname !== surname && !exclude.has(r.given)));
    const score = (r) => Object.entries(model.weights).reduce((v, [k, w]) => v + r.x[k] * w, model.bias);
    const pairs = comparisons(held);
    const correct = pairs.filter(([a, b]) => score(a) > score(b)).length;
    console.log(surname, held.length, correct, '/', pairs.length);
  }
}

const server = await createServer({ root, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false } });
try {
  const rows = await examples(server);
  crossCheck(rows);
  const model = fit(rows);
  const json = JSON.stringify(model, null, 2) + '\n';
  if (process.argv[2] === '--write') await writeFile(output, json);
  else if (process.argv[2] !== '--check' || json !== (await readFile(output, 'utf8')).replaceAll('\r\n', '\n')) {
    throw new Error('开发样本与当前偏好参数不一致，请检查或显式使用 --write');
  }
  console.log(model.names, '个开发姓名，', model.comparisons, '对同姓比较');
} finally {
  await server.close();
}

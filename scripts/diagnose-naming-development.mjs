import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { loadNamingRuntime } from './lib/naming-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Deliberately no arbitrary dataset argument: this diagnostic cannot read holdout.
const splits = ['train', 'validation'];
const server = await createServer({ root, logLevel: 'error', appType: 'custom', server: { middlewareMode: true } });
try {
  const runtime = await loadNamingRuntime(root, server);
  const [{ generateNamesV3WithDiagnostics }, { generateNamesV2 }] = await Promise.all([
    server.ssrLoadModule('/src/core/naming/retrieval/index.ts'),
    server.ssrLoadModule('/src/core/naming/nameGenerator.ts'),
  ]);
  const [{ filterCharacterPool }, { selectRetrievalCandidates }, { rankNamingCharacters }, { RARITY_LIMITS }] = await Promise.all([
    server.ssrLoadModule('/src/core/naming/filters/characterFilter.ts'),
    server.ssrLoadModule('/src/core/naming/retrieval/candidateSelector.ts'),
    server.ssrLoadModule('/src/core/naming/retrieval/buckets.ts'),
    server.ssrLoadModule('/src/config/namingScore.ts'),
  ]);
  const byChar = new Map(runtime.characters.map((entry) => [entry.char, entry]));
  const classicCharacters = new Set(runtime.classicWorks.flatMap((work) => [
    ...work.lines.flatMap((line) => [...line]), ...(work.imageryNames ?? []).flatMap(({ givenName }) => [...givenName]),
  ]));
  const scenarios = [];
  const inputHashes = {};
  for (const split of splits) {
    const raw = await readFile(path.join(root, `docs/naming-benchmark/benchmark-v1.${split}.json`), 'utf8');
    const dataset = JSON.parse(raw);
    if (dataset.split !== split || dataset.status !== 'frozen') throw new Error('Expected frozen development split');
    inputHashes[split] = createHash('sha256').update(raw).digest('hex');
    for (const scenario of dataset.scenarios) {
      const options = { ...runtime, surname: scenario.surname, tendencies: scenario.fixedTendencies,
        preference: scenario.preference, limit: scenario.resultLimit };
      const traceGivenNames = scenario.candidates.map(({ givenName }) => givenName);
      const v2 = generateNamesV2(options);
      const eligible = filterCharacterPool(runtime.characters, scenario.preference);
      const eligibleSet = new Set(eligible.map(({ char }) => char));
      const ranked = rankNamingCharacters(eligible, scenario.fixedTendencies, scenario.preference);
      const selection = selectRetrievalCandidates({ characters: runtime.characters, tendencies: scenario.fixedTendencies,
        preference: scenario.preference, classicCharacters });
      const selected = new Set(selection.candidates.map(({ char }) => char));
      function characterStatus(char) {
        const entry = byChar.get(char);
        if (!entry) return { char, reason: 'not-in-runtime-library' };
        const maxRarity = RARITY_LIMITS[scenario.preference.rarityPreference];
        return { char, element: entry.element, rarity: entry.rarity, maxRarity,
          eligible: eligibleSet.has(char), selected: selected.has(char),
          singleCharacterRank: ranked.findIndex((item) => item.char === char) + 1 || null,
          assignments: selection.assignments[char] ?? [],
          reason: eligibleSet.has(char) ? selected.has(char) ? 'selected' : 'quota-cutoff'
            : entry.rarity > maxRarity ? 'rarity-preference' : 'character-hard-filter-or-exclusion' };
      }
      const models = {};
      for (const rankingModel of ['v2', 'v3']) {
        const result = generateNamesV3WithDiagnostics(options, { rankingModel, traceGivenNames });
        const candidates = scenario.candidates.map(({ givenName, expectedClass }) => ({
          givenName, expectedClass, ...result.traces[givenName],
          characterStatuses: [...givenName].map(characterStatus),
          v2FinalRank: v2.findIndex((name) => name.givenName === givenName) + 1 || null,
        }));
        const relevant = candidates.filter(({ expectedClass }) => ['excellent', 'good'].includes(expectedClass));
        const stoppedCounts = {};
        for (const candidate of relevant) stoppedCounts[candidate.stoppedAt] = (stoppedCounts[candidate.stoppedAt] ?? 0) + 1;
        const characterLossCounts = {};
        for (const candidate of relevant) {
          for (const status of candidate.characterStatuses) if (status.reason !== 'selected') {
            characterLossCounts[status.reason] = (characterLossCounts[status.reason] ?? 0) + 1;
          }
        }
        models[rankingModel] = { diagnostics: result.diagnostics, relevantCount: relevant.length, stoppedCounts, characterLossCounts, candidates };
      }
      scenarios.push({ split, id: scenario.id, models });
    }
  }
  const report = { schemaVersion: 1, evaluatedSplits: splits, holdoutRead: false, inputHashes,
    boundary: 'Tracks actual Beam/scoring/diversity stages. Existing historical Recall used selected-character reachability; do not compare these different definitions as the same metric.', scenarios };
  const output = path.join(root, 'docs/naming-benchmark/reports/repair-development-diagnostics.json');
  const serialized = `${JSON.stringify(report, null, 2)}\n`;
  if (process.argv.includes('--check')) {
    if (await readFile(output, 'utf8') !== serialized) throw new Error('Development diagnosis drift');
  } else await writeFile(output, serialized, 'utf8');
  console.log(JSON.stringify(scenarios.map(({ split, id, models }) => ({ split, id,
    v2Scorer: models.v2.stoppedCounts, v3Scorer: models.v3.stoppedCounts, characterLosses: models.v3.characterLossCounts })), null, 2));
} finally { await server.close(); }

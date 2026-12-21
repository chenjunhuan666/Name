import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { digest, loadScenarios, signature } from './lib/recommendation-scenarios.mjs';

// Collect only local deterministic fixtures. Never sample a visitor's history.
// Reviewers receive the shuffled unique names on stdout, without rank or score.
const root = fileURLToPath(new URL('../', import.meta.url));
const output = process.argv[2];
if (!output) throw new Error('Specify a new snapshot file. Existing files are never replaced.');
const server = await createServer({
  root, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false },
});
try {
  const { scenarios, visibleRecommendations } = await loadScenarios(root, server);
  const { recommendNames } = await server.ssrLoadModule('/src/core/recommendation/index.ts');
  const names = new Set();
  const cases = {};
  for (const { id, request, filters } of scenarios) {
    const result = recommendNames(request, filters.mode);
    const visible = visibleRecommendations(result.names, filters);
    const order = visible.map((name) => name.fullName);
    const preview = request.preference.includeCharacters.length === 2;
    if (!preview) for (const name of order) names.add(name);
    cases[id] = {
      surname: request.surname, preview, source: result.source, sortBy: filters.sortBy,
      sha256: signature(result, visible).sha256, order,
      modern: visible.map((name) => name.scoreBreakdown.modern),
    };
  }
  await writeFile(output, JSON.stringify({ schema: 1, cases }, null, 2) + '\n', { flag: 'wx' });
  const shuffled = [...names].sort((a, b) => digest(a).localeCompare(digest(b), 'en'));
  for (let i = 0; i < shuffled.length; i += 10) console.log(shuffled.slice(i, i + 10).join(' '));
} finally {
  await server.close();
}

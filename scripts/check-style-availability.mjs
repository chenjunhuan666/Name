import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { loadScenarios } from './lib/recommendation-scenarios.mjs';
import { families } from './lib/style-exposure.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const expected = JSON.parse(await readFile(new URL('../src/core/recommendation/style-availability.json', import.meta.url), 'utf8'));
const server = await createServer({ root, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, watch: null, hmr: false, ws: false } });
try {
  const { library, initialNameFilters, prepareRecommendation, defaultScenarios } = await loadScenarios(root, server);
  const { inspectRecommendations } = await server.ssrLoadModule('/src/core/recommendation/index.ts');
  const { classicalCues } = await server.ssrLoadModule('/src/core/recommendation/classicalReading.ts');
  const probe = families.filter((_, i) => i % 2 === 0);
  const qualifies = (name) => {
    const { modern, meaning, phonetic } = name.scoreBreakdown;
    const { spoken, context } = classicalCues(name);
    return modern >= 92 && meaning >= 90 && phonetic >= 95 && !spoken && !context;
  };
  // Both lists precede any use of the counts being verified.
  for (const style of ['自然', '温润', '中性']) {
    const counts = {};
    for (const [i, surname] of probe.entries()) for (const gender of ['male', 'female', 'all']) {
      const request = prepareRecommendation(library, surname, i < 10 ? defaultScenarios[0].request.tendencies : undefined,
        { ...initialNameFilters, gender, style });
      const { previous, alternatives } = inspectRecommendations(request).diagnostics.availability;
      const columns = [previous.slice(0, 5), previous.slice(0, 20), [...previous, ...alternatives].filter(qualifies)];
      for (const [column, names] of columns.entries()) for (const { givenName } of names) {
        (counts[givenName] ??= [0, 0, 0])[column]++;
      }
    }
    assert.deepEqual(counts, expected[style], style + ' 整名供给样本偏移');
    console.log(style, '二十姓抽样一致', Object.keys(counts).length);
  }
} finally {
  await server.close();
}

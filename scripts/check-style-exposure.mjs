import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { loadScenarios, version31Config, version32Config } from './lib/recommendation-scenarios.mjs';
import { families, styles, summarizeExposure } from './lib/style-exposure.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const expected = JSON.parse(await readFile(new URL('../src/core/recommendation/style-exposure.json', import.meta.url), 'utf8'));
const server = await createServer({ root, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, watch: null, hmr: false, ws: false } });
try {
  const { library, initialNameFilters, prepareRecommendation, defaultScenarios } = await loadScenarios(root, server);
  const load = (file) => server.ssrLoadModule('/src/core/recommendation/' + file + '.ts');
  const { inspectRecommendations, createRecommendationEngine } = await load('index');
  const { surnameFit } = await load('surnameUsage');
  const { pairContext } = await load('pairCatalog');
  const { themeFit } = await load('styleImagery');
  const { classicalCues } = await load('classicalReading');
  const { familyTransition } = await load('familyFit');
  const { surnameReadingContext } = await server.ssrLoadModule('/src/data/surnamePronunciations.ts');
  const config = version31Config(inspectRecommendations({ surname: '', characters: [] }).diagnostics.config);
  const before = createRecommendationEngine(config);
  // Sampling uses only the first column. Verify that column independently
  // from V31, then check the resulting reserve counts in the same run.
  const sampler = createRecommendationEngine({ ...config, styleDiversity: 'sample' });
  const samples = [];
  for (const surname of families) {
    for (const gender of ['male', 'female', 'all']) for (const style of styles) {
      const prepare = (chart) => prepareRecommendation(library, surname, chart, { ...initialNameFilters, gender, style });
      const request = prepare();
      const ending = surnameReadingContext(surname, request.pronunciations, true).ending;
      const baseline = [request, prepare(defaultScenarios[0].request.tendencies)].flatMap((input) =>
        before.recommend(input).names.slice(0, 5).map((n) => n.givenName));
      const reserve = sampler.recommend(request).names.map((name) => {
        const [a, b] = name.characters;
        const { modern, meaning, phonetic } = name.scoreBreakdown;
        const { spoken, context } = classicalCues(name);
        const male = pairContext.expression(a.char, b.char) === 'masculine';
        return { given: name.givenName, modern, meaning, phonetic, concern: spoken || context,
          theme: themeFit(a, b, style), family: surnameFit(surname, a.char, b.char).total,
          cadence: familyTransition(ending, a, b, 0, male, true).relative };
      });
      assert.ok(baseline.length === 10 && reserve.length >= 7);
      samples.push({ style, baseline, reserve });
    }
    console.log(surname, samples.length, '组');
  }
  assert.equal(samples.length, 360);
  assert.deepEqual(summarizeExposure(samples), expected);
  const structure = JSON.parse(await readFile(new URL('../src/core/recommendation/style-structures.json', import.meta.url), 'utf8'));
  const v32 = createRecommendationEngine(version32Config(inspectRecommendations({ surname: '', characters: [] }).diagnostics.config));
  const neutral = {};
  for (const { style, reserve } of samples) {
    if (style !== '中性') continue;
    for (const { given, modern, meaning, phonetic, concern } of reserve) {
      if (modern >= 92 && meaning >= 90 && phonetic >= 94 && !concern) neutral[given] = (neutral[given] ?? 0) + 1;
    }
  }
  assert.deepEqual(neutral, structure.neutral);
  const probe = families.filter((_, i) => i % 2 === 0);
  for (const style of ['清雅', '大气', '儒雅', '温润', '自然', '书卷', '简约', '中性']) {
    const names = [];
    for (const [i, surname] of probe.entries()) for (const gender of ['male', 'female', 'all']) {
      const request = prepareRecommendation(library, surname, i < 10 ? defaultScenarios[0].request.tendencies : undefined,
        { ...initialNameFilters, gender, style });
      names.push(...v32.recommend(request).names.slice(0, 5).map((n) => n.givenName));
    }
    assert.equal(names.length, 300);
    assert.equal(names.sort().join(''), structure.byStyle[style], style + ' V32 单字与结构样本偏移');
  }
  console.log('二十姓 V32 搭配结构与中性候选记录一致');
  console.log('四十姓的 V31 前五与 V32 备选频次一致');
} finally {
  await server.close();
}

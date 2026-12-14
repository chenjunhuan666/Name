import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { loadNamingRuntime } from './lib/naming-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = await createServer({ root, logLevel: 'error', appType: 'custom', server: { middlewareMode: true } });
try {
  const runtime = await loadNamingRuntime(root, server);
  const modules = await Promise.all([
    'benchmark', 'semanticPair', 'scorer', 'homophone', 'phonetic',
    'filters/pairFilter', 'filters/characterFilter', 'retrieval/buckets', 'retrieval/candidateSelector',
  ].map((file) => server.ssrLoadModule(`/src/core/naming/${file}.ts`)));
  const [{ calculateNamingBenchmarkMetrics }, { assessSemanticPair, assessSemanticPairRepair }, { scoreName }, { assessHomophone },
    { assessPhonetics }, { passesPairFilter }, { filterCharacterPool }, { rankNamingCharacters },
    { selectRetrievalCandidates }] = modules;
  const { createClassicPhraseIndex } = await server.ssrLoadModule('/src/core/classics/classicRepository.ts');
  const readJson = async (file) => JSON.parse(await readFile(path.join(root, file), 'utf8'));
  const thresholds = await readJson('docs/naming-benchmark/reports/thresholds-v1.ai.json');
  const train = await readJson('docs/naming-benchmark/benchmark-v1.train.json');
  const validation = await readJson('docs/naming-benchmark/benchmark-v1.validation.json');
  const byChar = new Map(runtime.characters.map((character) => [character.char, character]));
  const classicIndex = createClassicPhraseIndex(runtime.classicWorks);
  const classicCharacters = new Set(runtime.classicWorks.flatMap((work) => [
    ...work.lines.flatMap((line) => [...line]), ...(work.imageryNames ?? []).flatMap(({ givenName }) => [...givenName]),
  ]));

  function evaluate(dataset, scale) {
    const results = [];
    for (const scenario of dataset.scenarios) {
      const surname = [...scenario.surname].map((char) => runtime.pronunciations.find((entry) => entry.char === char)).filter(Boolean);
      const eligible = filterCharacterPool(runtime.characters, scenario.preference);
      const pool = scale === null ? rankNamingCharacters(eligible, scenario.fixedTendencies, scenario.preference).slice(0, 240)
        : selectRetrievalCandidates({ characters: runtime.characters, tendencies: scenario.fixedTendencies,
          preference: scenario.preference, classicCharacters }).candidates;
      const selected = new Set(pool.map(({ char }) => char));
      for (const judgement of scenario.candidates) {
        const [first, second] = [...judgement.givenName].map((char) => byChar.get(char));
        const legacy = assessSemanticPair(first, second);
        // Experiment isolates semantic evidence from style inference and removes
        // duplicate modern-aesthetic role rewards. No per-name overrides.
        const semantic = scale === null ? legacy : assessSemanticPairRepair(first, second, scale);
        const homophone = assessHomophone(surname.map(({ pinyin }) => pinyin), [first.pinyin, second.pinyin]);
        const phonetic = assessPhonetics([...surname, first, second]);
        const passedHardFilter = passesPairFilter(first, second, legacy) && homophone.safe;
        const retrieved = passedHardFilter && selected.has(first.char) && selected.has(second.char)
          && passesPairFilter(first, second, legacy, scenario.preference);
        const score = scoreName({ characters: [first, second], tendencies: scenario.fixedTendencies,
          phonetic, homophone, surnameStrokes: surname.map(({ strokes }) => strokes).filter(Number.isFinite),
          classic: classicIndex.get(judgement.givenName), semantic }).score;
        results.push({ scenarioId: scenario.id, givenName: judgement.givenName, score, passedHardFilter, retrieved });
      }
    }
    return calculateNamingBenchmarkMetrics(dataset.scenarios, results);
  }
  function gate(current, baseline) {
    const regressions = thresholds.noRegressionMetrics.filter((key) => current[key] < baseline[key]);
    const improvements = thresholds.mustImproveOneOf.filter((key) => current[key] - baseline[key] >= thresholds.strictImprovementDelta);
    return { passed: !regressions.length && improvements.length > 0, regressions, improvements };
  }
  const baseline = { train: evaluate(train, null), validation: evaluate(validation, null) };
  const trials = [0.5, 1, 1.5, 2].map((scale) => {
    const metrics = evaluate(train, scale);
    return { scale, metrics, gate: gate(metrics, baseline.train) };
  });
  const selected = trials.filter((trial) => trial.gate.passed).sort((a, b) =>
    b.metrics.ndcg20 - a.metrics.ndcg20 || b.metrics.pairwiseAccuracy - a.metrics.pairwiseAccuracy || a.scale - b.scale)[0];
  const validationMetrics = selected ? evaluate(validation, selected.scale) : null;
  const validationGate = selected ? gate(validationMetrics, baseline.validation) : null;
  const { generateNamesV3WithDiagnostics } = await server.ssrLoadModule('/src/core/naming/retrieval/index.ts');
  const generation = selected?.scale === 1 ? train.scenarios.map((scenario) => {
    const options = { ...runtime, surname: scenario.surname, tendencies: scenario.fixedTendencies,
      preference: scenario.preference, limit: scenario.resultLimit };
    const first = generateNamesV3WithDiagnostics(options, { rankingModel: 'repair' });
    const second = generateNamesV3WithDiagnostics(options, { rankingModel: 'repair' });
    return { id: scenario.id, count: first.names.length, requested: scenario.resultLimit,
      deterministic: first.diagnostics.resultSignature === second.diagnostics.resultSignature,
      signature: first.diagnostics.resultSignature };
  }) : [];
  const generationPassed = generation.length === train.scenarios.length && generation.every((entry) =>
    entry.count === entry.requested && entry.deterministic);
  const report = { schemaVersion: 1, holdoutRead: false,
    candidate: 'meaning-only semantic roles; single meaning contribution; V2 hard-filter and weights retained',
    selectionPolicy: 'Four scales predeclared; choose on train only with seven metrics non-regressing, then validate the single selected scale. No retry on holdout.',
    baseline, trials, selectedScale: selected?.scale ?? null, validationMetrics, validationGate,
    generation, generationPassed,
    readyForIndependentHoldout: Boolean(validationGate?.passed && generationPassed) };
  await writeFile(path.join(root, 'docs/naming-benchmark/reports/repair-calibration.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
} finally { await server.close(); }

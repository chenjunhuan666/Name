import { readFile, writeFile, access } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { createServer } from 'vite';
import { createRepairEvaluator, gate, modelHashes, sha256 } from './lib/naming-repair-evaluation.mjs';

const root = process.cwd();
const directory = 'docs/naming-benchmark';
const output = `${directory}/reports/repair-holdout-result.json`;
const read = async (file) => {
  const raw = await readFile(file, 'utf8');
  return { value: JSON.parse(raw), hash: sha256(raw) };
};
const protocol = await read(`${directory}/reports/repair-protocol.json`);
const development = await read(`${directory}/reports/repair-calibration.json`);
const currentHashes = await modelHashes(root);
if (JSON.stringify(currentHashes) !== JSON.stringify(protocol.value.modelHashes) ||
    development.hash !== protocol.value.developmentSha256) throw new Error('Frozen implementation/development drift');

if (process.argv.includes('--check')) {
  const { value: report } = await read(output);
  const dataset = await read(`${directory}/repair-holdout.json`);
  const { payloadSha256, ...payload } = report;
  if (sha256(JSON.stringify(payload)) !== payloadSha256 || report.protocolSha256 !== protocol.hash ||
      report.datasetSha256 !== dataset.hash || report.evaluationCount !== 1) throw new Error('Holdout result integrity failed');
  console.log(`Report intact; no holdout rerun; admission=${report.summary.admissionPassed}.`);
} else {
  const developmentOnly = process.argv.includes('--development-check');
  if (!developmentOnly && !process.argv.includes('--evaluate-once')) throw new Error('Use --development-check, --evaluate-once or --check');
  if (!developmentOnly && process.version !== 'v22.22.3') throw new Error('Frozen runtime is Node 22.22.3');
  const server = await createServer({ root, logLevel: 'error', appType: 'custom', server: { middlewareMode: true } });
  try {
    const { evaluate, runtime } = await createRepairEvaluator(root, server);
    // Cross-check the evaluation harness against the already frozen development
    // report before opening any holdout labels.
    for (const split of ['train', 'validation']) {
      const dataset = await read(`${directory}/benchmark-v1.${split}.json`);
      const baseline = evaluate(dataset.value, 'v2').metrics;
      const candidate = evaluate(dataset.value, 'repair').metrics;
      const expected = split === 'train' ? development.value.trials.find(({ scale }) => scale === 1).metrics : development.value.validationMetrics;
      if (JSON.stringify(baseline) !== JSON.stringify(development.value.baseline[split]) ||
          JSON.stringify(candidate) !== JSON.stringify(expected)) throw new Error(`Evaluation harness differs on ${split}`);
    }
    console.log('Frozen development metrics reproduced by the formal evaluation harness.');
    if (!developmentOnly) {
      if (await access(output).then(() => true, () => false)) throw new Error('Holdout already evaluated; use --check');
      // Exclusive start marker forbids automatic retries even after a crash.
      await writeFile(`${directory}/reports/repair-holdout-started.json`, JSON.stringify({ startedAt: new Date().toISOString(), protocolSha256: protocol.hash }), { flag: 'wx' });
      const dataset = await read(`${directory}/repair-holdout.json`);
      if (dataset.value.status !== 'frozen' || dataset.value.sourceHashes.protocol !== protocol.hash ||
          dataset.value.sourceHashes.queue !== protocol.value.queueSha256) throw new Error('Holdout not bound to protocol');
      for (const slot of ['a', 'b', 'final']) {
        const review = await read(`${directory}/reports/repair-holdout-review-${slot}.json`);
        if (review.hash !== dataset.value.sourceHashes[slot]) throw new Error('Review drift after freeze');
      }
      const baseline = evaluate(dataset.value, 'v2');
      const candidate = evaluate(dataset.value, 'repair');
      const qualityGate = gate(candidate.metrics, baseline.metrics, protocol.value.thresholds);
      const [{ generateNamesV2 }, { generateNamesV3WithDiagnostics }] = await Promise.all([
        server.ssrLoadModule('/src/core/naming/nameGenerator.ts'), server.ssrLoadModule('/src/core/naming/retrieval/index.ts'),
      ]);
      const generation = [];
      const p95 = (values) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
      for (const scenario of dataset.value.scenarios) {
        const options = { ...runtime, surname: scenario.surname, tendencies: scenario.fixedTendencies,
          preference: scenario.preference, limit: scenario.resultLimit };
        const timings = { v2: [], repair: [] };
        const hashes = { v2: new Set(), repair: new Set() };
        let complete = true;
        for (let run = -3; run < 30; run += 1) {
          for (const model of run % 2 === 0 ? ['v2', 'repair'] : ['repair', 'v2']) {
            const started = performance.now();
            const names = model === 'v2' ? generateNamesV2(options) : generateNamesV3WithDiagnostics(options, { rankingModel: 'repair' }).names;
            const elapsed = performance.now() - started;
            if (run >= 0) {
              timings[model].push(elapsed);
              hashes[model].add(sha256(JSON.stringify(names.map(({ givenName, score }) => ({ givenName, score })))));
              if (model === 'repair' && names.length !== scenario.resultLimit) complete = false;
            }
          }
        }
        const traced = generateNamesV3WithDiagnostics(options, { rankingModel: 'repair', traceGivenNames: scenario.candidates.map(({ givenName }) => givenName) });
        const relevant = scenario.candidates.filter(({ expectedClass }) => ['excellent', 'good'].includes(expectedClass));
        const actualRelevantReturned = relevant.filter(({ givenName }) => traced.traces[givenName]?.stoppedAt === 'returned').length;
        generation.push({ id: scenario.id, timings, v2P95Ms: p95(timings.v2), repairP95Ms: p95(timings.repair),
          deterministic: hashes.v2.size === 1 && hashes.repair.size === 1, complete,
          outputHashes: { v2: [...hashes.v2][0], repair: [...hashes.repair][0] },
          relevantLabelCount: relevant.length, actualRelevantReturned, traces: traced.traces });
        console.log(`Holdout scenario completed: ${scenario.id}, 30 alternating measurement pairs.`);
      }
      const total = (key) => generation.reduce((sum, item) => sum + item[key], 0);
      const performancePassed = total('repairP95Ms') <= total('v2P95Ms');
      const generationPassed = generation.every(({ deterministic, complete }) => deterministic && complete);
      const summary = { qualityPassed: qualityGate.passed, performancePassed, generationPassed,
        admissionPassed: qualityGate.passed && performancePassed && generationPassed,
        v2P95TotalMs: total('v2P95Ms'), repairP95TotalMs: total('repairP95Ms'),
        productionSwitched: false, rejectClassCovered: Boolean(dataset.value.classCounts.reject) };
      const report = { schemaVersion: 1, evaluatedAt: new Date().toISOString(), evaluationCount: 1,
        protocolSha256: protocol.hash, datasetSha256: dataset.hash,
        evaluatorSha256: sha256(await readFile('scripts/run-naming-repair-holdout.mjs')),
        runtime: process.version, baseline, candidate,
        metricDeltas: Object.fromEntries(Object.keys(candidate.metrics).map((key) => [key, Math.round((candidate.metrics[key] - baseline.metrics[key]) * 10000) / 10000])),
        qualityGate, generation, summary,
        evidenceBoundary: 'AI-only proxy metrics; selected-character reachability is not actual top-20 recall. Absent reject labels mean safety is not established. No automatic production switch.' };
      report.payloadSha256 = sha256(JSON.stringify(report));
      await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
      console.log(JSON.stringify({ metricDeltas: report.metricDeltas, qualityGate, summary }, null, 2));
      if (!summary.admissionPassed) process.exitCode = 1;
    }
  } finally { await server.close(); }
}

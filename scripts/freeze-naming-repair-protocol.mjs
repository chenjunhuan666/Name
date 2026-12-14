import { readFile, writeFile } from 'node:fs/promises';
import { modelHashes, sha256 } from './lib/naming-repair-evaluation.mjs';

const developmentRaw = await readFile('docs/naming-benchmark/reports/repair-calibration.json', 'utf8');
const development = JSON.parse(developmentRaw);
if (!development.readyForIndependentHoldout || development.selectedScale !== 1) throw new Error('Development candidate is not ready');
const thresholdsRaw = await readFile('docs/naming-benchmark/reports/thresholds-v1.ai.json', 'utf8');
const queueRaw = await readFile('docs/naming-benchmark/repair-holdout.review-queue.json', 'utf8');
const protocol = { schemaVersion: 1, frozenAt: new Date().toISOString(), status: 'frozen-before-review-results',
  candidate: 'repair', roleScale: 1, modelHashes: await modelHashes(process.cwd()),
  developmentSha256: sha256(developmentRaw), queueSha256: sha256(queueRaw), thresholdsSha256: sha256(thresholdsRaw),
  thresholds: JSON.parse(thresholdsRaw),
  admission: { quality: 'Seven frozen proxy metrics non-regressing; at least one core metric improves by 0.0001.',
    generation: 'Every scenario returns 20 names with identical repeated output hashes.',
    performance: 'Node 22.22.3 same-process alternating measurements, 3 warmup pairs + 30 pairs per scenario; total candidate p95 no higher than V2.',
    singleEvaluation: true },
  boundaries: ['AI-only, not human review.', 'Reachability recall is historical selected-character coverage, not final top-20 recall; actual output traces are supplementary.',
    'No label edits or parameter tuning after reading holdout.', 'No automatic production switch or deployment.'] };
await writeFile('docs/naming-benchmark/reports/repair-protocol.json', `${JSON.stringify(protocol, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
console.log('Repair model and admission contract frozen before review results.');

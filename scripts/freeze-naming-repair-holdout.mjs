import { readFile, writeFile } from 'node:fs/promises';
import { sha256 } from './lib/naming-repair-evaluation.mjs';

const directory = 'docs/naming-benchmark';
const read = async (file) => {
  const raw = await readFile(`${directory}/${file}`, 'utf8');
  return { value: JSON.parse(raw), hash: sha256(raw) };
};
const [queue, a, b, final, protocol, v1, v2] = await Promise.all([
  'repair-holdout.review-queue.json', 'reports/repair-holdout-review-a.json',
  'reports/repair-holdout-review-b.json', 'reports/repair-holdout-review-final.json',
  'reports/repair-protocol.json', 'benchmark-v1.review-queue.json', 'benchmark-v2.holdout.review-queue.json',
].map(read));
if (queue.hash !== protocol.value.queueSha256 || queue.value.candidates.length !== 60) throw new Error('Review queue differs from frozen protocol');
const classes = new Set(['excellent', 'good', 'acceptable', 'poor', 'reject']);
const identities = new Map(queue.value.candidates.map((entry) => [entry.id, entry]));
const priorGroups = new Set([...v1.value.candidates, ...v2.value.candidates].map(({ leakageGroupId }) => leakageGroupId));
const reviewerIds = new Set();
const maps = [a, b, final].map(({ value }) => {
  if (!value.nonHuman || value.status !== 'ai-advisory-only' || !value.reviewerId?.startsWith('ai-') ||
      reviewerIds.has(value.reviewerId) || value.entries.length !== 60) throw new Error('Invalid independent AI review');
  reviewerIds.add(value.reviewerId);
  const map = new Map();
  for (const entry of value.entries) {
    const identity = identities.get(entry.id);
    if (!identity || map.has(entry.id) || entry.name !== identity.surname + identity.givenName ||
        entry.scenarioId !== identity.scenarioId || !classes.has(entry.proposedClass) || !entry.reason?.trim() ||
        !entry.tags?.length || ![true, false, null].includes(entry.proposedHardFilter) ||
        (entry.proposedHardFilter === null && !entry.factGap?.trim()) ||
        (entry.proposedClass === 'reject' && entry.proposedHardFilter !== true)) throw new Error(`Invalid review entry ${entry.id}`);
    map.set(entry.id, entry);
  }
  return map;
});
const classCounts = {};
let factGapCount = 0;
const scenarios = queue.value.scenarios.map((scenario) => ({ ...scenario,
  candidates: queue.value.candidates.filter(({ scenarioId }) => scenarioId === scenario.id).map((candidate) => {
    if (priorGroups.has(candidate.leakageGroupId)) throw new Error(`Holdout leakage ${candidate.id}`);
    const entry = maps[2].get(candidate.id);
    const gaps = [...new Set(maps.map((map) => map.get(candidate.id).factGap).filter((gap) => gap?.trim()))];
    if (!entry.adjudication?.trim()) throw new Error('Adjudication rationale missing');
    classCounts[entry.proposedClass] = (classCounts[entry.proposedClass] ?? 0) + 1;
    if (gaps.length) factGapCount += 1;
    return { givenName: candidate.givenName, expectedClass: entry.proposedClass, tags: entry.tags,
      reasons: [entry.reason, entry.adjudication], shouldPassHardFilter: entry.proposedHardFilter !== true,
      reviewProtocol: 'ai-only-repair-v1', sourceCandidateId: candidate.id,
      reviewerIds: [a.value.reviewerId, b.value.reviewerId], adjudicated: true, adjudicatedBy: final.value.reviewerId,
      hardFilterEvidence: entry.proposedHardFilter === true ? 'explicit-risk' : entry.proposedHardFilter === null ? 'conservative-no-clear-risk' : 'ai-reviewed-no-risk',
      ...(gaps.length ? { factGap: gaps.join('；') } : {}), leakageGroupId: candidate.leakageGroupId };
  }),
}));
if (scenarios.some(({ candidates }) => candidates.length !== 12)) throw new Error('Expected 12 candidates per scenario');
const dataset = { schemaVersion: 1, benchmarkVersion: queue.value.benchmarkVersion, reviewProtocol: 'ai-only-repair-v1',
  sourceReviewSha256: final.hash, sourceHashes: { queue: queue.hash, a: a.hash, b: b.hash, final: final.hash, protocol: protocol.hash },
  split: 'holdout', status: 'frozen', classCounts, factGapCount,
  evidenceBoundary: '60 independent AI-only ratings. Absent classes are reported, never fabricated; absent reject cases do not establish hard-risk safety.', scenarios };
const serialized = `${JSON.stringify(dataset, null, 2)}\n`;
const output = `${directory}/repair-holdout.json`;
if (process.argv.includes('--check')) {
  if (await readFile(output, 'utf8') !== serialized) throw new Error('Frozen holdout drift');
} else await writeFile(output, serialized, { encoding: 'utf8', flag: 'wx' });
console.log(JSON.stringify({ count: 60, classCounts, factGapCount, zeroHistoricalGroupOverlap: true }));

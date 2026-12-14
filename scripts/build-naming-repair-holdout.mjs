import { createHash } from 'node:crypto';
import { readFile, writeFile, access } from 'node:fs/promises';

const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
const directory = 'docs/naming-benchmark';
const output = `${directory}/repair-holdout.review-queue.json`;
// Only identities from historical queues are used for leakage exclusion.
// No previous holdout labels, scores or model outputs are read.
const [v1, v2, source, development] = await Promise.all([
  readJson(`${directory}/benchmark-v1.review-queue.json`),
  readJson(`${directory}/benchmark-v2.holdout.review-queue.json`),
  readJson('public/data/characters/recommended-v2.json'),
  readJson(`${directory}/reports/repair-calibration.json`),
]);
if (!development.readyForIndependentHoldout) throw new Error('Development is not ready');
const forbidden = new Set([...v1.candidates, ...v2.candidates].map(({ leakageGroupId }) => leakageGroupId));
const characters = source.filter(({ naming }) => naming.suitable).sort((a, b) =>
  b.naming.usageScore - a.naming.usageScore || a.naming.rarity - b.naming.rarity || a.char.localeCompare(b.char, 'zh-CN'));
const candidates = [];
for (let index = 0; index < 60; index += 1) {
  const scenario = v2.scenarios[index % 5];
  const start = index < 20 ? 0 : index < 40 ? 300 : 1200;
  const length = Math.min(600, characters.length - start);
  for (let attempt = 0; ; attempt += 1) {
    if (attempt >= 2000) throw new Error('Unable to find independent pair');
    const first = characters[start + (index * 37 + attempt * 19 + 1103) % length];
    const second = characters[start + (index * 47 + attempt * 23 + 1301) % length];
    const givenName = first.char + second.char;
    const leakageGroupId = [...givenName].sort().join('');
    if (first.char === second.char || forbidden.has(leakageGroupId)) continue;
    forbidden.add(leakageGroupId);
    candidates.push({ id: `repair-holdout-${String(index + 1).padStart(3, '0')}`, scenarioId: scenario.id,
      surname: scenario.surname, givenName, leakageGroupId,
      samplingStratum: index < 20 ? 'common' : index < 40 ? 'balanced' : 'distinctive',
      characters: [first, second].map((entry) => ({ char: entry.char, pinyin: entry.pinyin,
        meaning: entry.meanings.modern ?? entry.meanings.classical, rarity: entry.naming.rarity,
        gender: entry.naming.gender, styles: entry.naming.styleTags })),
    });
    break;
  }
}
const packet = { schemaVersion: 1, benchmarkVersion: 'repair-2026-09-27', status: 'source-queue-frozen',
  protocol: 'ai-only-repair-v1', sampling: 'Predeclared deterministic stratified sample; 60 pairs, 12 per scenario; no score-based sampling.',
  evidenceBoundary: 'AI-only judgements, not human review. Read only this packet and benchmark-rules.md; do not read previous labels, model scores or other reviewers.',
  scenarios: v2.scenarios, candidates };
const serialized = `${JSON.stringify(packet, null, 2)}\n`;
if (process.argv.includes('--check')) {
  if (await readFile(output, 'utf8') !== serialized) throw new Error('Frozen review queue drift');
} else {
  if (await access(output).then(() => true, () => false)) throw new Error('Review queue already exists; use --check');
  await writeFile(output, serialized, 'utf8');
}
console.log(`60 independent pairs; zero unordered-pair overlap with both historical queues; SHA256 ${createHash('sha256').update(serialized).digest('hex')}`);

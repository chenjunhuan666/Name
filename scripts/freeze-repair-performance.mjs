import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const nodeFile = 'docs/releases/repair-performance-baseline-node22.json';
const browserFile = 'docs/releases/repair-browser-baseline.json';
const nodeRaw = await readFile(nodeFile, 'utf8');
const browserRaw = await readFile('output/playwright/repair-browser-baseline.raw', 'utf8');
const node = JSON.parse(nodeRaw);
const browser = JSON.parse(browserRaw.trim());
const baseline = { ...browser, sourceCommit: '531fa140249b48430bb8a2cd4f4d56bfd60c0d21',
  provenance: 'Original dist before repair, same local machine and preview port. Measurements include all runs; no outlier removal.' };
const archivedBrowser = `${JSON.stringify(baseline, null, 2)}\n`;
const output = 'docs/releases/repair-performance-contract.json';
const contract = { schemaVersion: 1, status: 'frozen-before-candidate-measurement', frozenAt: new Date().toISOString(),
  baselineCommit: baseline.sourceCommit, runtime: node.runtime, browserEnvironment: browser.environment,
  samples: { nodeWarmup: 3, nodeMeasured: 30, browserPerScenario: 10 },
  policy: 'Every same-environment p95 must be no slower than its V2 baseline; output hashes unchanged; zero browser errors or failed samples. No tolerance or outlier removal.',
  baselineHashes: { [nodeFile]: hash(nodeRaw), [browserFile]: hash(archivedBrowser) },
  algorithmP95Limits: Object.fromEntries(node.scenarios.map((scenario) => [scenario.id, scenario.optimized.p95Ms])),
  browserP95Limits: { cold: browser.cold.routeReady.p95Ms, hot: browser.hot.routeReady.p95Ms,
    recommendationReady: browser.recommendationReady.p95Ms },
  directionalTargets: { desktopMs: 300, mobileMs: 800 },
  evidenceBoundary: 'Relative non-regression gate for the current V2 production repair. Absolute targets remain separately reported; synthetic 2500/3000 cases are capacity-only. Not a V3 model admission or a real phone result.' };
await writeFile(browserFile, archivedBrowser, { encoding: 'utf8', flag: 'wx' });
await writeFile(output, `${JSON.stringify(contract, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
console.log('V2 baseline and performance thresholds frozen before candidate measurements.');

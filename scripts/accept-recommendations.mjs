import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { loadNamingRuntime } from './lib/naming-runtime.mjs';
import { digest } from './lib/recommendation-scenarios.mjs';
import { acceptanceProtocol, acceptanceReport, reviewQueue } from './lib/recommendation-acceptance.mjs';
import { measureVariety } from './lib/recommendation-variety.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const base = new URL('../docs/naming-benchmark/', import.meta.url);
const protocol = acceptanceProtocol(process.argv[3]);
if (protocol.version === 'unseen-v1' || protocol.version.startsWith('masculine-')) {
  throw new Error('请使用 scripts/accept-unseen.mjs 检查双重留出批次');
}
const fullOrder = Boolean(protocol.contexts || protocol.paired);
const acceptanceCases = protocol.lists;
const file = (key) => new URL(protocol.version + '/' + key + '.json', base);
const read = async (path) => JSON.parse(await readFile(path, 'utf8'));
const save = (key, data) => writeFile(file(key), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const rankingDigest = async () => digest(await Promise.all(['index', 'finalRanking', 'selectNames', 'naturalness']
  .map(async (module) => (await readFile(new URL('../src/core/recommendation/' + module + '.ts', import.meta.url), 'utf8'))
    .replaceAll('\r\n', '\n'))));
async function implementationDigest() {
  if (!fullOrder) return rankingDigest();
  const directory = new URL('../src/core/recommendation/', import.meta.url);
  const modules = (await readdir(directory)).filter((name) => /\.(ts|json)$/u.test(name) && !name.endsWith('.test.ts'));
  modules.push('../naming/phonetic.ts', '../scoreWeights.ts', '../../config/namingScore.ts');
  return digest(await Promise.all(modules.sort().map(async (name) =>
    [name, (await readFile(new URL(name, directory), 'utf8')).replaceAll('\r\n', '\n')])));
}
const run = process.argv[2];
if (process.argv.length !== 4 || !['--baseline', '--freeze', '--queue', '--evaluate', '--check'].includes(run)) {
  throw new Error('Expected --baseline, --freeze, --queue, --evaluate or --check');
}

async function capture() {
  const server = await createServer({
    root, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false },
  });
  try {
    const load = (module) => server.ssrLoadModule('/src/core/' + module + '.ts');
    const library = await loadNamingRuntime(root, server);
    const data = fullOrder && digest(library);
    const { BAZI_GOLDEN_CASES } = await load('bazi/goldenCases');
    const { analyzeBazi } = await load('bazi/strengthAnalysis');
    const { initialNameFilters, prepareRecommendation, visibleRecommendations } = await load('recommendation/presentation');
    const { recommendNames, inspectRecommendations, createRecommendationEngine } = await load('recommendation/index');
    const engine = protocol.paired
      ? createRecommendationEngine({ dynamicRetrieval: false, rankingModel: 'v2', pairedRanking: run === '--freeze' })
      : { recommend: recommendNames, inspect: inspectRecommendations };
    const { evaluateRecommendations } = await load('recommendation/quality');
    const { splitPinyin } = await load('naming/phonetic');
    const cases = {};
    for (const { id, surname, gender, chart } of acceptanceCases) {
      const filters = { ...initialNameFilters, gender };
      const tendencies = analyzeBazi(BAZI_GOLDEN_CASES[chart].bazi).namingTendencies;
      const request = prepareRecommendation(library, surname, tendencies, filters);
      const result = engine.recommend(request);
      const display = visibleRecommendations(result.names, filters);
      const diagnostics = engine.inspect(request);
      const check = evaluateRecommendations(request, diagnostics, filters);
      if (result.source !== 'everyday' || result.names.length !== 60 || digest(display) !== digest(check.visible)) {
        throw new Error('验收没有按预定条件生成 ' + id);
      }
      // Baseline is the admitted order before the final reranker. Rebuild
      // that order from the actual selector, never a previous review queue.
      const byName = new Map(result.names.map((name) => [name.givenName, name]));
      const visible = !fullOrder && run === '--baseline'
        ? diagnostics.diagnostics.rows.map((row) => byName.get(row.givenName)) : display;
      cases[id] = {
        ...(fullOrder && { input: digest({ data, surname, filters, tendencies }) }),
        order: visible.slice(0, protocol.top).map((name) => name.fullName),
        pool: digest(result.names.map(({ fullName, scoreBreakdown }) => [fullName, scoreBreakdown]).sort()),
        variety: measureVariety(visible, splitPinyin), violations: check.violations.length,
      };
    }
    return { protocol: digest(protocol), cases };
  } finally {
    await server.close();
  }
}

const sample = await read(new URL('recommendation-sample-v1.json', base));
const known = new Set(Object.values(sample.cases).map(({ surname }) => surname));
if (protocol.paired && (run === '--baseline' || run === '--freeze')) {
  const files = await readdir(new URL(protocol.version + '/', base)).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  });
  if (files.includes('frozen.json') || files.includes('baseline.json') && run === '--baseline') {
    throw new Error('该批次已经封存，禁止重跑');
  }
}
if (fullOrder) {
  // Additional surnames used for exploratory checks before this round.
  for (const surname of '马 董 叶 顾 白 段 夏 任 安 方 东方 司徒 金 杜 史'.split(' ')) known.add(surname);
}
if (acceptanceCases.some(({ surname }) => known.has(surname))) throw new Error('验收姓氏进入了开发场景');
if (run === '--baseline') {
  await mkdir(new URL(protocol.version + '/', base), { recursive: true });
  await save('baseline', { ...(fullOrder && { implementation: await implementationDigest() }), ...await capture() });
  console.log('原始排序已封存', acceptanceCases.length);
} else {
  const before = await read(file('baseline'));
  if (run === '--freeze') {
    const after = { baseline: digest(before), implementation: await implementationDigest(), ...await capture() };
    reviewQueue(before, after, protocol);
    await save('frozen', after);
    console.log('新排序已封存', digest(after));
  } else {
    const after = await read(file('frozen'));
    if (run === '--queue') {
      const queue = reviewQueue(before, after, protocol);
      console.log('frozen', digest(after), 'queue', digest(queue));
      if (protocol.paired) queue.forEach(([a, b], i) => console.log(i + 1, a, b));
      else for (let i = 0; i < queue.length; i += 10) console.log(queue.slice(i, i + 10).join(' '));
    } else {
      // Report verification is deliberately offline. It never offers live
      // feedback from a consumed acceptance set to a later candidate.
      const development = new Set();
      for (const path of ['recommendation-review-v1.json', 'recommendation-review-extra-v1.json',
        'recommendation-review-ranking-v1.json', ...(fullOrder ? ['recommendation-review-distinct-v1.json',
          'recommendation-review-popularity-v1.json', 'recommendation-review-refill-v1.json',
          'recommendation-review-conversation-v1.json'] : [])]) {
        const batch = await read(new URL(path, base));
        for (const group of batch.groups) for (const name of group.names) development.add(name);
      }
      const report = acceptanceReport(before, after, await read(file('review')), development, protocol);
      if (run === '--evaluate') {
        if (after.implementation !== await implementationDigest()) throw new Error('封存后排序实现已变化');
        await save('report', report);
      } else if (digest(report) !== digest(await read(file('report')))) {
        throw new Error('验收记录不匹配');
      }
      console.log({ unique: report.unique, base: report.base, current: report.current, paired: report.paired,
        criteria: report.criteria, passed: report.passed });
      if (run === '--evaluate' && !report.passed) process.exitCode = 1;
    }
  }
}

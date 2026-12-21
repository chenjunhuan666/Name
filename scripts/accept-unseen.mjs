import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { loadScenarios, digest } from './lib/recommendation-scenarios.mjs';
import { acceptanceProtocol } from './lib/recommendation-acceptance.mjs';
import { splitCatalogue, unseenQueue, unseenReport } from './lib/unseen-review.mjs';
import { reserveSpellings, masculineQueue, preferenceQueue, masculineReport } from './lib/masculine-review.mjs';

const protocol = acceptanceProtocol(process.argv[3] ?? 'unseen-v1');
const masculine = protocol.version.startsWith('masculine-');
const priorMasculine = { 'masculine-v2': 'masculine-v1', 'masculine-v3': 'masculine-v2' }[protocol.version];
if (!masculine && protocol.version !== 'unseen-v1') throw new Error('未知双重留出协议');
const queueFor = masculine ? masculineQueue : unseenQueue;
const base = new URL('../docs/naming-benchmark/', import.meta.url);
const batch = new URL(protocol.version + '/', base);
const root = fileURLToPath(new URL('../', import.meta.url));
const read = async (name, dir = batch) => JSON.parse(await readFile(new URL(name + '.json', dir), 'utf8'));
const save = (name, data) => writeFile(new URL(name + '.json', batch), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const run = process.argv[2];

async function implementation() {
  const dir = new URL('../src/core/recommendation/', import.meta.url);
  const files = (await readdir(dir)).filter((f) => /\.(ts|json)$/u.test(f) && !f.endsWith('.test.ts'));
  if (masculine) files.push('../../../scripts/lib/masculine-review.mjs');
  if (protocol.version === 'masculine-v3') files.push('../../../scripts/fit-masculine-preference.mjs');
  files.push('../naming/phonetic.ts', '../scoreWeights.ts', '../../config/namingScore.ts',
    '../../../scripts/lib/unseen-review.mjs', '../../../scripts/accept-unseen.mjs');
  return digest(await Promise.all(files.sort().map(async (f) =>
    [f, (await readFile(new URL(f, dir), 'utf8')).replaceAll('\r\n', '\n')])));
}

async function freshPartition() {
  const prior = priorMasculine ?? 'unseen-v1';
  const previous = await read(prior + '/split', base);
  const first = await read(prior + '/baseline', base);
  const trial = await read(prior + '/frozen', base);
  const surnames = [...previous.surnames, ...acceptanceProtocol(prior).lists.map(({ surname }) => surname)];
  if (protocol.lists.some(({ surname }) => surnames.includes(surname))) throw new Error('历史姓氏重复');
  const snapshots = [first, trial.admission, trial.orderOnly, trial.ordering];
  if (priorMasculine) snapshots.push(trial.fit);
  // Additional examples inspected since the last split. These exclusions
  // belong exclusively to the evaluator, never to the engine.
  const inspected = '心如 奕帆 思扬 晓睿 可宁 可卿 念慈 佳芸 楚卿 昭敏 冠楠 明周 思瑾 书敏 雨桐 宇彤 佳宁 依宁 俊祺 修敏'.split(' ');
  const held = reserveSpellings(previous, snapshots, inspected);
  return { protocol: digest(protocol), previous: digest(previous), snapshots: snapshots.map(digest), surnames, held };
}

async function partition(runtime, load, engine) {
  if (masculine) return freshPartition();
  const known = new Set();
  const surnames = new Set('马 董 叶 顾 白 段 夏 任 安 方 东方 司徒 金 杜 史 江 高'.split(' '));
  const remember = (names) => names.forEach((name) => known.add(name.slice(-2)));
  const reviews = (await readdir(base)).filter((f) => /^recommendation-review.*-v1\.json$/u.test(f));
  for (const path of reviews) {
    for (const { names } of (await read(path.slice(0, -5), base)).groups) {
      remember(names);
      for (const name of names) surnames.add(name.slice(0, -2));
    }
  }
  for (const version of ['everyday-v1', 'everyday-v2', 'everyday-v3', 'conversation-v1', 'paired-v1']) {
    for (const { surname } of acceptanceProtocol(version).lists) surnames.add(surname);
    for (const stage of ['baseline', 'frozen']) {
      for (const { order } of Object.values((await read(version + '/' + stage, base)).cases)) remember(order);
    }
  }
  for (const stage of ['train', 'validation']) {
    for (const { surname, candidates } of (await read('benchmark-v1.' + stage, base)).scenarios) {
      surnames.add(surname);
      remember(candidates.map((n) => n.givenName));
    }
  }
  // Exclude named examples and test fixtures, including three-character
  // full names. Do not open unused benchmark holdouts.
  for (const file of ['../src/core/recommendation/recommendation.test.ts', './lib/recommendation-scenarios.mjs', '../README.md']) {
    const text = await readFile(new URL(file, import.meta.url), 'utf8');
    for (const hit of text.matchAll(/(?=(\p{Script=Han}{2}))/gu)) known.add(hit[1]);
  }
  const { analyzeBazi } = await load('bazi/strengthAnalysis');
  const { BAZI_GOLDEN_CASES } = await load('bazi/goldenCases');
  for (const { request, filters } of runtime.scenarios) {
    surnames.add(request.surname);
    remember(engine.recommend(request, filters.mode).names.map((n) => n.givenName));
  }
  for (const { request, filters } of runtime.defaultScenarios) {
    for (const index of [1, 2, null]) {
      const tendencies = index === null ? undefined : analyzeBazi(BAZI_GOLDEN_CASES[index].bazi).namingTendencies;
      const input = runtime.prepareRecommendation(runtime.library, request.surname, tendencies, filters);
      remember(engine.recommend(input).names.map((n) => n.givenName));
    }
  }
  if (protocol.lists.some(({ surname }) => surnames.has(surname))) throw new Error('验收姓氏与既有记录重叠');
  const { pairContext } = await load('recommendation/pairCatalog');
  const catalogue = [...pairContext.entries()].map(([given]) => given);
  const parts = splitCatalogue(catalogue, known, protocol.version);
  return { protocol: digest(protocol), surnames: [...surnames].sort(), excluded: [...known].filter((name) =>
    pairContext.evidence(...name)).sort(), ...parts };
}

async function capture() {
  const files = await readdir(batch);
  if (files.includes('frozen.json') || run === '--baseline' && files.includes('baseline.json')) {
    throw new Error('该批次已封存，禁止重跑');
  }
  const server = await createServer({ root, appType: 'custom', logLevel: 'error',
    server: { middlewareMode: true, watch: null, hmr: false } });
  try {
    const load = (name) => server.ssrLoadModule('/src/core/' + name + '.ts');
    const runtime = await loadScenarios(root, server);
    const { createRecommendationEngine } = await load('recommendation/index');
    const { evaluateRecommendations } = await load('recommendation/quality');
    const { analyzeBazi } = await load('bazi/strengthAnalysis');
    const { BAZI_GOLDEN_CASES } = await load('bazi/goldenCases');
    const settings = { dynamicRetrieval: false, rankingModel: 'v2', pairedRanking: true, ...(masculine && { refineOrder: true }) };
    const split = run === '--baseline'
      ? await partition(runtime, load, createRecommendationEngine(settings)) : await read('split');
    const candidateSubset = new Set(split.held);
    const data = digest(runtime.library);
    function measure(flags) {
      const engine = createRecommendationEngine({ ...settings, ...flags, candidateSubset });
      const cases = {};
      for (const { surname, gender, chart } of protocol.lists) {
        const filters = { ...runtime.initialNameFilters, gender, visibleLimit: 60 };
        const tendencies = chart === null ? undefined : analyzeBazi(BAZI_GOLDEN_CASES[chart].bazi).namingTendencies;
        const request = runtime.prepareRecommendation(runtime.library, surname, tendencies, filters);
        const result = engine.inspect(request);
        const { visible, violations } = evaluateRecommendations(request, result, filters);
        if (result.source !== 'everyday' || visible.length !== protocol.count ||
            visible.some((n) => !candidateSubset.has(n.givenName))) throw new Error('未按约定生成候选');
        cases[surname] = { input: digest({ data, surname, filters, tendencies, split: digest(split.held) }),
          order: visible.map((n) => n.givenName), violations: violations.length,
          pool: digest(visible.map((n) => [n.fullName, n.scoreBreakdown, n.score]).sort()) };
      }
      return { flags, cases };
    }
    const code = await implementation();
    if (run === '--baseline') {
      const before = { split: digest(split), implementation: code, ...measure({}) };
      await save('split', split);
      await save('baseline', before);
      console.log('对照与双字名分区已锁定', split.held.length);
    } else {
      const baseline = await read('baseline');
      const fit = { masculineFit: true };
      const input = runtime.prepareRecommendation(runtime.library, '陈', undefined, { ...runtime.initialNameFilters, gender: 'male' });
      const regression = (flags) => {
        const { names } = createRecommendationEngine({ ...settings, ...flags }).recommend(input);
        return names.length === 60 && !names.slice(0, 20).some((n) => n.givenName === '心如');
      };
      const frozen = masculine ? { baseline: digest(baseline), implementation: code,
        regression: regression(fit), fit: measure(fit), admission: measure({ ...fit, masculineSupply: true }),
        orderOnly: measure({ ...fit, protectHead: true }),
        ordering: measure({ ...fit, masculineSupply: true, protectHead: true }),
      } : { baseline: digest(baseline), implementation: code,
        admission: measure({ masculineAdmission: true }),
        orderOnly: measure({ refineOrder: true }),
        ordering: measure({ masculineAdmission: true, refineOrder: true }) };
      queueFor(protocol, split, baseline, frozen);
      await save('frozen', frozen);
      console.log('候选和排序实验均已封存');
    }
  } finally {
    await server.close();
  }
}

if (run === '--baseline' || run === '--freeze') {
  await mkdir(batch, { recursive: true });
  await capture();
} else if (['--queue', '--evaluate', '--check'].includes(run) || (masculine && run === '--pairs')) {
  const split = await read('split'), baseline = await read('baseline'), frozen = await read('frozen');
  if (masculine && digest(await freshPartition()) !== digest(split)) throw new Error('双字名留出范围变化');
  if (run === '--queue') {
    const names = queueFor(protocol, split, baseline, frozen);
    console.log(digest(frozen), digest(names));
    for (let i = 0; i < names.length; i += 10) console.log(i / 10 + 1, names.slice(i, i + 10).join(' '));
  } else if (run === '--pairs') {
    const review = await read('review');
    const pairs = preferenceQueue(protocol, split, baseline, frozen, review);
    console.log(digest(review), digest(pairs));
    pairs.forEach((pair, i) => console.log(i + 1, ...pair));
  } else {
    const review = await read('review');
    const report = masculine ? masculineReport(protocol, split, baseline, frozen, review, await read('preference'))
      : unseenReport(protocol, split, baseline, frozen, review);
    if (run === '--evaluate') {
      if (await implementation() !== frozen.implementation) throw new Error('封存后实现变更');
      await save('report', report);
      if (!(report.admissionPassed && report.orderingPassed)) process.exitCode = 1;
    } else if (digest(report) !== digest(await read('report'))) throw new Error('验收记录不一致');
    console.log(JSON.stringify(report, (key, value) => key === 'protocol' ? undefined : value));
  }
} else throw new Error('Expected --baseline, --freeze, --queue, --pairs, --evaluate or --check');

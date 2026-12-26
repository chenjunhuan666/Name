import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { digest, loadScenarios, version17Config } from './lib/recommendation-scenarios.mjs';
import { acceptanceProtocol } from './lib/recommendation-acceptance.mjs';
import { protocol as original, expandedProtocol, cadenceProtocol, supportProtocol, queueFor, reviewStyles } from './lib/style-review.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const archive = new URL('../docs/naming-benchmark/', import.meta.url);
const version = [undefined, '--expanded', '--cadence', '--support'].indexOf(process.argv[3]) + 1;
if (!version) throw new Error('未知风格评测版本');
const expanded = version === 2;
const cadence = version >= 3;
const protocol = [original, expandedProtocol, cadenceProtocol, supportProtocol][version - 1];
const dir = new URL('style-balance-v' + version + '/', archive);
const read = async (name, from = dir) => JSON.parse(await readFile(new URL(name + '.json', from), 'utf8'));
const save = (name, record) => writeFile(new URL(name + '.json', dir), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
const v10 = { dynamicRetrieval: false, rankingModel: 'v2', pairedRanking: true, refineOrder: true, masculineFit: true };
const v11 = { ...v10, gentleStyle: protocol.styles.slice(0, 3) };
const shadow = { ...v10, gentleStyle: true, warmBalance: true };
const v12 = { ...v11, styleContrast: true, styleSupply: true };
const preview = { ...v12, gentleStyle: true, warmInference: true };
const trial = [
  { ...v10, gentleStyle: true, styleContrast: true, warmInference: true }, preview,
  { ...preview, warmModel: 'cadence', styleTail: 'contrast' },
  { ...preview, warmModel: 'support', styleTail: 'guarded' },
][version - 1];

async function unusedPairs() {
  const index = await read('src/core/recommendation/style-pairs', new URL('../', import.meta.url));
  const pairs = Object.entries(index.pairs).flatMap(([a, ends]) => [...ends].map((b) => a + b));
  // Only inspect development material. Never open the ungraded test set.
  const files = (await readdir(archive)).filter((f) => /^recommendation-.*-v1\.json$/u.test(f));
  const known = new Set();
  const examples = [...files, 'benchmark-v1.train.json', 'benchmark-v1.validation.json',
    '../../src/core/recommendation/recommendation.test.ts', '../../scripts/lib/recommendation-scenarios.mjs',
    '../../README.md'];
  for (const name of examples) {
    const text = await readFile(new URL(name, archive), 'utf8');
    for (const hit of text.matchAll(/(?=(\p{Script=Han}{2}))/gu)) known.add(hit[1]);
  }
  return { digest: digest(index), known: pairs.filter((p) => known.has(p)), pairs };
}

async function partition(extra, initial) {
  const past = (name) => read(name, archive);
  const previous = await past(cadence ? 'style-balance-v' + (version - 1) + '/split' : 'warm-v1/split');
  const families = new Set([...(await past('masculine-v3/split')).surnames,
    ...acceptanceProtocol('masculine-v3').lists.map((r) => r.surname),
    ...(await past('masculine-styles-v1/frozen')).cases.map((r) => r.surname)]);
  const excluded = new Set([...(await past('unseen-v1/split')).development, ...extra]);
  const batches = Array.from({ length: version - 1 }, (_, i) => 'style-balance-v' + (i + 1));
  for (const batch of ['gentle-v1', 'warm-v1', ...batches]) {
    for (const key of ['baseline', 'frozen']) {
      const snapshot = await past(batch + '/' + key);
      for (const row of [...snapshot.cases, ...(snapshot.shadow ?? [])]) {
        families.add(row.surname);
        for (const given of row.order) excluded.add(given);
      }
    }
  }
  if (protocol.surnames.some((s) => families.has(s)) || new Set(protocol.surnames).size !== protocol.surnames.length) {
    throw new Error('姓氏与开发或既往验收重叠');
  }
  const held = previous.held.filter((name) => !excluded.has(name));
  let supplement;
  if (expanded) {
    const prior = await past('style-balance-v1/split');
    const allowed = new Set(prior.held);
    if (held.some((name) => !allowed.has(name))) throw new Error('既往调优样本混入');
    const pool = await unusedPairs();
    const known = initial?.known ?? pool.known;
    const blocked = new Set(known);
    const development = [];
    for (const given of pool.pairs) {
      if (blocked.has(given) || excluded.has(given) || digest(['style-v2', given])[0] < '5') development.push(given);
      else held.push(given);
    }
    supplement = { index: pool.digest, known, development };
  }
  if (!held.length || new Set(held).size !== held.length) throw new Error('候选池为空或有重复');
  return { protocol: digest(protocol), previous: digest(previous), extra, held, ...(expanded && { supplement }) };
}

async function capture(stage, split, pass) {
  const server = await createServer({ root, appType: 'custom', logLevel: 'error',
    server: { middlewareMode: true, watch: null, hmr: false } });
  try {
    const { library, initialNameFilters, prepareRecommendation, defaultScenarios } = await loadScenarios(root, server);
    const load = (name) => server.ssrLoadModule('/src/core/' + name + '.ts');
    const { createRecommendationEngine, inspectRecommendations } = await load('recommendation/index');
    const { evaluateRecommendations } = await load('recommendation/quality');
    const { BAZI_GOLDEN_CASES } = await load('bazi/goldenCases');
    const { analyzeBazi } = await load('bazi/strengthAnalysis');
    const defaults = { ...initialNameFilters, gender: 'male', visibleLimit: protocol.count };
    if (!split && version === 4) {
      const earlier = await read('style-balance-v3/split', archive);
      split = await partition(earlier.extra);
      await save('split', split);
    }
    if (!split) {
      // Include prior full-catalogue development runs, down to rank sixty.
      const extra = new Set();
      for (const { request, filters } of defaultScenarios) {
        if (filters.gender !== 'male') continue;
        for (const style of protocol.styles) {
          for (const tendencies of cadence ? [request.tendencies, undefined] : [request.tendencies]) {
            const input = prepareRecommendation(library, request.surname, tendencies, { ...defaults, style });
            const configs = style === '温润' ? [v12, preview] : [v12];
            for (const config of cadence ? configs : [v10, v11]) {
              for (const n of createRecommendationEngine(config).recommend(input).names) extra.add(n.givenName);
            }
          }
        }
      }
      split = await partition([...extra].sort());
      await save('split', split);
    }
    const candidateSubset = new Set(split.held);
    function generate(config, styles) {
      const engine = createRecommendationEngine({ ...config, candidateSubset });
      const rows = [];
      for (const [i, surname] of protocol.surnames.entries()) {
        const chart = i % 3 || null;
        const tendencies = chart === null ? undefined : analyzeBazi(BAZI_GOLDEN_CASES[chart].bazi).namingTendencies;
        for (const style of styles) {
          const filters = { ...defaults, style, preferDistinct: i % 4 === 3 };
          const input = prepareRecommendation(library, surname, tendencies, filters);
          const result = engine.inspect(input);
          const { visible, violations } = evaluateRecommendations(input, result, filters);
          if (result.source !== 'everyday' || violations.length ||
              visible.some((n) => !candidateSubset.has(n.givenName) || n.surname !== surname)) {
            throw new Error('样本隔离或质量校验失败 ' + surname + style + ' ' + violations.join(' '));
          }
          rows.push({ surname, style, chart, distinct: filters.preferDistinct, order: visible.map((n) => n.givenName) });
        }
      }
      return rows;
    }
    const config = stage === 'before' ? (cadence ? preview : v11) : stage === 'trial' ? trial : v12;
    if (stage === 'release' && version === 4) {
      const input = prepareRecommendation(library, '', undefined, { ...defaults, style: '温润', warmPreview: true });
      const release = version17Config(inspectRecommendations({ characters: [], surname: '' }).diagnostics.config);
      const actual = version17Config(inspectRecommendations(input).diagnostics.config);
      const expected = { ...v12, ...(pass.literary && { styleTail: 'guarded' }) };
      const warm = { ...expected, gentleStyle: true, warmInference: true, ...(pass.warm && { warmModel: 'support' }) };
      // Replay the exact historical ranking. The subsequent ordering layer
      // has its own isolated, live release comparison in check-daily-order.
      const { dailyOrder, styleGeneration, fineOrder, ...prior } = release;
      const { dailyOrder: warmOrder, styleGeneration: warmGeneration, fineOrder: warmFine, ...priorWarm } = actual;
      if (!dailyOrder || !warmOrder || !styleGeneration || !warmGeneration || !fineOrder || !warmFine ||
          digest(priorWarm) !== digest(warm) || digest(prior) !== digest(expected)) {
        throw new Error('默认或试用配置与验收不一致');
      }
      return { cases: generate(priorWarm, protocol.styles) };
    }
    return { split: digest(split), data: digest(library), cases: generate(config, protocol.styles),
      ...(stage === 'before' && !cadence && { shadow: generate(shadow, ['温润']) }) };
  } finally {
    await server.close();
  }
}

const mode = process.argv[2];
if (mode === '--baseline') {
  await mkdir(dir, { recursive: true });
  const before = await capture('before');
  await save('baseline', before);
  console.log('锁定对照', before.cases.length, before.shadow?.length, (await read('split')).held.length);
} else {
  const split = await read('split'), before = await read('baseline');
  if (digest(await partition(split.extra, split.supplement)) !== digest(split) || before.split !== digest(split)) throw new Error('分区变化');
  if (mode === '--freeze') {
    const after = { before: digest(before), ...await capture('trial', split) };
    queueFor(before, after, protocol);
    await save('frozen', after);
  } else {
    const after = await read('frozen');
    if (mode === '--queue') {
      const queue = queueFor(before, after, protocol);
      console.log(digest(after), digest(queue));
      for (let i = 0; i < queue.length; i += 10) console.log(i / 10 + 1, queue.slice(i, i + 10).join(' '));
    } else if (mode === '--evaluate' || mode === '--check') {
      const report = reviewStyles(before, after, await read('review'), protocol);
      if (mode === '--evaluate') await save('report', report);
      else {
        const same = (a, b) => digest(a) === digest(b);
        if (!same(report, await read('report')) || !same(await capture('before', split), before) ||
            !same({ before: digest(before), ...await capture('trial', split) }, after)) throw new Error('冻结结果漂移');
        const expected = after.cases.map((r, i) =>
          (r.style === '温润' ? report.pass.warm : report.pass.literary) ? r : before.cases[i]);
        if ((expanded || version === 4) && !same((await capture('release', split, report.pass)).cases, expected)) {
          throw new Error('已验收的配置与结果不一致');
        }
      }
      console.log(report.unique, report.pass);
      for (const key of cadence ? ['literary', 'warm', 'sample', 'all'] : ['literary', '温润', 'all']) {
        console.log(key, report.prior[key], report.next[key]);
      }
    } else throw new Error('Expected --baseline, --freeze, --queue, --evaluate or --check');
  }
}

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { digest, loadScenarios, version19Config } from './lib/recommendation-scenarios.mjs';
import { labelsFor, show, familyPool, previousSpellings as scan, styleReview } from './lib/style-holdout.mjs';
import { auditStyleSupply } from './lib/warm-supply.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const archive = new URL('../docs/naming-benchmark/', import.meta.url);
const transfer = process.argv.includes('--transfer');
const supply = process.argv.includes('--supply');
if ((supply && transfer) || process.argv.slice(3).some((arg) => !['--transfer', '--supply'].includes(arg))) {
  throw new Error('请选择首轮、--transfer 或 --supply');
}
const base = new URL(supply ? 'family-fit-v1/supply/' : transfer ? 'family-fit-v1/transfer/' : 'family-fit-v1/', archive);
const trialModel = transfer || supply ? 'guarded' : 'matched';
const read = async (file, dir = base) => JSON.parse(await readFile(new URL(file + '.json', dir), 'utf8'));
const prior = (file) => read(file, archive);
const save = (file, value) => writeFile(new URL(file + '.json', base), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const v18 = (await prior('warm-peers-v1/frozen')).config;
const protocol = {
  surnames: [...(supply ? '郗巢全丰花邴怀山蓬松蒙满昌禄习东'
    : transfer ? '蔺栾慕班祖桓郏竺郦粟练浦邰原燕阙' : '鞠刁仝计支归皮权禹农伏扈谈牧雍邸')],
  styles: supply ? ['温润'] : ['温润', '儒雅'], genders: supply ? ['male'] : ['male', 'female'], depth: 5,
  grades: ['明显不宜日常使用', '可用，叫法、性别、风格或年代有保留', '连姓自然耐听，贴合性别与风格，日常易用'],
  overlap: '逐一比较同风格、同性别下任意两个姓氏的前五名，统计重复双字名位置，按两榜较短长度归一。',
  target: '同一语料下前五名跨姓重复减少，填充位置不减少，优秀位置不降且最低档不增加。生成和排序分开报告。',
};
const { blind, summary } = styleReview(protocol);

const previousSpellings = (matches) => scan(root, archive, matches, (f) =>
  supply ? !f.endsWith('earlier.json') && !f.includes('supply') : !f.includes('family-fit-'));

async function partition(load, freeze = false) {
  const { catalog, extra, used, source } = await familyPool(prior, load);
  const parent = transfer && await prior('family-fit-v1/split');
  if (parent) for (const s of parent.protocol.surnames) used.add(s);
  if (protocol.surnames.some((s) => used.has(s)) || new Set(protocol.surnames).size !== protocol.surnames.length) {
    throw new Error('姓氏重复');
  }
  let removed;
  if (parent) {
    const seen = new Set(parent.removed);
    const data = await prior('family-fit-v1/frozen');
    if (digest(data) !== (await prior('family-fit-v1/report')).snapshot) throw new Error('首轮记录漂移');
    for (const block of Object.values(data)) for (const { rows } of Object.values(block)) {
      for (const row of rows) for (const g of row.order) if (catalog.has(g) || extra.has(g)) seen.add(g);
    }
    removed = [...seen].sort();
  } else if (freeze) {
    removed = await previousSpellings((g, file) => extra.has(g) || (catalog.has(g) && !file.endsWith('split.json')));
  } else removed = (await read('split')).removed;
  for (const g of removed) { catalog.delete(g); extra.delete(g); }
  const pool = new Set([...catalog, ...extra]);
  const split = { protocol, families: [...used].sort(), source: digest(source), removed,
    extra: extra.size, count: pool.size, hash: digest([...pool]) };
  if (freeze) {
    await mkdir(base, { recursive: true });
    await save('split', split);
    console.log(split.count, split.extra, split.hash);
  } else if (digest(split) !== digest(await read('split'))) throw new Error('新旧分区漂移');
  return pool;
}

async function capture(runtime, load, arm, pool) {
  const { createRecommendationEngine } = await load('index');
  const { evaluateRecommendations } = await load('quality');
  const config = arm === 'baseline' ? v18 : { ...v18, familyFit: arm === 'catalog' ? 'catalog' : trialModel };
  const engine = createRecommendationEngine({ ...config, candidateSubset: pool });
  const rows = [];
  for (const surname of protocol.surnames) {
    if (!runtime.library.pronunciations.some((c) => c.char === surname)) throw new Error('缺少读音');
    for (const gender of protocol.genders) for (const style of protocol.styles) {
      const filters = { ...runtime.initialNameFilters, style, gender };
      const request = runtime.prepareRecommendation(runtime.library, surname, undefined, filters);
      const result = engine.inspect(request);
      const { violations } = evaluateRecommendations(request, result, filters);
      if (result.source !== 'everyday' || violations.length) throw new Error('约束违规 ' + violations.join(' '));
      const order = result.names.map((n) => {
        if ((pool && !pool.has(n.givenName)) || n.surname !== surname || !n.homophoneAssessment.safe ||
            !n.characters.some((c) => c.styleTags.includes(style))) throw new Error('样本越界');
        return n.givenName;
      });
      rows.push({ surname, gender, style, order, candidates: result.diagnostics.stages[0].candidates,
        modern: result.names.slice(0, protocol.depth).map((n) => n.scoreBreakdown.modern) });
    }
  }
  return { config, split: digest(await read('split')), rows };
}

async function generate(runtime, load, supplement) {
  const { inspectRecommendations } = await load('index');
  const active = version19Config(inspectRecommendations({ surname: '', characters: [] }).diagnostics.config);
  if (digest(active) !== digest({ ...v18, familyFit: 'guarded' })) throw new Error('整名匹配默认配置漂移');
  if (supplement) return { isolated: { catalog: await capture(runtime, load, 'catalog', supplement),
    trial: await capture(runtime, load, 'trial', supplement) } };
  const pool = await partition(load);
  const isolated = {}, full = {};
  for (const arm of ['baseline', 'catalog', 'trial']) {
    isolated[arm] = await capture(runtime, load, arm, pool);
    if (arm === 'baseline' && digest(isolated[arm]) !== digest(await read('baseline'))) throw new Error('调优前基线漂移');
    full[arm] = await capture(runtime, load, arm);
  }
  return { isolated, full };
}

async function evaluate(data) {
  const queue = blind(data);
  const review = await read('review');
  const labels = labelsFor(queue, review, data, '012');
  const report = { snapshot: digest(data), review: digest(review), count: labels.size };
  for (const [scope, block] of Object.entries(data)) {
    const arms = Object.fromEntries(Object.entries(block).map(([arm, run]) => [arm, summary(run.rows, labels)]));
    const a = arms.catalog.totals, b = arms.trial.totals;
    const gate = {
      overlap: b.possible > 0 && b.repeats * a.possible < a.repeats * b.possible,
      coverage: b.head >= a.head, excellent: b.grades[2] >= a.grades[2], poor: b.grades[0] <= a.grades[0],
    };
    report[scope] = { ...arms, gate };
  }
  return report;
}

// The two previous rounds exhausted warm male spellings. Test the
// frozen generator with a separate earlier cohort in this Vite server
// only. No changes to pronunciation, trends, thresholds or base counts.
async function supplyPool(server, load, freeze) {
  const previous = await prior('family-fit-v1/transfer/split');
  const families = [...previous.families, ...previous.protocol.surnames].sort();
  if (new Set(protocol.surnames).size !== protocol.surnames.length ||
      protocol.surnames.some((s) => families.includes(s))) throw new Error('补充姓氏已用');
  const source = await prior('family-fit-v1/earlier');
  const { default: active } = await server.ssrLoadModule('/src/core/recommendation/recent-names.json');
  const { pairContext } = await load('pairCatalog');
  const { supportedPairs } = await load('stylePairs');
  const known = [...Object.values(supportedPairs), ...Object.values(active.pairs).map((t) => new Map(Object.entries(t)))];
  const pool = new Set();
  for (const [a, endings] of Object.entries(source.pairs.masculine)) for (const b of endings) {
    if (!pairContext.evidence(a, b) && !known.some((m) => m.get(a)?.includes(b))) pool.add(a + b);
  }
  let removed;
  if (freeze) {
    removed = await previousSpellings((g) => pool.has(g));
  } else removed = (await read('split')).removed;
  for (const g of removed) pool.delete(g);
  const split = { protocol, families, source: digest(source), contemporary: digest(active), removed,
    count: pool.size, hash: digest([...pool]) };
  if (freeze) {
    await mkdir(base, { recursive: true });
    await save('split', split);
  } else if (digest(split) !== digest(await read('split'))) throw new Error('补充分区漂移');
  // Load the fixture before the recommendation modules instantiate
  // their indexes. Only insert missing spellings, never overwrite labels.
  for (const [a, b] of pool) active.pairs.masculine[a] = (active.pairs.masculine[a] ?? '') + b;
  const { recentPair } = await load('familyFit');
  if (![...pool].every(([a, b]) => recentPair(a, b, 'masculine'))) throw new Error('补充语料未载入');
  return pool;
}

const server = await createServer({ root, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, watch: null, hmr: false } });
try {
  const mode = process.argv[2];
  const load = (name) => server.ssrLoadModule('/src/core/recommendation/' + name + '.ts');
  const supplement = supply && await supplyPool(server, load, mode === '--split');
  const runtime = await loadScenarios(root, server);
  if (mode === '--split' && supply) console.log(supplement.size);
  else if (mode === '--split') await partition(load, true);
  else if (mode === '--baseline' && !supply) {
    const baseline = await capture(runtime, load, 'baseline', await partition(load));
    await save('baseline', baseline);
    console.log(digest(baseline));
  } else if (mode === '--freeze') {
    const data = await generate(runtime, load, supplement);
    await save('frozen', data);
    console.log(digest(data));
  } else if (mode === '--supply-report') {
    const data = await read('frozen');
    if (digest(data) !== (await read('report')).snapshot) throw new Error('诊断名单漂移');
    const isolated = await auditStyleSupply(runtime, load, data.isolated.trial, supplement || await partition(load), protocol.depth, '温润');
    console.log('隔离池', JSON.stringify(isolated));
    if (data.full) console.log('完整字库', JSON.stringify(await auditStyleSupply(runtime, load, data.full.trial, undefined, protocol.depth, '温润')));
  } else if (mode === '--queue') {
    const data = await read('frozen');
    show(blind(data), data);
  } else if (['--evaluate', '--check', '--gate'].includes(mode)) {
    const data = await read('frozen');
    if (mode === '--check' && digest(await generate(runtime, load, supplement)) !== digest(data)) throw new Error('冻结结果漂移');
    const report = await evaluate(data);
    if (mode === '--evaluate') await save('report', report);
    else if (digest(report) !== digest(await read('report'))) throw new Error('验收报告漂移');
    for (const scope of Object.keys(data)) {
      const block = report[scope];
      for (const arm of Object.keys(data[scope])) console.log(scope, arm, JSON.stringify(block[arm].totals));
      // A pooled gain cannot establish cross-surname ranking quality
      // for an empty group, or for a single spelling repeated everywhere.
      for (const [group, trial] of Object.entries(block.trial.groups)) {
        const control = block.catalog.groups[group];
        if (Math.min(control.unique, trial.unique) < 2 || !control.possible || !trial.possible) {
          console.warn(scope, group, '可比较的搭配不足，无法验证该组的跨姓排序');
        }
      }
      console.log(block.gate);
      if (mode === '--gate' && !Object.values(block.gate).every(Boolean)) process.exitCode = 1;
    }
  } else throw new Error('请选择 --split、--baseline、--freeze、--queue、--evaluate、--check、--gate 或 --supply-report');
} finally {
  await server.close();
}

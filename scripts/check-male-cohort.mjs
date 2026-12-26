import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { digest, loadScenarios, version21Config, version22Config } from './lib/recommendation-scenarios.mjs';
import { familyPool, previousSpellings, show, labelsFor, styleReview } from './lib/style-holdout.mjs';
import { auditStyleSupply } from './lib/warm-supply.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const archive = new URL('../docs/naming-benchmark/', import.meta.url);
const literary = process.argv.includes('--literary');
const transfer = literary || process.argv.includes('--transfer');
const base = new URL(literary ? 'literary-v1/' : transfer ? 'male-cohort-v1/transfer/' : 'male-cohort-v1/', archive);
const read = async (file, dir = base) => JSON.parse(await readFile(new URL(file + '.json', dir), 'utf8'));
const prior = (file) => read(file, archive);
const save = (file, value) => writeFile(new URL(file + '.json', base), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const v19 = (await prior('family-fit-v1/transfer/frozen')).isolated.trial.config;
const v21 = { ...v19, maleCohort: 'balanced', partnerModel: 'contrast' };
const protocol = {
  surnames: [...(transfer ? '水昝缪滑糜乌仰从籍双劳通暨沃逯帅' : '诸羿汲秋束蓟鄂苍贡逄璩濮居衡晋汝')],
  styles: ['温润', '儒雅'], depth: 5,
  grades: ['明显不宜日常使用', '可用，叫法、性别、风格或年代有保留', '连姓自然耐听，贴合男名与风格，日常易用'],
  target: '隔离池每种风格至少五种不同搭配进入前五，优秀位置增加。完整字库前五跨姓重复减少、优秀位置不减、最低档不增加。生成与排序分别对照。',
  ...(literary && {
    surnames: [...'赫初栗况畅漆伦融揭丛弋英须由暴钦'], styles: ['儒雅'],
    target: '新姓新名每组填满前五，至少五种不同搭配，优秀位置增加，最低档不增加。完整字库跨姓前五重合下降，优秀位置不减，最低档不增加。固定生成策略单列排序对照。',
  }),
};

async function partition(load, freeze = false) {
  const { catalog, extra } = await familyPool(prior, load);
  const previous = await prior('family-fit-v1/transfer/split');
  const priorPool = new Set([...catalog, ...extra]);
  for (const g of previous.removed) priorPool.delete(g);
  if (digest([...priorPool]) !== previous.hash) throw new Error('上轮保留池漂移');
  const old = await prior(literary ? 'male-cohort-v1/transfer/split' : transfer ? 'male-cohort-v1/split' : 'family-fit-v1/supply/split');
  const families = [...old.families, ...old.protocol.surnames].sort();
  if (new Set(protocol.surnames).size !== protocol.surnames.length || protocol.surnames.some((s) => families.includes(s))) {
    throw new Error('复用姓氏');
  }
  const { pairContext } = await load('pairCatalog');
  const { recentPairs } = await load('familyFit');
  const cohort = JSON.parse(await readFile(root + 'src/core/recommendation/male-cohort.json', 'utf8'));
  const fresh = new Set();
  for (const [a, endings] of Object.entries(cohort.pairs)) for (const b of endings) {
    if (!pairContext.evidence(a, b) && !['masculine', 'feminine'].some((g) => recentPairs(g).get(a)?.includes(b))) {
      fresh.add(a + b);
    }
  }
  const pool = new Set([...priorPool, ...[...fresh].filter((g) => digest(['male-cohort', g])[0] >= '4')]);
  for (const path of ['', 'transfer/', 'supply/']) {
    const data = await prior('family-fit-v1/' + path + 'frozen');
    if (digest(data) !== (await prior('family-fit-v1/' + path + 'report')).snapshot) throw new Error('旧样本漂移');
    for (const block of Object.values(data)) for (const run of Object.values(block)) {
      for (const row of run.rows) for (const g of row.order) pool.delete(g);
    }
  }
  if (transfer) {
    const parent = await prior('male-cohort-v1/frozen');
    if (digest(parent) !== (await prior('male-cohort-v1/report')).snapshot) throw new Error('首轮名单漂移');
    for (const g of (await prior('male-cohort-v1/split')).exposed) pool.delete(g);
    for (const block of Object.values(parent)) for (const run of Object.values(block)) {
      for (const row of run.rows) for (const g of row.order) pool.delete(g);
    }
  }
  if (literary) {
    for (const g of old.exposed) pool.delete(g);
    if (digest([...pool]) !== old.hash) throw new Error('上轮换样池漂移');
    const previousRun = await prior('male-cohort-v1/transfer/frozen');
    if (digest(previousRun) !== (await prior('male-cohort-v1/transfer/report')).snapshot) throw new Error('上轮换样名单漂移');
    for (const block of Object.values(previousRun)) for (const run of Object.values(block)) {
      for (const row of run.rows) for (const g of row.order) pool.delete(g);
    }
    // Only the other eighth is available for inspecting rejected candidates.
    for (const g of pool) if (digest(['literary', g])[0] < '2') pool.delete(g);
  }
  const exposed = freeze ? await previousSpellings(root, archive, (g, file) => pool.has(g) &&
    (fresh.has(g) || !file.endsWith('split.json')), (f) => !f.includes(literary ? 'literary-v1' : 'male-cohort-v1'))
    : (await read('split')).exposed;
  for (const g of exposed) pool.delete(g);
  const split = { protocol, families, exposed, count: pool.size, fresh: fresh.size,
    newHeld: [...fresh].filter((g) => pool.has(g)).length, source: digest(cohort), hash: digest([...pool]) };
  if (freeze) {
    await mkdir(base, { recursive: true });
    await save('split', split);
    console.log(split.count, split.fresh, split.newHeld);
  } else if (digest(split) !== digest(await read('split'))) throw new Error('保留样本漂移');
  return pool;
}

async function capture(runtime, load, arm, pool) {
  const { createRecommendationEngine, inspectRecommendations } = await load('index');
  const { evaluateRecommendations } = await load('quality');
  const config = literary ? arm === 'baseline' ? v21 : { ...v21, literary: arm === 'catalog' ? 'supply' : 'matched' }
    : arm === 'baseline' ? v19 : { ...v19, maleCohort: arm === 'catalog' ? 'catalog' : 'balanced',
    ...(transfer && { partnerModel: arm === 'catalog' ? 'supply' : 'contrast' }) };
  const engine = createRecommendationEngine({ ...config, candidateSubset: pool });
  const live = literary && !pool && arm === 'trial'
    ? createRecommendationEngine(version22Config(inspectRecommendations({ surname: '', characters: [] }).diagnostics.config))
    : engine;
  const rows = [];
  for (const surname of protocol.surnames) {
    if (!runtime.library.pronunciations.some((c) => c.char === surname)) throw new Error('缺少读音');
    const gender = 'male';
    for (const style of protocol.styles) {
      const filters = { ...runtime.initialNameFilters, style, gender };
      const request = runtime.prepareRecommendation(runtime.library, surname, undefined, filters);
      const result = live.inspect(request);
      const { violations } = evaluateRecommendations(request, result, filters);
      if (result.source !== 'everyday' || violations.length) throw new Error('约束违规 ' + violations.join(' '));
      const inferred = result.diagnostics.rows.filter((r) => r.gentle?.inferred).map((r) => r.givenName);
      const order = result.names.map((n) => {
        if ((pool && !pool.has(n.givenName)) || n.surname !== surname || !n.homophoneAssessment.safe ||
            (!n.characters.some((c) => c.styleTags.includes(style)) && !inferred.includes(n.givenName))) throw new Error('样本越界');
        return n.givenName;
      });
      const network = result.diagnostics.rows.filter((r) => r.gentle?.basis === 'network').map((r) => r.givenName);
      rows.push({ surname, gender, style, order, inferred, ...(literary && arm !== 'baseline' && { network }),
        candidates: result.diagnostics.stages[0].candidates,
        modern: result.names.slice(0, protocol.depth).map((n) => n.scoreBreakdown.modern) });
    }
  }
  return { config, split: digest(await read('split')), rows };
}


async function generate(runtime, load) {
  const { inspectRecommendations } = await load('index');
  const active = inspectRecommendations({ surname: '', characters: [] }).diagnostics.config;
  if (digest(version21Config(active)) !== digest(v21)) throw new Error('默认配置漂移');
  const pool = await partition(load);
  const isolated = {}, full = {};
  for (const arm of ['baseline', 'catalog', 'trial']) {
    isolated[arm] = await capture(runtime, load, arm, pool);
    if (arm === 'baseline' && digest(isolated[arm]) !== digest(await read('baseline'))) throw new Error('基线漂移');
    full[arm] = await capture(runtime, load, arm);
  }
  return { isolated, full };
}

const { blind, summary, key } = styleReview(protocol);

async function evaluate(data) {
  const queue = blind(data);
  const review = await read('review');
  const labels = labelsFor(queue, review, data, '012');
  const report = { snapshot: digest(data), review: digest(review), count: queue.length };
  for (const [scope, block] of Object.entries(data)) {
    const arms = {};
    for (const [arm, { rows }] of Object.entries(block)) {
      const inferred = rows.flatMap((row) => row.order.slice(0, protocol.depth)
        .filter((g) => row.inferred.includes(g)).map((g) => key(row, g)));
      arms[arm] = { ...summary(rows, labels), inferred: rows.reduce((sum, r) => sum + r.inferred.length, 0),
        inferredHead: protocol.grades.map((_, i) => inferred.filter((n) => Number(labels.get(n)) === i).length) };
      if (literary) {
        const head = rows.flatMap((r) => r.order.slice(0, protocol.depth).filter((g) => r.network?.includes(g))
          .map((g) => key(r, g)));
        arms[arm].uniqueReturned = new Set(rows.flatMap((r) => r.order)).size;
        arms[arm].network = {
          distinct: new Set(rows.flatMap((r) => r.network ?? [])).size,
          head: protocol.grades.map((_, i) => head.filter((n) => Number(labels.get(n)) === i).length),
        };
      }
    }
    const a = arms.baseline.totals, b = arms.trial.totals;
    const gate = scope === 'isolated'
      ? { variety: Object.values(arms.trial.groups).every((g) => g.unique >= 5), excellent: b.grades[2] > a.grades[2],
        ...(literary && { filled: b.head === protocol.depth * protocol.surnames.length, poor: b.grades[0] <= a.grades[0] }) }
      : { overlap: b.possible > 0 && b.repeats * a.possible < a.repeats * b.possible,
        excellent: b.grades[2] >= a.grades[2], poor: b.grades[0] <= a.grades[0] };
    report[scope] = { ...arms, gate };
  }
  return { report, labels };
}

const server = await createServer({ root, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, watch: null, hmr: false } });
try {
  const mode = process.argv[2];
  const load = (name) => server.ssrLoadModule('/src/core/recommendation/' + name + '.ts');
  const runtime = await loadScenarios(root, server);
  if (mode === '--split') await partition(load, true);
  else if (mode === '--baseline') {
    const baseline = await capture(runtime, load, 'baseline', await partition(load));
    await save('baseline', baseline);
    console.log(digest(baseline));
  } else if (mode === '--freeze') {
    const data = await generate(runtime, load);
    await save('frozen', data);
    console.log(digest(data));
  } else if (mode === '--supply-report') {
    const data = await read('frozen');
    if (digest(data) !== (await read('report')).snapshot) throw new Error('冻结名单漂移');
    const pool = await partition(load);
    for (const [scope, block] of Object.entries(data)) for (const style of protocol.styles) {
      const report = await auditStyleSupply(runtime, load, block.trial,
        scope === 'isolated' ? pool : undefined, protocol.depth, style);
      console.log(scope, style, JSON.stringify(report));
    }
  } else if (mode === '--queue') {
    const data = await read('frozen');
    show(blind(data), data);
  } else if (['--check', '--gate', '--evaluate'].includes(mode)) {
    const data = await read('frozen');
    if (mode === '--check' && digest(await generate(runtime, load)) !== digest(data)) throw new Error('推荐漂移');
    const { report, labels } = await evaluate(data);
    if (mode === '--evaluate') await save('report', report);
    else if (digest(report) !== digest(await read('report'))) throw new Error('报告漂移');
    for (const scope of Object.keys(data)) {
      const block = report[scope];
      for (const [arm, { rows }] of Object.entries(data[scope])) {
        console.log(scope, arm, JSON.stringify(block[arm].totals));
        if (literary) {
          const counts = new Map();
          for (const row of rows) for (const given of row.order.slice(0, protocol.depth)) {
            if (labels.get(key(row, given)) === '2') counts.set(given, (counts.get(given) ?? 0) + 1);
          }
          console.log('前五中评为优秀的不同双字名', counts.size, '同一搭配最多占用优秀位置', Math.max(0, ...counts.values()));
        }
      }
      console.log(block.gate);
      if (mode === '--gate' && !Object.values(block.gate).every(Boolean)) process.exitCode = 1;
    }
  } else throw new Error('请指定评测步骤');
} finally {
  await server.close();
}

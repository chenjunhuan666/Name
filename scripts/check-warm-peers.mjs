import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { digest, loadScenarios, version18Config } from './lib/recommendation-scenarios.mjs';
import { labelsFor, warmPool, show } from './lib/style-holdout.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const archive = new URL('../docs/naming-benchmark/', import.meta.url);
const base = new URL('warm-peers-v1/', archive);
const read = async (file, dir = base) => JSON.parse(await readFile(new URL(file + '.json', dir), 'utf8'));
const prior = (file) => read(file, archive);
const save = (file, value) => writeFile(new URL(file + '.json', base), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const v17 = (await prior('fine-order-v1/frozen')).config;
const byHash = (a, b) => digest(a).localeCompare(digest(b), 'en');
const protocol = {
  surnames: [...'楼胥冀姬佟景廉师商辜奚冼佘吉井湛庾钮印冷慎富鄢嵇'],
  gender: 'male', style: '温润', head: 5, depth: 10, shards: 12,
  grades: ['明显不宜日常使用', '尚可，风格、年代或称呼有保留', '连姓自然，温润耐听，适合男宝日常使用'],
  pairs: { maxGap: 3, minDistinct: 16, target: 0.6,
    rule: '同榜优秀名字，跨姓每个双字名最多参与一次。优先连姓称呼、性别协调和温润感，再看听写、辨识度。可判平局。' },
  generation: '完整保留池前五优秀位置增加、不同优秀双字名增加、最低档位置不增加，分片另报。',
};

async function partition(freeze = false) {
  const { catalog, families } = await warmPool(prior, protocol.surnames);
  const split = { protocol, families, count: catalog.size, hash: digest([...catalog]) };
  if (freeze) {
    await mkdir(base, { recursive: true });
    await save('split', split);
    console.log(split.count, split.hash);
  } else if (digest(split) !== digest(await read('split'))) throw new Error('分区漂移');
  return catalog;
}

async function capture(runtime, load, trial, full = false) {
  const { createRecommendationEngine, inspectRecommendations } = await load('index');
  const { evaluateRecommendations } = await load('quality');
  const { pairContext } = await load('pairCatalog');
  const { supportedPairs } = await load('stylePairs');
  const config = trial ? version18Config(inspectRecommendations({ surname: '', characters: [] }).diagnostics.config) : v17;
  if (trial && digest(config) !== digest({ ...v17, warmPeers: true })) throw new Error('默认配置漂移');
  const filters = { ...runtime.initialNameFilters, gender: protocol.gender, style: protocol.style };
  const catalog = full ? undefined : await partition();
  const shards = Array.from({ length: protocol.shards }, () => new Set());
  if (catalog) [...catalog].sort(byHash).forEach((g, i) => shards[i % shards.length].add(g));
  const rows = [];
  for (const [i, surname] of (full ? ['陈', ...protocol.surnames] : protocol.surnames).entries()) {
    if (!runtime.library.pronunciations.some((c) => c.char === surname)) throw new Error('缺少姓氏读音');
    const request = runtime.prepareRecommendation(runtime.library, surname, undefined, filters);
    function run(source, candidateSubset) {
      const engine = createRecommendationEngine({ ...config, candidateSubset });
      const result = engine.inspect(request);
      const { violations } = evaluateRecommendations(request, result, filters);
      if (result.source !== 'everyday' || violations.length) throw new Error(surname + ' ' + violations.join(' '));
      const traces = new Map(result.diagnostics.rows.map((row) => [row.givenName, row]));
      const order = result.names.map(({ givenName: g, characters, homophoneAssessment }) => {
        const direct = pairContext.expression(g[0], g[1]);
        if ((candidateSubset && !candidateSubset.has(g)) || !homophoneAssessment.safe ||
            !characters.some((c) => c.styleTags.includes(protocol.style)) || direct === 'feminine' ||
            (!direct && !supportedPairs.masculine.get(g[0])?.includes(g[1]))) throw new Error('名单含不合格搭配');
        return g;
      });
      const head = order.slice(0, protocol.depth);
      rows.push({ source, surname, candidates: result.diagnostics.stages[0].candidates, order,
        modern: head.map((g) => traces.get(g).naturalness.score),
        beforeFine: head.map((g) => traces.get(g).final.fine.from),
        phrase: order.filter((g) => traces.get(g).gentle.phrase >= 3).length });
    }
    run('catalog', catalog);
    // Stress generation with non-overlapping subsets. Keep them out of
    // the main first-screen metric and pair within a single list only.
    if (!full && i < shards.length) run('shard', shards[i]);
  }
  return { config, split: digest(await read('split')), rows };
}

const top = (row, n = protocol.depth) => row.order.slice(0, n);
const fullName = (row, g) => row.surname + g;

function questions([baseline, trial]) {
  if (baseline.split !== trial.split || baseline.rows.length !== trial.rows.length ||
      digest(baseline.config) !== digest(v17) || digest(trial.config) !== digest({ ...v17, warmPeers: true })) {
    throw new Error('对照组配置或分区错误');
  }
  const names = new Set();
  for (const [i, row] of baseline.rows.entries()) {
    const next = trial.rows[i];
    if (next.surname !== row.surname || next.source !== row.source) throw new Error('场景不一致');
    for (const g of [...top(row), ...top(next)]) names.add(fullName(row, g));
  }
  return [...names].sort(byHash);
}

// Only compare the fine order and its own input on the same candidates.
// Prioritise complete-pool comparisons. A spelling cannot earn repeated
// votes under another surname or in the additional shard diagnostic.
function pairsOf(trial, grades) {
  const candidates = [];
  for (const row of trial.rows) {
    const options = top(row).filter((g) => grades.get(fullName(row, g)) === '2');
    for (const a of options) for (const b of options) {
      if (a >= b || [...a].some((c) => b.includes(c))) continue;
      const [left, right] = [a, b].sort((x, y) => byHash(fullName(row, x), fullName(row, y)));
      const i = row.order.indexOf(left), j = row.order.indexOf(right);
      if (Math.abs(row.modern[i] - row.modern[j]) > protocol.pairs.maxGap) continue;
      const id = fullName(row, left) + '/' + fullName(row, right);
      candidates.push({ id, a, b, source: row.source,
        before: row.beforeFine[i] < row.beforeFine[j] ? 'A' : 'B', after: i < j ? 'A' : 'B' });
    }
  }
  candidates.sort((x, y) => x.source.localeCompare(y.source, 'en') || byHash(x.id, y.id));
  const used = new Set();
  return candidates.filter(({ a, b }) => {
    if (used.has(a) || used.has(b)) return false;
    used.add(a);
    used.add(b);
    return true;
  });
}

function evaluate(data, grades, pairs, votes) {
  const [baseline, trial] = data;
  function generation(arm, source) {
    const lists = arm.rows.filter((r) => r.source === source);
    const head = lists.flatMap((r) => top(r, protocol.head).map((g) => fullName(r, g)));
    const excellent = head.filter((name) => grades.get(name) === '2');
    const all = lists.flatMap((r) => r.order);
    return { lists: lists.length, returned: all.length, unique: new Set(all).size,
      strongPhrase: lists.reduce((sum, r) => sum + r.phrase, 0),
      slots: lists.length * protocol.head, filled: head.length, excellent: excellent.length,
      distinctExcellent: new Set(excellent.map((name) => name.slice(1))).size,
      poor: head.filter((name) => grades.get(name) === '0').length };
  }
  function comparison(source) {
    const selected = pairs.filter((p) => !source || p.source === source);
    const decisive = selected.filter(({ id }) => votes.get(id) !== '=');
    const wins = (key) => decisive.filter((p) => votes.get(p.id) === p[key]).length;
    const before = wins('before'), after = wins('after');
    return { decisive: decisive.length, ties: selected.length - decisive.length, before, after,
      agreement: decisive.length ? Number((after / decisive.length).toFixed(4)) : null };
  }
  function group(source) {
    const before = generation(baseline, source), after = generation(trial, source);
    return { before, after, fine: comparison(source) };
  }
  const catalog = group('catalog'), shard = group('shard'), fine = comparison();
  const { before, after } = catalog;
  const generationPassed = after.excellent > before.excellent && after.distinctExcellent > before.distinctExcellent &&
    after.poor <= before.poor;
  const preferencePassed = fine.decisive >= protocol.pairs.minDistinct && fine.after >= protocol.pairs.target * fine.decisive;
  return { snapshots: data.map(digest), review: 'single-ai', labels: grades.size,
    decisions: digest([[...grades], [...votes]]), catalog, shard, fine, generationPassed, preferencePassed };
}

async function fullReport(runtime, load, mode) {
  const prior = await capture(runtime, load, false, true);
  const trial = await capture(runtime, load, true, true);
  function summarize({ rows }) {
    const names = rows.flatMap((r) => r.order);
    return { lists: rows.length, candidates: rows[0].candidates, returned: names.length,
      distinct: new Set(names).size, strongPhrase: rows.reduce((s, r) => s + r.phrase, 0),
      chen: top(rows[0]), chenTotal: rows[0].order.length };
  }
  const full = { before: summarize(prior), after: summarize(trial), hash: digest([prior, trial]),
    exposed: [...new Set([...prior.rows, ...trial.rows].flatMap((r) => r.order))].sort() };
  if (mode === '--full') return save('full', full);
  if (digest(full) !== digest(await read('full'))) throw new Error('完整字库复验漂移');

  // Descriptive only. Use equally many slots at both ends, even when
  // one list is shorter. Exclude the development surname.
  const names = ({ rows }, tail) => rows.slice(1).flatMap((r) => {
    if (r.order.length < 2 * protocol.head) throw new Error('首尾窗口重叠');
    return (tail ? r.order.slice(-protocol.head) : top(r, protocol.head)).map((g) => fullName(r, g));
  });
  const queue = [...new Set([prior, trial].flatMap((arm) => [...names(arm, false), ...names(arm, true)]))].sort(byHash);
  if (mode === '--full-queue') return show(queue, full);
  const grades = labelsFor(queue, await read('full-review'), full, '012');
  const measure = (arm, tail) => {
    const list = names(arm, tail);
    const count = (grade) => list.filter((n) => grades.get(n) === grade).length;
    return { slots: list.length, distinct: new Set(list.map((n) => n.slice(1))).size, excellent: count('2'), poor: count('0') };
  };
  const stats = (arm) => ({ head: measure(arm, false), tail: measure(arm, true) });
  const report = { hash: full.hash, review: 'single-ai', decisions: digest([...grades]), before: stats(prior), after: stats(trial) };
  if (mode === '--full-evaluate') await save('full-report', report);
  else if (digest(report) !== digest(await read('full-report'))) throw new Error('完整字库首尾分级漂移');
  console.log(report);
}

const server = await createServer({ root, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, watch: null, hmr: false } });
try {
  const mode = process.argv[2];
  const runtime = await loadScenarios(root, server);
  const load = (name) => server.ssrLoadModule('/src/core/recommendation/' + name + '.ts');
  if (mode === '--split') await partition(true);
  else if (mode === '--baseline' || mode === '--freeze') {
    const data = await capture(runtime, load, mode === '--freeze');
    await save(mode === '--baseline' ? 'baseline' : 'frozen', data);
    console.log(digest(data), data.rows.length);
  } else if (['--full', '--full-check', '--full-queue', '--full-evaluate'].includes(mode)) {
    await fullReport(runtime, load, mode);
  } else {
    const data = [await read('baseline'), await read('frozen')];
    const queue = questions(data);
    if (mode === '--queue') show(queue, data);
    else {
      const review = await read('review');
      const grades = labelsFor(queue, review, data, '012');
      const pairs = pairsOf(data[1], grades);
      const ids = pairs.map((p) => p.id).sort(byHash);
      if (mode === '--pairs') show(ids, review);
      else if (['--evaluate', '--check', '--gate'].includes(mode)) {
        const votes = labelsFor(ids, await read('preferences'), review, 'AB=');
        const report = evaluate(data, grades, pairs, votes);
        if (mode === '--evaluate') await save('report', report);
        else if (digest(data[0]) !== digest(await capture(runtime, load, false)) ||
            digest(data[1]) !== digest(await capture(runtime, load, true)) ||
            digest(report) !== digest(await read('report'))) throw new Error('温润补位结果漂移');
        console.log(JSON.stringify(report, null, 2));
        if (mode === '--gate' && !(report.generationPassed && report.preferencePassed)) process.exitCode = 1;
      } else throw new Error('未知评测模式');
    }
  }
} finally {
  await server.close();
}

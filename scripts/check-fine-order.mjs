import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { digest, loadScenarios } from './lib/recommendation-scenarios.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const archive = new URL('../docs/naming-benchmark/', import.meta.url);
const base = new URL('fine-order-v1/', archive);
const transfer = process.argv.includes('--transfer');
const dir = transfer ? new URL('transfer/', base) : base;
const read = async (name, base = dir) => JSON.parse(await readFile(new URL(name + '.json', base), 'utf8'));
const prior = (name) => read(name, archive);
const save = (name, data) => writeFile(new URL(name + '.json', dir), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const v16 = { dynamicRetrieval: false, rankingModel: 'v2', pairedRanking: true, refineOrder: true,
  masculineFit: true, gentleStyle: ['清雅', '书卷', '儒雅'], styleContrast: true, styleSupply: true,
  styleTail: 'guarded', dailyOrder: 'supported', styleGeneration: 'supported' };

const initial = {
  surnames: [...'仲衣晏敖明宫平宣匡荆楚宗隋甄荣伊'],
  styles: ['温润', '儒雅'], genders: ['male', 'female'], depth: 10, head: 5,
  grades: ['明显不宜日常使用', '可用，风格、年代、口语或听写有保留', '连姓自然耐听，符合性别与风格，适合日常使用'],
  pairs: { maxGap: 3, grade: 2, uses: 1, minDecisive: 16, target: 0.6,
    rule: '在同一批前十中按摘要配对，用字不重叠。先比较日常连读、性别和风格协调性，再看听写、辨识度。难分高下记平。' },
  guards: { unchangedCandidatesAndScores: true, maxNewPoor: 0, minExcellentGain: 0, minAgreementGain: 0 },
};

// No refitting or new spellings here. Test the existing warm pairs under
// new surname readings, reporting them separately from the first run.
const protocol = transfer ? { ...initial, genders: ['male'], styles: ['温润'],
  surnames: [...'京戈宦利晁麻弓羊党公韶奉凤扶官修言越植索鹿步智国茹展尧普惠阳幸容'] } : initial;

// Recreate the preceding pool in its original order. Its entire output,
// including the unrestricted diagnostic and both arms, is now development.
async function previousPool() {
  const v1 = await prior('style-generation-v1/frozen');
  const v2 = await prior('style-generation-v2/frozen');
  const split = await prior('style-generation-v2/split');
  const families = new Set([...split.families, ...split.protocol.surnames]);
  if (transfer) for (const s of initial.surnames) families.add(s);
  if (protocol.surnames.some((s) => families.has(s)) || new Set(protocol.surnames).size !== protocol.surnames.length) {
    throw new Error('姓氏已使用');
  }
  const used = new Set([...split.removed, ...(await prior('style-generation-v1/split')).removed,
    ...(await prior('daily-order-v2/split')).removed, ...(await prior('unseen-v1/split')).development,
    ...(await prior('style-balance-v2/split')).supplement.development, ...v1.exposed, ...v2.exposed]);
  function discard(snapshot) {
    for (const { prior, next } of snapshot.rows) {
      for (const g of [...(prior.order ?? prior), ...(next.order ?? next)]) used.add(g);
    }
  }
  discard(v1);
  discard(await prior('daily-order-v2/frozen'));
  const { pairs } = JSON.parse(await readFile(new URL('../src/core/recommendation/style-sparse.json', import.meta.url), 'utf8'));
  const sparse = Object.values(pairs).flatMap((table) => Object.entries(table)
    .flatMap(([a, endings]) => [...endings].map((b) => a + b))).sort().filter((g) => digest(['sparse', g])[0] >= '4');
  const previous = [...(await prior('style-balance-v4/split')).held, ...sparse].filter((g) => !used.has(g));
  if (digest(previous) !== v2.hash) throw new Error('前序样本来源漂移');
  discard(v2);
  for (const g of (await prior('style-generation-v2/full')).exposed) used.add(g);
  return { catalog: new Set(previous.filter((g) => !used.has(g))), families: [...families].sort() };
}

// Independently test the ordering function where the catalogue has been
// exhausted. These invented combinations are never inserted in a library,
// counted as observations, or pooled with real recommendations.
async function probes(runtime, load) {
  const { styleAdmission } = await load('styleAdmission');
  const { gentleStyles, styleProfile } = await load('styleEvidence');
  const { supportedPairs } = await load('stylePairs');
  const { pairContext } = await load('pairCatalog');
  const chars = runtime.library.characters;
  const related = new Set(chars.filter((c) => gentleStyles.some((s) => c.styleTags.includes(s))).map((c) => c.char));
  const profile = styleProfile(chars, '温润');
  const eligibility = styleAdmission('masculine', profile, related, new Set());
  const request = runtime.prepareRecommendation(runtime.library, '', undefined,
    { ...runtime.initialNameFilters, gender: 'male', style: '温润' });
  const letters = request.styleSource.eligible.map((c) => c.char);
  const pool = [];
  for (const a of letters) for (const b of letters) {
    if (a === b || (!profile.anchors.has(a) && !profile.anchors.has(b)) || pairContext.expression(a, b) ||
        supportedPairs.masculine.get(a)?.includes(b) || supportedPairs.feminine.get(a)?.includes(b)) continue;
    if (eligibility.accepts(a, b, true, true)) pool.push(a + b);
  }
  return pool.sort();
}

async function splitPool(runtime, load, freeze) {
  const { catalog, families } = await previousPool();
  const raw = await probes(runtime, load);
  const probe = new Set(raw.filter((g) => digest(['fine', g])[0] >= '4'));
  let removed;
  if (transfer) {
    removed = (await read('split', base)).removed;
  } else if (freeze) {
    const files = (await readdir(archive, { recursive: true })).filter((f) => f.endsWith('.json') &&
      !f.includes('fine-order-') && !f.endsWith('split.json'));
    const tests = (await readdir(root + 'src/core/recommendation/')).filter((f) => f.endsWith('.test.ts'));
    const sources = ['README.md', 'scripts/lib/recommendation-scenarios.mjs', ...tests.map((f) => 'src/core/recommendation/' + f)];
    const excluded = new Set();
    for (const file of [...sources.map((f) => root + f), ...files.map((f) => fileURLToPath(archive) + f)]) {
      const text = await readFile(file, 'utf8');
      for (const m of text.matchAll(/(?=(\p{Script=Han}{2}))/gu)) {
        if (probe.has(m[1]) || catalog.has(m[1])) excluded.add(m[1]);
      }
    }
    removed = [...excluded].sort();
  } else removed = (await read('split')).removed;
  for (const g of removed) {
    catalog.delete(g);
    probe.delete(g);
  }
  if (transfer) probe.clear();
  const split = { protocol, families, removed: transfer ? [] : removed, catalog: catalog.size, probe: probe.size,
    hash: digest([[...catalog], [...probe]]), ...(transfer && { parent: digest(await read('split', base)) }) };
  if (freeze) {
    await mkdir(dir, { recursive: true });
    await save('split', split);
    console.log(catalog.size, probe.size);
  } else if (digest(split) !== digest(await read('split'))) throw new Error('样本隔离校验失败');
  return { catalog, probe };
}

async function probeList(runtime, load, request, letters, config) {
  const { createPairPool } = await load('pairPool');
  const { createCandidateScorer } = await load('scoring');
  const { selectNames } = await load('selectNames');
  const { rankEveryday } = await load('finalRanking');
  const { gentleContext, everydayConflict } = await load('gentleStyle');
  const { readLanguage } = await load('languageContext');
  const { surname, styleSource: source } = request;
  const ending = runtime.library.pronunciations.find((c) => c.char === surname);
  const base = gentleContext(source.library, source.style, config, ending, 'masculine');
  // Use the real position, safety and scoring checks, but supply unseen
  // spellings directly instead of claiming that they were observed.
  const gentle = { ...base, accepts: (a, b) => letters.has(a + b) && !everydayConflict(readLanguage(surname, a + b)) };
  const input = { ...request, characters: source.eligible, gentle, pronunciations: [ending] };
  const scorer = createCandidateScorer(input, 'v2', false, true);
  const pool = createPairPool(input, 'everyday', undefined, scorer);
  for (const [a, b] of letters) {
    const first = pool.byChar.get(a), last = pool.byChar.get(b);
    if (first && last) pool.add(first, last);
  }
  const selected = selectNames(pool.finish(), input, 60, undefined, undefined, config);
  const trace = new Map();
  const names = rankEveryday(selected, input.preference, trace, {
    gentle, dailyOrder: config.dailyOrder, pairedRanking: true, fineOrder: config.fineOrder,
  });
  return { names, trace };
}

async function capture(runtime, load, pools, trial) {
  const { createRecommendationEngine, inspectRecommendations } = await load('index');
  const { evaluateRecommendations } = await load('quality');
  const { READING_GAP } = await load('selectNames');
  const { normalizePinyin } = await server.ssrLoadModule('/src/core/naming/phonetic.ts');
  const config = trial ? inspectRecommendations({ surname: '', characters: [] }).diagnostics.config : v16;
  const engine = createRecommendationEngine({ ...config, candidateSubset: pools?.catalog });
  const rows = [];
  for (const [i, surname] of (pools ? protocol.surnames : ['陈', ...protocol.surnames]).entries()) {
    const shard = pools && new Set([...pools.probe].filter((_, j) => j % 6 === i % 6));
    for (const gender of protocol.genders) {
      for (const style of protocol.styles) {
        const filters = { ...runtime.initialNameFilters, gender, style };
        const request = runtime.prepareRecommendation(runtime.library, surname, undefined, filters);
        const saveRow = (names, source, allowed) => {
          const seen = new Map();
          for (const [rank, n] of names.entries()) {
            if ((allowed && !allowed.has(n.givenName)) || n.surname !== surname || !n.homophoneAssessment.safe) {
              throw new Error('隔离或谐音校验失败');
            }
            for (const p of new Set(n.characters.map((c) => normalizePinyin(c.pinyin)))) {
              if (rank - seen.get(p) < READING_GAP) throw new Error('读音间隔被破坏');
              seen.set(p, rank);
            }
          }
          const members = names.map((n) => [n.givenName, n.score, n.scoreBreakdown]);
          const order = names.map((n) => n.givenName);
          rows.push({ surname, gender, style, source, order, modern: names.slice(0, protocol.depth).map((n) => n.scoreBreakdown.modern),
            scores: digest(members.sort((a, b) => a[0].localeCompare(b[0], 'zh-CN'))) });
        };
        const result = !pools && trial ? inspectRecommendations(request) : engine.inspect(request);
        const { violations } = evaluateRecommendations(request, result, filters);
        if (result.source !== 'everyday' || violations.length) throw new Error('目录校验失败 ' + violations.join(' '));
        saveRow(result.names, 'catalog', pools?.catalog);
        if (shard && !transfer && gender === 'male' && style === '温润') {
          const probe = await probeList(runtime, load, request, shard, config);
          saveRow(probe.names, 'probe', shard);
        }
      }
    }
  }
  return { config, split: digest(await read('split')), rows };
}

function validateArms(baseline, trial) {
  if (digest(baseline.config) !== digest(v16) || digest(trial.config) !== digest({ ...v16, fineOrder: true }) ||
      baseline.split !== trial.split || baseline.rows.length !== trial.rows.length) throw new Error('细排配置或样本不一致');
  for (const [i, row] of baseline.rows.entries()) {
    const next = trial.rows[i];
    const group = (arm, start) => arm.order.slice(start, start + protocol.depth).sort();
    if (row.scores !== next.scores || row.order.length !== next.order.length ||
        ['surname', 'style', 'source', 'gender'].some((k) => row[k] !== next[k])) throw new Error('候选或分数变化');
    for (let start = 0; start < row.order.length; start += protocol.depth) {
      if (digest(group(row, start)) !== digest(group(next, start))) throw new Error('跨组移动');
    }
  }
}

// A descriptive check of production filters after the blind evaluation.
// Keep all exposed spellings for exclusion in future tests.
async function fullReport(runtime, load) {
  const before = await capture(runtime, load, undefined, false);
  const after = await capture(runtime, load, undefined, true);
  validateArms(before, after);
  const groups = {};
  for (const [i, row] of after.rows.entries()) {
    const old = before.rows[i];
    const group = groups[row.gender + row.style] ??= { lists: 0, returned: 0, changedHead: 0, changedLeader: 0 };
    const head = (r) => r.order.slice(0, protocol.head);
    group.lists++;
    group.returned += row.order.length;
    group.changedHead += Number(digest(head(row)) !== digest(head(old)));
    group.changedLeader += Number(row.order[0] !== old.order[0]);
    if (row.surname === '陈') group.example = { before: head(old), after: head(row) };
  }
  return { groups, exposed: [...new Set(after.rows.flatMap((r) => r.order))].sort(), hash: digest([before, after]) };
}

const prefix = (r) => (r.gender === 'male' ? '男' : '女') + r.style;
const key = (row, given) => prefix(row) + row.surname + given;
const byHash = (a, b) => digest(a).localeCompare(digest(b), 'en');
const headOf = (row) => row.order.slice(0, protocol.depth);

function gradeQueue(baseline) {
  const items = new Set(baseline.rows.flatMap((row) => headOf(row).map((g) => key(row, g))));
  return [...items].sort((a, b) => a.slice(0, 3).localeCompare(b.slice(0, 3), 'zh-CN') || byHash(a, b));
}

function show(queue, data) {
  console.log(digest(data), digest(queue), queue.length);
  for (let i = 0; i < queue.length; i += 10) console.log(i / 10 + 1, queue.slice(i, i + 10).join(' '));
}

function labelsFor(queue, review, data, alphabet) {
  const labels = [...review.labels.join('')];
  if (review.snapshot !== digest(data) || review.queue !== digest(queue) || labels.length !== queue.length ||
      labels.some((label) => !alphabet.includes(label))) throw new Error('冻结名单或评阅标签错误');
  return new Map(queue.map((item, i) => [item, labels[i]]));
}

// Pair only once, before looking at either order. Changing rank cannot
// silently replace a difficult comparison with a different, easier pair.
function makePairs(baseline, grades) {
  const result = new Map();
  for (const [i, row] of baseline.rows.entries()) {
    const names = headOf(row);
    const eligible = names.filter((g) => Number(grades.get(key(row, g))) === protocol.pairs.grade);
    const candidates = [];
    for (const a of eligible) for (const b of eligible) {
      if (a >= b || [...a].some((c) => b.includes(c)) ||
          Math.abs(row.modern[names.indexOf(a)] - row.modern[names.indexOf(b)]) > protocol.pairs.maxGap) continue;
      const [left, right] = [a, b].sort((x, y) => byHash(['side', key(row, x)], ['side', key(row, y)]));
      candidates.push({ left, right, id: key(row, left) + '/' + row.surname + right });
    }
    const used = new Set();
    for (const pair of candidates.sort((a, b) => byHash(a.id, b.id))) {
      if (used.has(pair.left) || used.has(pair.right)) continue;
      used.add(pair.left);
      used.add(pair.right);
      result.set(pair.id, { ...pair, i });
    }
  }
  return result;
}

function evaluate(baseline, trial, grades, pairs, votes) {
  function score(indices) {
    const selected = [...pairs.values()].filter((p) => indices.includes(p.i));
    const correct = ({ left, right, i, id }, arm) => {
      const order = arm.rows[i].order;
      return (order.indexOf(left) < order.indexOf(right) ? 'A' : 'B') === votes.get(id);
    };
    const decisive = selected.filter(({ id }) => votes.get(id) !== '=');
    function metrics(arm) {
      const head = indices.flatMap((i) => {
        const row = arm.rows[i];
        return row.order.slice(0, protocol.head).map((g) => grades.get(key(row, g)));
      });
      const wins = decisive.filter((p) => correct(p, arm)).length;
      return { filled: head.length, excellent: head.filter((g) => g === '2').length, poor: head.filter((g) => g === '0').length,
        wins, agreement: decisive.length ? Number((wins / decisive.length).toFixed(4)) : null };
    }
    const before = metrics(baseline), after = metrics(trial);
    const unique = new Set(decisive.map((p) => [p.left, p.right].sort().join('/'))).size;
    const fixed = decisive.filter((p) => correct(p, trial) && !correct(p, baseline)).length;
    const lost = decisive.filter((p) => !correct(p, trial) && correct(p, baseline)).length;
    const { minDecisive, target } = protocol.pairs;
    const { minExcellentGain, maxNewPoor, minAgreementGain } = protocol.guards;
    const protectedHead = after.excellent - before.excellent >= minExcellentGain && after.poor - before.poor <= maxNewPoor;
    const improved = after.wins - before.wins > minAgreementGain * decisive.length;
    const passed = protectedHead && improved && decisive.length >= minDecisive && after.wins >= target * decisive.length;
    return { lists: indices.length, decisive: decisive.length, ties: selected.length - decisive.length, unique,
      before, after, fixed, lost, protectedHead, improved, passed };
  }
  const group = (accept) => score(baseline.rows.flatMap((row, i) => accept(row) ? [i] : []));
  const catalog = group((r) => r.source === 'catalog');
  const probe = group((r) => r.source === 'probe');
  const groups = {};
  for (const gender of protocol.genders) for (const style of protocol.styles) {
    groups[gender + style] = group((r) => r.source === 'catalog' && r.style === style && r.gender === gender);
  }
  return { baseline: digest(baseline), trial: digest(trial), decisions: digest([[...grades], [...votes]]),
    review: 'single-ai', labels: grades.size, comparisons: pairs.size, catalog, groups, probe };
}

const server = await createServer({ root, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, watch: null, hmr: false } });
try {
  const runtime = await loadScenarios(root, server);
  const load = (name) => server.ssrLoadModule('/src/core/recommendation/' + name + '.ts');
  const mode = process.argv[2];
  if (!transfer && ['--full', '--full-check'].includes(mode)) {
    const report = await fullReport(runtime, load);
    if (mode === '--full') await save('full', report);
    else if (digest(report) !== digest(await read('full'))) throw new Error('全库诊断漂移');
    console.log(JSON.stringify(report.groups));
  } else if (mode === '--split') await splitPool(runtime, load, true);
  else if (mode === '--baseline' || mode === '--freeze') {
    const snapshot = await capture(runtime, load, await splitPool(runtime, load, false), mode === '--freeze');
    if (mode === '--freeze') validateArms(await read('baseline'), snapshot);
    await save(mode === '--baseline' ? 'baseline' : 'frozen', snapshot);
    console.log(digest(snapshot), snapshot.rows.length, snapshot.rows.filter((r) => r.source === 'probe').map((r) => r.order.length));
  } else {
    const baseline = await read('baseline');
    const trial = await read('frozen');
    validateArms(baseline, trial);
    const queue = gradeQueue(baseline);
    if (mode === '--queue') show(queue, [baseline, trial]);
    else {
      const review = await read('review');
      const grades = labelsFor(queue, review, [baseline, trial], '012');
      const pairs = makePairs(baseline, grades);
      const questions = [...pairs.keys()].sort(byHash);
      if (mode === '--pairs') show(questions, review);
      else if (['--check', '--evaluate', '--gate'].includes(mode)) {
        const votes = labelsFor(questions, await read('preferences'), review, 'AB=');
        const report = evaluate(baseline, trial, grades, pairs, votes);
        if (mode === '--evaluate') await save('report', report);
        else {
          const pools = await splitPool(runtime, load, false);
          if (report.baseline !== digest(await capture(runtime, load, pools, false)) ||
              report.trial !== digest(await capture(runtime, load, pools, true)) ||
              digest(report) !== digest(await read('report'))) throw new Error('细排复验结果漂移');
        }
        console.log(report.catalog, report.groups, report.probe);
        if (mode !== '--check' && (!report.catalog.passed || !report.groups.male温润.passed)) process.exitCode = 1;
      } else throw new Error('Unknown mode');
    }
  }
} finally {
  await server.close();
}

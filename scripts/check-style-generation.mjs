import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { digest, loadScenarios, version17Config } from './lib/recommendation-scenarios.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const archive = new URL('../docs/naming-benchmark/', import.meta.url);
const second = process.argv.includes('--fresh');
const dir = new URL(second ? 'style-generation-v2/' : 'style-generation-v1/', archive);
const read = async (file, base = dir) => JSON.parse(await readFile(new URL(file + '.json', base), 'utf8'));
const save = (file, data) => writeFile(new URL(file + '.json', dir), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const prior = (name) => read(name, archive);
const v13 = { dynamicRetrieval: false, rankingModel: 'v2', pairedRanking: true, refineOrder: true,
  masculineFit: true, gentleStyle: ['清雅', '书卷', '儒雅'], styleContrast: true, styleSupply: true, styleTail: 'guarded' };
const v15 = { ...v13, dailyOrder: 'supported' };
const firstTrial = { ...v15, styleGeneration: true };
const protocol = {
  surnames: [...(second ? '厉臧贝车郜巴云经危元屠司' : '欧虞芮储荀卞闻丘席古米时')],
  genders: ['male', 'female'], styles: ['儒雅', '温润'], depth: 8, head: 5,
  grades: ['明显性别错位、词语感或日常称呼问题', '可以使用，风格、年代、听写或协调性有保留', '性别和风格协调，连姓自然，耐听且易于日常称呼'],
  pairs: { grade: 2, maxNaturalnessGap: 3, maxPerRow: 3, minDecisive: 16, minWinRate: 0.6,
    rule: '同姓、同性别、同风格、同榜，双方均优秀，字形不重叠。优先连姓口语、性别与风格协调，再看辨识度。难分高下记平。' },
  generation: { minExcellentGain: 1, maxPoorGain: 0, minHeadCoverageGain: 0, maxOpposing: 0 },
};

async function remaining() {
  const split = await prior('daily-order-v2/split');
  const previous = await prior('daily-order-v2/frozen');
  const families = new Set([...split.excludedSurnames, ...split.protocol.surnames]);
  if (second) for (const s of (await prior('style-generation-v1/split')).protocol.surnames) families.add(s);
  if (new Set(protocol.surnames).size !== protocol.surnames.length ||
      protocol.surnames.some((s) => families.has(s))) throw new Error('姓氏重复');
  const used = new Set([...split.removed, ...(await prior('unseen-v1/split')).development,
    ...(await prior('style-balance-v2/split')).supplement.development]);
  for (const row of previous.rows) for (const g of [...row.prior, ...row.next]) used.add(g);
  if (second) {
    const first = await prior('style-generation-v1/frozen');
    for (const row of first.rows) for (const g of [...row.prior.order, ...row.next.order]) used.add(g);
    for (const g of first.exposed) used.add(g);
    for (const g of (await prior('style-generation-v1/split')).removed) used.add(g);
    const { pairs } = JSON.parse(await readFile(new URL('../src/core/recommendation/style-sparse.json', import.meta.url), 'utf8'));
    const sparse = Object.values(pairs).flatMap((table) => Object.entries(table)
      .flatMap(([a, endings]) => [...endings].map((b) => a + b))).sort();
    const held = (await prior('style-balance-v4/split')).held.filter((g) => !used.has(g));
    // One quarter is for development. Exclude every earlier benchmark
    // spelling, even those only seen in a free-combination experiment.
    const supplemental = sparse.filter((g) => digest(['sparse', g])[0] >= '4' && !used.has(g));
    return { pool: [...held, ...supplemental], families: [...families].sort(), source: digest([first, sparse]) };
  }
  const pool = (await prior('style-balance-v4/split')).held.filter((g) => !used.has(g));
  return { pool, families: [...families].sort(), source: digest([split, previous]) };
}

// The previous full-catalogue diagnostic had no saved orders. Replay both
// arms once and reserve none of the spellings exposed in those lists.
async function partition(runtime, load) {
  const { pool, families, source } = await remaining();
  if (second) {
    const excluded = new Set();
    const tests = (await readdir(new URL('../src/core/recommendation/', import.meta.url))).filter((f) => f.endsWith('.test.ts'));
    const files = (await readdir(archive, { recursive: true })).filter((f) => f.endsWith('.json'));
    const sources = ['README.md', 'scripts/lib/recommendation-scenarios.mjs', ...tests.map((f) => 'src/core/recommendation/' + f)];
    const inherited = new Set((await prior('style-balance-v4/split')).held);
    const urls = [...files.map((f) => new URL(f.replaceAll('\\', '/'), archive)), ...sources.map((f) => new URL('../' + f, import.meta.url))];
    for (const url of urls) {
      const text = await readFile(url, 'utf8');
      for (const match of text.matchAll(/(?=(\p{Script=Han}{2}))/gu)) {
        if (!inherited.has(match[1])) excluded.add(match[1]);
      }
    }
    const held = pool.filter((g) => !excluded.has(g));
    return { protocol, families, source, removed: pool.filter((g) => excluded.has(g)), count: held.length, hash: digest(held) };
  }
  const { createRecommendationEngine } = await load('recommendation/index');
  const { analyzeBazi } = await load('bazi/strengthAnalysis');
  const { BAZI_GOLDEN_CASES } = await load('bazi/goldenCases');
  const earlier = (await prior('daily-order-v2/split')).protocol;
  const seen = new Set();
  for (const [i, surname] of earlier.surnames.entries()) {
    const tendencies = i % 3 ? analyzeBazi(BAZI_GOLDEN_CASES[i % 3].bazi).namingTendencies : undefined;
    for (const gender of earlier.genders) {
      for (const style of ['全部', ...earlier.styles]) {
        const request = runtime.prepareRecommendation(runtime.library, surname, tendencies,
          { ...runtime.initialNameFilters, gender, style, preferDistinct: style !== '全部' && i % 4 === 3,
            warmPreview: style === '温润' && i % 2 === 1 });
        for (const config of [v13, v15]) {
          const engine = createRecommendationEngine(request.styleSource?.preview
            ? { ...config, gentleStyle: true, warmInference: true } : config);
          for (const n of engine.recommend(request).names) seen.add(n.givenName);
        }
      }
    }
  }
  const held = pool.filter((g) => !seen.has(g));
  return { protocol, families, source, removed: pool.filter((g) => seen.has(g)), count: held.length, hash: digest(held) };
}

async function reserved() {
  const split = await read('split');
  const { pool, families, source } = await remaining();
  const removed = new Set(split.removed);
  const held = new Set(pool.filter((g) => !removed.has(g)));
  if (source !== split.source || digest(families) !== digest(split.families) || digest(protocol) !== digest(split.protocol) ||
      held.size < 5000 || held.size !== split.count || digest([...held]) !== split.hash) throw new Error('分区漂移');
  return held;
}

async function capture(runtime, load, full = false, replayFine = false) {
  const { createRecommendationEngine, inspectRecommendations } = await load('recommendation/index');
  const { evaluateRecommendations } = await load('recommendation/quality');
  const { pairContext } = await load('recommendation/pairCatalog');
  const candidateSubset = full ? undefined : await reserved();
  // Remove any new spellings from the ordinary regression run before
  // either arm sees the reserved pool, including below the first screen.
  const exposed = new Set();
  for (const { request } of full ? [] : runtime.scenarios) {
    if (!protocol.styles.includes(request.styleSource?.style)) continue;
    if (protocol.surnames.includes(request.surname)) throw new Error('开发姓氏重叠');
    const regular = createRecommendationEngine(second ? { ...v15, styleGeneration: 'supported', fineOrder: true } : firstTrial)
      .inspect(request);
    for (const n of regular.names) {
      if (candidateSubset.delete(n.givenName)) exposed.add(n.givenName);
    }
  }
  const rows = [];
  for (const surname of full ? [...protocol.surnames, '陈'] : protocol.surnames) {
    if (!runtime.library.pronunciations.some((c) => c.char === surname)) throw new Error('缺少姓氏读音');
    for (const gender of protocol.genders) {
      for (const style of protocol.styles) {
        const filters = { ...runtime.initialNameFilters, gender, style };
        const request = runtime.prepareRecommendation(runtime.library, surname, undefined, filters);
        const { fineOrder, ...live } = version17Config(inspectRecommendations({ ...request, surname: '' }).diagnostics.config);
        if (!fineOrder || digest(live) !== digest({ ...v15, styleGeneration: 'supported' })) throw new Error('默认配置漂移');
        const run = (config) => {
          const result = createRecommendationEngine({ ...config, candidateSubset }).inspect(request);
          const { violations } = evaluateRecommendations(request, result, filters);
          if (result.source !== 'everyday' || violations.length ||
              result.names.some((n) => n.surname !== surname || (candidateSubset && !candidateSubset.has(n.givenName)))) {
            throw new Error([surname, gender, style, ...violations].join(' '));
          }
          const opposite = gender === 'male' ? 'feminine' : 'masculine';
          const order = result.names.map((n) => n.givenName);
          return { candidates: result.diagnostics.stages[0].candidates, order,
            opposing: order.filter((g) => pairContext.expression(g[0], g[1]) === opposite).length,
            modern: result.names.slice(0, protocol.depth).map((n) => n.scoreBreakdown.modern) };
        };
        const prior = replayFine ? live : second && !full ? firstTrial : v15;
        const next = replayFine ? { ...live, fineOrder } : second ? live : firstTrial;
        rows.push({ surname, gender, style, prior: run(prior), next: run(next) });
      }
    }
  }
  if (full) {
    const summary = {};
    const seen = new Set();
    for (const { gender, style, surname, prior, next } of rows) {
      const group = summary[gender + style] ??= {};
      for (const [version, arm] of Object.entries({ prior, next })) {
        const metrics = group[version] ??= { returned: 0, opposing: 0, full: 0 };
        metrics.returned += arm.order.length;
        metrics.full += Number(arm.order.length === 60);
        metrics.opposing += arm.opposing;
        for (const g of arm.order) seen.add(g);
      }
      if (surname === '陈') group.example = next.order.slice(0, 5);
    }
    return { summary, exposed: [...seen].sort(), hash: digest(rows) };
  }
  return { protocol: digest(protocol), split: digest(await read('split')), exposed: [...exposed].sort(),
    size: candidateSubset.size, hash: digest([...candidateSubset]), rows };
}

const key = (row, given) => (row.gender === 'male' ? '男' : '女') + row.style + row.surname + given;
const byHash = (a, b) => digest(a).localeCompare(digest(b), 'en');

function queueOf(snapshot) {
  const names = new Set();
  for (const row of snapshot.rows) {
    for (const arm of [row.prior, row.next]) {
      for (const given of arm.order.slice(0, protocol.depth)) names.add(key(row, given));
    }
  }
  // Group by brief only. Never show scores, ranks or version.
  return [...names].sort((a, b) => a.slice(0, 3).localeCompare(b.slice(0, 3), 'zh-CN') || byHash(a, b));
}

function labelsFor(queue, review, snapshot, alphabet) {
  const labels = [...review.labels.join('')];
  if (review.snapshot !== digest(snapshot) || review.queue !== digest(queue) || labels.length !== queue.length ||
      labels.some((v) => !alphabet.includes(v))) throw new Error('标签或冻结顺序不一致');
  return new Map(queue.map((name, i) => [name, labels[i]]));
}

function printQueue(queue, snapshot) {
  console.log(digest(snapshot), digest(queue), queue.length);
  for (let i = 0; i < queue.length; i += 10) console.log(i / 10 + 1, queue.slice(i, i + 10).join(' '));
}

// Select without knowing either rank or the eventual preference label.
// Disjoint letters within a pair and at most one use of each name per list.
function comparisons(snapshot, grades) {
  const all = new Map();
  const { grade, maxNaturalnessGap, maxPerRow } = protocol.pairs;
  for (const row of snapshot.rows) {
    for (const arm of ['prior', 'next']) {
      const { order, modern } = row[arm];
      const choices = [];
      for (let i = 0; i < modern.length; i++) {
        for (let j = i + 1; j < modern.length; j++) {
          const a = order[i], b = order[j];
          if (Math.abs(modern[i] - modern[j]) > maxNaturalnessGap || [...a].some((c) => b.includes(c)) ||
              [a, b].some((g) => Number(grades.get(key(row, g))) !== grade)) continue;
          const [left, right] = [a, b].sort((x, y) => byHash(['pair', key(row, x)], ['pair', key(row, y)]));
          const id = key(row, left) + '/' + row.surname + right;
          choices.push({ id, left, right, winner: a === left ? 'A' : 'B' });
        }
      }
      const used = new Set();
      for (const { id, left, right, winner } of choices.sort((a, b) => byHash(a.id, b.id))) {
        if (used.size >= 2 * maxPerRow) break;
        if (used.has(left) || used.has(right)) continue;
        used.add(left);
        used.add(right);
        if (!all.has(id)) all.set(id, { prior: null, next: null });
        all.get(id)[arm] = winner;
      }
    }
  }
  return all;
}

const fraction = (n, d) => d ? Number((n / d).toFixed(4)) : null;

function comparePreferences(pairs, votes, arm, shared = false) {
  let correct = 0, tied = 0, missed = 0;
  for (const [id, prediction] of pairs) {
    if (!prediction[arm] || (shared && (!prediction.next || !prediction.prior))) continue;
    if (votes.get(id) === '=') tied++;
    else if (votes.get(id) === prediction[arm]) correct++;
    else missed++;
  }
  const decisive = correct + missed;
  return { correct, missed, tied, decisive, winRate: fraction(correct, decisive),
    withTies: fraction(correct + tied / 2, decisive + tied) };
}

// Development only. Keep the previously reviewed comparisons even if a
// movement between positions 8 and 9 would change which names get paired.
function replayPreferences(frozen, replay, pairs, votes) {
  const ranks = new Map();
  for (const [i, row] of replay.rows.entries()) {
    const original = frozen.rows[i];
    const head = (arm) => arm.order.slice(0, 10).sort();
    if (key(row, '') !== key(original, '') || digest(row.prior) !== digest(original.next) ||
        digest(head(row.prior)) !== digest(head(row.next))) throw new Error('开发集候选漂移');
    row.next.order.slice(0, 10).forEach((g, rank) => ranks.set(key(row, g), rank));
  }
  const matched = [];
  for (const [id, { next: prior }] of pairs) {
    if (!prior) continue;
    const [left, right] = id.split('/');
    const a = ranks.get(left), b = ranks.get(left.slice(0, -right.length) + right);
    if (a === undefined || b === undefined || a === b) throw new Error('开发集成对样本缺失');
    matched.push([id, { prior, next: a < b ? 'A' : 'B' }]);
  }
  const groups = protocol.genders.flatMap((gender) => protocol.styles.map((style) => key({ gender, style, surname: '' }, '')));
  for (const prefix of ['', ...groups]) {
    const rows = matched.filter(([id]) => id.startsWith(prefix));
    console.log(prefix || '开发集', comparePreferences(rows, votes, 'prior'), comparePreferences(rows, votes, 'next'));
  }
}

function evaluate(snapshot, grades, pairs, votes) {
  function summary(rows, arm) {
    const all = rows.flatMap((row) => row[arm].order);
    const head = rows.flatMap((row) => row[arm].order.slice(0, protocol.head).map((g) => grades.get(key(row, g))));
    const modern = rows.flatMap((row) => row[arm].modern.slice(0, protocol.head));
    return { lists: rows.length, returned: all.length, unique: new Set(all).size,
      opposing: rows.reduce((total, row) => total + row[arm].opposing, 0),
      slots: rows.length * protocol.head, filled: head.length,
      excellent: head.filter((g) => g === '2').length, poor: head.filter((g) => g === '0').length,
      meanNaturalness: fraction(modern.reduce((a, b) => a + b, 0), modern.length) };
  }
  const compare = (arm, shared) => comparePreferences(pairs, votes, arm, shared);
  const both = (rows) => ({ prior: summary(rows, 'prior'), next: summary(rows, 'next') });
  const total = both(snapshot.rows);
  const groups = {};
  for (const gender of protocol.genders) {
    for (const style of protocol.styles) {
      groups[gender + style] = both(snapshot.rows.filter((r) => r.style === style && r.gender === gender));
    }
  }
  const { next, prior } = total;
  const rules = protocol.generation;
  const generationPassed = next.excellent - prior.excellent >= rules.minExcellentGain &&
    next.poor - prior.poor <= rules.maxPoorGain && next.filled - prior.filled >= rules.minHeadCoverageGain &&
    next.opposing <= rules.maxOpposing;
  const preference = { prior: compare('prior'), next: compare('next'),
    common: { prior: compare('prior', true), next: compare('next', true) } };
  const preferencePassed = preference.next.decisive >= protocol.pairs.minDecisive &&
    preference.next.correct >= protocol.pairs.minWinRate * preference.next.decisive;
  return { snapshot: digest(snapshot), review: 'single-ai', labelCount: grades.size, pairCount: pairs.size,
    decisions: digest([[...grades], [...votes]]), total, groups, preference, generationPassed, preferencePassed };
}

const server = await createServer({ root, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, watch: null, hmr: false } });
try {
  const runtime = await loadScenarios(root, server);
  const load = (name) => server.ssrLoadModule('/src/core/' + name + '.ts');
  const mode = process.argv[2];
  if (mode === '--split') {
    const split = await partition(runtime, load);
    await mkdir(dir, { recursive: true });
    await save('split', split);
    console.log('未用双字名', (await reserved()).size, '已排除姓氏', split.families.length);
  } else if (second && ['--full', '--full-check'].includes(mode)) {
    const data = await capture(runtime, load, true);
    if (mode === '--full') await save('full', data);
    else if (digest(data) !== digest(await read('full'))) throw new Error('全量诊断结果漂移');
    console.log(data.summary);
  } else if (mode === '--freeze') {
    const frozen = await capture(runtime, load);
    await save('frozen', frozen);
    console.log('Frozen', frozen.size, digest(frozen));
  } else if (mode === '--queue') {
    const frozen = await read('frozen');
    printQueue(queueOf(frozen), frozen);
  } else if (['--pairs', '--evaluate', '--check', '--gate', '--replay-fine'].includes(mode)) {
    const frozen = await read('frozen');
    const review = await read('review');
    const grades = labelsFor(queueOf(frozen), review, frozen, '012');
    const pairs = comparisons(frozen, grades);
    const queue = [...pairs.keys()].sort(byHash);
    if (mode === '--pairs') printQueue(queue, review);
    else if (mode === '--replay-fine') {
      if (!second) throw new Error('细排开发集复算需要 --fresh');
      const votes = labelsFor(queue, await read('preferences'), review, 'AB=');
      replayPreferences(frozen, await capture(runtime, load, false, true), pairs, votes);
    }
    else {
      const votes = labelsFor(queue, await read('preferences'), review, 'AB=');
      const report = evaluate(frozen, grades, pairs, votes);
      if (mode === '--evaluate') await save('report', report);
      else if (digest(frozen) !== digest(await capture(runtime, load)) ||
          digest(report) !== digest(await read('report'))) throw new Error('风格生成或成对评测漂移');
      console.log(report.total, report.preference, '候选生成达标', report.generationPassed, '成对偏好达标', report.preferencePassed);
      for (const gender of protocol.genders) {
        for (const style of protocol.styles) {
          const prefix = key({ gender, style, surname: '' }, '');
          console.log(prefix, comparePreferences([...pairs].filter(([id]) => id.startsWith(prefix)), votes, 'next'));
        }
      }
      // Reproducibility and admission of a new ordering policy are separate.
      // A failed preference trial remains part of the regression suite.
      if (!report.generationPassed || (mode !== '--check' && !report.preferencePassed)) process.exitCode = 1;
    }
  } else {
    throw new Error('Expected --split, --freeze, --queue, --pairs, --evaluate, --gate, --check, --replay-fine --fresh or --full[-check] --fresh');
  }
} finally {
  await server.close();
}

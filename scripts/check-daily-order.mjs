import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { digest, loadScenarios, version17Config } from './lib/recommendation-scenarios.mjs';
import { acceptanceProtocol } from './lib/recommendation-acceptance.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const archive = new URL('../docs/naming-benchmark/', import.meta.url);
const second = process.argv.includes('--fresh');
const trialDir = new URL('daily-order-v1/', archive);
const dir = second ? new URL('daily-order-v2/', archive) : trialDir;
const read = async (file, base = dir) => JSON.parse(await readFile(new URL(file + '.json', base), 'utf8'));
const save = (file, data) => writeFile(new URL(file + '.json', dir), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const v13 = { dynamicRetrieval: false, rankingModel: 'v2', pairedRanking: true, refineOrder: true,
  masculineFit: true, gentleStyle: ['清雅', '书卷', '儒雅'], styleContrast: true, styleSupply: true, styleTail: 'guarded' };
const protocol = {
  surnames: [...(second ? '成代符华纪曲万文肖于闫窦' : '付耿谷关管兰牛尚伍项薛喻')],
  genders: ['male', 'female'],
  styles: ['清雅', '书卷', '儒雅', '温润'],
  depth: 5,
  grades: ['明显不像日常人名或使用有明显障碍', '可用但有较明显的风格、时代感或听写顾虑', '自然、耐听，适合日常使用'],
  // Do not reward missing results. Compare identical, already admitted candidates.
  criteria: { sameCandidates: true, maxNewPoor: 0, minMeanGain: 0, minNaturalnessGain: -0.2, maxNewAmbiguous: 0 },
};

// Carry forward only unused spellings. All historical orders (including the
// losing arm) and development queries are exclusions, never training labels.
async function partition(runtime, engine) {
  const prior = (file) => read(file, archive);
  const previous = await prior('style-balance-v4/split');
  const families = new Set([...(await prior('masculine-v3/split')).surnames,
    ...acceptanceProtocol('masculine-v3').lists.map((r) => r.surname)]);
  const exclude = new Set([...(await prior('unseen-v1/split')).development,
    ...(await prior('style-balance-v2/split')).supplement.development]);
  for (const batch of ['masculine-styles-v1', 'gentle-v1', 'warm-v1', ...[1, 2, 3, 4].map((v) => 'style-balance-v' + v)]) {
    for (const stage of batch === 'masculine-styles-v1' ? ['frozen'] : ['baseline', 'frozen']) {
      const data = await prior(batch + '/' + stage);
      for (const row of [...data.cases, ...(data.shadow ?? [])]) {
        families.add(row.surname);
        for (const given of row.order ?? row.orders.flatMap((entry) => entry.order)) exclude.add(given);
      }
    }
  }
  const tests = (await readdir(new URL('../src/core/recommendation/', import.meta.url))).filter((f) => f.endsWith('.test.ts'));
  const sources = ['README.md', 'scripts/lib/recommendation-scenarios.mjs', ...tests.map((f) => 'src/core/recommendation/' + f)];
  for (const source of sources) {
    const text = await readFile(new URL('../' + source, import.meta.url), 'utf8');
    for (const hit of text.matchAll(/(?=(\p{Script=Han}{2}))/gu)) exclude.add(hit[1]);
    for (const hit of text.matchAll(/surname:\s*'([^']{1,2})'/gu)) families.add(hit[1]);
  }
  for (const given of '甘霖 思远 书恒 思言 景初 冠雄 清洁 逸舟 心如 清宁 仲晖'.split(' ')) exclude.add(given);
  function collect(input, mode) {
    families.add(input.surname);
    for (const n of engine.recommend(input, mode).names) exclude.add(n.givenName);
  }
  for (const { request, filters } of runtime.scenarios) collect(request, filters.mode);
  for (const { request, filters } of runtime.defaultScenarios) {
    for (const opts of [{ preferDistinct: true }, { preferDistinct: true, styleExamples: ['思远', '书恒'] }]) {
      collect(runtime.prepareRecommendation(runtime.library, request.surname, request.tendencies, { ...filters, ...opts }));
    }
  }
  for (const gender of ['male', 'female', 'all']) {
    for (const includeCharacters of ['', '甘', '霖', '思']) {
      collect(runtime.prepareRecommendation(runtime.library, '陈', undefined,
        { ...runtime.initialNameFilters, gender, includeCharacters }));
    }
  }
  if (second) {
    const first = await read('split', trialDir);
    for (const s of [...first.excludedSurnames, ...first.protocol.surnames]) families.add(s);
    for (const given of first.removed) exclude.add(given);
    for (const row of (await read('frozen', trialDir)).rows) {
      for (const given of [...row.prior, ...row.next]) exclude.add(given);
    }
  }
  if (protocol.surnames.some((s) => families.has(s)) || new Set(protocol.surnames).size !== protocol.surnames.length) {
    throw new Error('姓氏隔离失败');
  }
  const held = previous.held.filter((given) => !exclude.has(given));
  if (held.length < 5000 || new Set(held).size !== held.length) throw new Error('保留集错误');
  return { protocol, prior: digest(previous), excludedSurnames: [...families].sort(),
    removed: previous.held.filter((g) => exclude.has(g)), heldCount: held.length, heldDigest: digest(held) };
}

async function reservedPool(split) {
  const previous = await read('style-balance-v4/split', archive);
  const removed = new Set(split.removed);
  const candidateSubset = new Set(previous.held.filter((given) => !removed.has(given)));
  if (digest(split.protocol) !== digest(protocol) || split.prior !== digest(previous) ||
      split.heldDigest !== digest([...candidateSubset]) || candidateSubset.size !== split.heldCount ||
      protocol.surnames.some((s) => split.excludedSurnames.includes(s))) throw new Error('冻结分区不一致');
  const development = new Set([...(await read('unseen-v1/split', archive)).development,
    ...(await read('style-balance-v2/split', archive)).supplement.development]);
  if ([...candidateSubset].some((g) => development.has(g))) throw new Error('双字名与开发集重叠');
  if (second) {
    for (const row of (await read('frozen', trialDir)).rows) {
      if (protocol.surnames.includes(row.surname) || [...row.prior, ...row.next].some((g) => candidateSubset.has(g))) {
        throw new Error('复验分区与第一轮重叠');
      }
    }
  }
  return candidateSubset;
}

async function capture(runtime, load, split) {
  const candidateSubset = split && await reservedPool(split);
  const { createRecommendationEngine, inspectRecommendations } = await load('recommendation/index');
  const { evaluateRecommendations } = await load('recommendation/quality');
  const { comparisonProfile } = await load('recommendation/compareCandidates');
  const { wordReading } = await load('recommendation/dailyOrder');
  const { pairUsage } = await load('recommendation/pairCatalog');
  const { analyzeBazi } = await load('bazi/strengthAnalysis');
  const { BAZI_GOLDEN_CASES } = await load('bazi/goldenCases');
  const rows = [];
  const stats = {};
  const pool = new Set();
  const configs = new Map();
  for (const [i, surname] of protocol.surnames.entries()) {
    const chart = i % 3 === 0 ? null : i % 3;
    const tendencies = chart === null ? undefined : analyzeBazi(BAZI_GOLDEN_CASES[chart].bazi).namingTendencies;
    for (const gender of protocol.genders) {
      for (const style of ['全部', ...protocol.styles]) {
        const filters = { ...runtime.initialNameFilters, gender, style,
          preferDistinct: style !== '全部' && i % 4 === 3, warmPreview: style === '温润' && i % 2 === 1 };
        const request = runtime.prepareRecommendation(runtime.library, surname, tendencies, filters);
        // Resolve the live settings without admitting any unreserved candidate.
        const release = version17Config(inspectRecommendations({ ...request, surname: '' }).diagnostics.config);
        const { styleGeneration, fineOrder, ...historical } = release;
        const live = second ? historical : { ...historical, dailyOrder: true };
        const { dailyOrder, ...prior } = live;
        const baseline = request.styleSource?.preview ? { ...v13, gentleStyle: true, warmInference: true } : v13;
        if (!fineOrder || !styleGeneration || dailyOrder !== (second ? 'supported' : true) || digest(prior) !== digest(baseline)) {
          throw new Error('发布配置与对照不匹配');
        }
        configs.set(digest(live), live);
        const run = (config) => {
          const result = createRecommendationEngine({ ...config, candidateSubset }).inspect(request);
          const { violations } = evaluateRecommendations(request, result, filters);
          const { names } = result;
          // A restricted style can yield fewer than five attestations.
          // Count the shortfall on both sides; never widen the reserved pool.
          if ((candidateSubset && result.source !== 'everyday') || violations.length || (style === '全部' && names.length < protocol.depth) ||
              names.some((n) => n.surname !== surname || (candidateSubset && !candidateSubset.has(n.givenName)))) {
            throw new Error('样本不足、隔离或质量校验失败 ' + [surname, gender, style, names.length, ...violations].join(' '));
          }
          const order = names.map((n) => n.givenName);
          const members = names.map((n) => [n.givenName, n.score, n.scoreBreakdown]).sort(([a], [b]) => a.localeCompare(b, 'zh-CN'));
          for (const n of names) pool.add(n.givenName);
          for (const n of names.slice(0, protocol.depth)) {
            if (stats[n.fullName]) continue;
            const { spelling, ambiguity } = comparisonProfile(n);
            const usage = pairUsage().describe(n.givenName);
            stats[n.fullName] = {
              modern: n.scoreBreakdown.modern, coverage: usage.surnames ?? null, spelling, ambiguity,
              word: Boolean(wordReading(...n.characters)), alternative: usage.alternatives.length > 0,
            };
          }
          return { order, members: digest(members) };
        };
        const old = run(baseline);
        const trial = run(live);
        rows.push({ surname, gender, style, chart, distinct: filters.preferDistinct, preview: !!request.styleSource?.preview,
          prior: old.order, next: trial.order, same: old.members === trial.members });
      }
    }
  }
  return { split: split ? digest(split) : null, configs: [...configs.values()], uniqueGiven: pool.size, rows, stats };
}

function queueOf(snapshot) {
  const queue = new Set();
  for (const { gender, surname, prior, next } of snapshot.rows) {
    for (const order of [prior, next]) {
      for (const given of order.slice(0, protocol.depth)) {
        queue.add((gender === 'male' ? '男' : '女') + surname + given);
      }
    }
  }
  return [...queue].sort((a, b) => digest(['daily-order', a]).localeCompare(digest(['daily-order', b]), 'en'));
}

function evaluate(snapshot, review) {
  const queue = queueOf(snapshot);
  const labels = [...review.grades.join('')];
  if (review.snapshot !== digest(snapshot) || review.queue !== digest(queue) || labels.length !== queue.length ||
      labels.some((g) => !['0', '1', '2'].includes(g))) throw new Error('评审记录与样本不匹配');
  const grade = new Map(queue.map((key, i) => [key, Number(labels[i])]));
  return summarizeLists(snapshot, grade, review);
}

function summarizeLists(snapshot, grade, review) {
  const mean = (numbers) => numbers.length ? Number((numbers.reduce((s, x) => s + x, 0) / numbers.length).toFixed(4)) : null;
  function summarize(rows, arm) {
    const heads = rows.flatMap(({ surname, gender, [arm]: order }) => order.slice(0, protocol.depth)
      .map((given, rank) => ({ ...snapshot.stats[surname + given], given, rank,
        value: grade?.get((gender === 'male' ? '男' : '女') + surname + given) })));
    const coverage = heads.flatMap((x) => x.coverage === null ? [] : [x.coverage]);
    return {
      positions: heads.length, uniqueGiven: new Set(heads.map((x) => x.given)).size,
      ...(grade && { good: heads.filter((x) => x.value === 2).length, poor: heads.filter((x) => x.value === 0).length,
        meanGrade: mean(heads.map((x) => x.value)), firstGrade: mean(heads.filter((x) => !x.rank).map((x) => x.value)) }),
      meanModern: mean(heads.map((x) => x.modern)), knownCoverage: coverage.length, meanCoverage: mean(coverage),
      spelling: mean(heads.map((x) => x.spelling)), alternative: heads.filter((x) => x.alternative).length,
      ambiguity: heads.filter((x) => x.ambiguity).length, words: heads.filter((x) => x.word).length,
    };
  }
  function compare(rows) {
    const changed = rows.filter((r) => digest(r.prior.slice(0, protocol.depth)) !== digest(r.next.slice(0, protocol.depth)));
    const replacements = rows.reduce((n, r) => n + r.next.slice(0, protocol.depth)
      .filter((g) => !r.prior.slice(0, protocol.depth).includes(g)).length, 0);
    const short = (arm) => rows.filter((r) => r[arm].length < protocol.depth).length;
    return { lists: rows.length, shortPrior: short('prior'), shortNext: short('next'), changed: changed.length, replacements,
      prior: summarize(rows, 'prior'), next: summarize(rows, 'next') };
  }
  const rows = snapshot.rows;
  const all = compare(rows);
  if (!grade) return { scope: 'full-catalogue', all, general: compare(rows.filter((r) => r.style === '全部')) };
  const { prior, next } = all;
  const criteria = protocol.criteria;
  const passed = prior.positions > 0 && prior.positions === next.positions && (!criteria.sameCandidates || rows.every((r) => r.same)) &&
    next.poor - prior.poor <= criteria.maxNewPoor && next.meanGrade - prior.meanGrade >= criteria.minMeanGain &&
    next.meanModern - prior.meanModern >= criteria.minNaturalnessGain && next.ambiguity - prior.ambiguity <= criteria.maxNewAmbiguous;
  return { snapshot: digest(snapshot), review: digest(review), uniqueRatings: grade.size, all, passed,
    sameCandidates: rows.filter((r) => r.same).length, uniqueGiven: snapshot.uniqueGiven,
    general: compare(rows.filter((r) => r.style === '全部')),
    styles: Object.fromEntries(protocol.styles.map((style) => [style, compare(rows.filter((r) => r.style === style))])),
    male: compare(rows.filter((r) => r.gender === 'male')), female: compare(rows.filter((r) => r.gender === 'female')),
    changed: compare(rows.filter((r) => digest(r.prior.slice(0, protocol.depth)) !== digest(r.next.slice(0, protocol.depth)))) };
}

const server = await createServer({ root, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, watch: null, hmr: false } });
try {
  const runtime = await loadScenarios(root, server);
  const load = (name) => server.ssrLoadModule('/src/core/' + name + '.ts');
  const { createRecommendationEngine } = await load('recommendation/index');
  const mode = process.argv[2];
  if (mode === '--split') {
    const split = await partition(runtime, createRecommendationEngine(v13));
    await mkdir(dir, { recursive: true });
    await save('split', split);
    console.log('未用双字名', split.heldCount, '已排除姓氏', split.excludedSurnames.length);
  } else if (mode === '--full' && second) {
    // Descriptive only. No holdout grades are used with the unrestricted engine.
    console.log(JSON.stringify(summarizeLists(await capture(runtime, load))));
  } else if (mode === '--freeze') {
    const split = await read('split');
    const snapshot = await capture(runtime, load, split);
    await save('frozen', snapshot);
    console.log('Frozen', digest(snapshot));
  } else if (mode === '--queue') {
    const frozen = await read('frozen');
    const queue = queueOf(frozen);
    console.log(digest(frozen), digest(queue), queue.length);
    for (let i = 0; i < queue.length; i += 12) console.log(i / 12 + 1, queue.slice(i, i + 12).join(' '));
  } else if (mode === '--evaluate' || mode === '--check') {
    const snapshot = await read('frozen');
    const report = evaluate(snapshot, await read('review'));
    if (mode === '--evaluate') await save('report', report);
    else if (digest(snapshot) !== digest(await capture(runtime, load, await read('split'))) ||
        digest(report) !== digest(await read('report'))) throw new Error('验收结果漂移');
    console.log(report.all, report.passed);
    // The original, rejected experiment is retained as a regression record.
    if (!report.passed && (second || mode === '--evaluate')) process.exitCode = 1;
  } else {
    throw new Error('Expected --split, --freeze, --queue, --evaluate, --check or --full --fresh');
  }
} finally {
  await server.close();
}

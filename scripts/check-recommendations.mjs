import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { loadRecommendationReview } from './lib/recommendation-review.mjs';
import { checkExamples, digest, loadScenarios, signature, version26Config, version27Config, version28Config, version29Config, version30Config, version31Config, version32Config, version33Config, version34Config, version35Config } from './lib/recommendation-scenarios.mjs';
import { measureVariety, sumVariety } from './lib/recommendation-variety.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const reports = new URL('../docs/naming-benchmark/reports/', import.meta.url);
const option = process.argv[2];
const conversation = option === '--check-conversation';
const paired = option === '--check-paired' || option === '--write-paired';
const version = Number(/^--check-v(6|9|1[0-9]|2[0-9]|3[012345])$/u.exec(option)?.[1]);
const historical = conversation || paired || Number.isInteger(version);
const flag = option === '--write-paired' ? '--write' : historical ? '--check' : option;
if (process.argv.length > 3 || (flag && !['--check', '--shadow', '--write', '--unreviewed'].includes(flag))) {
  throw new Error('Use --check, --check-v6, --check-v9 through --check-v35, --check-conversation, --check-paired, --write-paired, --write, --shadow, --unreviewed or no arguments.');
}

const server = await createServer({
  root, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false, ws: false },
});

try {
  const load = (module) => server.ssrLoadModule('/src/core/recommendation/' + module + '.ts');
  const { scenarios, defaultScenarios, library, prepareRecommendation, visibleRecommendations } = await loadScenarios(root, server);
  const production = await load('index');
  const { createRecommendationEngine } = production;
  const engine = historical
    ? createRecommendationEngine({ dynamicRetrieval: false, rankingModel: 'v2',
      ...(conversation && { conversationScoring: true }), ...(paired && { pairedRanking: true }),
      ...(version >= 9 && { pairedRanking: true, refineOrder: true }),
      ...(version >= 10 && { masculineFit: true }),
      ...(version >= 11 && { gentleStyle: ['清雅', '书卷', '儒雅'] }),
      ...(version >= 12 && { styleContrast: true, styleSupply: true }),
      ...(version >= 13 && { styleTail: 'guarded' }),
      ...(version >= 14 && { dailyOrder: version >= 15 ? 'supported' : true }),
      ...(version >= 16 && { styleGeneration: 'supported' }),
      ...(version >= 17 && { fineOrder: true }),
      ...(version >= 18 && { warmPeers: true }),
      ...(version >= 19 && { familyFit: 'guarded' }),
      ...(version >= 20 && { maleCohort: 'balanced' }),
      ...(version >= 21 && { partnerModel: 'contrast' }),
      ...(version >= 22 && { literary: 'matched' }),
      ...(version >= 23 && { synergyOrder: true }),
      ...(version >= 24 && { balancedStyles: true }),
      ...(version >= 25 && { wholeMeaning: true, surnameOrder: true }),
      ...(version >= 26 && { styleQuality: true }),
      ...(version >= 27 && { firstChoices: true }),
      ...(version >= 28 && { styleImagery: true }),
      ...(version >= 29 && { styleOrder: true }),
      ...(version >= 30 && { classicalReading: true }),
      ...(version >= 31 && { classicalAssociations: true }),
      ...(version >= 32 && { styleDiversity: true }),
      ...(version >= 33 && { structureOrder: true }),
      ...(version >= 34 && { reviewChoices: true }),
      ...(version >= 35 && { enrichStyles: true }) })
    : { inspect: production.inspectRecommendations, recommend: production.recommendNames, replay: production.replayRecommendations };
  const { evaluateRecommendations, evaluateJudgments } = await load('quality');
  const { splitPinyin } = await server.ssrLoadModule('/src/core/naming/phonetic.ts');
  const previous = JSON.parse(await readFile(new URL('recommendation-quality-v2.json', reports), 'utf8'));
  const review = await loadRecommendationReview(server, scenarios, evaluateJudgments, conversation,
    !historical || version >= 16, !historical || version >= 19, !historical || version >= 23,
    !historical || version >= 24, !historical || version >= 25, !historical || version >= 26,
    !historical || version >= 27, !historical || version >= 34, !historical || version >= 35);
  const refillSample = JSON.parse(await readFile(new URL('../recommendation-refill-sample-v1.json', reports), 'utf8'));
  const baseline = JSON.parse(await readFile(new URL('recommendation-quality-v5.json', reports), 'utf8'));
  const failures = [];

  // Admission already enforces the reading gap. Compare the actual visible
  // groups, keeping the first ten separate so they cannot mask weak fills.
  function measureRefill(orders, gender) {
    const group = defaultScenarios.filter(({ filters }) => filters.gender === gender);
    function summarize(before, start) {
      const bySurname = {};
      const slices = group.map(({ id, request }) => {
        const sample = refillSample.cases[id];
        const names = before ? sample?.order : orders[id];
        if (!sample || !names || sample.sha256 !== baseline.cases[id].sha256 || names.length < 20 ||
          names.slice(0, 20).some((name) => !name.startsWith(request.surname))) {
          throw new Error('补位样本不完整 ' + id);
        }
        const order = names.slice(start, start + 10);
        const { returned, judged, good } = review.summarize({ [id]: order });
        bySurname[request.surname] = { returned, judged, good };
        return [id, order];
      });
      return { ...review.summarize(Object.fromEntries(slices)), bySurname };
    }
    const bands = (before) => ({ top10: summarize(before, 0), next10: summarize(before, 10) });
    return { before: bands(true), after: bands(false) };
  }

  function measure(engine, production) {
    const cases = {};
    const orders = {};
    const naturalOrders = {};
    const initial = {};
    const rankedLists = {};
    const replayNdcg = [];
    const totals = { generated: 0, visible: 0, fallback: 0, violations: 0,
      labels: 0, inPool: 0, judged: 0, replayed: 0, correct: 0, pairs: 0 };
    let config;
    for (const { id, request, filters, labels } of scenarios) {
      const result = engine.inspect(request, filters.mode);
      config = result.diagnostics.config;
      const { visible, top10, violations } = evaluateRecommendations(request, result, filters);
      const actual = signature(result, visible);
      if (production) {
        const plain = engine.recommend(request, filters.mode);
        const plainSignature = signature(plain, visibleRecommendations(plain.names, filters));
        if (actual.sha256 !== plainSignature.sha256) violations.push('诊断与页面输出不同');
      }
      const entry = { ...actual, top10 };
      if (result.diagnostics.rows.some((row) => row.final) && filters.sortBy === 'recommended') {
        // Compare default lists with exactly the same members and scores.
        // Restore admission order from the trace, without a second engine.
        const candidates = new Map(result.names.map((name) => [name.givenName, name]));
        const admitted = result.diagnostics.rows.map((row) => candidates.get(row.givenName));
        const original = visibleRecommendations(admitted, filters);
        entry.matchesPrevious = signature({ ...result, names: admitted }, original).sha256 === previous.cases[id]?.sha256;
        const measureList = (list) => ({
          variety: measureVariety(list, splitPinyin), order: list.map((name) => name.fullName),
        });
        initial[id] = measureList(original);
        rankedLists[id] = measureList(visible);
      }
      orders[id] = visible.map((name) => name.fullName);
      naturalOrders[id] = visibleRecommendations(result.names, { ...filters, sortBy: 'modern' })
        .slice(0, 20).map((name) => name.fullName);
      const ranked = review.summarize({ [id]: orders[id] });
      if (ranked.scenarios) entry.pageReview = ranked;
      if (labels.length) {
        const allowed = new Set(request.characters.map(({ char }) => char));
        const pairs = labels.map(({ givenName }) => givenName);
        const inPool = pairs.filter((pair) => [...pair].every((char) => allowed.has(char))).length;
        // Isolate ranking from UI prefiltering in a second, explicitly
        // separate run. Keep generator safety, rarity and selection rules.
        const replay = engine.replay({ ...request, characters: library.characters }, pairs);
        const live = evaluateJudgments(visible, labels);
        const controlled = evaluateJudgments(replay.names, labels);
        if (live.unsafe || controlled.unsafe) violations.push('命中应拦截的标注');
        entry.validation = { inPool, live, controlled };
        totals.labels += labels.length;
        totals.inPool += inPool;
        totals.judged += live.judged;
        totals.replayed += controlled.judged;
        if (controlled.judgedNdcg !== null) replayNdcg.push(controlled.judgedNdcg);
        totals.correct += controlled.correct;
        totals.pairs += controlled.pairs;
      }
      totals.generated += actual.count;
      totals.visible += actual.visible;
      totals.fallback += Number(filters.mode !== result.source);
      totals.violations += violations.length;
      for (const reason of violations) failures.push([config.rankingModel, id, reason].join(' · '));
      cases[id] = entry;
    }
    totals.replayMeanNdcg = replayNdcg.length
      ? Number((replayNdcg.reduce((sum, value) => sum + value, 0) / replayNdcg.length).toFixed(4)) : null;
    const examples = checkExamples(library, engine.replay);
    for (const { surname, candidates, pass } of examples) {
      if (!pass) failures.push([config.rankingModel, surname, candidates.join('、')].join(' · '));
    }
    const missing = review.unreviewed(Object.fromEntries(Object.keys(orders)
      .map((id) => [id, [...orders[id], ...naturalOrders[id]]])));
    if (flag === '--unreviewed') {
      for (let i = 0; i < missing.length; i += 10) console.log(missing.slice(i, i + 10).join(' '));
    }
    function head(lists, k) {
      return review.summarize(Object.fromEntries(Object.entries(lists).map(([id, row]) => [id, row.order.slice(0, k)])));
    }
    function summarizeLists(lists) {
      return { top10: head(lists, 10), top20: head(lists, 20), variety: sumVariety(lists) };
    }
    const ranking = { admission: summarizeLists(initial), recommended: summarizeLists(rankedLists) };
    const refill = { sampleSha256: digest(refillSample), male: measureRefill(orders, 'male'), female: measureRefill(orders, 'female') };
    return { config, totals, examples, cases, ranking, refill, unreviewed: missing.length,
      ...(config.firstChoices && { top5: review.summarize(Object.fromEntries(Object.entries(orders)
        .map(([id, order]) => [id, order.slice(0, 5)]))), dailyTop5: head(rankedLists, 5) }),
      top20: review.summarize(orders), naturalTop20: review.summarize(naturalOrders) };
  }

  // Compare the same inputs with the preference off and on. The percentile
  // is a corpus statistic, independent of the engine's familiarity penalty.
  const { pairContext, soundKey } = await load('pairCatalog');
  const { RARITY_LIMITS } = await server.ssrLoadModule('/src/config/namingScore.ts');
  const coverage = new Map(pairContext.entries());
  const counts = [...coverage.values()].sort((a, b) => a - b);
  const p90 = counts[Math.floor(counts.length * 0.9)];
  const median = counts[Math.floor(counts.length * 0.5)];
  const broadSounds = new Set([...coverage].filter(([, n]) => n >= p90).map(([name]) => soundKey(name)));
  const { readings } = JSON.parse(await readFile(new URL('../src/core/recommendation/popularity-profile.json', import.meta.url), 'utf8'));
  function measureUsage({ preferDistinct, withoutBirth, styleExamples }) {
    const top = defaultScenarios.flatMap(({ id, request, filters }) => {
      const input = prepareRecommendation(library, request.surname, withoutBirth ? undefined : request.tendencies,
        { ...filters, preferDistinct, styleExamples });
      if (styleExamples && !input.styleExamples) failures.push(id + ' 未加载风格参考');
      const result = engine.inspect(input, filters.mode);
      const { visible, violations } = evaluateRecommendations(input, result, filters);
      if (result.source !== 'everyday' || visible.length < 10) failures.push(id + ' 日常搭配不足十个');
      for (const reason of violations) failures.push(id + ' · ' + reason);
      return visible.slice(0, 10);
    });
    const breadth = top.map((name) => coverage.get(name.givenName)).sort((a, b) => a - b);
    if (!breadth.length || !breadth.every(Number.isFinite)) throw new Error('日常搭配缺少跨姓样本');
    const mean = (values) => Number((values.reduce((sum, n) => sum + n, 0) / values.length).toFixed(2));
    return {
      count: top.length, meanSurnames: mean(breadth), atOrAboveP90: breadth.filter((n) => n >= p90).length,
      broadSound: top.filter((n) => broadSounds.has(soundKey(n.givenName))).length,
      reportedSound: top.filter((n) => readings[soundKey(n.givenName)]).length,
      commonLettersLowCoverage: top.filter((n) => coverage.get(n.givenName) <= median &&
        n.characters.every((item) => item.rarity <= RARITY_LIMITS.common)).length,
      meanModern: mean(top.map((n) => n.scoreBreakdown.modern)),
      outsideCommon: top.filter((n) => n.characters.some((item) => item.rarity > RARITY_LIMITS.common)).length,
    };
  }

  const release = measure(engine, true);
  const schema = conversation ? 7 : release.config.distinguishStyles ? 36 : release.config.enrichStyles ? 35 : release.config.reviewChoices ? 34 : release.config.structureOrder ? 33 : release.config.styleDiversity ? 32 : release.config.classicalAssociations ? 31
    : release.config.classicalReading ? 30 : release.config.styleOrder ? 29
    : release.config.styleImagery ? 28 : release.config.firstChoices ? 27
    : release.config.styleQuality ? 26 : release.config.wholeMeaning ? 25
    : release.config.balancedStyles ? 24 : release.config.synergyOrder ? 23
    : release.config.literary ? 22 : release.config.partnerModel ? 21
    : release.config.maleCohort ? 20 : release.config.familyFit ? 19
    : release.config.warmPeers ? 18 : release.config.fineOrder ? 17 : release.config.styleGeneration ? 16
    : release.config.dailyOrder === 'supported' ? 15 : release.config.dailyOrder ? 14
    : release.config.styleTail ? 13 : release.config.styleContrast || release.config.warmInference ? 12
    : release.config.gentleStyle ? 11 : release.config.masculineFit ? 10
    : release.config.refineOrder ? 9 : release.config.pairedRanking ? 8 : 6;
  const target = new URL('recommendation-quality-v' + schema + '.json', reports);
  if (schema >= 27 && flag !== '--unreviewed') {
    // Verify the original full orders before taking the same five positions.
    const priorKey = 'v' + (schema - 1);
    const prior = JSON.parse(await readFile(new URL('recommendation-quality-' + priorKey + '.json', reports), 'utf8'));
    const defaults = production.inspectRecommendations({ surname: '', characters: [] }).diagnostics.config;
    const old = createRecommendationEngine(schema === 36 ? version35Config(defaults) : schema === 35 ? version34Config(defaults) : schema === 34 ? version33Config(defaults) : schema === 33 ? version32Config(defaults) : schema === 32 ? version31Config(defaults) : schema === 31 ? version30Config(defaults)
      : schema === 30 ? version29Config(defaults) : schema === 29 ? version28Config(defaults)
      : schema === 28 ? version27Config(defaults) : version26Config(defaults));
    const orders = {}, daily = {};
    for (const { id, request, filters } of scenarios) {
      const result = old.inspect(request, filters.mode);
      const visible = visibleRecommendations(result.names, filters);
      if (signature(result, visible).sha256 !== prior.cases[id].sha256) throw new Error(id + ' ' + priorKey + ' 排序变化');
      orders[id] = visible.slice(0, 5).map((n) => n.fullName);
      if (result.diagnostics.rows.some((r) => r.final) && filters.sortBy === 'recommended') daily[id] = orders[id];
    }
    release[priorKey] = { top5: review.summarize(orders), dailyTop5: review.summarize(daily) };
    console.log('前五评阅', release[priorKey], release.top5, release.dailyTop5);
    for (const key of ['top5', 'dailyTop5']) {
      const before = release[priorKey][key], after = release[key];
      if (before.scenarios !== after.scenarios || before.returned !== after.returned ||
          before.coverage !== 1 || after.coverage !== 1 || after.good < before.good ||
          (schema === 27 && after.good === before.good) ||
          (schema === 28 && after.meanNdcg <= before.meanNdcg) ||
          (schema >= 29 && after.meanNdcg < before.meanNdcg)) {
        failures.push(key + ' 前五评阅覆盖、良好数量或排序未达标，基线 ' + priorKey);
      }
    }
  }
  const styleExamples = ['思远', '书恒'];
  const usage = {
    median, p90, styleExamples,
    ordinary: measureUsage({ preferDistinct: false }),
    distinct: measureUsage({ preferDistinct: true }),
    withExamples: measureUsage({ preferDistinct: true, styleExamples }),
    ordinaryWithoutBirth: measureUsage({ preferDistinct: false, withoutBirth: true }),
    distinctWithoutBirth: measureUsage({ preferDistinct: true, withoutBirth: true }),
    withExamplesWithoutBirth: measureUsage({ preferDistinct: true, withoutBirth: true, styleExamples }),
  };
  const report = { schema, sample: review.summary, validation: 'benchmark-v1.validation / ai-only-v1', ...release, usage };
  if (flag !== '--unreviewed') {
    console.log('原始整名', review.summary.unique, '补评', review.summary.supplemental,
      '当前未评', release.unreviewed, '固定样本现代审美分', review.summary.fixed);
    console.log('原页面前二十', review.summary.before, '当前页面前二十', release.top20);
    console.log('整名自然度排序前二十', release.naturalTop20);
    console.log('未指定用字的日常推荐', release.ranking);
    console.log('男宝前十与第十一到二十名', release.refill.male);
    console.log('日常搭配前十名跨姓范围与常用字', usage);
    console.log('当前配置', release.config, '回归', release.totals.generated, '条，违规', release.totals.violations,
      '示例通过', release.examples.filter(({ pass }) => pass).length, '/', release.examples.length);
  }
  if (flag === '--shadow') {
    for (const config of [
      { dynamicRetrieval: true, rankingModel: 'v2' },
      { dynamicRetrieval: false, rankingModel: 'v3' },
      { dynamicRetrieval: false, rankingModel: 'repair' },
    ]) {
      const shadow = measure(createRecommendationEngine(config), false);
      const changed = scenarios.filter(({ id }) => shadow.cases[id].sha256 !== release.cases[id].sha256);
      console.log('离线对照', config, shadow.top20, '变化场景', changed.length, '旧标注回放', shadow.totals.replayMeanNdcg);
    }
  }
  if (failures.length) throw new Error(failures.join('\n'));
  if (schema >= 26 && (flag === '--check' || flag === '--write')) {
    const prior = JSON.parse(await readFile(new URL('recommendation-quality-v25.json', reports), 'utf8'));
    const compare = (current, previous, label) => {
      if (current.scenarios !== previous.scenarios || current.judged !== previous.judged ||
          current.coverage !== 1 || current.good < previous.good) {
        throw new Error(label + '评阅覆盖或良好及以上数量低于 V25');
      }
    };
    compare(release.top20, prior.top20, '通用前二十');
    compare(release.ranking.recommended.top10, prior.ranking.recommended.top10, '日常重排前十');
  }
  if (flag === '--check') {
    const expected = JSON.parse(await readFile(target, 'utf8'));
    const ids = new Set([...Object.keys(expected.cases), ...Object.keys(release.cases)]);
    const drift = [...ids].filter((id) => JSON.stringify(expected.cases[id]) !== JSON.stringify(release.cases[id]));
    if (JSON.stringify(expected) !== JSON.stringify(report)) {
      throw new Error('推荐评测与已审阅结果不同，请核对 ' + (drift.join('、') || '配置、示例或汇总'));
    }
    console.log('推荐评测回归通过');
  } else if (flag === '--write') {
    if (release.unreviewed) throw new Error('请先补评本轮新增姓名');
    await writeFile(target, JSON.stringify(report, null, 2) + '\n', paired ? { flag: 'wx' } : undefined);
  } else if (!flag) {
    console.table(Object.entries(release.cases).map(([id, row]) => ({
      id, source: row.source, visible: row.visible, ...row.top10,
    })));
  }
} finally {
  await server.close();
}

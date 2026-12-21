import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { acceptanceProtocol } from './lib/recommendation-acceptance.mjs';
import { reserveSpellings } from './lib/masculine-review.mjs';
import { digest, loadScenarios } from './lib/recommendation-scenarios.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const base = new URL('../docs/naming-benchmark/', import.meta.url);
const batch = new URL('masculine-styles-v1/', base);
const read = async (key, dir = batch) => JSON.parse(await readFile(new URL(key + '.json', dir), 'utf8'));
const surnames = '庄 简 蓝 岑 边 路 屈 连 游 尤 万俟 西门'.split(' ');
const styles = ['全部', '温润'];
const head = 5;

async function reserve(exclude) {
  const previous = await read('masculine-v3/split', base);
  const original = await read('masculine-v3/baseline', base);
  const trial = await read('masculine-v3/frozen', base);
  const used = new Set([...previous.surnames, ...acceptanceProtocol('masculine-v3').lists.map((r) => r.surname)]);
  if (surnames.some((s) => used.has(s)) || new Set(surnames).size !== surnames.length) throw new Error('姓氏重叠');
  return reserveSpellings(previous, [original, trial.fit, trial.admission, trial.orderOnly, trial.ordering], exclude);
}

async function capture(exclusions) {
  const server = await createServer({ root, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false } });
  try {
    const { library, initialNameFilters, prepareRecommendation } = await loadScenarios(root, server);
    const { createRecommendationEngine } = await server.ssrLoadModule('/src/core/recommendation/index.ts');
    const { evaluateRecommendations } = await server.ssrLoadModule('/src/core/recommendation/quality.ts');
    const { pairContext } = await server.ssrLoadModule('/src/core/recommendation/pairCatalog.ts');
    const filters = { ...initialNameFilters, gender: 'male', visibleLimit: 60 };
    const request = (surname, style, preferDistinct = false) =>
      prepareRecommendation(library, surname, undefined, { ...filters, style, preferDistinct });
    const before = { dynamicRetrieval: false, rankingModel: 'v2', pairedRanking: true, refineOrder: true };
    // Reproduce the original V9 → V10 comparison after the release moves on.
    const current = { ...before, masculineFit: true };
    if (!exclusions) {
      // Remove all full-library follow-ups as well, including every tail
      // position. Freeze exclusions before inspecting the new surnames.
      const used = new Set();
      for (const config of [before, current]) {
        const engine = createRecommendationEngine(config);
        function exclude(input) {
          for (const n of engine.recommend(input).names) used.add(n.givenName);
        }
        for (const version of ['masculine-v1', 'masculine-v2']) {
          for (const row of acceptanceProtocol(version).lists) exclude(request(row.surname, '全部'));
        }
        for (const style of [...styles, '清雅', '自然', '书卷', '古典']) {
          for (const distinct of [false, true]) exclude(request('陈', style, distinct));
        }
      }
      exclusions = [...used].sort();
    }
    const held = await reserve(exclusions);
    const candidateSubset = new Set(held);
    const engines = [before, current].map((config) => createRecommendationEngine({ ...config, candidateSubset }));
    const cases = [];
    for (const style of styles) for (const surname of surnames) {
      const input = request(surname, style);
      const orders = engines.map((engine) => {
        const result = engine.inspect(input);
        const { visible, violations } = evaluateRecommendations(input, result, filters);
        if (violations.length || result.source !== 'everyday' || visible.some((n) => !candidateSubset.has(n.givenName))) {
          throw new Error('隔离或硬约束异常 ' + surname + style);
        }
        return { count: visible.length, order: visible.map((n) => n.givenName),
          opposite: visible.slice(0, head).filter((n) => pairContext.expression(...n.givenName) === 'feminine').length };
      });
      cases.push({ surname, style, orders });
    }
    return { exclusions, pool: held.length, split: digest(held), current, cases };
  } finally {
    await server.close();
  }
}

const mode = process.argv[2];
if (mode === '--freeze') {
  await mkdir(batch, { recursive: true });
  await writeFile(new URL('frozen.json', batch), JSON.stringify(await capture(), null, 2) + '\n', { flag: 'wx' });
} else {
  const frozen = await read('frozen');
  const names = (row, i) => row.orders[i].order.slice(0, head).map((n) => row.surname + n);
  const queue = [...new Set(frozen.cases.flatMap((row) => [...names(row, 0), ...names(row, 1)]))]
    .sort((a, b) => digest(a).localeCompare(digest(b), 'en'));
  if (mode === '--queue') {
    console.log(digest(frozen), digest(queue));
    for (let i = 0; i < queue.length; i += 10) console.log(i / 10 + 1, queue.slice(i, i + 10).join(' '));
  } else if (mode === '--check' || mode === '--report') {
    const review = await read('review');
    const marks = review.grades.join('');
    if (review.frozen !== digest(frozen) || review.queue !== digest(queue) || marks.length !== queue.length ||
        /[^0-3]/u.test(marks) || !Array.isArray(review.mismatch) || new Set(review.mismatch).size !== review.mismatch.length ||
        review.mismatch.some((n) => !queue.includes(n))) throw new Error('盲评不完整');
    if (digest(await capture(frozen.exclusions)) !== digest(frozen)) throw new Error('当前配置与冻结结果不同');
    const grades = new Map(queue.map((n, i) => [n, Number(marks[i])]));
    const report = { frozen: digest(frozen), review: digest(review), reviewer: 'single-ai', surnames, head,
      pool: frozen.pool, unique: queue.length, styles: {} };
    for (const style of styles) {
      const rows = frozen.cases.filter((r) => r.style === style);
      function summarize(i) {
        const top = rows.flatMap((r) => names(r, i));
        return { returned: top.length, good: top.filter((n) => grades.get(n) >= 2).length,
          poor: top.filter((n) => !grades.get(n)).length, mismatch: top.filter((n) => review.mismatch.includes(n)).length,
          opposite: rows.reduce((s, r) => s + r.orders[i].opposite, 0) };
      }
      report.styles[style] = { before: summarize(0), after: summarize(1) };
    }
    if (mode === '--report') {
      await writeFile(new URL('report.json', batch), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    } else if (digest(await read('report')) !== digest(report)) throw new Error('评阅与封存结果不一致');
    console.log(report.pool, '个保留搭配，首五共', report.unique, '个完整姓名', report.styles);
  } else throw new Error('Expected --freeze, --queue, --report or --check');
}

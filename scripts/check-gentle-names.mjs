import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { digest, loadScenarios } from './lib/recommendation-scenarios.mjs';
import { acceptanceProtocol } from './lib/recommendation-acceptance.mjs';
import { reserveSpellings } from './lib/masculine-review.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const base = new URL('../docs/naming-benchmark/', import.meta.url);
const warm = process.argv[3] === '--warm';
const dir = new URL(warm ? 'warm-v1/' : 'gentle-v1/', base);
const read = async (name, path = dir) => JSON.parse(await readFile(new URL(name + '.json', path), 'utf8'));
const save = async (name, value) => writeFile(new URL(name + '.json', dir), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const mode = process.argv[2];
const v10 = { dynamicRetrieval: false, rankingModel: 'v2', pairedRanking: true, refineOrder: true, masculineFit: true };
const protocol = {
  surnames: '甘 戚 梅 柴 封 裘 沙 聂 褚 卫 申屠 拓跋'.split(' '),
  styles: ['温润', '清雅', '书卷', '儒雅'], head: 5, count: 60, reviewer: 'single-ai',
  grades: ['不像人名或生硬', '可用但局限明显', '自然可用', '自然耐听有辨识度'],
  mismatch: '只标明显偏女性的称呼，中性不计',
  pass: '各风格分别判断。首五覆盖与良好数不降，平均等级不降，明显性别冲突与最低档数不增，至少一项改善。',
};
// The first warm control ran out of candidates. Compare against the frozen
// expanded pool, with a stricter absolute floor and no reused names.
if (warm) Object.assign(protocol, {
  surnames: '涂 柏 翁 宁 俞 瞿 翟 岳 茅 凌 呼延 东郭'.split(' '), styles: ['温润'],
  before: 'gentle-v1', after: 'warmBalance',
  pass: protocol.pass + '另须首五全满、良好及以上至少三分之二、均分至少二、无最低档或明显性别冲突。',
});

async function partition(extra) {
  const previous = await read('masculine-v3/split', base);
  const original = await read('masculine-v3/baseline', base);
  const trial = await read('masculine-v3/frozen', base);
  const styles = await read('masculine-styles-v1/frozen', base);
  const excluded = new Set([...previous.surnames, ...acceptanceProtocol('masculine-v3').lists.map((r) => r.surname),
    ...styles.cases.map((r) => r.surname)]);
  const used = [...styles.exclusions, ...extra, ...styles.cases.flatMap((r) => r.orders.flatMap((o) => o.order))];
  if (warm) {
    const prior = await read('gentle-v1/split', base);
    used.push(...prior.extra);
    for (const key of ['baseline', 'frozen']) {
      for (const { surname, order } of (await read('gentle-v1/' + key, base)).cases) {
        excluded.add(surname);
        used.push(...order);
      }
    }
  }
  if (protocol.surnames.some((s) => excluded.has(s)) || new Set(protocol.surnames).size !== protocol.surnames.length) {
    throw new Error('验收姓氏重叠');
  }
  const held = reserveSpellings(previous, [original, trial.fit, trial.admission, trial.orderOnly, trial.ordering], used);
  if (!held.length || new Set(held).size !== held.length) throw new Error('验收池为空或重叠');
  return { protocol: digest(protocol), extra, held };
}

async function capture(next, existing, release = false) {
  const server = await createServer({ root, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false } });
  try {
    const { library, prepareRecommendation, initialNameFilters } = await loadScenarios(root, server);
    const load = (file) => server.ssrLoadModule('/src/core/' + file + '.ts');
    const { createRecommendationEngine } = await load('recommendation/index');
    const { evaluateRecommendations } = await load('recommendation/quality');
    const { BAZI_GOLDEN_CASES } = await load('bazi/goldenCases');
    const { analyzeBazi } = await load('bazi/strengthAnalysis');
    const defaults = { ...initialNameFilters, gender: 'male', visibleLimit: protocol.count };
    if (!existing) {
      const extra = new Set();
      for (const config of (warm ? [v10, { ...v10, gentleStyle: true }] : [v10, { ...v10, masculineFit: false }])) {
        const prior = createRecommendationEngine(config);
        const requests = warm ? ['陈', '李', '王', '欧阳'].map((surname) => ({ surname })) : acceptanceProtocol('masculine-v3').lists;
        for (const { surname } of requests) {
          for (const style of (warm ? ['温润', '清雅', '书卷', '儒雅'] : ['全部'])) {
            const input = prepareRecommendation(library, surname, undefined, { ...defaults, style });
            for (const name of prior.recommend(input).names) extra.add(name.givenName);
          }
        }
      }
      existing = await partition([...extra].sort());
      await save('split', existing);
    }
    const candidateSubset = new Set(existing.held);
    const trial = { ...v10, ...((warm || next) && { gentleStyle: true }), ...(warm && next && { warmBalance: true }) };
    // This archive measures the V11 decision, independent of later experiments.
    const config = release ? { ...v10, gentleStyle: ['清雅', '书卷', '儒雅'] } : trial;
    const engine = createRecommendationEngine({ ...config, candidateSubset });
    const cases = [];
    for (const style of protocol.styles) for (const [i, surname] of protocol.surnames.entries()) {
      const filters = { ...defaults, style, preferDistinct: i % 4 === 3 };
      const chart = i % 3 || null;
      const tendencies = chart === null ? undefined : analyzeBazi(BAZI_GOLDEN_CASES[chart].bazi).namingTendencies;
      const input = prepareRecommendation(library, surname, tendencies, filters);
      const result = engine.inspect(input);
      const { visible, violations } = evaluateRecommendations(input, result, filters);
      if (result.source !== 'everyday' || violations.length || visible.some((n) =>
        !candidateSubset.has(n.givenName) || !n.characters.some((c) => c.styleTags.includes(style)))) {
        throw new Error('风格或候选校验失败 ' + surname + style + ' ' + violations.join(' '));
      }
      cases.push({ surname, style, chart, distinct: filters.preferDistinct, order: visible.map((n) => n.givenName) });
    }
    return { split: digest(existing), data: digest(library), cases };
  } finally {
    await server.close();
  }
}

if (mode === '--baseline') {
  await mkdir(dir, { recursive: true });
  const baseline = await capture(false);
  await save('baseline', baseline);
  console.log('锁定开发前对照', baseline.cases.length, (await read('split')).held.length);
} else {
  const split = await read('split');
  const baseline = await read('baseline');
  if (digest(await partition(split.extra)) !== digest(split) || baseline.split !== digest(split)) throw new Error('分区发生变化');
  if (mode === '--freeze') {
    const after = await capture(true, split);
    if (after.data !== baseline.data) throw new Error('语料变化');
    await save('frozen', { baseline: digest(baseline), ...after });
  } else {
    const frozen = await read('frozen');
    if (frozen.baseline !== digest(baseline) || frozen.split !== digest(split)) throw new Error('对照摘要异常');
    const head = (row) => row.order.slice(0, protocol.head).map((given) => row.surname + given);
    const queue = [...new Set([...baseline.cases, ...frozen.cases].flatMap(head))]
      .sort((a, b) => digest(a).localeCompare(digest(b), 'en'));
    if (mode === '--queue') {
      console.log(digest(frozen), digest(queue));
      for (let i = 0; i < queue.length; i += 10) console.log(i / 10 + 1, queue.slice(i, i + 10).join(' '));
    } else if (mode === '--evaluate' || mode === '--check') {
      const review = await read('review');
      const marks = review.grades.join('');
      if (review.frozen !== digest(frozen) || review.queue !== digest(queue) || marks.length !== queue.length ||
          /[^0-3]/u.test(marks) || new Set(review.mismatch).size !== review.mismatch.length ||
          review.mismatch.some((n) => !queue.includes(n))) throw new Error('评阅不完整');
      const grades = new Map(queue.map((n, i) => [n, Number(marks[i])]));
      function summary(batch, style) {
        const rows = batch.cases.filter((r) => r.style === style);
        const names = rows.flatMap(head);
        return { generated: rows.reduce((s, r) => s + r.order.length, 0), count: names.length,
          good: names.filter((n) => grades.get(n) >= 2).length, excellent: names.filter((n) => grades.get(n) === 3).length,
          poor: names.filter((n) => !grades.get(n)).length, mismatch: names.filter((n) => review.mismatch.includes(n)).length,
          total: names.reduce((s, n) => s + grades.get(n), 0) };
      }
      const results = {};
      for (const style of protocol.styles) {
        const a = summary(baseline, style), b = summary(frozen, style);
        const delta = b.total * a.count - a.total * b.count;
        const pass = b.count >= a.count && b.good >= a.good && delta >= 0 && b.poor <= a.poor && b.mismatch <= a.mismatch &&
          (b.count > a.count || b.good > a.good || delta > 0 || b.poor < a.poor || b.mismatch < a.mismatch);
        const floor = b.count === protocol.surnames.length * protocol.head && 3 * b.good >= 2 * b.count &&
          b.total >= 2 * b.count && !b.poor && !b.mismatch;
        results[style] = { before: a, after: b, pass: pass && (!warm || floor) };
      }
      const report = { protocol, pool: split.held.length, unique: queue.length, frozen: digest(frozen), review: digest(review), results };
      // Report exposure separately from the frozen decision. A name can
      // occupy several style tabs for one family, or recur across surnames.
      const compared = protocol.styles.filter((s) => results[s].before.count && results[s].after.count);
      function exposure(batch) {
        const rows = batch.cases.filter((r) => compared.includes(r.style));
        const names = rows.flatMap(head);
        const unique = [...new Set(names)];
        return {
          positions: names.length, good: names.filter((n) => grades.get(n) >= 2).length,
          uniqueFull: unique.length, uniqueGood: unique.filter((n) => grades.get(n) >= 2).length,
          uniqueGiven: new Set(rows.flatMap((r) => r.order.slice(0, protocol.head))).size,
          fullLists: rows.filter((r) => r.order.length === protocol.count).length, requests: rows.length,
        };
      }
      console.log('双方都有首五结果的风格', compared.join('、'), '按位置及去重后统计');
      console.table({ before: exposure(baseline), after: exposure(frozen) });
      if (mode === '--evaluate') await save('report', report);
      else {
        if (digest(report) !== digest(await read('report')) || digest(await capture(false, split)) !== digest(baseline) ||
            digest({ baseline: digest(baseline), ...await capture(true, split) }) !== digest(frozen)) throw new Error('验收复算不一致');
        if (!warm) {
          const release = await capture(false, split, true);
          for (const [index, row] of release.cases.entries()) {
            const expected = results[row.style].pass ? frozen : baseline;
            if (digest(row) !== digest(expected.cases[index])) throw new Error('默认风格与验收结论不符 ' + row.style);
          }
        }
      }
      console.log(JSON.stringify(results));
    } else throw new Error('Expected --baseline, --freeze, --queue, --evaluate, --check');
  }
}

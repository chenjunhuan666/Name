import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { digest, loadScenarios, version24Config, version25Config, version26Config, version27Config, version28Config, version29Config, version30Config, version31Config, version32Config, version33Config, version34Config, version35Config } from './lib/recommendation-scenarios.mjs';
import { renderStyleQuality } from './lib/style-quality-report.mjs';
import { renderReview } from './lib/preference-review.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const option = process.argv[2];
assert.ok(process.argv.length === 3 && /^--(write|check)(-v(2[6789]|3[0123456]))?$/u.test(option));
const v26 = option.endsWith('-v26');
const v27 = option.endsWith('-v27');
const v28 = option.endsWith('-v28');
const v29 = option.endsWith('-v29');
const v30 = option.endsWith('-v30');
const v31 = option.endsWith('-v31');
const v32 = option.endsWith('-v32');
const v33 = option.endsWith('-v33');
const v34 = option.endsWith('-v34');
const v35 = option.endsWith('-v35');
const v36 = option.endsWith('-v36');
const file = v36 ? 'style-distinction-v36.md' : v35 ? 'style-calibration-v35.md' : v34 ? 'style-preferences-v34.md' : v33 ? 'style-structure-v33.md' : v32 ? 'style-diversity-v32.md' : v31 ? 'classical-associations-v31.md' : v30 ? 'classical-reading-v30.md'
  : v29 ? 'style-order-v29.md' : v28 ? 'style-imagery-v28.md' : v27 ? 'first-choices-v27.md'
  : v26 ? 'style-quality-v26.md' : 'whole-meaning-v25.md';
const report = new URL('../docs/naming-benchmark/reports/' + file, import.meta.url);
const write = option.startsWith('--write');
const sample = [...'陈王李张刘林赵周', '欧阳'];
const extended = [...'吴黄孙杨许徐胡郑朱高郭何罗梁宋唐谢韩曹单', '司马'];
const genders = { male: '男宝', female: '女宝', all: '不限性别' };
const styles = ['全部', '清雅', '大气', '儒雅', '温润', '自然', '书卷', '古典', '简约', '中性'];

// With unique names per list, a spelling in n lists contributes exactly
// C(n,2) intersections. Never compare across gender, style or chart groups.
function measure(rows, side, k) {
  const counts = new Map();
  const names = rows.flatMap(({ gender, style, [side]: list }) => list.slice(0, k).map((name) => {
    const key = [gender, style, name.given].join('-');
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return name;
  }));
  const shared = [...counts.values()].reduce((sum, count) => sum + count * (count - 1) / 2, 0);
  const mean = (key) => (names.reduce((sum, n) => sum + n[key], 0) / names.length).toFixed(2);
  return { shared, unique: counts.size, modern: mean('modern'), phonetic: mean('phonetic'),
    high: names.filter((n) => n.meaning >= 98).length, total: names.length };
}

function render(rows) {
  const signature = (side) => digest(rows.map((r) => r[side].map((n) => [n.given, n.meaning, n.modern, n.phonetic])));
  const beforeHash = signature('before');
  // Recorded before introducing the V25 flags. Covers returned spellings,
  // exact order and three dimensions, not only the examples printed below.
  assert.equal(beforeHash, '95cf36293c47429db255146d35501ad65049865aaf2f592b5b0358e6cce83e31');
  const lines = [
    '# V25 整名语义与跨姓推荐', '',
    'V24 与 V25 各运行 900 组。使用相同本地字库、默认权重、均衡生僻度和日常搭配，按推荐顺序记录。全部表示不指定风格。',
    '跨姓只比较同组、相同性别和风格的前 K 个双字名。每对姓氏每重合一个名字记一次。一个名字被三个姓氏推荐，共记三次。重合率是各对姓氏的交集大小平均值除以 K，与真实人口重名率无关。',
    '不同写法按性别与风格分别去重后相加。字义分达到 98 的位置数用来观察高分集中度。评分规则有变化，不能把分数高低直接解读为审美优劣。现代审美与音律仍采用原评分口径。', '',
    '查看' + sample.map((s) => '[' + s + '姓](#' + s + '姓)').join('、') + '的前五名，括号内为字义分。', '',
  ];
  function section(families, title) {
    const group = rows.filter((r) => families.includes(r.surname));
    const lengths = group.map((r) => r.after.length);
    const min = Math.min(...lengths), max = Math.max(...lengths);
    assert.equal(group.length, families.length * styles.length * Object.keys(genders).length);
    lines.push('## ' + title, '', families.join('、') + '。每个版本 ' + group.length + ' 组，V25 每组 ' +
      (min === max ? min : min + '～' + max) + ' 个候选。下表均按 V24 → V25 展示。', '',
      '| 范围 | 重合次数 | 重合率 | 不同写法 | 字义 ≥ 98 | 现代审美均分 | 音律均分 |',
      '|---|---:|---:|---:|---:|---:|---:|');
    function compare(subset, k, label, gate = false) {
      const left = measure(subset, 'before', k), right = measure(subset, 'after', k);
      const denominator = (families.length - 1) * left.total / 2;
      const delta = (f) => f(left) + ' → ' + f(right);
      if (gate) {
        assert.ok(right.shared < left.shared, title + label + '跨姓重复未改善');
        assert.ok(right.unique > left.unique, title + label + '不同写法减少');
        assert.ok(right.high < left.high, title + label + '字义高分仍集中');
      }
      lines.push('| ' + [label, delta((m) => m.shared), delta((m) => (100 * m.shared / denominator).toFixed(2) + '%'),
        delta((m) => m.unique), delta((m) => m.high + '/' + m.total),
        delta((m) => m.modern), delta((m) => m.phonetic)].join(' | ') + ' |');
    }
    for (const k of [1, 5, 10, 20]) compare(group, k, '合计前 ' + k, k === 5 || k === 10);
    for (const style of styles) compare(group.filter((r) => r.style === style), 5, style + '前五');
    for (const [gender, label] of Object.entries(genders)) compare(group.filter((r) => r.gender === gender), 5, label + '前五');
    lines.push('');
  }
  section(sample, '九姓，统一使用项目第一组八字');
  section(extended, '另二十一姓，不提供八字');
  const five = (list) => list.slice(0, 5).map((n) => n.given + '（' + n.meaning + '）').join('、');
  for (const surname of sample) {
    lines.push('## ' + surname + '姓', '');
    for (const [gender, label] of Object.entries(genders)) {
      lines.push('### ' + surname + '姓' + label, '', '| 风格 | V24 前五 | V25 前五 |', '|---|---|---|');
      for (const r of rows.filter((r) => r.surname === surname && r.gender === gender)) {
        lines.push('| ' + [r.style, five(r.before), five(r.after)].join(' | ') + ' |');
      }
      lines.push('');
    }
  }
  lines.push('## 按场景顺序校验全部姓名、字义、现代审美与音律', '',
    '- V24 `' + beforeHash + '`', '- V25 `' + signature('after') + '`', '');
  return lines.join('\n');
}

const server = await createServer({
  root, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false, ws: false },
});
try {
  const { library, initialNameFilters, prepareRecommendation, defaultScenarios } = await loadScenarios(root, server);
  const { inspectRecommendations, createRecommendationEngine } = await server.ssrLoadModule('/src/core/recommendation/index.ts');
  const { evaluateRecommendations } = await server.ssrLoadModule('/src/core/recommendation/quality.ts');
  const config = inspectRecommendations({ surname: '', characters: [] }).diagnostics.config;
  const v24 = createRecommendationEngine(version24Config(config));
  const v25 = createRecommendationEngine(version25Config(config));
  const current26 = createRecommendationEngine(version26Config(config));
  const current27 = createRecommendationEngine(version27Config(config));
  const current28 = createRecommendationEngine(version28Config(config));
  const current29 = createRecommendationEngine(version29Config(config));
  const current30 = createRecommendationEngine(version30Config(config));
  const current31 = createRecommendationEngine(version31Config(config));
  const current32 = createRecommendationEngine(version32Config(config));
  const current33 = createRecommendationEngine(version33Config(config));
  const current34 = createRecommendationEngine(version34Config(config));
  const { structureKeys } = await server.ssrLoadModule('/src/core/recommendation/structureOrder.ts');
  const { classicalAssociation } = await server.ssrLoadModule('/src/core/recommendation/classicalAssociations.ts');
  const { classicalCues } = await server.ssrLoadModule('/src/core/recommendation/classicalReading.ts');
  const { additionalPairs } = await server.ssrLoadModule('/src/core/recommendation/firstChoices.ts');
  const current35 = createRecommendationEngine(version35Config(config));
  const prior = v36 ? current35 : v35 ? current34 : v34 ? current33 : v33 ? current32 : v32 ? current31 : v31 ? current30 : v30 ? current29 : v29 ? current28 : v28 ? current27 : v27 ? current26 : v26 ? v25 : v24;
  const next = v36 ? { inspect: inspectRecommendations } : v35 ? current35 : v34 ? current34 : v33 ? current33 : v32 ? current32 : v31 ? current31 : v30 ? current30
    : v29 ? current29 : v28 ? current28 : v27 ? current27 : v26 ? current26 : v25;
  const rows = [];
  const record = ({ givenName: given, scoreBreakdown: { meaning, modern, phonetic } }) => ({ given, meaning, modern, phonetic });
  for (const surname of [...sample, ...extended]) {
    const tendencies = sample.includes(surname) ? defaultScenarios[0].request.tendencies : undefined;
    for (const gender of Object.keys(genders)) for (const style of styles) {
      const filters = { ...initialNameFilters, gender, style };
      const request = prepareRecommendation(library, surname, tendencies, filters);
      const before = prior.recommend(request);
      const after = next.inspect(request);
      const id = [surname, gender, style].join('-');
      const { violations } = evaluateRecommendations(request, after, filters);
      assert.equal(violations.length, 0, id + ' ' + violations.slice(0, 2).join('、'));
      assert.ok([before, after].every((r) => r.source === 'everyday' && r.names.length >= 30), id);
      assert.ok(after.names.every((n) => n.elementEvaluated === Boolean(tendencies) && n.semanticAssessment?.wholeMeaning), id);
      const added = new Set(after.diagnostics.rows.filter((r) => r.supplemental &&
        (!v28 || (gender === 'female' && !additionalPairs('feminine').has(r.givenName))) &&
        (!v30 || (style === '古典' && gender !== 'all' && !additionalPairs(request.preference.genderExpression).has(r.givenName))))
        .map((r) => r.givenName));
      const snapshot = (name) => (v30 || v31) && style === '古典'
        ? { ...record(name), grade: name.classic?.level, ...classicalCues(name),
          ...(v31 && { association: classicalAssociation(name)?.kind, passage: name.classic?.text }) }
        : v33 || v34 || v35 || v36 ? { ...record(name), relation: name.semanticAssessment?.roleRelation, ...classicalCues(name) }
        : v32 ? { ...record(name), relation: name.semanticAssessment?.roleRelation } : record(name);
      rows.push({ surname, gender, style, before: before.names.map(snapshot),
        ...(v36 && { priorAlternatives: (before.alternatives ?? []).map(snapshot) }),
        ...((v35 || v36) && { alternatives: (after.alternatives ?? []).map(snapshot) }),
        after: after.names.map((n) => ({ ...snapshot(n), supplemental: added.has(n.givenName) })) });
    }
    console.log(surname, rows.length, '组');
  }
  const markdown = v26 || v27 || v28 || v29 || v30 || v31 || v32 || v33 || v34 || v35 || v36
    ? renderStyleQuality(rows, { sample, extended, styles, genders, v27, v28, v29, v30, v31, v32, v33, v34, v35, v36, structureKeys }) : render(rows);
  if (write) await writeFile(report, markdown);
  else assert.ok(markdown === (await readFile(report, 'utf8')).replaceAll('\r\n', '\n'), file + ' 报告发生变化');
  if (write && (v33 || v34 || v35 || v36)) {
    const output = new URL('../output/', import.meta.url);
    await mkdir(output, { recursive: true });
    const version = v36 ? 36 : v35 ? 35 : v34 ? 34 : 33;
    await writeFile(new URL('Name-V' + version + '-blind.html', output), await renderReview(rows, version));
  }
  console.log(v36 ? 'V35 主名单和候补一致，V36 风格、跨姓及同姓重合与质量检查通过'
    : v35 ? 'V34 快照一致，V35 整名候补、语义、意象和差异化检查通过'
    : v34 ? 'V33 快照一致，V34 首选、单字集中度、中性质量与跨姓重合检查通过'
    : v33 ? 'V32 快照一致，V33 单字、结构、中性候选与前五质量检查通过'
    : v32 ? 'V31 快照一致，V32 三种风格的高频集中度、候选扩充、分项质量及重合检查通过'
    : v31 ? 'V30 快照一致，V31 原句与联想、候选集合、前五质量及重复检查通过'
    : v30 ? 'V29 快照一致，V30 古典出处、试读、前五审美、跨姓重合和其他风格保持检查通过'
    : v29 ? 'V28 快照一致，V29 首选、前五审美、温润意象和两类重合检查通过'
    : v28 ? 'V27 快照一致，V28 首位排序、风格意象和两类重合检查通过'
    : v27 ? 'V26 快照一致，V27 前五审美、补充搭配和两类重合检查通过'
    : v26 ? 'V25 快照一致，V26 同姓跨风格与跨姓检查通过' : 'V24 快照一致，V25 整名语义与跨姓检查通过');
} finally {
  await server.close();
}

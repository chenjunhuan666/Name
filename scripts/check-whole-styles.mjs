import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { digest, loadScenarios, version23Config, version24Config } from './lib/recommendation-scenarios.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const report = new URL('../docs/naming-benchmark/reports/whole-styles-v24.md', import.meta.url);
const write = process.argv[2] === '--write';
assert.ok(process.argv.length === 3 && (write || process.argv[2] === '--check'));
const sample = [...'陈王李张刘林赵周', '欧阳'];
const extended = [...'吴黄孙杨许徐胡郑朱高郭何罗梁宋唐谢韩曹单', '司马'];
assert.equal(new Set([...sample, ...extended]).size, 30);
const genders = { male: '男宝', female: '女宝', all: '不限性别' };
const styles = ['全部', '清雅', '大气', '儒雅', '温润', '自然', '书卷', '古典', '简约', '中性'];
const server = await createServer({
  root, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false },
});

function range(rows) {
  const counts = rows.map((r) => r.count);
  const min = Math.min(...counts), max = Math.max(...counts);
  return min === max ? String(min) : min + '～' + max;
}

function distribution(rows) {
  const labels = rows.flatMap((row) => row.head);
  return ['masculine', 'feminine', 'neutral'].map((key) => labels.filter((v) => v === key).length);
}

try {
  const load = (file) => server.ssrLoadModule('/src/core/recommendation/' + file + '.ts');
  const { library, initialNameFilters, prepareRecommendation, defaultScenarios } = await loadScenarios(root, server);
  const { inspectRecommendations, createRecommendationEngine } = await load('index');
  const { pairContext } = await load('pairCatalog');
  const { evaluateRecommendations } = await load('quality');
  const config = inspectRecommendations({ surname: '', characters: [] }).diagnostics.config;
  const previous = createRecommendationEngine(version23Config(config));
  const v24 = createRecommendationEngine(version24Config(config));
  const baseline = {}, current = {}, rows = [];
  const failures = [];
  const check = (pass, message) => { if (!pass) failures.push(message); };
  const describe = ({ names, source }) => ({
    count: names.length, source, five: names.slice(0, 5).map((n) => n.givenName),
    head: names.slice(0, 10).map(({ givenName: [a, b] }) => pairContext.expression(a, b)),
    cited: names.slice(0, 10).filter((n) => n.classic).length,
  });
  for (const surname of [...sample, ...extended]) {
    const compare = sample.includes(surname);
    const tendencies = compare ? defaultScenarios[0].request.tendencies : undefined;
    for (const gender of Object.keys(genders)) for (const style of styles) {
      const id = [surname, gender, style].join('-');
      const filters = { ...initialNameFilters, gender, style };
      const request = prepareRecommendation(library, surname, tendencies, filters);
      const before = compare && previous.recommend(request);
      const result = v24.inspect(request);
      const encode = (r) => [r.source, ...r.names.map((n) => n.givenName)];
      if (before) baseline[id] = encode(before);
      current[id] = encode(result);
      const { violations } = evaluateRecommendations(request, result, filters);
      check(!violations.length, id + ' ' + violations.slice(0, 2).join('、'));
      check(result.source === 'everyday' && result.names.length >= 30, id + ' 日常搭配不足 30');
      if (gender === 'female' && style === '书卷') {
        check(result.names.length === 60 && result.names.every((n) => n.styleTags.includes('书卷')), id + ' 书卷补位异常');
      }
      const opposite = gender === 'male' ? 'feminine' : gender === 'female' ? 'masculine' : null;
      for (const name of result.names) {
        const [a, b] = name.characters;
        const label = pairContext.expression(a.char, b.char);
        check(label !== opposite, id + ' ' + name.givenName + ' 性别冲突');
        if (style === '中性') check(label === 'neutral', id + ' 缺少中性搭配依据');
        if (style === '简约') check(a.strokes + b.strokes <= 15 && Math.max(a.strokes, b.strokes) <= 9 &&
          Math.max(a.rarity, b.rarity) <= 0.25, id + ' 简约用字超限');
        if (style === '古典') check(name.scoreBreakdown.modern >= 84 && (name.classic ||
          [a, b].some((c) => c.styleTags.includes('古典') && !c.styleTags.includes('中性'))), id + ' 古典依据不足');
        check(name.elementEvaluated === compare && (compare ||
          (name.scoreBreakdown.element === 70 && name.scoreExplanations.element.includes('未评估'))), id + ' 五行状态错误');
      }
      rows.push({ surname, gender, style, before: before && describe(before), after: describe(result) });
    }
    console.log(surname, rows.length, '组，异常', failures.length);
  }
  // SHA-256 of the 270 original ordered V23 lists (75dcc97), including
  // source and every returned spelling, recorded before any code changes.
  assert.equal(digest(baseline), '2d468f7c2ed0dd8553590ba50d8f55ac3feb65d33ca700fa20fec1f7cfb99fb9');
  const compared = rows.filter((r) => r.before);
  const defaults = compared.filter((r) => r.gender === 'all' && r.style === '全部');
  const [male, female] = distribution(defaults.map((r) => r.after));
  check(Math.min(male, female) >= 27, '不限性别的默认前十，某一方向少于三成');
  const reportLines = [
    '# V24 姓名推荐对照', '',
    '## 取样与读法', '',
    '同一份字库、读音和典籍，使用日常搭配、均衡生僻度、默认权重和推荐顺序。表中省略姓氏，只列前五，不足五个时全部列出。',
    '对照组为' + sample.join('、') + '，统一采用项目第一组八字样例。V23 的 270 份完整排序与改动前保存的快照一致。',
    '扩展组为' + extended.join('、') + '，不提供八字。两组共 ' + rows.length + ' 个 V24 场景，每组最多返回 60 个。',
    '语料中男或女占比达到 75% 才计为明显倾向。统计按推荐位置计数，同一双字名可在不同姓氏下重复。结果用于检查规则和候选覆盖，不代表人工审美结论。',
    '', '直接查看' + sample.map((s) => '[' + s + '姓](#' + s + '姓)').join('、') + '的前五名对照。',
    '', '## 九姓对照汇总', '', '数量为每个姓氏实际生成的候选数范围。回退指日常搭配未命中后自动切换到自由组合。冲突仅统计语料明确偏向另一性别的位置，未收录的组合不计冲突。', '',
    '| 性别 | 风格 | V23 数量 | V24 数量 | 回退组数 前 → 后 | 前十冲突位置 前 → 后 | 前五不同写法 前 → 后 |',
    '|---|---|---:|---:|---:|---:|---:|',
  ];
  for (const [gender, label] of Object.entries(genders)) for (const style of styles) {
    const group = compared.filter((r) => r.style === style && r.gender === gender);
    const before = group.map((r) => r.before), after = group.map((r) => r.after);
    const transition = (metric) => metric(before) + ' → ' + metric(after);
    const opposite = gender === 'male' ? 'feminine' : 'masculine';
    const conflicts = (list) => {
      const head = list.flatMap((r) => r.head);
      return head.filter((v) => v === opposite).length + '/' + head.length;
    };
    reportLines.push('| ' + [label, style, range(before), range(after),
      transition((list) => list.filter((r) => r.source !== 'everyday').length),
      gender === 'all' ? '—' : transition(conflicts),
      transition((list) => new Set(list.flatMap((r) => r.five)).size)].join(' | ') + ' |');
  }
  const counts = (key) => distribution(defaults.map((r) => r[key])).join(' / ');
  const classics = compared.filter((r) => r.style === '古典' && r.gender !== 'all');
  const citations = (key) => classics.reduce((sum, row) => sum + row[key].cited, 0) + '/' +
    classics.reduce((sum, row) => sum + row[key].head.length, 0);
  reportLines.push('', '不限性别、全部风格的前十位置，按偏男 / 偏女 / 中性统计，V23 为 ' + counts('before') +
    '，V24 为 ' + counts('after') + '。', '',
    '古典风格男女宝前十中有 A、B 或 C 级关联的位置从 ' + citations('before') + ' 变为 ' + citations('after') +
    '。同句用字、意象化用与原文连用分别标注。', '',
    '## 三十姓回归', '', '| 风格 | 场景 | 数量范围 | 自动回退 |', '|---|---:|---:|---:|');
  for (const style of styles) {
    const group = rows.filter((r) => r.style === style).map((r) => r.after);
    reportLines.push('| ' + [style, group.length, range(group), group.filter((r) => r.source !== 'everyday').length].join(' | ') + ' |');
  }
  for (const surname of sample) {
    reportLines.push('', '## ' + surname + '姓', '');
    for (const [gender, label] of Object.entries(genders)) {
      reportLines.push('### ' + surname + '姓' + label, '', '| 风格 | V23 前五 | V24 前五 |', '|---|---|---|');
      for (const r of compared.filter((r) => r.surname === surname && r.gender === gender)) {
        reportLines.push('| ' + [r.style, r.before.five.join('、'), r.after.five.join('、')].join(' | ') + ' |');
      }
      reportLines.push('');
    }
  }
  reportLines.push('V24 全量排序校验值 `' + digest(current) + '`', '');
  assert.equal(failures.length, 0, failures.slice(0, 12).join('\n'));
  const markdown = reportLines.join('\n');
  if (write) await writeFile(report, markdown);
  else assert.equal(markdown === (await readFile(report, 'utf8')).replaceAll('\r\n', '\n'), true, '九类风格评测报告发生变化');
  console.log('九类风格检查通过，V23 快照一致，V24 共', rows.length, '组');
} finally {
  await server.close();
}

import assert from 'node:assert/strict';
import { digest } from './recommendation-scenarios.mjs';

// Each new occurrence adds one intersection per previous list containing
// this spelling. An item in three lists belongs to three pairs, not two.
function measure(rows, side, k, styles) {
  const same = new Map(), across = new Map();
  const byStyle = new Map(styles.map((s) => [s, { same: 0, across: 0 }]));
  let p = 0, q = 0, modern = 0, phonetic = 0;
  for (const { surname, gender, style, [side]: list } of rows) {
    const top = list.slice(0, k);
    assert.equal(new Set(top.map((n) => n.given)).size, k);
    for (const n of top) {
      modern += n.modern;
      phonetic += n.phonetic;
      const key = [style, gender, n.given].join('-');
      const previous = across.get(key) ?? 0;
      q += previous;
      byStyle.get(style).across += previous;
      across.set(key, previous + 1);
      if (style === '全部') continue;
      const id = [surname, gender, n.given].join('-');
      const peers = same.get(id) ?? [];
      for (const peer of peers) {
        byStyle.get(peer).same++;
        byStyle.get(style).same++;
      }
      p += peers.length;
      peers.push(style);
      same.set(id, peers);
    }
  }
  const total = rows.length * k;
  return { p, q, unique: same.size, byStyle, modern: (modern / total).toFixed(2), phonetic: (phonetic / total).toFixed(2) };
}

// Independent of engine scores. A literal character is only a proxy for
// imagery, not proof of a good reading. Compare it at both cutoffs.
const cues = {
  自然: /[山川江河湖海泉溪洲林森木柏桦竹花草薇蕾兰莲雪霜露霁雨云霞虹雯月星晨昕晖晗晴风春夏秋冬帆舟]/u,
  儒雅: /[仁义礼智信德谦敬贤儒诚善端正雅仪恭和秉修哲博慧书涵]/u,
  温润: /[温润柔和安宁恬静善暖慈恩悦婉舒怡涵煦熙欣惠谦]/u,
};

function themeSummary(rows, side, style, k) {
  const subset = rows.filter((r) => r.style === style);
  const names = subset.flatMap((r) => r[side].slice(0, k).map((n) => n.given));
  const hits = names.filter((n) => cues[style]?.test(n)).length;
  return { unique: new Set(names).size, hits, total: names.length };
}

function checkStyleOrder(rows, styles, lines) {
  const values = (list) => list.map((n) => [n.given, n.meaning, n.modern, n.phonetic]);
  for (const { surname, gender, style, before, after } of rows) {
    const id = [surname, gender, style].join('-');
    assert.equal(after.length, before.length, id + ' 候选数量变化');
    if (style === '中性' || style === '全部') assert.deepEqual(values(after), values(before), id + ' 原顺序变化');
    for (let i = 0; i < before.length; i += 10) {
      assert.deepEqual(values(after.slice(i, i + 10)).sort(), values(before.slice(i, i + 10)).sort(), id + ' 分组或分项变化');
    }
    const low = (list) => list.slice(0, 5).filter((n) => n.modern < 90).length;
    assert.ok(low(after) <= low(before), id + ' 前五低分增多');
  }
  for (const k of [1, 5]) {
    assert.ok(themeSummary(rows, 'after', '温润', k).hits > themeSummary(rows, 'before', '温润', k).hits,
      '温润前' + k + '意象覆盖未提高');
  }
  lines.push('## 各风格的首选重合和前五下限', '',
    '首选重合按参与重合的风格各记一次，合计去掉双计。低分位置指前五中现代审美分低于 90 的姓名。两版打分相同。', '',
    '| 风格 | 同姓首选重合 | 前五低分位置 | 最低分低于 90 的组数 | 前五现代审美均分 |', '|---|---:|---:|---:|---:|');
  const delta = (metric) => ['before', 'after'].map(metric).join(' → ');
  const bySide = { before: measure(rows, 'before', 1, styles), after: measure(rows, 'after', 1, styles) };
  for (const style of [...styles, '合计']) {
    const set = style === '合计' ? rows : rows.filter((r) => r.style === style);
    const first = (s) => style === '合计' ? bySide[s].p : bySide[s].byStyle.get(style).same;
    const low = (r, s) => r[s].slice(0, 5).filter((n) => n.modern < 90).length;
    lines.push('| ' + [style, style === '全部' ? '—' : delta(first),
      delta((s) => set.reduce((n, r) => n + low(r, s), 0)),
      delta((s) => set.filter((r) => low(r, s)).length),
      delta((s) => measure(set, s, 5, styles).modern)].join(' | ') + ' |');
  }
  lines.push('');
}

function checkClassicalReading(rows, styles, lines, v31) {
  const classical = rows.filter((r) => r.style === '古典');
  const values = (n) => [n.given, n.modern, n.meaning, n.phonetic, n.grade, n.passage, n.association];
  const count = (list, test) => list.slice(0, 5).filter(test).length;
  const low = (n) => n.modern < 90;
  for (const { surname, gender, style, before, after } of rows) {
    const id = [surname, gender, style].join('-');
    if (style !== '古典') {
      assert.deepEqual(after.map(values), before.map(values), id + ' 非古典名单发生变化');
      continue;
    }
    assert.equal(before.length, after.length, id + ' 古典候选数量变化');
    const saved = new Map(before.map((n) => [n.given, values(n)]));
    if (v31) {
      assert.equal(new Set(after.map((n) => n.given)).size, saved.size, id + ' 古典候选重复');
      for (const check of [(n) => n.association, (n) => n.spoken, (n) => n.context]) {
        assert.ok(count(after, check) <= count(before, check), id + ' 前五提示增加');
      }
    }
    for (const n of after) {
      if (v31) assert.ok(saved.has(n.given), id + ' 古典名单发生替换');
      if (saved.has(n.given)) assert.deepEqual(values(n), saved.get(n.given), id + n.given + ' 分项或出处等级变化');
      if (!v31 && n.supplemental) assert.ok(n.grade === 'A' || n.grade === 'B', id + ' 补入搭配无直接出处');
    }
    assert.ok(count(after, low) <= count(before, low), id + ' 前五低分增加');
    for (const test of [(n) => n.grade === 'A', (n) => n.grade === 'A' || n.grade === 'B']) {
      assert.ok(count(after, test) >= count(before, test), id + ' 前五出处等级回落');
    }
  }
  const total = (side, test) => classical.reduce((sum, r) => sum + count(r[side], test), 0);
  const delta = (measureSide) => ['before', 'after'].map(measureSide).join(' → ');
  const first = (side) => classical.flatMap((r) => r[side].slice(0, 5));
  lines.push('## 古典前五的出处与试读', '',
    'A 级为原文连续出现，B 级为同一分句按原字序出现。出处等级记录字面关系。语境提示按原句中的哀伤、祭祀等词筛查，试读提示来自普通话连读、点名、家中称呼或用语歧义规则。两者均需结合原文和实际称呼判断。', '',
    ...(v31 ? ['人物、常用词或地名、原句读法按同一份[提示表](../../../src/core/recommendation/classicalAssociations.ts)回看两版。提示数是规则命中数，不能当作真人评价。表中每个名字最多记一种联想。', ''] : []),
    v31 ? '| 指标 | V30 → V31 |' : '| 指标 | V29 → V30 |', '|---|---:|');
  for (const [label, test, direction] of [
    ['现代审美低于 90', low, -1], ['原文连续出现', (n) => n.grade === 'A', 1],
    ['原文连续或同句出现', (n) => ['A', 'B'].includes(n.grade), 1],
    ['试读提示', (n) => n.spoken, -1], ['语境提示', (n) => n.context, -1],
  ]) {
    const change = direction * (total('after', test) - total('before', test));
    assert.ok(v31 ? change >= 0 : change > 0, label + ' 未达标');
    lines.push('| ' + label + ' | ' + delta((side) => total(side, test)) + ' |');
  }
  const added = classical.flatMap((r) => r.after.filter((n) => n.supplemental));
  if (v31) {
    for (const label of ['人物', '常用词或地名', '原句', '合计']) {
      const test = (n) => label === '合计' ? !!n.association : n.association === label;
      assert.ok(total('after', test) < total('before', test), label + ' 提示未减少');
      lines.push('| 联想提示 · ' + label + ' | ' + delta((side) => total(side, test)) + ' |');
    }
    const unique = (side) => new Set(first(side).map((n) => n.given)).size;
    assert.ok(unique('after') >= unique('before'), '古典前五不同双字名减少');
    assert.ok(total('after', low) < total('before', low), '古典前五低分未减少');
  } else assert.ok(first('after').some((n) => n.supplemental), '前五未覆盖新增搭配');
  lines.push('| 前五不同双字名 | ' + delta((side) => new Set(first(side).map((n) => n.given)).size) + ' |',
    '| 前五现代审美均分 | ' + delta((side) => measure(classical, side, 5, styles).modern) + ' |',
    '| 前五音律均分 | ' + delta((side) => measure(classical, side, 5, styles).phonetic) + ' |', '',
    v31 ? '逐组核对古典候选、原文与出处等级。只允许换位。＊标出命中联想提示的名字，保留原有评分。'
    : '† 代表从已有姓名记录中新增且核对过出处的古典搭配。完整列表中出现 ' + added.length + ' 次，涉及 ' +
    new Set(added.map((n) => n.given)).size + ' 个不同双字名。', '');
}

function checkDiversity(rows, styles, lines, groups) {
  const targets = ['儒雅', '自然', '中性'];
  const comparable = (n) => [n.given, n.modern, n.meaning, n.phonetic, n.relation];
  for (const { surname, gender, style, before, after } of rows) {
    const id = [surname, gender, style].join('-');
    if (!targets.includes(style)) {
      assert.deepEqual(after.map(comparable), before.map(comparable), id + ' 非目标风格发生变化');
      continue;
    }
    assert.ok(after.length >= before.length, id + ' 候选数量减少');
    const old = new Map(before.map((n) => [n.given, n]));
    for (const n of after) {
      if (old.has(n.given)) assert.deepEqual(comparable(n), comparable(old.get(n.given)), id + ' 原评分或语义关系改变');
    }
    for (const n of after.slice(0, 5)) {
      assert.ok(n.modern >= 90 || before.slice(0, 5).some((v) => v.given === n.given), id + ' 新增审美低分');
    }
  }
  function summary(set, side) {
    const names = set.flatMap((r) => r[side].slice(0, 5));
    const counts = new Map();
    for (const { given } of names) counts.set(given, (counts.get(given) ?? 0) + 1);
    const hot = [...counts].sort((a, b) => b[1] - a[1]);
    const total = (key) => names.reduce((sum, n) => sum + n[key], 0);
    const across = groups.reduce((sum, group) =>
      sum + measure(set.filter((r) => group.includes(r.surname)), side, 5, styles).q, 0);
    return { size: names.length, unique: counts.size, peak: hot[0], ten: hot.slice(0, 10).reduce((s, [, n]) => s + n, 0),
      across, modern: total('modern'), meaning: total('meaning'), phonetic: total('phonetic'),
      coherent: names.filter((n) => n.relation === 'coherent').length, low: names.filter((n) => n.modern < 90).length };
  }
  lines.push('## 前五名的集中度与质量', '',
    '每种风格共 30 姓 × 3 种性别设置 × 5 个位置。每个版本分别取出现最多的十个双字名。频次只反映这批推荐，不代表真实人口重名率。另用 40 个姓氏估算推荐频次，详见[复算脚本](../../../scripts/check-style-exposure.mjs)。', '',
    '新入围统计 V32 前五中未进入同组 V31 完整名单的搭配，按位置和不同写法分别计数。字库不变。连贯指引擎对两字语义关系的判定。分数为未改权重的原分项均值。', '',
    '| 风格 | 最常出现 | 最常见十名合计 | 不同写法 | 跨姓重合 | 新入围位置 / 写法 |',
    '|---|---|---:|---:|---:|---:|');
  const quality = [];
  for (const style of targets) {
    const set = rows.filter((r) => r.style === style);
    const a = summary(set, 'before'), b = summary(set, 'after');
    const incoming = set.flatMap((r) => r.after.slice(0, 5).filter((n) => !r.before.some((x) => x.given === n.given)));
    assert.ok(a.size === 450 && b.size === 450 && incoming.length > 0, style + ' 前五未扩充');
    assert.ok(b.unique > a.unique && b.peak[1] < a.peak[1] && b.ten < a.ten && b.across < a.across,
      style + ' 前五集中度或跨姓重合未改善');
    for (const key of ['modern', 'meaning', 'phonetic', 'coherent']) assert.ok(b[key] >= a[key], style + key + ' 回落');
    const change = (fn) => fn(a) + ' → ' + fn(b);
    const value = (key) => change((s) => s[key]);
    const mean = (key) => change((s) => (s[key] / s.size).toFixed(2));
    lines.push('| ' + [style, change((s) => s.peak.join(' ')), value('ten'), value('unique'), value('across'),
      incoming.length + ' / ' + new Set(incoming.map((n) => n.given)).size].join(' | ') + ' |');
    quality.push('| ' + [style, mean('modern'), mean('meaning'), mean('phonetic'), value('coherent'), value('low')].join(' | ') + ' |');
  }
  lines.push('', '| 风格 | 现代审美 | 字义 | 音律 | 两字语义连贯 | 审美低于 90 |', '|---|---:|---:|---:|---:|---:|', ...quality, '');
}

function checkStructures(rows, styles, lines, structureKeys, groups, v34 = false, v35 = false, v36 = false) {
  const strong = (n) => n.modern >= 92 && n.meaning >= 90 && n.phonetic >= 95 && !n.spoken && !n.context;
  const stable = (n) => [n.given, n.modern, n.meaning, n.phonetic, n.relation];
  for (const { surname, gender, style, before, after, alternatives, priorAlternatives } of rows) {
    const key = [surname, gender, style].join('-');
    if (v36) {
      const full = (n) => [...stable(n), Boolean(n.spoken), Boolean(n.context)];
      const pool = (list) => list.map((n) => JSON.stringify(full(n))).sort();
      assert.deepEqual(pool(after), pool(before), key + ' V35 名单或分项变化');
      assert.deepEqual(alternatives.map(full), priorAlternatives.map(full), key + ' V35 候补变化');
      assert.deepEqual(full(after[0]), full(before[0]), key + ' 首选变化');
      if (style !== '自然' && style !== '温润') assert.deepEqual(before.map(full), after.map(full), key);
      for (const k of [5, 10, 20]) {
        const a = before.slice(0, k), b = after.slice(0, k);
        const delta = (f) => b.reduce((s, n, i) => s + f(n) - f(a[i]), 0);
        for (const field of ['modern', 'meaning', 'phonetic']) assert.ok(delta((n) => n[field]) >= 0, key + k + field);
        assert.ok(delta((n) => Number(n.relation === 'coherent')) >= 0, key + ' 语义连贯减少');
        assert.ok(delta((n) => Number(n.modern < 93)) <= 0, key + ' 低分增加');
        assert.ok(Math.min(...b.map((n) => n.modern)) >= Math.min(...a.map((n) => n.modern)), key + ' 审美下限回落');
        assert.ok(delta((n) => Number(Boolean(n.spoken || n.context))) <= 0, key + ' 试读风险增加');
        assert.ok(delta((n) => Number(strong(n))) >= 0, key + ' 达标位置减少');
        if (style === '自然' || style === '温润') assert.ok(delta((n) => Number(cues[style].test(n.given))) >= 0);
      }
    }
    assert.ok(after.length >= before.length, key + ' 候选数量减少');
    if (v34 || v35) {
      assert.deepEqual(after[0].given, before[0].given, key + ' 首选变化');
      assert.equal(after.length, before.length, key);
      if (v34) assert.deepEqual(new Set(after.map((n) => n.given)), new Set(before.map((n) => n.given)), key);
      if (!['自然', '温润', '中性'].includes(style)) assert.deepEqual(after.map(stable), before.map(stable), key);
      for (const [i, n] of after.slice(0, 5).entries()) {
        const old = before[i];
        assert.ok(n.modern >= old.modern && n.meaning >= old.meaning && n.phonetic >= old.phonetic, key + ' 前五分项回落');
        if (old.relation === 'coherent') assert.equal(n.relation, 'coherent', key + ' 语义连贯性回落');
      }
    }
    if (style === '全部' || style === '古典') assert.deepEqual(before.map(stable), after.map(stable), key);
    if (style === '中性') assert.equal(before[0].given, after[0].given, key + ' 中性首选变化');
    const delta = (score) => after.slice(0, 5).reduce((s, n, i) => s + score(n) - score(before[i]), 0);
    const modern = delta((n) => n.modern), meaning = delta((n) => n.meaning);
    const floor = !v34 && !v35 && style === '中性' ? -1 : 0;
    assert.ok(Math.min(modern, meaning, modern + meaning) >= floor, key + ' 前五审美或字义超出允许降幅');
    assert.ok(delta((n) => Number(n.relation === 'coherent')) >= 0, key + ' 前五整名语义连贯数回落');
    const prior = new Map(before.map((n) => [n.given, n]));
    for (const n of after) {
      if (prior.has(n.given)) assert.deepEqual(stable(prior.get(n.given)), stable(n), key + ' 原有分项或语义关系变化');
      else if (v35) assert.ok(n.modern >= 92 && n.meaning >= 90 && n.phonetic >= 95 && !n.spoken && !n.context,
        key + ' 新搭配未通过整名门槛');
      else assert.equal(style, '中性', key + ' 非中性名单引入了新搭配');
    }
    for (const n of after.slice(0, 5)) {
      assert.ok(before.slice(0, 5).some((x) => x.given === n.given) ||
        (n.modern >= 90 && !n.spoken && !n.context), key + ' 新增低分或用语提示');
    }
  }
  const topTen = (words) => {
    const counts = new Map();
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
    return [...counts.values()].sort((a, b) => b - a).slice(0, 10).reduce((s, x) => s + x, 0);
  };
  const summarize = (set, side, k = 5) => {
    const all = set.flatMap((r) => r[side].slice(0, k));
    const words = all.map((n) => n.given);
    const good = all.filter(strong);
    const total = (key) => all.reduce((s, n) => s + n[key], 0);
    return { left: topTen(words.map((n) => n[0])), right: topTen(words.map((n) => n[1])),
      chars: topTen(words.flatMap((n) => [...n])), patterns: topTen(words.flatMap(structureKeys)),
      unique: new Set(words).size, high: new Set(good.map((n) => n.given)).size, positions: good.length,
      across: groups.reduce((s, g) => s + measure(set.filter((r) => g.includes(r.surname)), side, k, styles).q, 0),
      low: all.filter((n) => n.modern < 90).length, count: all.length, modern: total('modern'), meaning: total('meaning'), phonetic: total('phonetic'),
      coherent: all.filter((n) => n.relation === 'coherent').length };
  };
  lines.push('## 前五的单字与结构', '',
    '每种风格共 450 个双字名位置。分别合计两版中出现最多的十个首字、十个尾字、十个单字及十种结构。单字合并首尾，共 900 个字位。按风格求和，不跨风格去重。', '',
    '结构固定一侧的字，将另一侧按[字组](../../../src/core/recommendation/structureOrder.ts)归类。例如秉诚、秉礼都命中“秉·品行”。两侧都能归类时记两种结构，未覆盖的字不推测类别。这是结构重复的近似指标，不用于修改字义。', '',
    '| 风格 | 高频首字 | 高频尾字 | 高频单字 | 高频结构 | 不同双字名 | 跨姓重合 |',
    '|---|---:|---:|---:|---:|---:|---:|');
  const changes = { left: 0, right: 0, chars: 0, patterns: 0, across: 0 };
  const quality = [];
  const compare = (a, b, key) => a[key] + ' → ' + b[key];
  for (const style of styles) {
    const set = rows.filter((r) => r.style === style);
    const a = summarize(set, 'before'), b = summarize(set, 'after');
    for (const key of Object.keys(changes)) changes[key] += b[key] - a[key];
    assert.equal(a.count, 450);
    assert.ok(b.across <= a.across, style + ' 前五跨姓重合上升');
    if (v34 || v35 || v36) {
      assert.ok(b.unique >= a.unique, style + ' 前五写法减少');
      if (v34 && (style === '自然' || style === '温润')) assert.ok(b.chars < a.chars, style + ' 高频用字未减少');
    }
    for (const key of ['left', 'right', 'chars', 'patterns']) {
      // Neutral ranking targets the complete name. Monitor its initial
      // separately, and gate both combined character and pattern counts.
      if (v34 && style === '中性' && key === 'left') continue;
      assert.ok(b[key] <= a[key], style + ' ' + key + ' 前五集中度上升');
    }
    for (const key of ['modern', 'meaning', 'phonetic', 'coherent']) assert.ok(b[key] >= a[key], style + key + ' 前五回落');
    lines.push('| ' + [style, ...['left', 'right', 'chars', 'patterns', 'unique', 'across'].map((k) => compare(a, b, k))].join(' | ') + ' |');
    const mean = (key) => [a, b].map((v) => (v[key] / v.count).toFixed(3)).join(' → ');
    quality.push('| ' + [style, mean('modern'), mean('meaning'), mean('phonetic'), compare(a, b, 'coherent')].join(' | ') + ' |');
  }
  for (const [key, value] of Object.entries(changes)) assert.ok(v35 || v36 ? value <= 0 : value < 0, key + ' 集中度未下降');
  if (v35 || v36) {
    lines.push('', '| 主名单前五 | 现代审美 | 字义 | 音律 | 两字语义连贯 |', '|---|---:|---:|---:|---:|', ...quality,
      '', '## 整名候补与风格辨识度', '',
      '主名单与候补分开计数。同一组内去掉重复的双字名。优质要求现代审美至少 92、字义至少 90、音律至少 95，并且无试读或语境提示。不同姓氏下的同一写法只计一次。', '',
      '| 风格 | 有候补的组数 | 额外候补位置 | 优质写法（仅主名单） | 优质写法（含候补） | 前五意象命中 | 前十意象命中 |',
      '|---|---:|---:|---:|---:|---:|---:|');
    for (const style of ['自然', '中性', '温润']) {
      const set = rows.filter((r) => r.style === style);
      for (const { before, after, alternatives } of set) {
        assert.ok(alternatives.every(strong), style + ' 有不合格的候补');
        assert.equal(new Set([...after, ...alternatives].map((n) => n.given)).size, after.length + alternatives.length);
        for (const k of [10, 20]) {
          const sum = (list, fn) => list.slice(0, k).reduce((s, n) => s + fn(n), 0);
          for (const field of ['modern', 'meaning', 'phonetic']) {
            assert.ok(sum(after, (n) => n[field]) >= sum(before, (n) => n[field]), style + ' 前' + k + field);
          }
          const coherent = (n) => Number(n.relation === 'coherent');
          assert.ok(sum(after, coherent) >= sum(before, coherent), style + ' 语义回落');
        }
      }
      const high = (items) => new Set(items.filter(strong).map((n) => n.given)).size;
      const extras = set.flatMap((r) => r.alternatives);
      const old = high(set.flatMap((r) => r.before)), main = set.flatMap((r) => r.after);
      const previous = v36 ? high([...set.flatMap((r) => r.before), ...set.flatMap((r) => r.priorAlternatives)]) : old;
      const total = high([...main, ...extras]);
      if (v36) assert.equal(total, previous, style + ' 优质候补覆盖变化');
      assert.ok(total > old && extras.length > 0, style + ' 优质整名未扩充');
      const hit = (k) => {
        if (style === '中性') return '—';
        const a = themeSummary(set, 'before', style, k).hits, b = themeSummary(set, 'after', style, k).hits;
        assert.ok(b > a, style + ' 前' + k + '意象覆盖未增加');
        return a + ' → ' + b;
      };
      lines.push('| ' + [style, set.filter((r) => r.alternatives.length).length + '/90', extras.length,
        old + ' → ' + high(main), previous + ' → ' + total, hit(5), hit(10)].join(' | ') + ' |');
    }
    lines.push('', '## 不同推荐范围的质量变化', '',
      v36 ? '按 900 组主名单逐项求和，表中为 V36 减去 V35 的差值。前五允许两组互补替换，逐组检查前五、前十和前二十的总分、语义连贯数、达标数及审美下限。候补单独核对。'
        : '按全部 900 组主名单逐项求和，表中为 V35 减去 V34 的差值。候补另计。前五逐位核对，前十和前二十按组核对。完整名单用于观察后排的得失。', '',
      '| 范围 | 位置数 | 现代审美总分变化 | 字义总分变化 | 音律总分变化 | 两字语义连贯位置变化 | 达标位置变化 |',
      '|---|---:|---:|---:|---:|---:|---:|');
    for (const k of [5, 10, 20, 60]) {
      const slice = (side) => rows.flatMap((r) => r[side].slice(0, k));
      const before = slice('before'), after = slice('after');
      assert.equal(before.length, after.length);
      const delta = (score) => after.reduce((sum, n, i) => sum + score(n) - score(before[i]), 0);
      const changes = ['modern', 'meaning', 'phonetic'].map((field) => delta((n) => n[field]));
      const coherent = delta((n) => Number(n.relation === 'coherent'));
      const qualified = delta((n) => Number(strong(n)));
      lines.push('| ' + ['前 ' + k, after.length, ...changes, coherent, qualified].join(' | ') + ' |');
    }
    if (v36) {
      lines.push('', '## 同姓跨风格与跨姓重合', '',
        '分别计算九姓与二十一姓两个样本组后相加。两组之间不比较。前五含意象字的数量沿用原字表，不能直接代表真人能认出风格。', '',
        '| 范围 | 同姓跨风格 | 跨姓 |', '|---|---:|---:|');
      for (const k of [5, 10, 20]) {
        const sum = (side, key) => groups.reduce((s, group) =>
          s + measure(rows.filter((r) => group.includes(r.surname)), side, k, styles)[key], 0);
        for (const key of ['p', 'q']) assert.ok(sum('after', key) < sum('before', key), '前' + k + ' 重合未下降');
        const change = (key) => sum('before', key) + ' → ' + sum('after', key);
        lines.push('| 前 ' + k + ' | ' + change('p') + ' | ' + change('q') + ' |');
      }
      lines.push('', '## 个人偏好学习', '',
        '下列结果均未加载个人偏好。只有个人排序会学习明确偏好，新名字最多移动一位。相当、都不选、未答题目不作为选边预测的正确或错误样本。', '');
      return;
    }
    lines.push('', '## 偏好校准', '',
      '以上统计均来自未导入偏好的默认引擎。个人选择按姓氏、性别、风格和具体名字匹配，未答与相当均不改变排序，都不选的名字移到末尾。四选一只提升被保留的名字。个人选择不会改变全局评分。', '',
      '盲选优先比较前五变化，前五不变时再比较前十的进出。只有明确选边且分数不同的题目计入自然度一致率。用户答卷与自动化数据不写入本报告。', '');
    return;
  }
  lines.push('', '| 风格 | 现代审美 | 字义 | 音律 | 两字语义连贯 |', '|---|---:|---:|---:|---:|', ...quality,
    '', '## 中性候选', '',
    '优质搭配按现代审美至少 92、字义至少 90、音律至少 95 且无试读和语境提示统计。位置数包含重复出现的同名。下表与真人偏好分开统计。', '',
    '| 范围 | 不同双字名 | 优质搭配去重 | 优质位置 |', '|---|---:|---:|---:|');
  const subset = rows.filter((r) => r.style === '中性');
  for (const k of [5, 10, 20, 60]) {
    const a = summarize(subset, 'before', k), b = summarize(subset, 'after', k);
    if (v34) {
      assert.ok(b.unique >= a.unique && b.high >= a.high && b.across <= a.across, '中性候选覆盖或跨姓差异回落');
      if (k <= 10) assert.ok(b.high > a.high && b.positions > a.positions && b.low < a.low, '中性优质候选未改善');
    } else {
      assert.ok(b.high > a.high && b.unique > a.unique, '中性候选覆盖未提升');
      if (k === 5) assert.ok(b.across < a.across && b.positions >= a.positions);
    }
    lines.push('| ' + ['前 ' + k, ...['unique', 'high', 'positions'].map((key) => compare(a, b, key))].join(' | ') + ' |');
  }
  if (v34) {
    lines.push('', '| 中性 | 审美低于 90 | 现代审美 | 字义 | 音律 | 跨姓重合 |',
      '|---|---:|---:|---:|---:|---:|');
    for (const k of [5, 10, 20]) {
      const a = summarize(subset, 'before', k), b = summarize(subset, 'after', k);
      const averages = ['modern', 'meaning', 'phonetic'].map((field) => {
        assert.ok(b[field] >= a[field], '中性前' + k + field + '回落');
        return [a, b].map((x) => (x[field] / x.count).toFixed(3)).join(' → ');
      });
      lines.push('| ' + ['前 ' + k, compare(a, b, 'low'), ...averages, compare(a, b, 'across')].join(' | ') + ' |');
    }
    lines.push('', '## 真人偏好验证', '',
      '离线盲选每组取一对进出前五的全名，先隐藏分数与版本，再分风格汇总选边结果。自然度一致率只统计双方有分、异分且明确选择一侧的答题。同分、相当、都不选及未答不纳入分母。', '',
      '本报告没有合并真人答卷。算法分项与单 AI 分级只用于回归，不能据此推断真人更喜欢哪版。', '');
    return;
  }
  const novel = subset.flatMap((r) => r.after.slice(0, 5).filter((n) => !r.before.some((b) => b.given === n.given)));
  assert.ok(novel.some(strong));
  lines.push('', '同组旧版完整名单之外的新入围搭配共 ' + novel.length + ' 个位置，含 ' +
    new Set(novel.map((n) => n.given)).size + ' 个不同双字名。', '');
}

export function renderStyleQuality(rows, { sample, extended, styles, genders, v27 = false, v28 = false, v29 = false,
  v30 = false, v31 = false, v32 = false, v33 = false, v34 = false, v35 = false, v36 = false, structureKeys }) {
  const version = v36 ? 36 : v35 ? 35 : v34 ? 34 : v33 ? 33 : v32 ? 32 : v31 ? 31 : v30 ? 30 : v29 ? 29 : v28 ? 28 : v27 ? 27 : 26;
  const old = 'V' + (version - 1), current = 'V' + version;
  const signature = (side) => digest(rows.map((r) => r[side].map((n) => [n.given, n.meaning, n.modern, n.phonetic])));
  const before = signature('before');
  const expected = v36 ? '0af7daf38d5dbaa8cb4bc447564d8e5ebffd5d16900816e33edb28c5ba518e1d'
    : v35 ? '078822cb6ad519033c984de903d3cb9a7a440ea4072c65d46665f1f159cdaa68'
    : v34 ? '7318cb946d36691ab9c97f1cb13c4da5d536e39b4e4153cb5576261419147fcb'
    : v33 ? 'ce40b6d55d2f47bafc52df741e9165cae08fa026240b8db0413c9ade04ac31d9'
    : v32 ? 'ecfcc2b4c722a9668e8124e6bdd3241b3f68e891f9fb3a56fc179776a0691c47'
    : v31 ? 'c5f9ad4a984ef5795869331075dce950802784629aff6a436c7a5cfbb978ff53'
    : v30 ? 'febe3810368328c92713608f18577bd5f1d59c1ea3cc6a7b754ef4c078339ac0'
    : v29 ? '7cb9cee5bfdd79a3268530719866f7c9035cd64c92e4ccb1f5939a7f2f3fd4e7'
    : v28 ? 'a165bf8d6331f7d26d0b764c080f0a6974b5d7d9b3c0bf4c9b5ce44589bce994'
    : v27 ? '0016375d00b61bc6106d1aba36499b27fbcffc8e57f2df24857cbcde1e19ae45'
    : 'cd477e158ac4383902582678e056821520fb4060f488ede99b159727f39375b5';
  assert.equal(before, expected, old + ' 基线偏移');
  const lines = [
    v36 ? '# V36 个人偏好学习、风格辨识度与同姓跨风格重合'
      : v35 ? '# V35 个人偏好、整名候补与风格辨识度'
      : v34 ? '# V34 自然与温润用字、中性质量与个人盲选'
      : v33 ? '# V33 单字、搭配结构与中性候选' : v32 ? '# V32 高频名字与优质候补搭配' : v31 ? '# V31 古典取名的原句读法与人物、词语联想'
      : v30 ? '# V30 古典搭配、原文语境与整名试读' : v29 ? '# V29 首选差异、前五审美下限与温润风格'
      : v28 ? '# V28 风格意象与首位排序' : v27 ? '# V27 前五审美与跨姓推荐' : '# V26 同姓跨风格与跨姓推荐', '',
    old + ' → ' + current + ' 使用相同字库、默认权重、均衡生僻度与日常搭配。男宝、女宝、不限性别分别比较。全部表示不指定风格。', '',
    '- 同姓跨风格固定姓氏与性别，比较九种指定风格的 36 对列表。不同写法按每个姓氏和性别的九份列表分别去重再相加。',
    '- 跨姓固定性别与风格，含全部在内共十种条件。两组姓氏分别比较，不跨组。',
    '- 每对列表重合一个双字名记一次。重合率为平均交集大小除以前 K 名的 K。分风格统计中同姓重合的双方各记一次，合计表只记一次。',
    '- 现代审美与音律是引擎原有的分项，均分含全部。另见[通用评阅](recommendation-quality-' + current.toLowerCase() +
      '.json)，单 AI 评阅不能替代真人偏好。', '',
  ];
  if (v29) checkStyleOrder(rows, styles, lines);
  if (v32) checkDiversity(rows, styles, lines, [sample, extended]);
  if (v33 || v34 || v35 || v36) checkStructures(rows, styles, lines, structureKeys, [sample, extended], v34, v35, v36);
  if (v30 || v31) checkClassicalReading(rows, styles, lines, v31);
  if (v27) {
    lines.push('补充搭配来自当代双字名的实际字序，沿用原有筛选，另查首尾字在同性别其他人名中的位置。统计本轮从补充来源入选的位置，前五中的补充搭配以 † 标记。', '');
  }
  if (v28) {
    assert.ok(themeSummary(rows, 'after', '中性', 5).unique > themeSummary(rows, 'before', '中性', 5).unique,
      '中性前五不同双字名未增加');
    for (const style of ['自然', '儒雅']) {
      assert.ok(themeSummary(rows, 'after', style, 1).hits > themeSummary(rows, 'before', style, 1).hits,
        style + '首位意象字覆盖未增加');
    }
  }
  if (v28 || v29 || v30 || v31 || v32 || v33 || v34 || v35 || v36) {
    const changes = (set) => {
      let first = 0, replaced = 0, reordered = 0;
      for (const { before, after } of set) {
        const a = before.slice(0, 5).map((n) => n.given);
        const b = after.slice(0, 5).map((n) => n.given);
        if (a[0] !== b[0]) first++;
        if (a.some((name) => !b.includes(name))) replaced++;
        else if (a.some((name, i) => name !== b[i])) reordered++;
      }
      return [set.length, first, replaced, reordered, set.length - replaced - reordered];
    };
    lines.push('首选变化单独统计。后三列互斥，分别表示前五换了人、只有顺序变化、姓名和顺序都相同。', '',
      '| 风格 | 组数 | 首选变化 | 前五有人进出 | 仅换序 | 完全相同 |', '|---|---:|---:|---:|---:|---:|');
    for (const style of styles) {
      lines.push('| ' + [style, ...changes(rows.filter((r) => r.style === style))].join(' | ') + ' |');
    }
    lines.push('| 合计 | ' + changes(rows).join(' | ') + ' |', '',
      v36 ? '只有自然与温润复核顺序。其余八种设置、全部首选、主名单整名集合和候补顺序保持。'
        : v35 ? '自然、温润、中性扩充候补并复核主名单。首选和其他七种设置的顺序不变。'
        : v34 ? '自然、温润、中性只在各自的原名单中调整排序。全部首选和其他七种设置的顺序不变。个人盲选按用户选择调整，不计入引擎对照。'
        : v33 ? '默认和古典逐位保持 V32 结果。中性可启用额外检索，其余风格只调整顺序。'
        : v32 ? '仅调整儒雅、自然、中性。逐位核对其余七种设置的名单、字义、现代审美、音律和两字语义关系。自然风格排序也参考下表的景物字，覆盖率只作描述。'
        : v30 || v31 ? '仅调整古典风格。其余各风格和默认名单逐位比较姓名、字义、现代审美分和音律分。'
        : v29 ? '每十名的入围集合保持不变。默认和中性保留原顺序。'
        : '† 表示本轮从已有女名小样本中补入的实际搭配，不含 V27 已有的补充来源。中性沿用主库的整名记录，性别未知不能解释成男女使用人数相等。', '',
      '下表只统计名字中出现指定意象字的位置，字表见[统计脚本](../../../scripts/lib/style-quality-report.mjs)。这项观察不使用引擎的风格分，不能衡量整体审美。不同写法按三十姓所有性别合并去重。', '',
      '| 风格 | 首位含意象字 | 前五含意象字 | 前五不同写法 |', '|---|---:|---:|---:|');
    for (const style of [...Object.keys(cues), '中性']) {
      const summary = (k, format) => ['before', 'after'].map((s) => format(themeSummary(rows, s, style, k))).join(' → ');
      const hits = (k) => cues[style] ? summary(k, (v) => v.hits + '/' + v.total) : '—';
      lines.push('| ' + [style, hits(1), hits(5), summary(5, (v) => v.unique)].join(' | ') + ' |');
    }
    lines.push('');
  }
  const pairs = (n) => n * (n - 1) / 2;
  const genderCount = Object.keys(genders).length;
  for (const families of [sample, extended]) {
    const set = rows.filter((r) => families.includes(r.surname));
    const sizes = set.map((r) => r.after.length);
    assert.equal(set.length, families.length * styles.length * genderCount);
    const title = families === sample ? '九姓，统一使用项目第一组八字' : '另二十一姓，不提供八字';
    lines.push('## ' + title, '', families.join('、') + '。各 ' + set.length + ' 组，' + current + ' 每组 ' +
      Math.min(...sizes) + '～' + Math.max(...sizes) + ' 个候选。', '',
      '| 范围 | 同姓跨风格重合 | 同姓不同写法 | 跨姓重合 | 现代审美 | 音律 |',
      '|---|---:|---:|---:|---:|---:|');
    const delta = (a, b) => a + ' → ' + b;
    const rate = (a, b, count) => delta(...[a, b].map((v) => v + '（' + (100 * v / count).toFixed(2) + '%）'));
    let left, right;
    for (const k of [1, 5, 10, 20]) {
      const a = measure(set, 'before', k, styles), b = measure(set, 'after', k, styles);
      if (k === 5) [left, right] = [a, b];
      if (v36 || v35 || v34 || v33) {
        assert.ok(b.q <= a.q, title + '前' + k + '跨姓重合上升');
        if (!v35 && k === 5) assert.ok(b.p <= a.p, title + '前五同姓重合上升');
      } else if (v32) {
        assert.ok(b.q <= a.q && b.p <= a.p, title + '前' + k + '重合上升');
      } else if (v30 || v31) {
        assert.ok(b.q <= a.q, title + '前' + k + '跨姓重合上升');
        if (k <= 5) assert.ok(b.p <= a.p, title + '同姓跨风格前' + k + '重合上升');
        if (k === 5) {
          const classical = set.filter((r) => r.style === '古典');
          const prev = measure(classical, 'before', k, styles), now = measure(classical, 'after', k, styles);
          assert.ok(now.q < prev.q && Number(now.modern) >= Number(prev.modern), title + '古典前五回落');
        }
      } else if (v29) {
        assert.ok(b.q <= a.q && b.p <= a.p, title + '前' + k + '重合上升');
        if (k === 1) assert.ok(b.p < a.p, title + '首选跨风格重合未减少');
        if (k === 5) {
          const low = (s) => set.flatMap((r) => r[s].slice(0, 5)).filter((n) => n.modern < 90).length;
          assert.ok(low('after') < low('before') && Number(b.modern) >= Number(a.modern), title + '前五审美下限未改善');
        }
      } else if (v28 && (k === 5 || k === 10)) {
        assert.ok(b.p <= a.p && b.unique >= a.unique, title + '前' + k + '同姓跨风格差异化回落');
        assert.ok(b.byStyle.get('中性').across < a.byStyle.get('中性').across, title + '中性跨姓重合未减少');
        assert.ok(b.q <= a.q, title + '前' + k + '跨姓重合上升');
      } else if (k === 5 || k === 10) {
        assert.ok(b.p < a.p && b.unique > a.unique, title + '前' + k + '同姓跨风格重复未改善');
        assert.ok(b.q <= a.q, title + '前' + k + '跨姓重合上升');
        assert.ok(Number(b.modern) >= Number(a.modern), title + '前' + k + '现代审美均分回落');
      }
      lines.push('| ' + ['前 ' + k, rate(a.p, b.p, families.length * genderCount * pairs(styles.length - 1) * k),
        delta(a.unique, b.unique), rate(a.q, b.q, pairs(families.length) * genderCount * styles.length * k),
        delta(a.modern, b.modern), delta(a.phonetic, b.phonetic)].join(' | ') + ' |');
    }
    lines.push('', '| 风格 | 同姓与其他风格前五重合次数 | 跨姓前五重合次数 |', '|---|---:|---:|');
    for (const style of styles) {
      const a = left.byStyle.get(style), b = right.byStyle.get(style);
      if (v27 && ['全部', '温润', '古典'].includes(style)) {
        assert.ok(b.across < a.across, title + style + '前五跨姓重合未减少');
      }
      if ((v28 || v29) && ['全部', '温润', '古典'].includes(style)) {
        assert.ok(b.across <= a.across, title + style + '前五跨姓重合上升');
      }
      if (v28 && ['自然', '儒雅'].includes(style)) {
        assert.ok(b.across < a.across, title + style + '前五跨姓重合未减少');
      }
      lines.push('| ' + [style, style === '全部' ? '—' : delta(a.same, b.same), delta(a.across, b.across)].join(' | ') + ' |');
    }
    lines.push('');
    if (v27 || v28) {
      const added = (n) => set.flatMap((r) => r.after.slice(0, n).filter((x) => x.supplemental).map((x) => x.given));
      const five = added(5), all = added();
      assert.ok(five.length > 0, title + '前五无新增搭配');
      lines.push('补充搭配共入选 ' + all.length + ' 个位置，含 ' + new Set(all).size + ' 个不同双字名。前五覆盖 ' +
        five.length + ' 个位置，含 ' + new Set(five).size + ' 个不同双字名。', '');
    }
  }
  const five = (list) => list.slice(0, 5).map((n) => n.given + (v31 && n.association ? '＊'
    : (v27 || v28 || v30) && n.supplemental ? '†' : '')).join('、');
  for (const surname of v31 || v32 || v33 || v34 || v35 || v36 ? [...sample, ...extended] : sample) {
    lines.push('## ' + surname + '姓', '');
    for (const [gender, label] of Object.entries(genders)) {
      const subset = rows.filter((r) => r.surname === surname && r.gender === gender);
      const shared = (side) => measure(subset, side, 5, styles).p;
      lines.push('### ' + surname + '姓' + label, '', '九种风格前五累计重合 ' + shared('before') + ' → ' + shared('after') + ' 次。', '',
        '| 风格 | ' + old + ' 前五 | ' + current + ' 前五 |', '|---|---|---|');
      for (const r of subset) lines.push('| ' + [r.style, five(r.before), five(r.after)].join(' | ') + ' |');
      lines.push('');
    }
  }
  lines.push('## 按场景顺序校验全部姓名、字义、现代审美与音律', '',
    '- ' + old + ' `' + before + '`', '- ' + current + ' `' + signature('after') + '`', '');
  return lines.join('\n');
}

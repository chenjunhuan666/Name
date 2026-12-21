import { digest } from './recommendation-scenarios.mjs';

// No labels, scores or frequencies participate in the split. Reserve the
// spelling across all surnames, not just the first full name it appeared in.
export function splitCatalogue(catalogue, known, version) {
  const held = [], development = [];
  for (const given of new Set(catalogue)) {
    const reserve = !known.has(given) && digest([version, given])[0] < '8';
    (reserve ? held : development).push(given);
  }
  return { held: held.sort(), development: development.sort() };
}

export function unseenQueue(protocol, split, baseline, frozen) {
  const allowed = new Set(split.held);
  const excluded = new Set([...split.development, ...split.excluded]);
  const names = new Set();
  if (!allowed.size || split.held.length !== allowed.size || split.held.some((g) => excluded.has(g)) ||
      split.protocol !== digest(protocol) || baseline.split !== digest(split) || frozen.baseline !== digest(baseline)) {
    throw new Error('双字名隔离或样本摘要异常');
  }
  for (const { surname } of protocol.lists) {
    if (split.surnames.includes(surname)) throw new Error('验收姓氏重复');
    for (const { cases } of [baseline, frozen.admission, frozen.ordering, frozen.orderOnly]) {
      if (Object.keys(cases).length !== protocol.lists.length) throw new Error('请求数量异常');
      const row = cases[surname];
      if (!row?.input || !row.pool || row.order.length !== protocol.count ||
          new Set(row.order).size !== protocol.count || row.order.some((g) => !allowed.has(g))) {
        throw new Error('名单不完整或混入开发双字名');
      }
      for (const given of row.order.slice(0, protocol.top)) names.add(surname + given);
    }
  }
  return [...names].sort((a, b) => digest(a).localeCompare(digest(b), 'en'));
}

export function unseenReport(protocol, split, baseline, frozen, review) {
  const queue = unseenQueue(protocol, split, baseline, frozen);
  if (review.frozen !== digest(frozen) || review.queue !== digest(queue) ||
      !Array.isArray(review.grades) || review.grades.some((row, i) =>
        typeof row !== 'string' || /[^0-3]/u.test(row) || row.length !== Math.min(10, queue.length - i * 10)) ||
      review.grades.join('').length !== queue.length) throw new Error('评阅与匿名队列不符');
  const grades = new Map(queue.map((name, i) => [name, Number(review.grades[Math.floor(i / 10)][i % 10])]));
  const { top, head, group } = protocol;
  const every = (predicate) => protocol.lists.every(({ surname }) => predicate(
    baseline.cases[surname], frozen.admission.cases[surname], frozen.ordering.cases[surname], frozen.orderOnly.cases[surname]));
  const judgments = (cases, n, skip = 0) => protocol.lists.flatMap(({ surname }) =>
    cases[surname].order.slice(skip, n).map((given) => grades.get(surname + given)));
  function summary(values) {
    return { count: values.length, good: values.filter((v) => v >= 2).length, excellent: values.filter((v) => v === 3).length,
      total: values.reduce((n, v) => n + v, 0), poor: values.filter((v) => v === 0).length };
  }
  function summarize({ cases }) {
    return { top20: summary(judgments(cases, top)), top10: summary(judgments(cases, group)),
      next10: summary(judgments(cases, top, group)), top5: summary(judgments(cases, head)) };
  }
  const base = summarize(baseline);
  const generated = summarize(frozen.admission);
  const ranked = summarize(frozen.ordering);
  const changed = (a, b) => summary(protocol.lists.flatMap(({ surname }) => a.cases[surname].order.slice(0, top)
    .filter((given) => !b.cases[surname].order.slice(0, top).includes(given)).map((given) => grades.get(surname + given))));
  const outgoing = changed(baseline, frozen.admission);
  const incoming = changed(frozen.admission, baseline);
  const admission = {
    sameInputs: every((a, b, c, d) => a.input === b.input && b.input === c.input && c.input === d.input),
    safe: every((a, b) => a.violations === 0 && b.violations === 0),
    changedAtLeast20: incoming.count >= 20,
    goodNondecreasing: generated.top20.good >= base.top20.good,
    meanImproved: generated.top20.total > base.top20.total,
    excellentNondecreasing: generated.top20.excellent >= base.top20.excellent,
  };
  const passed = (criteria, keys) => {
    if (digest(Object.keys(criteria)) !== digest(keys)) throw new Error('验收口径变化');
    return Object.values(criteria).every(Boolean);
  };
  // Cross the two switches before opening the queue. Evaluate the ordering
  // on the pool that passes admission, never pick whichever order won more.
  const admissionPassed = passed(admission, protocol.admission);
  const source = admissionPassed ? frozen.admission : baseline;
  const ordered = admissionPassed ? frozen.ordering : frozen.orderOnly;
  const prior = summarize(source);
  const current = summarize(ordered);
  // Compare the same excellent-vs-good pairs in the same ten-name band.
  // Unchanged pairs are included in overall accuracy, never as wins.
  const pairs = { count: 0, before: 0, after: 0, wins: 0, losses: 0 };
  let sameBands = true;
  for (const { surname } of protocol.lists) {
    const before = source.cases[surname].order;
    const after = ordered.cases[surname].order;
    for (let i = 0; i < before.length; i++) {
      const slot = after.indexOf(before[i]);
      if (Math.floor(slot / group) !== Math.floor(i / group) || i >= top && slot !== i) sameBands = false;
      if (i >= top) continue;
      for (let j = i + 1; j < (Math.floor(i / group) + 1) * group; j++) {
        const a = grades.get(surname + before[i]), b = grades.get(surname + before[j]);
        if (Math.min(a, b) !== 2 || Math.max(a, b) !== 3) continue;
        pairs.count++;
        const correct = a === 3;
        const inverted = slot > after.indexOf(before[j]);
        pairs.before += Number(correct);
        pairs.after += Number(correct !== inverted);
        if (inverted) pairs[correct ? 'losses' : 'wins']++;
      }
    }
  }
  const ordering = {
    sameMembersAndScores: admission.sameInputs && every((a, b, c, d) => a.pool === d.pool && b.pool === c.pool), sameBands,
    safe: protocol.lists.every(({ surname }) => source.cases[surname].violations === 0 && ordered.cases[surname].violations === 0),
    changedStrongPairsAtLeast12: pairs.wins + pairs.losses >= 12,
    moreExcellentBeforeGood: pairs.after > pairs.before,
    topFiveExcellentNondecreasing: current.top5.excellent >= prior.top5.excellent,
    topFiveGoodNondecreasing: current.top5.good >= prior.top5.good,
  };
  return { protocol, split: digest(split), baseline: digest(baseline), frozen: digest(frozen), review: digest(review),
    unique: queue.length, given: new Set(queue.map((name) => name.slice(-2))).size,
    base, generated, ranked, orderOnly: summarize(frozen.orderOnly), outgoing, incoming,
    orderingSource: admissionPassed ? 'admission' : 'baseline', pairs, admission, ordering,
    admissionPassed, orderingPassed: passed(ordering, protocol.ordering) };
}

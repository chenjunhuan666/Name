import { digest } from './recommendation-scenarios.mjs';

// Never reuse a spelling from an earlier development partition or a
// returned list, even below the fold. Historical grades are not loaded.
export function reserveSpellings(previous, snapshots, exclude) {
  const used = new Set([...(previous.development ?? []), ...(previous.excluded ?? []), ...exclude]);
  for (const snapshot of snapshots) {
    for (const { order } of Object.values(snapshot.cases)) for (const name of order) used.add(name);
  }
  return previous.held.filter((name) => !used.has(name));
}

const shuffle = (rows, salt) => rows.sort((a, b) =>
  digest([salt, a]).localeCompare(digest([salt, b]), 'en'));

export function masculineQueue(protocol, split, baseline, frozen) {
  const allowed = new Set(split.held);
  const names = new Set();
  if (split.protocol !== digest(protocol) || baseline.split !== digest(split) || frozen.baseline !== digest(baseline) ||
      allowed.size !== split.held.length || !allowed.size) throw new Error('分区或引擎摘要无效');
  for (const batch of [baseline, frozen.fit, frozen.admission, frozen.orderOnly, frozen.ordering]) {
    if (Object.keys(batch.cases).length !== protocol.lists.length) throw new Error('请求数量不一致');
    for (const { surname } of protocol.lists) {
      const row = batch.cases[surname];
      if (split.surnames.includes(surname) || !row?.input || row.input !== baseline.cases[surname].input ||
          !row.pool || row.order.length !== protocol.count || new Set(row.order).size !== protocol.count ||
          row.order.some((given) => !allowed.has(given) || [...given].length !== 2)) {
        throw new Error('开发姓氏或双字名混入、输入变化或候选不完整');
      }
      for (const given of row.order.slice(0, protocol.top)) names.add(surname + given);
    }
  }
  return shuffle([...names], digest(frozen));
}

function evaluateLists(protocol, split, baseline, frozen, review) {
  const queue = masculineQueue(protocol, split, baseline, frozen);
  const marks = review.grades;
  if (review.frozen !== digest(frozen) || review.queue !== digest(queue) || !Array.isArray(marks) ||
      marks.join('').length !== queue.length || marks.some((line, i) => typeof line !== 'string' ||
        /[^0-3]/u.test(line) || line.length !== Math.min(10, queue.length - i * 10))) throw new Error('漏评或评级与队列不一致');
  const grades = new Map(queue.map((n, i) => [n, Number(marks[Math.floor(i / 10)][i % 10])]));
  const mismatch = new Set(review.mismatch);
  if (!Array.isArray(review.mismatch) || mismatch.size !== review.mismatch.length ||
      [...mismatch].some((n) => !grades.has(n))) throw new Error('性别评阅无效');
  const { lists, top, head, group, pairsPerList } = protocol;
  function summary(batch) {
    const profile = (n) => {
      const names = lists.flatMap(({ surname }) => batch.cases[surname].order.slice(0, n).map((g) => surname + g));
      return { count: names.length, good: names.filter((s) => grades.get(s) >= 2).length,
        excellent: names.filter((s) => grades.get(s) === 3).length, poor: names.filter((s) => !grades.get(s)).length,
        mismatch: names.filter((s) => mismatch.has(s)).length, total: names.reduce((v, s) => v + grades.get(s), 0) };
    };
    return { head: profile(head), top10: profile(group), top20: profile(top),
      safe: lists.every(({ surname }) => batch.cases[surname].violations === 0) };
  }
  const atLeast = (a, b) => b.good >= a.good && b.total >= a.total && b.mismatch <= a.mismatch;
  const improved = (a, b) => b.good > a.good || b.total > a.total || b.poor < a.poor || b.mismatch < a.mismatch;
  const base = summary(baseline), fit = summary(frozen.fit), admission = summary(frozen.admission);
  const fitPassed = base.safe && fit.safe && frozen.regression === true && atLeast(base.top20, fit.top20)
    && fit.head.poor <= base.head.poor && fit.head.mismatch <= base.head.mismatch;
  const changes = lists.reduce((total, { surname }) => total + frozen.admission.cases[surname].order.slice(0, top)
    .filter((given) => !frozen.fit.cases[surname].order.slice(0, top).includes(given)).length, 0);
  const admissionPassed = fitPassed && changes >= 12 && admission.safe && atLeast(fit.top20, admission.top20)
    && admission.top20.poor <= fit.top20.poor && improved(fit.top20, admission.top20);
  const source = admissionPassed ? frozen.admission : frozen.fit;
  const final = admissionPassed ? frozen.ordering : frozen.orderOnly;
  const prior = admissionPassed ? admission : fit;
  const current = summary(final);
  const comparisons = [];
  let sameBands = true;
  for (const { surname } of lists) {
    const a = source.cases[surname], b = final.cases[surname];
    const positions = new Map(b.order.map((name, i) => [name, i]));
    if (a.pool !== b.pool || a.order.some((n, i) => !positions.has(n) || (i >= top ? positions.get(n) !== i
      : Math.floor(i / group) !== Math.floor(positions.get(n) / group)))) sameBands = false;
    const changed = [], stable = [];
    const eligible = (g) => grades.get(surname + g) >= 2 && !mismatch.has(surname + g);
    for (let start = 0; start < top; start += group) {
      const names = a.order.slice(start, start + group).filter(eligible);
      names.forEach((x, i) => {
        for (const y of names.slice(i + 1)) {
          const reverse = positions.get(x) > positions.get(y);
          (reverse ? changed : stable).push({ before: surname + x, after: surname + (reverse ? y : x),
            pair: [surname + x, surname + y].sort() });
        }
      });
    }
    comparisons.push(...[...shuffle(changed, surname), ...shuffle(stable, surname)].slice(0, pairsPerList));
  }
  const seed = digest(review);
  const pairs = shuffle(shuffle(comparisons, seed).map((c, i) => ({
    ...c, pair: (i % 2 === 0) === (c.after === c.pair[0]) ? c.pair : [...c.pair].reverse(),
  })), digest(seed));
  return { pairs, prior, summary: { unique: queue.length, given: new Set(queue.map((n) => n.slice(-2))).size,
    base, fit, admission, changes, fitPassed, admissionPassed, current, sameBands } };
}

export function preferenceQueue(...args) {
  return evaluateLists(...args).pairs.map(({ pair }) => pair);
}

export function masculineReport(protocol, split, baseline, frozen, review, preference) {
  const { pairs, prior, summary } = evaluateLists(protocol, split, baseline, frozen, review);
  if (preference.review !== digest(review) || preference.queue !== digest(pairs.map(({ pair }) => pair)) ||
      !Array.isArray(preference.votes) || preference.votes.length !== pairs.length ||
      preference.votes.some((vote) => !['L', 'R', '='].includes(vote))) throw new Error('偏好票与匿名配对不符');
  const result = { count: pairs.length, changed: 0, ties: 0, beforeWins: 0, afterWins: 0, corrected: 0, reversed: 0 };
  pairs.forEach(({ before, after, pair }, i) => {
    if (before !== after) result.changed++;
    const vote = preference.votes[i];
    if (vote === '=') { result.ties++; return; }
    const winner = pair[vote === 'L' ? 0 : 1];
    if (before === winner) result.beforeWins++;
    if (after === winner) result.afterWins++;
    if (before !== after) result[after === winner ? 'corrected' : 'reversed']++;
  });
  const a = prior.head, b = summary.current.head;
  const orderingPassed = summary.fitPassed && summary.current.safe && summary.sameBands &&
    b.good >= a.good && b.total >= a.total && b.mismatch <= a.mismatch && b.poor <= a.poor &&
    (b.good > a.good || b.total > a.total || b.poor < a.poor || b.mismatch < a.mismatch) &&
    result.count >= 20 && result.changed > 0 && result.afterWins >= result.beforeWins;
  return { protocol, split: digest(split), frozen: digest(frozen), review: digest(review),
    preference: digest(preference), ...summary, pairs: result, orderingPassed };
}

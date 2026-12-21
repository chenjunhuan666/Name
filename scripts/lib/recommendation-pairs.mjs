import { digest } from './recommendation-scenarios.mjs';
import { sumVariety } from './recommendation-variety.mjs';

// Only direct swaps count. A shifted tail or a cycle is not a set of
// independent decisions and must not give the winner extra votes.
function swaps(before, after, protocol) {
  const rows = [];
  for (const { id, surname, gender } of protocol.lists) {
    const old = before.cases[id].order;
    const next = after.cases[id].order;
    for (let i = 0; i < old.length; i++) {
      if (old[i] === next[i]) continue;
      const j = old.indexOf(next[i]);
      if (j < 0 || next[j] !== old[i] || Math.abs(Math.floor(i / 10) - Math.floor(j / 10)) !== 1) {
        throw new Error('只允许相邻两组的直接互换 ' + id);
      }
      if (j < i) continue;
      const key = digest([old[i], next[i]].sort());
      rows.push({ id, surname, gender, band: i < 10 ? 'top10' : 'next10', key, promoted: next[i], previous: old[i] });
    }
  }
  return rows;
}

const shuffle = (rows, seed) => rows.sort((a, b) =>
  digest([seed, a.key]).localeCompare(digest([seed, b.key]), 'en'));

export function pairedQueue(before, after, protocol) {
  const rows = swaps(before, after, protocol);
  const unique = [...new Map(rows.map((row) => [row.key, row])).values()];
  // Counterbalance which side displays the promoted name, then apply an
  // independent permutation. Do not expose any scores, ranks or directions.
  const seed = digest(after);
  const order = shuffle(unique, seed).map(({ key, previous, promoted }, i) => ({
    key, pair: i % 2 ? [previous, promoted] : [promoted, previous],
  }));
  return shuffle(order, digest(seed)).map(({ pair }) => pair);
}

export function pairedReport(before, after, review, development, protocol, queue) {
  const seen = new Set([...development].map((name) => name.slice(0, -2)));
  if (protocol.lists.some(({ surname }) => seen.has(surname))) throw new Error('验收与开发姓氏重叠');
  if (!Array.isArray(review.votes) || review.votes.length !== queue.length) throw new Error('配对评阅数量不一致');
  const votes = new Map();
  for (const [index, pair] of queue.entries()) {
    const value = review.votes[index];
    if (typeof value !== 'string' || value.length !== protocol.dimensions.length || /[^LR=]/u.test(value)) {
      throw new Error('配对评阅无效 ' + (index + 1));
    }
    votes.set(digest([...pair].sort()), [...value].map((side) => side === '=' ? null : pair[side === 'L' ? 0 : 1]));
  }
  const rows = swaps(before, after, protocol);
  // A pair seen in both gender lists gets one primary vote. Reject
  // contradictory swaps rather than silently keeping the last direction.
  const unique = new Map();
  for (const row of rows) {
    const prior = unique.get(row.key);
    if (prior && prior.promoted !== row.promoted) throw new Error('同一对姓名交换方向不一致');
    unique.set(row.key, row);
  }
  const pairs = [...unique.values()];
  const known = new Set([...development].map((name) => name.slice(-2)));
  const surnames = new Set(rows.map(({ surname }) => surname)).size;
  function tally(items, dimension = 0) {
    let wins = 0, losses = 0;
    for (const { promoted, key } of items) {
      const winner = votes.get(key)[dimension];
      if (winner === promoted) wins++;
      else if (winner !== null) losses++;
    }
    return { wins, ties: items.length - wins - losses, losses };
  }
  const overall = tally(pairs);
  const contexts = Object.fromEntries(protocol.dimensions.slice(1).map((d, i) => [d, tally(pairs, i + 1)]));
  const group = (field, keys) => Object.fromEntries(keys.map((key) => [key, tally(rows.filter((r) => r[field] === key))]));
  const byGender = group('gender', ['male', 'female']);
  const byBand = group('band', ['top10', 'next10']);
  const notWorse = (groups) => Object.values(groups).every(({ wins, losses }) => wins >= losses);
  const base = sumVariety(before.cases);
  const current = sumVariety(after.cases);
  const criteria = {
    sameInputs: protocol.lists.every(({ id }) => Boolean(before.cases[id].input) && before.cases[id].input === after.cases[id].input),
    sameCandidates: protocol.lists.every(({ id }) => Boolean(before.cases[id].pool) && before.cases[id].pool === after.cases[id].pool),
    noViolations: [before, after].every(({ cases }) => Object.values(cases).every(({ violations }) => violations === 0)),
    enoughComparisons: pairs.length >= protocol.minimumPairs && surnames >= protocol.minimumSurnames,
    moreWins: overall.wins > overall.losses && overall.wins + overall.losses >= 12,
    noContextLoss: notWorse(contexts), noGenderLoss: notWorse(byGender), noBandLoss: notWorse(byBand),
    noVarietyLoss: Object.keys(base).every((key) => current[key] <= base[key]),
  };
  if (digest(Object.keys(criteria)) !== digest(protocol.criteria)) throw new Error('验收指标已变化');
  return { protocol, unique: queue.length, baseline: digest(before), frozen: digest(after), review: digest(review),
    development: digest([...development].sort()), base, current,
    paired: { swaps: rows.length, surnames, overall, contexts, byGender, byBand,
      bothGivenUnseen: tally(pairs.filter(({ previous, promoted }) =>
        !known.has(previous.slice(-2)) && !known.has(promoted.slice(-2)))) },
    criteria, passed: Object.values(criteria).every(Boolean) };
}

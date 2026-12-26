import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { digest } from './recommendation-scenarios.mjs';

// Recreate the preceding pool in its original order. Its entire output,
// including the unrestricted diagnostic and both arms, is now development.
export async function previousPool(prior, surnames, excluded = []) {
  const v1 = await prior('style-generation-v1/frozen');
  const v2 = await prior('style-generation-v2/frozen');
  const split = await prior('style-generation-v2/split');
  const families = new Set([...split.families, ...split.protocol.surnames]);
  for (const s of excluded) families.add(s);
  if (surnames.some((s) => families.has(s)) || new Set(surnames).size !== surnames.length) {
    throw new Error('姓氏已使用');
  }
  const used = new Set([...split.removed, ...(await prior('style-generation-v1/split')).removed,
    ...(await prior('daily-order-v2/split')).removed, ...(await prior('unseen-v1/split')).development,
    ...(await prior('style-balance-v2/split')).supplement.development, ...v1.exposed, ...v2.exposed]);
  function discard(snapshot) {
    for (const { prior, next } of snapshot.rows) {
      for (const g of [...(prior.order ?? prior), ...(next.order ?? next)]) used.add(g);
    }
  }
  discard(v1);
  discard(await prior('daily-order-v2/frozen'));
  const { pairs } = JSON.parse(await readFile(new URL('../../src/core/recommendation/style-sparse.json', import.meta.url), 'utf8'));
  const sparse = Object.values(pairs).flatMap((table) => Object.entries(table)
    .flatMap(([a, endings]) => [...endings].map((b) => a + b))).sort().filter((g) => digest(['sparse', g])[0] >= '4');
  const previous = [...(await prior('style-balance-v4/split')).held, ...sparse].filter((g) => !used.has(g));
  if (digest(previous) !== v2.hash) throw new Error('前序样本来源漂移');
  discard(v2);
  for (const g of (await prior('style-generation-v2/full')).exposed) used.add(g);
  return { catalog: new Set(previous.filter((g) => !used.has(g))), families: [...families].sort() };
}

export async function warmPool(prior, surnames) {
  const first = await prior('fine-order-v1/split');
  const second = await prior('fine-order-v1/transfer/split');
  const { catalog, families } = await previousPool(prior, surnames,
    [...first.protocol.surnames, ...second.protocol.surnames]);
  for (const g of first.removed) catalog.delete(g);
  if (catalog.size !== first.catalog || second.parent !== digest(first) ||
      second.hash !== digest([[...catalog], []])) throw new Error('前序保留池漂移');
  // Exclude every return, including off-screen names and the later
  // unrestricted diagnostics. Never reclaim a previous development name.
  for (const file of ['baseline', 'frozen', 'transfer/baseline', 'transfer/frozen']) {
    for (const row of (await prior('fine-order-v1/' + file)).rows) for (const g of row.order) catalog.delete(g);
  }
  for (const g of (await prior('fine-order-v1/full')).exposed) catalog.delete(g);
  return { catalog, families };
}

export async function previousSpellings(root, archive, matches, include) {
  const files = (await readdir(archive, { recursive: true })).filter((f) => f.endsWith('.json') &&
    include(f));
  const tests = (await readdir(root + 'src/core/recommendation/')).filter((f) => f.endsWith('.test.ts'));
  const seen = new Set();
  for (const file of [root + 'README.md', root + 'scripts/lib/recommendation-scenarios.mjs',
    ...tests.map((f) => root + 'src/core/recommendation/' + f), ...files.map((f) => fileURLToPath(archive) + f)]) {
    const content = await readFile(file, 'utf8');
    for (const [, g] of content.matchAll(/(?=(\p{Script=Han}{2}))/gu)) if (matches(g, file)) seen.add(g);
  }
  return [...seen].sort();
}


export async function familyPool(prior, load) {
  const previous = await prior('warm-peers-v1/split');
  const { catalog, families } = await warmPool(prior, previous.protocol.surnames);
  if (digest([...catalog]) !== previous.hash) throw new Error('前序样本漂移');
  const used = new Set([...families, ...previous.protocol.surnames]);
  for (const n of ['baseline', 'frozen']) {
    for (const row of (await prior('warm-peers-v1/' + n)).rows) for (const g of row.order) catalog.delete(g);
  }
  for (const g of (await prior('warm-peers-v1/full')).exposed) catalog.delete(g);
  const { pairContext } = await load('pairCatalog');
  const { supportedPairs } = await load('stylePairs');
  const source = JSON.parse(await readFile(new URL('../../src/core/recommendation/recent-names.json', import.meta.url), 'utf8'));
  const extra = new Set();
  for (const table of Object.values(source.pairs)) for (const [a, endings] of Object.entries(table)) for (const b of endings) {
    if (!pairContext.expression(a, b) && !Object.values(supportedPairs).some((m) => m.get(a)?.includes(b)) &&
        digest(['family-fit', a + b])[0] >= '4') extra.add(a + b);
  }
  return { catalog, extra, used, source };
}

export function styleReview(protocol) {
  const byHash = (a, b) => digest(a).localeCompare(digest(b), 'en');
  function key(row, given) {
    return (row.gender === 'male' ? '男' : '女') + row.style + row.surname + given;
  }

  function blind(data) {
    const names = new Set();
    for (const block of Object.values(data)) for (const { rows } of Object.values(block)) {
      for (const row of rows) for (const given of row.order.slice(0, protocol.depth)) names.add(key(row, given));
    }
    return [...names].sort((a, b) => a.slice(0, 3).localeCompare(b.slice(0, 3), 'en') || byHash(a, b));
  }

  function metrics(rows, labels) {
    const counts = new Map();
    const grades = [0, 0, 0];
    let candidates = 0, returned = 0, head = 0, modern = 0, possible = 0;
    for (const [i, row] of rows.entries()) {
      candidates += row.candidates;
      returned += row.order.length;
      for (const given of row.order.slice(0, protocol.depth)) {
        counts.set(given, (counts.get(given) ?? 0) + 1);
        grades[Number(labels.get(key(row, given)))]++;
        head++;
      }
      modern += row.modern.reduce((a, b) => a + b, 0);
      for (const other of rows.slice(0, i)) possible += Math.min(row.order.length, other.order.length, protocol.depth);
    }
    const repeats = [...counts.values()].reduce((sum, n) => sum + n * (n - 1) / 2, 0);
    return { candidates, returned, head, unique: counts.size, repeats, possible, modern, grades };
  }

  function summary(rows, labels) {
    const groups = {};
    for (const gender of protocol.genders ?? ['male']) for (const style of protocol.styles) {
      groups[gender + style] = metrics(rows.filter((r) => r.style === style && r.gender === gender), labels);
    }
    const totals = {};
    for (const field of ['candidates', 'returned', 'head', 'unique', 'repeats', 'possible', 'modern']) {
      totals[field] = Object.values(groups).reduce((n, g) => n + g[field], 0);
    }
    totals.grades = protocol.grades.map((_, i) => Object.values(groups).reduce((n, g) => n + g.grades[i], 0));
    totals.meanModern = Number((totals.modern / totals.head).toFixed(2));
    return { groups, totals };
  }
  return { blind, summary, key };
}

export function show(queue, data) {
  console.log(digest(data), digest(queue), queue.length);
  for (let i = 0; i < queue.length; i += 10) console.log(i / 10 + 1, queue.slice(i, i + 10).join(' '));
}

export function labelsFor(queue, review, data, alphabet) {
  const labels = [...review.labels.join('')];
  if (review.snapshot !== digest(data) || review.queue !== digest(queue) || labels.length !== queue.length ||
      labels.some((label) => !alphabet.includes(label))) throw new Error('冻结名单或评阅标签错误');
  return new Map(queue.map((item, i) => [item, labels[i]]));
}

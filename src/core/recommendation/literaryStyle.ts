import cohort from './male-cohort.json';
import recent from './recent-names.json';
import { eraPenalty } from './eraContext';
import { pairContext } from './pairCatalog';
import { partnerLift, type styleProfile } from './styleEvidence';

type Neighbors = Map<string, Set<string>>;

// Each edge is a distinct male spelling. Sources can overlap, so neither
// repeated observations nor an appearance in both sources adds a vote.
export function contemporaryNetwork(sources: readonly Readonly<Record<string, string>>[]) {
  const starts: Neighbors = new Map(), ends: Neighbors = new Map();
  function add(rows: Neighbors, a: string, b: string) {
    const row = rows.get(a) ?? new Set<string>();
    row.add(b);
    rows.set(a, row);
  }
  for (const source of sources) for (const [a, endings] of Object.entries(source)) for (const b of endings) {
    add(starts, a, b);
    add(ends, b, a);
  }
  const size = [...starts.values()].reduce((sum, row) => sum + row.size, 0);

  // Pre-flatten start adjacency lists alongside each neighbor's end-degree
  // so coherence avoids Map lookups and Set iterators while keeping identical
  // summation order.
  interface FlatStart {
    list: string[];
    endSizes: Int32Array;
  }
  const flatStarts = new Map<string, FlatStart>();
  for (const [k, row] of starts) {
    const list = Array.from(row);
    const endSizes = new Int32Array(list.length);
    for (let i = 0; i < list.length; i += 1) {
      endSizes[i] = ends.get(list[i])!.size;
    }
    flatStarts.set(k, { list, endSizes });
  }
  const flatEnds = new Map<string, { list: string[]; startNodes: FlatStart[] }>();
  for (const [k, row] of ends) {
    const list = Array.from(row);
    const startNodes = new Array<FlatStart>(list.length);
    for (let i = 0; i < list.length; i += 1) {
      startNodes[i] = flatStarts.get(list[i])!;
    }
    flatEnds.set(k, { list, startNodes });
  }

  // For AB, look for AX, YX and YB. A and B cannot be intermediates.
  // Normalize by the degrees of X and Y so a popular ending does not
  // connect every two names equally. Compare with independent slots.
  const coherenceCache = new Map<string, { breadth: number; lift: number } | undefined>();
  function coherence(a: string, b: string) {
    const key = a + b;
    if (coherenceCache.has(key)) return coherenceCache.get(key);
    const left = starts.get(a), rightFlat = flatEnds.get(b);
    if (!left || !rightFlat) {
      coherenceCache.set(key, undefined);
      return undefined;
    }
    const rightList = rightFlat.list;
    const rightNodes = rightFlat.startNodes;
    const self = Number(left.has(b));
    if (Math.min(left.size, rightList.length) - self < 4) {
      coherenceCache.set(key, undefined);
      return undefined;
    }
    const distinct = new Set<string>();
    let otherStarts = 0, weight = 0;
    for (let i = 0; i < rightList.length; i += 1) {
      if (rightList[i] === a) continue;
      const node = rightNodes[i];
      const partners = node.list;
      const endSizes = node.endSizes;
      const pLen = partners.length;
      let linked = false;
      for (let j = 0; j < pLen; j += 1) {
        const x = partners[j];
        if (x === b || !left.has(x)) continue;
        weight += 1 / (pLen * endSizes[j]);
        distinct.add(x);
        linked = true;
      }
      if (linked) otherStarts++;
    }
    const breadth = Math.min(otherStarts, distinct.size);
    if (breadth < 4) {
      coherenceCache.set(key, undefined);
      return undefined;
    }
    const expected = (left.size - self) * (rightList.length - self) / (size - self);
    const res = { breadth, lift: Math.log2((weight + 0.02) / (expected + 0.02)) };
    coherenceCache.set(key, res);
    return res;
  }

  function preference(anchors: Set<string>) {
    function position(rows: Neighbors) {
      const population = { total: size, matches: 0 };
      const counts = new Map([...rows].map(([c, row]) => {
        const matches = [...row].filter((other) => anchors.has(other)).length;
        population.matches += matches;
        return [c, { matches, total: row.size }];
      }));
      return (c: string, other: string) => {
        const row = counts.get(c);
        return row ? partnerLift(row, population, Number(rows.get(c)!.has(other)), anchors.has(other)) : 0;
      };
    }
    const opening = position(starts), closing = position(ends);
    return (a: string, b: string) => ({ opening: opening(a, b), closing: closing(b, a) });
  }
  return { coherence, preference };
}

let contemporary: ReturnType<typeof contemporaryNetwork> | undefined;

// A real male spelling is still required. The graph tests the order, not
// the meaning of a name. Estimate register separately from other names
// in both periods and the two glosses, without requiring a tag on A or B.
export function literaryStyle(profile: ReturnType<typeof styleProfile>, strong: Set<string>) {
  const graph = contemporary ??= contemporaryNetwork([recent.pairs.masculine, cohort.pairs]);
  const preference = graph.preference(profile.anchors);
  return (a: string, b: string, extra: boolean) => {
    const { direct, start, end } = pairContext.genderHistory(a, b);
    if (direct ? direct !== 'masculine' : !extra) return;
    if (Math.min(start.male, end.male) < (extra ? 8 : 6) || (strong.has(a) && strong.has(b))) return;
    const first = pairContext.tendency(a, 'first', 'masculine', b);
    const last = pairContext.tendency(b, 'last', 'masculine', a);
    if (first < -0.1 || last < 0.1 || Math.max(first, last) < 0.3 || eraPenalty(a, b, []) > 2) return;
    const { opening, closing } = preference(a, b);
    if (Math.min(opening, closing) < -0.4) return;
    const signal = profile.signal(a, b, !!direct);
    const historical = signal.start + signal.end;
    const register = opening + closing + 0.5 * historical + 0.3 * signal.meaning;
    if (register < 0.1 || Math.max(opening, closing) <= 0 || historical < -0.6) return;
    const links = graph.coherence(a, b);
    if (!links || links.lift < -0.5) return;
    const support = Math.min(1, 0.6 + register / 2 + Math.min(0.2, links.lift / 4));
    return { basis: 'network' as const, support, breadth: links.breadth };
  };
}

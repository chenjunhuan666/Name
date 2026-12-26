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

  // For AB, look for AX, YX and YB. A and B cannot be intermediates.
  // Normalize by the degrees of X and Y so a popular ending does not
  // connect every two names equally. Compare with independent slots.
  function coherence(a: string, b: string) {
    const left = starts.get(a), right = ends.get(b);
    if (!left || !right) return;
    const self = Number(left.has(b));
    if (Math.min(left.size, right.size) - self < 4) return;
    const distinct = new Set<string>();
    let otherStarts = 0, weight = 0;
    for (const y of right) {
      if (y === a) continue;
      const partners = starts.get(y)!;
      let linked = false;
      for (const x of partners) {
        if (x === b || !left.has(x)) continue;
        weight += 1 / (partners.size * ends.get(x)!.size);
        distinct.add(x);
        linked = true;
      }
      if (linked) otherStarts++;
    }
    const breadth = Math.min(otherStarts, distinct.size);
    if (breadth < 4) return;
    const expected = (left.size - self) * (right.size - self) / (size - self);
    return { breadth, lift: Math.log2((weight + 0.02) / (expected + 0.02)) };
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

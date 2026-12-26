import { contemporaryRole, contemporarySupport, eraPenalty } from './eraContext';
import { pairContext } from './pairCatalog';
import { partnerLift } from './styleEvidence';
import { supportedPairs } from './stylePairs';

// Count each distinct male spelling once. A common name should not make
// all names with the same first character look contemporary.
function slotProfile(anchors: Set<string>, partner: 'first' | 'last') {
  const empty = () => ({ total: 0, warm: 0, recent: 0 });
  const population = empty();
  const rows = new Map<string, ReturnType<typeof empty>>();
  const recent = (c: string) => contemporaryRole(c, partner);
  function add(char: string, other: string) {
    const row = rows.get(char) ?? empty();
    row.total++;
    population.total++;
    if (anchors.has(other)) { row.warm++; population.warm++; }
    if (recent(other)) { row.recent++; population.recent++; }
    rows.set(char, row);
  }
  // Only called for a male pair included above. Remove it from both
  // the local count and the background before estimating either lift.
  function estimate(char: string, other: string) {
    const row = rows.get(char);
    if (!row) return;
    const lift = (key: 'warm' | 'recent', match: boolean) => partnerLift(
      { total: row.total, matches: row[key] }, { total: population.total, matches: population[key] }, 1, match);
    return { warm: lift('warm', anchors.has(other)), recent: lift('recent', recent(other)),
      count: row.recent - Number(recent(other)) };
  }
  return { add, estimate };
}

export function warmPeers(anchors: Set<string>, strong: Set<string>) {
  const starts = slotProfile(anchors, 'last');
  const ends = slotProfile(anchors, 'first');
  function add(a: string, b: string) {
    starts.add(a, b);
    ends.add(b, a);
  }
  for (const [g] of pairContext.entries()) if (pairContext.expression(g[0], g[1]) === 'masculine') add(g[0], g[1]);
  for (const [a, endings] of supportedPairs.masculine) for (const b of endings) add(a, b);

  return (a: string, b: string, additional: boolean, small: boolean) => {
    const first = anchors.has(a), last = anchors.has(b);
    if ((!first && !last) || (strong.has(a) && strong.has(b))) return;
    const { direct, start, end } = pairContext.genderHistory(a, b);
    if (direct !== 'masculine' && (direct || !additional || !supportedPairs.masculine.get(a)?.includes(b))) return;
    if (Math.min(start.male, end.male) < (small ? 8 : 6)) return;
    const left = pairContext.tendency(a, 'first', 'masculine', b);
    const right = pairContext.tendency(b, 'last', 'masculine', a);
    if (left < -0.15 || right <= 0.1 || Math.max(left, right) < 0.35) return;
    const x = starts.estimate(a, b), y = ends.estimate(b, a);
    if (!x || !y || Math.min(x.count, y.count) < 2) return;
    const typical = first && last ? Math.max(x.warm, y.warm) : first ? y.warm : x.warm;
    const recent = Math.min(x.recent, y.recent);
    // An indirect signal can fill a gap in period coverage, but cannot
    // cancel a clearly older pattern or a strongly conflicting style.
    if (eraPenalty(a, b, []) > 2.25 || typical < -0.5 || recent < -0.5) return;
    const current = contemporarySupport(a, b).either;
    if (current < 0.5 && (recent < -0.25 || x.recent + y.recent < 0)) return;
    if (typical < 0 && x.warm + y.warm < 0 && pairContext.affinity(a, b) <= 0) return;
    return Math.min(1, Math.max(0, (x.recent + y.recent) / 2 + 0.5));
  };
}

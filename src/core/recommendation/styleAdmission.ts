import { contemporarySupport } from './eraContext';
import { pairContext } from './pairCatalog';
import type { StyleGender, styleProfile } from './styleEvidence';

// Direct evidence is about this spelling. Support at each position must
// come from other partners, with the current spelling removed.
export function styleAdmission(
  gender: StyleGender, profile: ReturnType<typeof styleProfile>, related: Set<string>, strong: Set<string>,
) {
  const slot = gender === 'masculine' ? 'male' : 'female';
  const { anchors } = profile;

  function accepts(a: string, b: string, additional: boolean, small: boolean) {
    const first = anchors.has(a), last = anchors.has(b);
    if (!first && !last) return false;
    const { direct, start, end } = pairContext.genderHistory(a, b);
    if (direct && direct !== 'neutral' && direct !== gender) return false;
    if (!direct && !additional) return false;
    // A two-family observation is retrieval evidence only. Check both
    // positions in the disjoint main catalogue, independent of that pair.
    if (small) {
      if (direct || Math.min(start[slot], end[slot]) < 8 || contemporarySupport(a, b).either < 0.5) return false;
      const left = pairContext.tendency(a, 'first', gender, b);
      const right = pairContext.tendency(b, 'last', gender, a);
      if (Math.min(left, right) < -0.15 || right < 0.1 || Math.max(left, right) < 0.35) return false;
    }
    if (direct === 'neutral') {
      const left = pairContext.tendency(a, 'first', gender, b);
      const right = pairContext.tendency(b, 'last', gender, a);
      if (Math.min(start[slot], end[slot]) < 3 || Math.max(left, right) < 0.25 || Math.min(left, right) < 0) return false;
    }
    if (first && last) return true;
    // One tagged letter suffices only when there is corroboration in the
    // partner's actual position. Do not treat a rare spelling as support.
    const support = first ? end[slot] : start[slot];
    if (support < 3 || contemporarySupport(a, b).either === 0) return false;
    return related.has(first ? b : a) || profile.lift(a, b, first ? 1 : 0, direct === gender) > 0;
  }

  function assess(a: string, b: string, gap: number, phrase: number) {
    const { direct, start, end } = pairContext.genderHistory(a, b);
    const first = pairContext.tendency(a, 'first', gender, b);
    const last = pairContext.tendency(b, 'last', gender, a);
    const recent = contemporarySupport(a, b);
    const breadth = Math.min(1, Math.log2(1 + Math.min(start[slot], end[slot])) / 5);
    const uncertain = Math.max(5 * (1 - breadth), 9 * Math.max(0, -first, -last));
    const dated = 4 * (1 - recent.either) + 4 * (1 - recent.ending);
    const { start: left, end: right, meaning } = profile.signal(a, b, direct === gender);
    const lift = anchors.has(a) ? right : left;
    const separationCost = gap * 0.7;
    const offStyle = separationCost + (anchors.has(a) && anchors.has(b) ? 0 :
      Math.max(0, 1 - lift - 0.5 * meaning) + Number(!related.has(anchors.has(a) ? b : a)));
    // A conspicuously emphatic pair needs stronger collocation evidence
    // for a restrained style than a marked letter beside a softer one.
    const force = Number(strong.has(a)) + Number(strong.has(b));
    const affinity = pairContext.affinity(a, b);
    const pairing = (force ** 2 + Math.max(0, Math.min(first, last) - 0.5) * force * 4) *
      (1 - Math.min(1, Math.max(0, affinity)));
    const cost = offStyle + Math.max(phrase, uncertain, dated, pairing);
    return { offStyle, uncertain, phrase, dated, pairing, cost, separationCost };
  }
  return { accepts, assess };
}

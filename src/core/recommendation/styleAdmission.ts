import { contemporarySupport } from './eraContext';
import { pairContext } from './pairCatalog';
import type { StyleGender, styleProfile } from './styleEvidence';
import type { wholeMaleStyle } from './maleCohort';
import type { literaryStyle } from './literaryStyle';
import type { warmPeers } from './warmPeers';
import { recentSupport } from './familyFit';
import { hasSparsePair } from './stylePairs';

interface StyleMatch {
  basis: 'tag' | 'peers' | 'recent' | 'cohort' | 'shared' | 'joint' | 'network';
  support?: number;
  breadth?: number;
}

// A match describes evidence for this ordered spelling. It deliberately
// excludes surname, ranking costs and user state. The first successful
// route owns both the explanation and the naturalness floor.
export function matchStyle(direct: (a: string, b: string) => boolean, extra: (a: string, b: string) => boolean,
  anchors: Set<string>, gender?: StyleGender, peers?: ReturnType<typeof warmPeers>, whole?: ReturnType<typeof wholeMaleStyle>,
  literary?: ReturnType<typeof literaryStyle>) {
  const accepted = new Map<string, StyleMatch>();
  function resolve(a: string, b: string): StyleMatch | undefined {
    if (direct(a, b)) return { basis: 'tag' };
    const connected = literary?.(a, b, extra(a, b));
    if (connected) return connected;
    const peer = peers?.(a, b, extra(a, b), hasSparsePair(a, b));
    if (peer !== undefined) return { basis: 'peers', support: peer };
    const recent = gender && recentSupport(a, b, gender, anchors);
    if (recent !== undefined) return { basis: 'recent', support: recent };
    return whole?.(a, b, extra(a, b));
  }
  function match(a: string, b: string) {
    const key = a + b;
    const known = accepted.get(key);
    if (known) return known;
    const answer = resolve(a, b);
    if (answer) accepted.set(key, answer);
    return answer;
  }
  return { match, minimum: (a: string, b: string) => match(a, b)?.support !== undefined ? 84 : 80 };
}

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

  function assess(a: string, b: string, gap: number, phrase: number, indirect = 0, inferred = false) {
    const { direct, start, end } = pairContext.genderHistory(a, b);
    const first = pairContext.tendency(a, 'first', gender, b);
    const last = pairContext.tendency(b, 'last', gender, a);
    const recent = contemporarySupport(a, b);
    const breadth = Math.min(1, Math.log2(1 + Math.min(start[slot], end[slot])) / 5);
    const uncertain = Math.max(5 * (1 - breadth), 9 * Math.max(0, -first, -last));
    // A contemporary partner distribution is weaker than direct evidence.
    // Retain a residual period cost even when both other-partner rates are high.
    const dated = 4 * (1 - Math.max(recent.either, 0.75 * indirect)) + 4 * (1 - Math.max(recent.ending, indirect / 2));
    const { start: left, end: right, meaning } = profile.signal(a, b, direct === gender);
    const lift = anchors.has(a) ? right : left;
    const separationCost = gap * 0.7;
    const offStyle = separationCost + (inferred ? Math.max(0.5, 1.5 - indirect) : anchors.has(a) && anchors.has(b) ? 0 :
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

import type { NamingStyle } from '../../types';
import { contemporarySupport, eraPenalty } from './eraContext';
import { recentPairs } from './familyFit';
import { pairContext } from './pairCatalog';
import { partnerLift, type styleProfile } from './styleEvidence';
import data from './male-cohort.json';
import recent from './recent-names.json';

const observed = new Map(Object.entries(data.pairs));
const positions: readonly Readonly<Record<string, number | undefined>>[] = data.slots;
const trends: readonly Readonly<Record<string, number | undefined>>[] = recent.slots;
let extended: ReadonlyMap<string, string> | undefined;

export function cohortPair(a: string, b: string) {
  return !!observed.get(a)?.includes(b);
}

export function malePairs() {
  if (extended) return extended;
  const pairs = new Map(recentPairs('masculine'));
  const female = recentPairs('feminine');
  for (const [a, endings] of observed) for (const b of endings) {
    if (pairContext.evidence(a, b) || pairs.get(a)?.includes(b) || female.get(a)?.includes(b)) continue;
    pairs.set(a, (pairs.get(a) ?? '') + b);
  }
  extended = pairs;
  return extended;
}

// Each cohort spelling contributes once. Subtract one even if the
// spelling is absent: a similarly written pair may have been excluded
// by conflicting labels. Neither slot can validate itself.
export function cohortSupport(a: string, b: string) {
  const x = Math.max(0, (positions[0][a] ?? 0) - 1);
  const y = Math.max(0, (positions[1][b] ?? 0) - 1);
  return Math.min(1, Math.log2(1 + Math.min(x, y)) / 4);
}

interface MasculinePeerTable {
  peers: Map<string, Set<string>>;
  rows: { partner: string; list: string[] }[];
  total: number;
}

let masculinePeersCache: readonly [MasculinePeerTable, MasculinePeerTable] | undefined;

function getMasculinePeerTable(slot: 0 | 1): MasculinePeerTable {
  if (!masculinePeersCache) {
    const peers0 = new Map<string, Set<string>>();
    const peers1 = new Map<string, Set<string>>();
    let total = 0;
    pairContext.forEachGenderPair('masculine', (a, b) => {
      let row0 = peers0.get(b);
      if (!row0) { row0 = new Set<string>(); peers0.set(b, row0); }
      row0.add(a);
      let row1 = peers1.get(a);
      if (!row1) { row1 = new Set<string>(); peers1.set(a, row1); }
      row1.add(b);
      total++;
    });
    const toRows = (peers: Map<string, Set<string>>) => {
      const rows: { partner: string; list: string[] }[] = [];
      for (const [partner, row] of peers) {
        if (row.size >= 3) rows.push({ partner, list: Array.from(row) });
      }
      return rows;
    };
    masculinePeersCache = [
      { peers: peers0, rows: toRows(peers0), total },
      { peers: peers1, rows: toRows(peers1), total },
    ];
  }
  return masculinePeersCache[slot];
}

// An opening can behave like other openings of a style even when its
// endings are not tagged. For each shared ending, measure how much the
// other openings favour that style. Do the reverse for closing letters.
// Neither the current spelling nor the letter being estimated votes.
function sharedPartners(anchors: Set<string>, slot: 0 | 1) {
  const { peers, rows, total } = getMasculinePeerTable(slot);
  let totalMatches = 0;
  for (const row of peers.values()) {
    for (const c of row) {
      if (anchors.has(c)) totalMatches++;
    }
  }
  const population = { matches: totalMatches, total };
  const sums = new Map<string, { total: number; count: number }>();
  const weights = new Map<string, number>();
  for (let i = 0; i < rows.length; i += 1) {
    const { partner, list } = rows[i];
    let matches = 0;
    for (let j = 0; j < list.length; j += 1) {
      if (anchors.has(list[j])) matches++;
    }
    const weight = partnerLift({ matches, total: list.length }, population, 1, false);
    weights.set(partner, weight);
    for (let j = 0; j < list.length; j += 1) {
      const c = list[j];
      if (anchors.has(c)) continue;
      let sum = sums.get(c);
      if (!sum) {
        sum = { total: 0, count: 0 };
        sums.set(c, sum);
      }
      sum.total += weight;
      sum.count++;
    }
  }
  return (c: string, other: string) => {
    const sum = sums.get(c);
    if (!sum) return 0;
    const self = weights.has(other) && peers.get(other)?.has(c);
    return (sum.total - (self ? weights.get(other)! : 0)) / (sum.count + 4 - Number(!!self));
  };
}

export function wholeMaleStyle(style: NamingStyle, profile: ReturnType<typeof styleProfile>, strong: Set<string>,
  comparePartners = false) {
  const { anchors } = profile;
  const opening = comparePartners && sharedPartners(anchors, 0);
  const closing = comparePartners && sharedPartners(anchors, 1);
  return (a: string, b: string, extra: boolean) => {
    const tagged = anchors.has(a) || anchors.has(b);
    if (tagged && !cohortPair(a, b)) return;
    const { direct, start, end } = pairContext.genderHistory(a, b);
    if (direct !== 'masculine' && (direct || !extra)) return;
    if (Math.min(start.male, end.male) < (extra ? 8 : 6) || (strong.has(a) && strong.has(b))) return;
    const first = pairContext.tendency(a, 'first', 'masculine', b);
    const last = pairContext.tendency(b, 'last', 'masculine', a);
    if (first < -0.1 || last < 0.1 || Math.max(first, last) < 0.3) return;
    const age = contemporarySupport(a, b);
    const cohort = cohortSupport(a, b);
    if (age.either < 0.5 || (age.ending < 0.25 && cohort < 0.5) || eraPenalty(a, b, []) > 2) return;
    if (tagged) return { basis: 'cohort' as const, support: 0.75 };
    if (!cohort && ((!positions[0][a] && (trends[0][a] ?? 0) <= 0) ||
        (!positions[1][b] && (trends[1][b] ?? 0) <= 0))) return;
    // The two words need not have the chosen tag. Their other partners
    // must show a shared preference for it after removing this pairing.
    const { start: left, end: right, meaning } = profile.signal(a, b, direct === 'masculine');
    const joint = left + right;
    if (opening && closing && meaning > -0.65 && Math.min(left, right) >= -0.5) {
      const x = opening(a, b), y = closing(b, a);
      const affinity = x + y;
      const support = affinity + 0.35 * joint + 0.3 * meaning + 0.15 * cohort;
      if (Math.min(x, y) >= -0.18 && affinity > -0.08 && support >= 0.12 &&
          (affinity > 0 || meaning > 0 || joint > 0.2)) {
        return { basis: 'shared' as const, support: Math.min(1, 0.6 + support) };
      }
    }
    if (Math.min(left, right) < -0.3 || joint < 0.2 || meaning < -0.5) return;
    const evidence = joint + 0.5 * meaning + 0.25 * cohort;
    if (evidence < (style === '温润' ? 0.35 : 0.25)) return;
    return { basis: 'joint' as const, support: Math.min(1, 0.5 + evidence / 2) };
  };
}

import type { NamingPreference } from '../../types';

// Count different partners for position and style. When predicting a new
// pairing, also consider how broadly each of those partners is attested.
interface PairEvidence {
  gender: string;
  strength?: number;
}

interface Edge extends PairEvidence {
  surnames: number;
  weight: number;
}

interface Slot {
  char: string;
  id: number;
  neighbors: Map<Slot, Edge>;
  weight: number;
  balance: number;
  labelled: number;
  overlap?: Float64Array;
  peerSlots?: Slot[];
  peerWeights?: Float64Array;
}

type Rows = Iterable<readonly [string, string]>;

type Position = 'first' | 'last';
interface SlotUsage {
  more: string;
  less: string;
  slightMore?: string;
  slightLess?: string;
  hintMore?: string;
  hintLess?: string;
  levels?: Record<string, string>;
}
type Family = Record<Position, SlotUsage>;
const weights = { first: 1.25, last: 0.75 };

function genderDirection(gender?: string) {
  return gender === 'masculine' ? 1 : gender === 'feminine' ? -1 : 0;
}

export function createPairContext(groups: Iterable<PairEvidence & { rows: Rows; coverage?: string }>, minSamples = 1) {
  const starts = new Map<string, Slot>();
  const ends = new Map<string, Slot>();
  let totalWeight = 0;

  function get(table: Map<string, Slot>, char: string): Slot {
    const known = table.get(char);
    if (known) return known;
    const slot: Slot = { char, id: table.size, neighbors: new Map(), balance: 0, labelled: 0, weight: 0 };
    table.set(char, slot);
    return slot;
  }

  for (const { rows, gender, strength, coverage } of groups) {
    let covPos = 0;
    const covLen = coverage ? coverage.length : 0;
    const direction = genderDirection(gender);
    for (const [first, endings] of rows) {
      const a = get(starts, first);
      for (const last of endings) {
        let surnames: number;
        if (coverage) {
          if (covPos >= covLen) throw new Error('搭配索引缺少有效的姓氏数量');
          let value = 0;
          let digits = 0;
          while (covPos < covLen) {
            const code = coverage.charCodeAt(covPos);
            if (code === 44) {
              covPos += 1;
              break;
            }
            if (code < 48 || code > 57) {
              digits = 0;
              break;
            }
            value = value * 10 + (code - 48);
            digits += 1;
            covPos += 1;
          }
          if (!digits) throw new Error('搭配索引缺少有效的姓氏数量');
          surnames = value;
        } else {
          surnames = minSamples;
        }
        if (!Number.isInteger(surnames) || surnames < minSamples) throw new Error('搭配索引缺少有效的姓氏数量');
        const b = get(ends, last);
        if (a.neighbors.has(b)) continue;
        // The least supported edge retains unit weight, preserving the
        // smoothing scale. Four times the coverage gives twice the weight.
        const weight = Math.sqrt(surnames / minSamples);
        const edge = { gender, strength, surnames, weight };
        a.neighbors.set(b, edge);
        b.neighbors.set(a, edge);
        a.weight += weight;
        b.weight += weight;
        a.balance += direction;
        b.balance += direction;
        a.labelled += Math.abs(direction);
        b.labelled += Math.abs(direction);
        totalWeight += weight;
      }
    }
    if (coverage && covPos !== covLen) throw new Error('搭配与姓氏数量未对齐');
  }

  function* entries(): Generator<[string, number]> {
    for (const a of starts.values()) {
      for (const [b, edge] of a.neighbors) yield [a.char + b.char, edge.surnames];
    }
  }

  function forEachGenderPair(gender: string, visit: (first: string, last: string) => void) {
    for (const a of starts.values()) {
      for (const [b, edge] of a.neighbors) {
        if (edge.gender === gender) visit(a.char, b.char);
      }
    }
  }

  function evidence(first: string, last: string) {
    const a = starts.get(first);
    const b = ends.get(last);
    return b && a?.neighbors.get(b);
  }

  function expression(first: string, last: string) {
    return evidence(first, last)?.gender;
  }

  // One vote per distinct, labelled partner. Neither unknown records
  // nor the proposed pair itself count as votes for either expression.
  function genderHistory(first: string, last: string) {
    const direct = expression(first, last);
    const self = genderDirection(direct);
    function others(slot?: Slot) {
      const count = (slot?.labelled ?? 0) - Math.abs(self);
      const balance = (slot?.balance ?? 0) - self;
      return { male: (count + balance) / 2, female: (count - balance) / 2 };
    }
    return { direct, start: others(starts.get(first)), end: others(ends.get(last)) };
  }

  // Estimate how often each letter takes its proposed role elsewhere.
  // Remove the target before smoothing both directions towards 50:50.
  function slotHistory(first: string, last: string) {
    const self = Number(Boolean(evidence(first, last)));
    const left = (starts.get(first)?.neighbors.size ?? 0) - self;
    const right = (ends.get(last)?.neighbors.size ?? 0) - self;
    if (!left || !right) return;
    return {
      left, right,
      start: (left + 3) / (left + (ends.get(first)?.neighbors.size ?? 0) + 6),
      end: (right + 3) / (right + (starts.get(last)?.neighbors.size ?? 0) + 6),
    };
  }

  function tendency(
    char: string, slot: 'first' | 'last', preference: NamingPreference['genderExpression'], exclude?: string,
  ) {
    const entry = (slot === 'first' ? starts : ends).get(char);
    if (!entry || preference === 'neutral') return 0;
    const partner = exclude && (slot === 'first' ? ends : starts).get(exclude);
    const edge = partner ? entry.neighbors.get(partner) : undefined;
    const contribution = genderDirection(edge?.gender);
    const count = entry.neighbors.size - Number(Boolean(edge));
    // Mixed and small samples contribute little, never disqualify a name.
    return (preference === 'masculine' ? 1 : -1) * (entry.balance - contribution) / (count + 6);
  }

  // A and D are similar starts if they occur with the same endings C.
  // Common partners carry less weight. Cache only rows used in this session.
  function overlap(a: Slot) {
    if (a.overlap) return a.overlap;
    const row = new Float64Array(starts.size);
    ensureFlatPeers(a);
    const aPeers = a.peerSlots!;
    const aWeights = a.peerWeights!;
    for (let i = 0; i < aPeers.length; i += 1) {
      const c = aPeers[i];
      const acWeight = aWeights[i];
      const cWeight = c.weight;
      ensureFlatPeers(c);
      const cPeers = c.peerSlots!;
      const cWeights = c.peerWeights!;
      for (let j = 0; j < cPeers.length; j += 1) {
        row[cPeers[j].id] += acWeight * cWeights[j] / cWeight;
      }
    }
    a.overlap = row;
    return row;
  }

  // These statistics depend only on the fixed graph. Bound storage even
  // for free combinations, which can visit far more pairs than the index.
  function graphMetric(compute: (a: Slot, b: Slot) => number) {
    const values = new Map<number, number>();
    return (first: string, last: string) => {
      const a = starts.get(first), b = ends.get(last);
      if (!a || !b) return 0;
      const key = a.id * ends.size + b.id;
      const known = values.get(key);
      if (known !== undefined) return known;
      const value = compute(a, b);
      if (values.size >= 65536) values.clear();
      values.set(key, value);
      return value;
    };
  }

  // Predict A+B from A+C, D+C and D+B. Subtract the target edge itself
  // from both degrees and from every shared ending before comparing with
  // independent partner choice. An isolated pair has no contextual evidence.
  const affinity = graphMetric((a, b) => {
    const self = a.neighbors.get(b)?.weight ?? 0;
    const left = a.neighbors.size - Number(self > 0);
    const right = b.neighbors.size - Number(self > 0);
    if (!left || !right) return 0;
    const row = overlap(a);
    ensureFlatPeers(b);
    const peers = b.peerSlots!;
    const weights = b.peerWeights!;
    const bWeight = b.weight;
    const len = peers.length;
    let observed = 0;
    if (self > 0) {
      for (let i = 0; i < len; i += 1) {
        const d = peers[i];
        if (d === a) continue;
        const w = weights[i];
        const throughTarget = self * w / bWeight;
        observed += (row[d.id] - throughTarget) * w / d.weight;
      }
    } else {
      for (let i = 0; i < len; i += 1) {
        const d = peers[i];
        if (d === a) continue;
        const w = weights[i];
        observed += row[d.id] * w / d.weight;
      }
    }
    const expected = (a.weight - self) * (b.weight - self) / (totalWeight - self);
    // Confidence depends on different partners, even for very common ones.
    const lift = Math.log2((observed + 0.02) / (expected + 0.02));
    return Math.max(-1, Math.min(1, lift)) * Math.min(1, Math.sqrt(left * right) / 9);
  });

  // Saturate early: 200 partners should not make a better name than 20.
  // A missing position is weaker evidence than a consistently reversed one.
  function position(char: string, slot: 'first' | 'last') {
    const first = starts.get(char)?.neighbors.size ?? 0;
    const last = ends.get(char)?.neighbors.size ?? 0;
    const count = slot === 'first' ? first : last;
    const other = slot === 'first' ? last : first;
    const support = Math.min(1, Math.log2(1 + count) / 4);
    const orientation = Math.max(-1, Math.min(1, Math.log2((count + 5) / (other + 5)) / 3));
    return support + orientation;
  }

  // Lazily flatten a slot's neighbor map into parallel arrays so inner loops
  // in partnerSimilarity avoid V8 Map iterator and [k, v] tuple allocations.
  function ensureFlatPeers(slot: Slot) {
    if (slot.peerSlots) return;
    const size = slot.neighbors.size;
    const peers = new Array<Slot>(size);
    const edgeWeights = new Float64Array(size);
    let idx = 0;
    for (const [partner, edge] of slot.neighbors) {
      peers[idx] = partner;
      edgeWeights[idx] = edge.weight;
      idx += 1;
    }
    slot.peerSlots = peers;
    slot.peerWeights = edgeWeights;
  }

  // Compare two starts by their other endings, or two endings by their
  // other starts. Neither proposed name nor a swap can support the match.
  // Cache the full unordered overlap sum per (a, b) pair and subtract at most
  // the two excluded partner edges in O(1), since the graph is immutable.
  const sharedFirst = new Map<number, number>();
  const sharedLast = new Map<number, number>();
  function partnerSimilarity(
    pos: Position, left: string, right: string, leftPartner: string, rightPartner: string,
  ) {
    const table = pos === 'first' ? starts : ends;
    const others = pos === 'first' ? ends : starts;
    const a = table.get(left);
    const b = table.get(right);
    if (!a || !b || a === b) return 0;
    const cache = pos === 'first' ? sharedFirst : sharedLast;
    const lo = a.id < b.id ? a.id : b.id;
    const hi = a.id < b.id ? b.id : a.id;
    const key = lo * table.size + hi;
    let rawShared = cache.get(key);
    if (rawShared === undefined) {
      const [small, large] = a.neighbors.size <= b.neighbors.size ? [a, b] : [b, a];
      ensureFlatPeers(small);
      const peers = small.peerSlots!;
      const edgeWeights = small.peerWeights!;
      const largeNeighbors = large.neighbors;
      rawShared = 0;
      for (let i = 0; i < peers.length; i += 1) {
        const match = largeNeighbors.get(peers[i]);
        if (match) {
          const w = edgeWeights[i];
          rawShared += w < match.weight ? w : match.weight;
        }
      }
      if (cache.size >= 65536) cache.clear();
      cache.set(key, rawShared);
    }
    if (!rawShared) return 0;
    const skipA = others.get(leftPartner);
    const skipB = others.get(rightPartner);
    let shared = rawShared;
    let excludedA = 0;
    if (skipA) {
      const wa = a.neighbors.get(skipA)?.weight ?? 0;
      const wb = b.neighbors.get(skipA)?.weight ?? 0;
      excludedA = wa + wb;
      if (wa && wb) shared -= wa < wb ? wa : wb;
    }
    let excludedB = 0;
    if (skipB && skipB !== skipA) {
      const wa = a.neighbors.get(skipB)?.weight ?? 0;
      const wb = b.neighbors.get(skipB)?.weight ?? 0;
      excludedB = wa + wb;
      if (wa && wb) shared -= wa < wb ? wa : wb;
    }
    // Every edge weight is >= 1, so any remaining shared partner gives shared >= 1.
    if (shared <= 1e-12) return 0;
    // Weighted Dice with five units of neutral evidence on either side.
    const total = a.weight + b.weight - excludedA - excludedB;
    return 2 * shared / (total + 10);
  }

  // Two characters can be alternatives for the same slot, e.g. both
  // mostly end names after the same set of starts. This differs from
  // affinity, which looks for evidence that one naturally follows the other.
  function computeSubstitutes(first: string, last: string, a?: Slot, b?: Slot) {
    const self = a && b && a.neighbors.has(b) ? 1 : 0;
    function sameSlot(x: Slot | undefined, y: Slot | undefined, opposite: number, skip?: Slot) {
      if (!x || !y) return 0;
      const left = x.neighbors.size - self;
      const right = y.neighbors.size;
      // x occupies this slot in the proposed order, y would have to move.
      if (!left || right <= opposite) return 0;
      const [smaller, larger] = left < right ? [x, y] : [y, x];
      ensureFlatPeers(smaller);
      const peers = smaller.peerSlots!;
      const largerNeighbors = larger.neighbors;
      let shared = 0;
      for (let i = 0; i < peers.length; i += 1) {
        const partner = peers[i];
        if (partner !== skip && largerNeighbors.has(partner)) shared++;
      }
      const overlap = 2 * shared / (left + right + 10);
      return overlap * (right - opposite) / (right + opposite + 10);
    }
    return Math.max(
      sameSlot(a, starts.get(last), (b?.neighbors.size ?? 0) - self, b),
      sameSlot(b, ends.get(first), (a?.neighbors.size ?? 0) - self, a),
    );
  }

  const knownSubstitutes = graphMetric((a, b) => computeSubstitutes(a.char, b.char, a, b));
  function substitutes(first: string, last: string) {
    // Even if only one slot exists, there can still be same-slot overlap.
    return starts.has(first) && ends.has(last) ? knownSubstitutes(first, last)
      : computeSubstitutes(first, last, starts.get(first), ends.get(last));
  }

  // The same weighted partner history supports surname and period estimates.
  // Cache one sum per profile and slot in a flat Float64Array (indexed by slot.id),
  // then remove A+B from both the sum and its weight.
  const partnerSumsFirst = new WeakMap<ReadonlyMap<string, number>, Float64Array>();
  const partnerSumsLast = new WeakMap<ReadonlyMap<string, number>, Float64Array>();
  function partnerMean(
    char: string, pos: Position, exclude: string | undefined, others: ReadonlyMap<string, number>, prior: number,
  ) {
    const isFirst = pos === 'first';
    const table = isFirst ? starts : ends;
    const slot = table.get(char);
    if (!slot) return undefined;
    const partner = exclude ? (isFirst ? ends : starts).get(exclude) : undefined;
    const self = partner ? slot.neighbors.get(partner)?.weight ?? 0 : 0;
    if (slot.weight === self) return undefined;
    const cacheMap = isFirst ? partnerSumsFirst : partnerSumsLast;
    let row = cacheMap.get(others);
    if (!row) {
      row = new Float64Array(table.size);
      row.fill(Number.NaN);
      cacheMap.set(others, row);
    }
    let sum = row[slot.id];
    if (sum !== sum) {
      ensureFlatPeers(slot);
      const peers = slot.peerSlots!;
      const weights = slot.peerWeights!;
      sum = 0;
      for (let i = 0; i < peers.length; i += 1) {
        const otherVal = others.get(peers[i].char);
        if (otherVal) sum += weights[i] * otherVal;
      }
      row[slot.id] = sum;
    }
    const remaining = self ? sum - self * (others.get(partner!.char) ?? 0) : sum;
    return remaining / (slot.weight - self + prior);
  }

  function surnameContext(families: Record<string, Family>) {
    const grades = new WeakMap<SlotUsage, Map<string, number>>();

    function levelsOf(usage: SlotUsage) {
      const cached = grades.get(usage);
      if (cached) return cached;
      const values = new Map<string, number>();
      for (const [level, chars] of Object.entries(usage.levels ?? {})) {
        for (const char of chars) values.set(char, Number(level) / 6);
      }
      grades.set(usage, values);
      return values;
    }

    function direct(surname: string, char: string, pos: Position = 'first') {
      const usage = families[surname]?.[pos];
      if (!usage || !char) return 0;
      if (usage.more.includes(char)) return 1;
      if (usage.less.includes(char)) return -1;
      if (usage.slightMore?.includes(char)) return 1 / 3;
      if (usage.slightLess?.includes(char)) return -1 / 3;
      return 0;
    }

    // Coarse snapshots are still used by the offline comparison.
    function rankingValue(surname: string, char: string, pos: Position) {
      const value = direct(surname, char, pos);
      if (value || !char) return value;
      const usage = families[surname][pos];
      if (usage.hintMore?.includes(char)) return 1 / 6;
      if (usage.hintLess?.includes(char)) return -1 / 6;
      return 0;
    }

    const coarseScores = new WeakMap<Family, Map<Slot, number>>();
    function coarseScore(surname: string, char: string, pos: Position, slot?: Slot) {
      if (!slot) return rankingValue(surname, char, pos) * weights[pos];
      const family = families[surname];
      const row = coarseScores.get(family) ?? new Map<Slot, number>();
      const known = row.get(slot);
      if (known !== undefined) return known;
      const value = rankingValue(surname, char, pos);
      const opposite = pos === 'first' ? 'last' : 'first';
      let total = 0;
      for (const neighbor of slot.neighbors.keys()) {
        total += Math.round(3 * direct(surname, neighbor.char, opposite));
      }
      const estimate = Math.round(12 * total / (slot.neighbors.size + 25));
      const weighted = (value + Math.max(-4, Math.min(4, estimate)) / 36) * weights[pos];
      row.set(slot, weighted);
      coarseScores.set(family, row);
      return weighted;
    }

    function score(surname: string, char: string, pos: Position, exclude?: string) {
      const family = families[surname];
      if (!family?.[pos]) return 0;
      if (!family[pos].levels) {
        return coarseScore(surname, char, pos, (pos === 'first' ? starts : ends).get(char));
      }
      const value = levelsOf(family[pos]).get(char) ?? 0;
      const others = levelsOf(family[pos === 'first' ? 'last' : 'first']);
      const estimate = partnerMean(char, pos, exclude, others, 12) ?? 0;
      return weights[pos] * (value + Math.max(-1 / 6, Math.min(1 / 6, estimate)));
    }

    // Only give the surname more influence once the complete, ordered
    // pairing has twice the minimum coverage. The two slots keep their
    // 5:3 balance. Reuse the same positive terms when suppressing echoes.
    function fit(surname: string, first: string, last: string) {
      const start = score(surname, first, 'first', last);
      const end = score(surname, last, 'last', first);
      const established = (evidence(first, last)?.surnames ?? 0) >= 2 * minSamples;
      const scale = established ? 1.6 : 1;
      return {
        total: scale * (start + end),
        bonus: scale * (Math.max(0, start) + Math.max(0, end)),
      };
    }
    // Pre-bind one surname's tables so pairPool.add() evaluates 24k–57k pairs
    // with 2 slot lookups instead of 6 Map/WeakMap lookups per pair.
    const zeroFit = { total: 0, bonus: 0 };
    function createFitter(surname: string): (first: string, last: string) => { total: number; bonus: number } {
      const family = families[surname];
      if (!family) return () => zeroFit;
      if (!family.first?.levels || !family.last?.levels) {
        return (first: string, last: string) => fit(surname, first, last);
      }
      const firstLevels = levelsOf(family.first);
      const lastLevels = levelsOf(family.last);
      let firstSums = partnerSumsFirst.get(lastLevels);
      if (!firstSums) {
        firstSums = new Float64Array(starts.size);
        firstSums.fill(Number.NaN);
        partnerSumsFirst.set(lastLevels, firstSums);
      }
      let lastSums = partnerSumsLast.get(firstLevels);
      if (!lastSums) {
        lastSums = new Float64Array(ends.size);
        lastSums.fill(Number.NaN);
        partnerSumsLast.set(firstLevels, lastSums);
      }
      const threshold = 2 * minSamples;
      return (first: string, last: string) => {
        const a = starts.get(first);
        const b = ends.get(last);
        const edge = a && b ? a.neighbors.get(b) : undefined;
        const self = edge?.weight ?? 0;

        const firstVal = firstLevels.get(first) ?? 0;
        let firstEst = 0;
        if (a && a.weight !== self) {
          let sum = firstSums[a.id];
          if (sum !== sum) {
            ensureFlatPeers(a);
            const peers = a.peerSlots!;
            const pw = a.peerWeights!;
            sum = 0;
            for (let i = 0; i < peers.length; i += 1) {
              const v = lastLevels.get(peers[i].char);
              if (v) sum += pw[i] * v;
            }
            firstSums[a.id] = sum;
          }
          const remaining = self ? sum - self * (lastLevels.get(b!.char) ?? 0) : sum;
          const mean = remaining / (a.weight - self + 12);
          firstEst = mean < -1 / 6 ? -1 / 6 : mean > 1 / 6 ? 1 / 6 : mean;
        }
        const start = weights.first * (firstVal + firstEst);

        const lastVal = lastLevels.get(last) ?? 0;
        let lastEst = 0;
        if (b && b.weight !== self) {
          let sum = lastSums[b.id];
          if (sum !== sum) {
            ensureFlatPeers(b);
            const peers = b.peerSlots!;
            const pw = b.peerWeights!;
            sum = 0;
            for (let i = 0; i < peers.length; i += 1) {
              const v = firstLevels.get(peers[i].char);
              if (v) sum += pw[i] * v;
            }
            lastSums[b.id] = sum;
          }
          const remaining = self ? sum - self * (firstLevels.get(a!.char) ?? 0) : sum;
          const mean = remaining / (b.weight - self + 12);
          lastEst = mean < -1 / 6 ? -1 / 6 : mean > 1 / 6 ? 1 / 6 : mean;
        }
        const end = weights.last * (lastVal + lastEst);

        const scale = (edge?.surnames ?? 0) >= threshold ? 1.6 : 1;
        return {
          total: scale * (start + end),
          bonus: scale * ((start > 0 ? start : 0) + (end > 0 ? end : 0)),
        };
      };
    }

    return { direct, score, fit, createFitter };
  }

  return {
    entries, forEachGenderPair, evidence, expression, affinity, position, slotHistory, genderHistory, tendency, substitutes, partnerSimilarity, partnerMean, surnameContext,
  };
}

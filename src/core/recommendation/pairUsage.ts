interface Spelling {
  given: string;
  surnames: number;
}

interface RecentProfile {
  first: Record<string, number>;
  last: Record<string, number>;
  firstSound: Record<string, number>;
  lastSound: Record<string, number>;
  readings: Record<string, { national: number; local: number }>;
}

function quantile(values: Iterable<number>, fraction: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * fraction)] ?? 1;
}

// Use each character once in its own position's distribution. A single
// popular character cannot make a pairing feel formulaic by itself.
function positionScale(counts: Map<string, number>) {
  const start = quantile(counts.values(), 0.75);
  const width = Math.max(1, Math.log2(quantile(counts.values(), 0.9) / start));
  return (otherPartners: number) => Math.min(1, Math.log2(Math.max(1, otherPartners / start)) / width);
}

// Count surnames, not people. Build from the entire eligible catalogue so
// that changing a filter (especially gender) cannot hide a competing sound.
export function createPairUsage(
  entries: Iterable<[string, number]>, sound: (given: string) => string,
  affinity: (first: string, last: string) => number = () => 0,
  profile?: RecentProfile,
  charSound?: (char: string) => string,
) {
  const coverage = new Map(entries);
  const starts = new Map<string, number>();
  const ends = new Map<string, number>();
  for (const [first, last] of coverage.keys()) {
    starts.set(first, (starts.get(first) ?? 0) + 1);
    ends.set(last, (ends.get(last) ?? 0) + 1);
  }
  const firstScale = positionScale(starts);
  const lastScale = positionScale(ends);
  const median = quantile(coverage.values(), 0.5);
  const upper = quantile(coverage.values(), 0.75);
  const widespread = quantile(coverage.values(), 0.9);

  // Only the upper tail needs an alternate-spelling index for automatic
  // screening. Never sum surname counts across spellings or periods.
  let broadReadings: Map<string, number> | undefined;
  function peakCoverage(key: string) {
    if (!broadReadings) {
      broadReadings = new Map();
      for (const [name, count] of coverage) {
        if (count < median) continue;
        const key = sound(name);
        broadReadings.set(key, Math.max(count, broadReadings.get(key) ?? 0));
      }
    }
    return broadReadings.get(key);
  }

  // A single alternative must be at least twice as widely attested before
  // suggesting a spelling clarification. No inference for an unseen name.
  function spellingPressure(given: string, key: string) {
    const n = coverage.get(given);
    const peak = peakCoverage(key);
    return n && peak ? Math.min(1, Math.max(0, Math.log2(peak / (2 * n))) / 2) : 0;
  }

  function splitGiven(given: string): [string, string] {
    if (given.length === 2) return [given[0], given[1]];
    const chars = Array.from(given);
    return [chars[0], chars[1]];
  }

  const firstTrendCache = new Map<string, number>();
  const lastTrendCache = new Map<string, number>();

  function getFirstTrend(a: string, firstKey: string): number {
    if (!profile) return 0;
    let v = firstTrendCache.get(a);
    if (v === undefined) {
      const c = profile.first[a] ?? 0;
      const s = profile.firstSound[firstKey] ?? 0;
      v = c > s ? c : s;
      firstTrendCache.set(a, v);
    }
    return v;
  }

  function getLastTrend(b: string, lastKey: string): number {
    if (!profile) return 0;
    let v = lastTrendCache.get(b);
    if (v === undefined) {
      const c = profile.last[b] ?? 0;
      const s = profile.lastSound[lastKey] ?? 0;
      v = c > s ? c : s;
      lastTrendCache.set(b, v);
    }
    return v;
  }

  function classify(given: string, distinct: boolean, completion: boolean) {
    let a: string;
    let b: string;
    if (given.length === 2 && given.charCodeAt(0) < 0xd800) {
      a = given[0];
      b = given[1];
    } else {
      const chars = Array.from(given);
      a = chars[0];
      b = chars[1];
    }
    let key: string;
    let firstKey: string;
    let lastKey: string;
    if (charSound) {
      firstKey = charSound(a);
      lastKey = charSound(b);
      key = firstKey + ' ' + lastKey;
    } else {
      key = sound(given);
      const spaceAt = key.indexOf(' ');
      firstKey = spaceAt >= 0 ? key.slice(0, spaceAt) : key;
      lastKey = spaceAt >= 0 ? key.slice(spaceAt + 1) : '';
    }
    const recorded = profile?.readings[key];
    const n = coverage.get(given);
    const peak = peakCoverage(key) ?? n ?? 0;
    const limit = distinct && !completion ? upper : widespread;
    // A single trendy character is insufficient. Count a character and
    // its reading only once. The weaker position limits the joint signal.
    const first = getFirstTrend(a, firstKey);
    const last = getLastTrend(b, lastKey);
    const joint = first < last ? first : last;
    const repeated = recorded && (recorded.national > 0 || recorded.local > 1);
    const trend = joint >= 2 && (peak >= median || joint >= 3);
    // When completing a specified character keep the direct checks, but
    // a different historical spelling alone must not block a completion.
    let reason = repeated ? 'reported' : (n ?? 0) >= limit ? 'widespread'
      : !completion && peak >= limit ? 'homophone' : trend ? 'trend' : undefined;
    // For an established but less widespread spelling, require three
    // independent clues before excluding it from ordinary suggestions.
    if (!reason && !completion && n !== undefined && n > median && (distinct || first > 0 || last > 0)) {
      const association = affinity(a, b);
      if ((distinct || association < 0.1) && familiarity(given, association).pattern >= 1) reason = 'formulaic';
    }
    return { reason, joint, recorded, peak, surnames: n };
  }

  // Common path only. Keep the two different screening thresholds and
  // user-specified completions separate. Never retain arbitrary input.
  const ordinary = new Map<string, ReturnType<typeof classify>>();
  function popularity(given: string, distinct = false, completion = false) {
    if (distinct || completion || !coverage.has(given)) return classify(given, distinct, completion);
    const known = ordinary.get(given);
    if (known) return known;
    const result = Object.freeze(classify(given, false, false));
    ordinary.set(given, result);
    return result;
  }

  // Defer the full phonetic index until showing details or comparing
  // the less widespread variants in the explicit preference.
  let readings: Map<string, Spelling[]> | undefined;
  function variantsOf(name: string) {
    if (!readings) {
      readings = new Map();
      for (const [given, surnames] of coverage) {
        const key = sound(given);
        const variants = readings.get(key) ?? [];
        variants.push({ given, surnames });
        readings.set(key, variants);
      }
      for (const variants of readings.values()) {
        variants.sort((a, b) => b.surnames - a.surnames || a.given.localeCompare(b.given, 'zh-CN'));
      }
    }
    return readings.get(sound(name)) ?? [];
  }

  function describe(given: string) {
    return {
      surnames: coverage.get(given),
      alternatives: variantsOf(given).filter((item) => item.given !== given),
    };
  }

  function familiarity(given: string, knownAffinity?: number) {
    const [first, last] = splitGiven(given);
    // Below the median, do not reward ever thinner evidence. Treat an
    // unobserved pair conservatively, never as evidence of uniqueness.
    const n = coverage.get(given);
    const written = n === undefined ? 1 : Math.max(0, Math.log2(n / median));
    const self = Number(n !== undefined);
    const firstPartners = (starts.get(first) ?? 0) - self;
    const lastPartners = (ends.get(last) ?? 0) - self;
    const breadth = Math.sqrt(firstScale(firstPartners) * lastScale(lastPartners));
    // Discount common slots when other observed names support this exact
    // combination. Never interpret missing evidence as rarity.
    const pattern = breadth > 0 ? 2.5 * breadth * (1 - Math.max(0, knownAffinity ?? affinity(first, last))) : 0;
    return { firstPartners, lastPartners, written, pattern };
  }

  function penalty(given: string, knownAffinity?: number, distinct = true, signals = popularity(given, distinct)) {
    const { written, pattern } = familiarity(given, knownAffinity);
    const { joint, recorded } = signals;
    const recent = Math.max(recorded ? 2 : 0, Math.min(2, joint / 2));
    // An above-median spelling with two highly interchangeable slots is
    // more familiar than either signal alone suggests.
    const familiar = written > 0 && coverage.has(given) ? 2 * pattern : pattern;
    if (!distinct) return Math.min(4, 0.8 * written + Math.max(recent, 0.75 * familiar));
    // Only the strongest alternative counts. Different spellings can be
    // used by the same families, so adding the counts would overstate it.
    const other = variantsOf(given).find((item) => item.given !== given);
    const spoken = other ? Math.min(1.5, 0.6 * Math.log2(1 + other.surnames / median)) : 0;
    return Math.min(5, written + spoken + Math.max(familiar, recent));
  }

  // A low count is informative only when other names support the same
  // pairing habits. Discount a fragile estimate on either side, even when
  // a very prolific partner makes their joint sample look substantial.
  function supportCost(given: string, association: number) {
    const [first, last] = splitGiven(given);
    const others = Math.min(starts.get(first) ?? 0, ends.get(last) ?? 0) - Number(coverage.has(given));
    const confidence = Math.min(1, others / 12);
    return 1.5 * (1 - confidence * Math.max(0, Math.min(1, association / 0.25)));
  }

  // A productive opening can mask a very thin ending (and vice versa).
  // Check whether the same reading has a much more established spelling.
  // peak already includes the spelling itself, so no variants scan is needed.
  function balanceCost(given: string, peak: number, distinct: boolean) {
    const count = coverage.get(given);
    if (!count) return 0;
    const [first, last] = splitGiven(given);
    const a = starts.get(first)! - 1;
    const b = ends.get(last)! - 1;
    const weaker = Math.min(a, b);
    const skew = Math.max(a, b) ? Math.max(0, 1 - 4 * weaker / Math.max(a, b)) : 0;
    const isolated = Math.max(0, 1 - weaker / 18) * skew;
    // The explicit distinct preference already charges alternate spellings.
    const spoken = distinct ? 0 : Math.log2(Math.max(1, peak / Math.max(median, 2 * count)));
    return Math.max(2 * isolated, spoken);
  }

  function minPenalty(given: string, distinct: boolean) {
    const n = coverage.get(given);
    const written = n === undefined ? 1 : Math.max(0, Math.log2(n / median));
    return distinct ? Math.min(5, written) : Math.min(4, 0.8 * written);
  }

  function orderCost(given: string, distinct: boolean) {
    if (distinct) return 0.75 * penalty(given);
    const { written, pattern } = familiarity(given);
    return Math.min(1.5, 0.4 * (written + pattern));
  }
  return { median, describe, familiarity, popularity, penalty, minPenalty, supportCost, balanceCost, orderCost, spellingPressure };
}

import type { createPairContext } from './pairContext';

// Prefer a broad middle range. At both extremes the period can dominate
// the name. Apply a stronger correction only to distinctly older patterns.
function slotCost(value: number) {
  const distance = Math.max(0, 0.375 - value, value - 0.75);
  return 2 * Math.max(0, -value - 0.125) + 1.5 * distance;
}

// Partner averages are closer to zero than individual levels. Ignore
// near-neutral estimates down to half a level and recent ones up to three.
function partnerCost(value = 0) {
  return Math.min(0.5, 2.5 * Math.max(0, -value - 0.0625, value - 0.375));
}

// The catalogue counts distinct surnames across all periods. Broad coverage
// supports a spelling, but cannot by itself establish contemporary usage.
// Only attenuate the positive, directly observed part of the ranking.
function coverageDiscount(strength: number, endings?: number, beginnings?: number) {
  if (strength <= 0 || endings === undefined || beginnings === undefined) return 0;
  // The weaker side limits the evidence. At opposite signs neither term
  // can be positive. Use the same eighths as the position profile.
  const earlier = -8 * Math.max(endings, beginnings);
  const recent = 4 * (Math.min(endings, beginnings) - 0.375);
  const agreement = Math.min(1, Math.max(0, earlier, recent));
  return Math.max(0, strength - 2) / 4 + strength * 0.375 * agreement;
}

export function createEraPenalty(
  { partnerMean }: Pick<ReturnType<typeof createPairContext>, 'partnerMean'>,
  starts: ReadonlyMap<string, number>, ends: ReadonlyMap<string, number>,
) {
  const freeCache = new Map<string, { base: number; endings: number | undefined; beginnings: number | undefined }>();
  return (first: string, last: string, required: readonly string[], strength = 0) => {
    if (required.length === 2) return 0;
    if (required.length === 0) {
      const key = first + last;
      let cached = freeCache.get(key);
      if (!cached) {
        const a = starts.get(first) ?? 0;
        const b = ends.get(last) ?? 0;
        const base = slotCost(a) + slotCost(b) + 0.1125 * (a - b) ** 2;
        const endings = partnerMean(first, 'first', last, ends, 6);
        const beginnings = partnerMean(last, 'last', first, starts, 6);
        const gap = endings === undefined || beginnings === undefined
          ? 0 : Math.min(0.5, 2 * (endings - beginnings) ** 2);
        const slots = base + partnerCost(endings) + partnerCost(beginnings) + gap;
        let joint = 0;
        if (endings !== undefined && beginnings !== undefined && (starts.has(first) || ends.has(last))) {
          const earlier = Math.min(-a - beginnings, -b - endings);
          const recent = Math.min(a + beginnings, b + endings);
          joint = 2.5 * Math.min(1, 3 * Math.max(0, earlier - 0.0625, recent - 1.25));
        }
        cached = { base: Math.max(slots, joint), endings, beginnings };
        if (freeCache.size >= 65536) freeCache.clear();
        freeCache.set(key, cached);
      }
      return strength > 0
        ? cached.base + coverageDiscount(strength, cached.endings, cached.beginnings)
        : cached.base;
    }
    const a = starts.get(first) ?? 0;
    const b = ends.get(last) ?? 0;
    // A fixed character is the user's choice. Only score what we supply.
    if (first === required[0]) return slotCost(b);
    if (last === required[0]) return slotCost(a);
    const base = slotCost(a) + slotCost(b) + 0.1125 * (a - b) ** 2;
    const endings = partnerMean(first, 'first', last, ends, 6);
    const beginnings = partnerMean(last, 'last', first, starts, 6);
    const gap = endings === undefined || beginnings === undefined
      ? 0 : Math.min(0.5, 2 * (endings - beginnings) ** 2);
    const slots = base + partnerCost(endings) + partnerCost(beginnings) + gap;
    let joint = 0;
    if (endings !== undefined && beginnings !== undefined && (starts.has(first) || ends.has(last))) {
      const earlier = Math.min(-a - beginnings, -b - endings);
      const recent = Math.min(a + beginnings, b + endings);
      joint = 2.5 * Math.min(1, 3 * Math.max(0, earlier - 0.0625, recent - 1.25));
    }
    return Math.max(slots, joint) + coverageDiscount(strength, endings, beginnings);
  };
}

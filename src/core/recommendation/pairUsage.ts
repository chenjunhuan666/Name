interface Spelling {
  given: string;
  surnames: number;
}

// Count surnames, not people. Build from the entire eligible catalogue so
// that changing a filter (especially gender) cannot hide a competing sound.
export function createPairUsage(entries: Iterable<[string, number]>, soundClasses: string[]) {
  const representative = new Map<string, string>();
  for (const row of soundClasses) {
    const [first] = row;
    for (const char of row) representative.set(char, first);
  }
  function sound(given: string) {
    return Array.from(given, (char) => representative.get(char) ?? char).join('');
  }

  const coverage = new Map(entries);
  const readings = new Map<string, Spelling[]>();
  for (const [given, surnames] of coverage) {
    const key = sound(given);
    const variants = readings.get(key) ?? [];
    variants.push({ given, surnames });
    readings.set(key, variants);
  }
  for (const variants of readings.values()) {
    variants.sort((a, b) => b.surnames - a.surnames || a.given.localeCompare(b.given, 'zh-CN'));
  }
  const counts = [...coverage.values()].sort((a, b) => a - b);
  const median = counts[Math.floor(counts.length / 2)] ?? 1;

  function describe(given: string) {
    return {
      surnames: coverage.get(given),
      alternatives: (readings.get(sound(given)) ?? []).filter((item) => item.given !== given),
    };
  }

  function penalty(given: string) {
    // Below the median, do not reward ever thinner evidence. Treat an
    // unobserved pair conservatively, never as evidence of uniqueness.
    const n = coverage.get(given);
    const written = n === undefined ? 1 : Math.max(0, Math.log2(n / median));
    // Only the strongest alternative counts. Different spellings can be
    // used by the same families, so adding the counts would overstate it.
    const other = readings.get(sound(given))?.find((item) => item.given !== given);
    const spoken = other ? Math.min(1.5, 0.6 * Math.log2(1 + other.surnames / median)) : 0;
    return Math.min(3, written + spoken);
  }
  return { describe, penalty };
}

import type { NamingCharacter, NamingStyle } from '../../types';
import { contemporarySupport } from './eraContext';
import { meaningTerms } from './nameContext';
import { pairContext } from './pairCatalog';

export const gentleStyles: readonly NamingStyle[] = ['温润', '清雅', '书卷', '儒雅'];

type Position = { total: number; matches: number };

function add(row: Position, weight: number, match: boolean) {
  row.total += weight;
  if (match) row.matches += weight;
}

// A partner need not carry the same tag itself. Compare its other
// pairings with the background rate for the requested position and style.
export function partnerLift(row: Position, population: Position, self: number, matched = true) {
  const others = row.total - self;
  const background = population.total - self;
  const ownMatch = matched ? self : 0;
  if (others <= 0 || background <= 0 || population.matches <= ownMatch) return 0;
  const rate = (population.matches - ownMatch) / background;
  const posterior = (row.matches - ownMatch + 8 * rate) / (others + 8);
  return Math.max(-1, Math.min(1, Math.log2(posterior / rate)));
}

function periodWeight(a: string, b: string) {
  const { either, ending } = contemporarySupport(a, b);
  return (1 + either + ending) / 3;
}

// Gloss characters that recur in the definitions of other members of a
// style carry more information than an isolated, literal occurrence.
function glossEvidence(library: NamingCharacter[], anchors: Set<string>) {
  const concepts = new Map<string, Set<string>>();
  const counts = new Map<string, Position>();
  for (const c of library) {
    const terms = new Set(meaningTerms(c).join(''));
    terms.delete(c.char);
    concepts.set(c.char, terms);
    for (const term of terms) {
      const row = counts.get(term) ?? { total: 0, matches: 0 };
      add(row, 1, anchors.has(c.char));
      counts.set(term, row);
    }
  }
  const population = { total: library.length, matches: anchors.size };
  const scores = new Map<string, number>();
  for (const [char, terms] of concepts) {
    let sum = 0;
    for (const term of terms) sum += partnerLift(counts.get(term)!, population, 1, anchors.has(char));
    scores.set(char, sum / Math.max(2, terms.size));
  }
  return scores;
}

export type StyleGender = 'masculine' | 'feminine';

function createProfile(library: NamingCharacter[], style: NamingStyle, gender: StyleGender) {
  const anchors = new Set(library.filter((c) => c.styleTags.includes(style)).map((c) => c.char));
  const totals = [0, 1].map(() => ({ total: 0, matches: 0 }));
  const rows = [0, 1].map(() => new Map<string, Position>());
  for (const [given] of pairContext.entries()) {
    const [a, b] = given;
    if (pairContext.expression(a, b) !== gender) continue;
    const weight = periodWeight(a, b);
    for (const i of [0, 1]) {
      const match = anchors.has(given[1 - i]);
      const row = rows[i].get(given[i]) ?? { total: 0, matches: 0 };
      add(row, weight, match);
      add(totals[i], weight, match);
      rows[i].set(given[i], row);
    }
  }
  const definitions = glossEvidence(library, anchors);
  function lift(a: string, b: string, slot: number, observed: boolean) {
    const row = rows[slot].get(slot ? b : a);
    return row ? partnerLift(row, totals[slot], observed ? periodWeight(a, b) : 0, anchors.has(slot ? a : b)) : 0;
  }
  function signal(a: string, b: string, observed: boolean) {
    const start = lift(a, b, 0, observed);
    const end = lift(a, b, 1, observed);
    const meaning = (definitions.get(a) ?? 0) + (definitions.get(b) ?? 0);
    return { start, end, meaning };
  }
  return { anchors, lift, signal };
}

const cache = new WeakMap<NamingCharacter[], Map<string, ReturnType<typeof createProfile>>>();

export function styleProfile(library: NamingCharacter[], style: NamingStyle, gender: StyleGender = 'masculine') {
  const profiles = cache.get(library) ?? new Map<string, ReturnType<typeof createProfile>>();
  const key = style + gender;
  const profile = profiles.get(key) ?? createProfile(library, style, gender);
  profiles.set(key, profile);
  cache.set(library, profiles);
  return profile;
}

// Evaluate the same ordered pair against every style, independently of
// browsing order. A close fit elsewhere is a cost, never a hard veto.
export function styleContrast(library: NamingCharacter[], style: NamingStyle, gender: StyleGender = 'masculine') {
  const profiles = gentleStyles.map((s) => styleProfile(library, s, gender));
  const target = gentleStyles.indexOf(style);
  const specificity = new Map(library.map((c) => [
    c.char, 1 / Math.sqrt(Math.max(1, profiles.filter((p) => p.anchors.has(c.char)).length)),
  ]));
  return (a: string, b: string, observed: boolean, whole = false) => {
    const strengths = profiles.map((p, i) => {
      const direct = (p.anchors.has(a) ? specificity.get(a)! : 0) + (p.anchors.has(b) ? specificity.get(b)! : 0);
      // For an admitted whole-name match, treat indirect evidence as
      // one shared tag. Compare against styles with direct support.
      const inferred = !direct && i === target && (style === '温润' || whole);
      if (!direct && !inferred) return 0;
      const { start, end, meaning } = p.signal(a, b, observed);
      return (inferred ? Math.SQRT1_2 : direct) + 0.55 * (start + end) + 0.65 * meaning;
    });
    const own = strengths[target];
    const other = Math.max(...strengths.filter((_, i) => i !== target));
    const gap = Math.max(0, other - own + 0.2);
    return style === '温润' ? Math.min(2.5, 2 * gap) : Math.min(5, 4 * gap);
  };
}

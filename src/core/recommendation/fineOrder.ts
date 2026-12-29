import type { GeneratedName, NamingPreference } from '../../types';
import { pairContext, pairUsage } from './pairCatalog';
import type { GentleContext } from './gentleStyle';
import type { FinalRank } from './finalRanking';
import { normalizePinyin } from '../naming/phonetic';
import { READING_GAP } from './selectNames';

type Gender = NamingPreference['genderExpression'];

export function fineOrderEnabled(
  preference: NamingPreference | undefined,
  enabled?: boolean,
  femaleWarm = false,
) {
  if (!enabled || !preference || preference.styles.length !== 1) return false;
  const [style] = preference.styles;
  return (
    style === '儒雅' ||
    (style === '温润' &&
      (preference.genderExpression === 'masculine' ||
        (femaleWarm && preference.genderExpression === 'feminine')))
  );
}

// The selection prior, the style tag and the period profile have already
// shaped admission. For a close comparison, check whether the two slots
// actually support each other. No name, character or surname identifiers
// enter the preference calculation.
export function fineProfile(name: GeneratedName, orderCost: number, daily: NonNullable<FinalRank['daily']>,
  gentle: GentleContext, gender: Gender) {
  const [a, b] = name.givenName;
  const naturalness = name.scoreBreakdown.modern ?? 0;
  const style = gentle.assess(name.surname, a, b);
  const slots = pairContext.slotHistory(a, b);
  const left = pairContext.tendency(a, 'first', gender, b);
  const right = pairContext.tendency(b, 'last', gender, a);
  const neutral = pairContext.expression(a, b) === 'neutral';
  const direction = slots ? Math.min(slots.start, slots.end) + (slots.start + slots.end) / 2 : 0;
  const association = Math.max(-1, Math.min(1, 4 * pairContext.affinity(a, b)));
  // Saturate both slots. A very marked ending cannot make up for a
  // conflicting opening, nor do two emphatic letters earn extra credit.
  const genderFit = Math.min(0.6, left, right) + Math.min(0.6, Math.max(left, right)) / 2;
  const usage = pairUsage().describe(name.givenName);
  const other = usage.alternatives[0]?.surnames ?? 0;
  // A better-known spelling competes on a phone call even for a pair
  // absent from the main catalogue. Never read missing counts as rarity.
  const alternative = Math.min(1.5, Math.log2(1 + other / Math.max(1, usage.surnames ?? 1)) / 4);
  const voice = Math.max(style.phrase, daily.calling, daily.wording);
  const writing = Math.max(daily.spelling, alternative);
  const pressure = Math.max(style.uncertain, style.dated, style.pairing);
  const marked = Math.max(style.dated, style.pairing);
  const rare = Math.max(...name.characters.map((c) => c.rarity));
  const familyCost = 0.75 * ('familyWeight' in style ? style.familyWeight ?? 1 : 1) * style.family;
  const order = (naturalness - 90) / 2 + 1.5 * (direction + genderFit) + association
    - 0.3 * style.offStyle - pressure / 4 - 0.6 * style.cadence - orderCost / 8
    - daily.familiarity / 2 - Math.max(voice, writing) - rare - Number(neutral) - familyCost;
  const adjustment = 'guarded' in style && style.guarded ? { familyCost } : {};
  return { naturalness, direction, association, genderFit, neutral, voice, writing, rare, marked, order, ...adjustment };
}

type Profile = ReturnType<typeof fineProfile>;

function allowed(current: Profile, other: Profile) {
  // A better surname transition alone may only break a near tie.
  if (current.familyCost !== undefined && other.familyCost !== undefined &&
      other.order + other.familyCost <= current.order + current.familyCost + 0.3 &&
      (other.naturalness < current.naturalness || other.marked > current.marked || other.voice > current.voice)) return false;
  return other.naturalness >= Math.max(86, current.naturalness - 3) &&
    (!other.neutral || current.neutral) && other.genderFit >= Math.min(0, current.genderFit) &&
    other.marked <= Math.max(4, current.marked) &&
    other.voice <= Math.max(0.5, current.voice) && other.writing <= Math.max(1, current.writing) &&
    other.rare <= Math.max(0.5, current.rare);
}

// At most 2^10 subsets. Compare complete feasible orders, so an entry
// pinned by sound spacing need not block two other good names from moving.
// Each inversion pays a margin. Ties retain the original order.
function finePermutation(rows: readonly (Profile & { latest: number })[]) {
  const n = rows.length;
  if (n > READING_GAP) throw new Error('首屏细排范围超过读音窗口');
  const size = 1 << n;
  const best = new Float64Array(size);
  const choice = new Int8Array(size);
  const count = new Uint8Array(size);
  for (let set = 1; set < size; set++) count[set] = count[set >> 1] + (set & 1);
  const margins = rows.map((other) => rows.map((current) =>
    allowed(current, other) ? other.order - current.order - 0.3 : -Infinity));
  for (let set = 1; set < size; set++) {
    const position = n - count[set];
    best[set] = -Infinity;
    for (let i = 0; i < n; i++) {
      if (!(set & (1 << i)) || position > rows[i].latest) continue;
      let gain = best[set ^ (1 << i)];
      for (let j = 0; j < i; j++) if (set & (1 << j)) gain += margins[i][j];
      if (gain > best[set]) {
        best[set] = gain;
        choice[set] = i;
      }
    }
  }
  if (!Number.isFinite(best[size - 1])) throw new Error('首屏不存在合法的读音间隔');
  const order: number[] = [];
  for (let set = size - 1; set; set ^= 1 << choice[set]) order.push(choice[set]);
  return order;
}

export const MAX_SPACING_SHIFT = 4;
type PronouncedName = { characters: readonly { pinyin: string; char: string }[] };

export function readingGroups(names: readonly PronouncedName[]) {
  return names.map((n) => n.characters.map((c) => normalizePinyin(c.pinyin) || c.char));
}

// Complete a proposed first group without moving anyone across a later
// group boundary. Discard the entire proposal if any group gets stuck.
export function extendReadingOrder(head: number[], sounds: string[][], shift: number) {
  const order = head.slice();
  for (let start = READING_GAP; start < sounds.length; start += READING_GAP) {
    const remaining = sounds.slice(start, start + READING_GAP).map((_, i) => start + i);
    while (remaining.length) {
      const recent = order.slice(1 - READING_GAP);
      const index = remaining.findIndex((i) => Math.abs(i - order.length) <= shift &&
        recent.every((j) => !sounds[i].some((p) => sounds[j].includes(p))));
      if (index < 0) return;
      order.push(remaining.splice(index, 1)[0]);
    }
  }
  return order;
}

// A repeated syllable at position 12 would otherwise pin its first use
// to positions 1–2. Give the second occurrence limited room to move.
// Keep each later group intact, always taking its earliest legal entry.
export function planFineOrder(names: readonly PronouncedName[], head: readonly Profile[]) {
  if (head.length !== Math.min(READING_GAP, names.length)) throw new Error('首屏细排缺少候选');
  const sounds = readingGroups(names);
  const original = names.map((_, i) => i);
  const next = sounds.slice(READING_GAP, 2 * READING_GAP);
  const deadlines = head.map((_, i) => {
    const at = next.findIndex((pair) => pair.some((p) => sounds[i].includes(p)));
    return at < 0 ? READING_GAP - 1 : at;
  });
  const tried = new Set<string>();
  for (let slack = MAX_SPACING_SHIFT; slack >= 0; slack--) {
    const order = finePermutation(head.map((p, i) => ({ ...p, latest: deadlines[i] + slack })));
    const key = order.join(',');
    if (tried.has(key)) continue;
    tried.add(key);
    const complete = extendReadingOrder(order, sounds, MAX_SPACING_SHIFT);
    if (complete) return complete;
  }
  return original;
}

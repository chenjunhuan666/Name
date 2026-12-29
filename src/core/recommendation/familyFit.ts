import type { NamingCharacter } from '../../types';
import { splitPinyin, type PhoneticSyllable } from '../naming/phonetic';
import type { LanguageReading } from './languageContext';
import { sharedImage } from './nameContext';
import { pairContext } from './pairCatalog';
import { supportedPairs } from './stylePairs';
import type { StyleGender } from './styleEvidence';
import { surnameFit } from './surnameUsage';
import data from './recent-names.json';
import male from './male-sounds.json';

type Levels = Readonly<Record<string, number | undefined>>;
const slots: readonly Levels[] = data.slots;
const contemporary = {
  masculine: new Map(Object.entries(data.pairs.masculine)),
  feminine: new Map(Object.entries(data.pairs.feminine)),
};

export function recentPair(a: string, b: string, gender?: StyleGender) {
  return gender ? !!contemporary[gender].get(a)?.includes(b)
    : !!contemporary.masculine.get(a)?.includes(b) || !!contemporary.feminine.get(a)?.includes(b);
}

// Keep supplementary retrieval disjoint. Re-observing a spelling does not
// change its coverage, popularity percentile or position in the main index.
const expanded = new Map<StyleGender, ReadonlyMap<string, string>>();
export function recentPairs(gender: StyleGender) {
  const known = expanded.get(gender);
  if (known) return known;
  const merged = new Map(supportedPairs[gender]);
  for (const [a, endings] of contemporary[gender]) {
    for (const b of endings) {
      if (pairContext.evidence(a, b) || supportedPairs.masculine.get(a)?.includes(b) ||
          supportedPairs.feminine.get(a)?.includes(b)) continue;
      merged.set(a, (merged.get(a) ?? '') + b);
    }
  }
  expanded.set(gender, merged);
  return merged;
}

export function recentSupport(a: string, b: string, gender: StyleGender, anchors: Set<string>) {
  if ((!anchors.has(a) && !anchors.has(b)) || !recentPair(a, b, gender)) return;
  const { direct, start, end } = pairContext.genderHistory(a, b);
  if (direct && direct !== gender) return;
  const label = gender === 'masculine' ? 'male' : 'female';
  if (Math.min(start[label], end[label]) < 5) return;
  const x = pairContext.tendency(a, 'first', gender, b);
  const y = pairContext.tendency(b, 'last', gender, a);
  if (Math.min(x, y) < -0.15 || Math.max(x, y) < 0.3 || (gender === 'masculine' && y < 0.1)) return;
  return 0.75;
}

const sounds = new WeakMap<PhoneticSyllable, ReturnType<typeof splitPinyin>>();
function sound(c: PhoneticSyllable) {
  const known = sounds.get(c);
  if (known) return known;
  const value = splitPinyin(c.pinyin);
  sounds.set(c, value);
  return value;
}

// Compare with other surname sounds leading into this same name.
// Include neutral transitions in the denominator and shrink rare groups.
function center(table: Levels) {
  const left = new Set<string>();
  const totals = new Map<string, number>();
  for (const [key, value] of Object.entries(table)) {
    const [from, to] = key.split(':');
    left.add(from);
    totals.set(to, (totals.get(to) ?? 0) + (value ?? 0));
  }
  return (to: string) => (totals.get(to) ?? 0) / (left.size + 2);
}

const usualTone = center(data.tones), usualBoundary = center(data.boundary);
const usualOnset = center(data.onset), usualEnding = center(data.ending);
const usualOpening = center(male.opening), usualVowel = center(male.vowel);
const usualClosing = center(male.closing), usualRhythm = center(male.rhythm);

// Compare a transition with its marginal frequency. The same given name
// can suit several surnames. Nothing here depends on another user's list.
export function familyReading(surname: string, ending: PhoneticSyllable | undefined, entry: NamingCharacter | undefined,
  first: NamingCharacter, last: NamingCharacter, reading: LanguageReading, compareMale = false, calibrated = false) {
  const a = first.char, b = last.char;
  const xRecent = slots[0][a] ?? 0, yRecent = slots[1][b] ?? 0;
  const period = (xRecent + yRecent) / 8;
  const image = sharedImage(first, last);
  const echo = entry ? sharedImage(entry, first) + sharedImage(entry, last) : 0;
  const boundary = Math.max(0, reading.prefix - 1) * (reading.continuous ? 1 : 0.25);
  const family = surnameFit(surname, a, b).total;
  const { transition, relative } = familyTransition(ending, first, last, family, compareMale, calibrated);
  const fit = Math.max(-3, Math.min(3, transition / 3 + Math.max(-1, Math.min(1, family))));
  const repetition = Math.max(image, echo, boundary);
  // Two rising slots are weak evidence of a fashionable template.
  // Do not reward their combined popularity or penalise either alone.
  const trend = Math.max(0, Math.min(xRecent, yRecent) - 4) / 2;
  const cost = 3 - fit + Math.min(3, 1.5 * repetition) + Math.max(0, 0.5 - period) + trend;
  // A small association can resolve a close call. Do not add independent
  // penalties for the same cadence, era and imagery already scored above.
  const guarded = Math.min(2.5, Math.max(0, 1.25 - fit * 0.75, repetition, -period, trend));
  const balanced = Math.min(2.5, Math.max(0, 1.25 - relative, repetition, -period, compareMale ? trend / 2 : trend));
  return { fit, period, repetition, cost, guarded, relative, balanced };
}

export function familyTransition(ending: PhoneticSyllable | undefined, first: NamingCharacter, last: NamingCharacter,
  family: number, compareMale: boolean, calibrated: boolean) {
  let transition = 0, usual = 0, contrast = 0;
  if (ending && sound(ending).plain) {
    const s = sound(ending), x = sound(first), y = sound(last);
    const lookup = (levels: Levels, left: string, right: string) => levels[left + ':' + right] ?? 0;
    transition = lookup(data.tones, String(ending.tone), String(first.tone) + last.tone) +
      lookup(data.boundary, s.final, x.initial) + lookup(data.onset, s.initial, x.final) +
      0.6 * lookup(data.ending, s.final, y.final);
    usual = usualTone(String(first.tone) + last.tone) + usualBoundary(x.initial) +
      usualOnset(x.final) + 0.6 * usualEnding(y.final);
    if (compareMale) {
      const contour = x.initial + '/' + y.final;
      contrast = lookup(male.opening, s.initial, x.initial) - usualOpening(x.initial) +
        lookup(male.vowel, s.final, x.final) - usualVowel(x.final) +
        lookup(male.closing, s.initial, y.initial) - usualClosing(y.initial) +
        lookup(male.rhythm, String(ending.tone), contour) - usualRhythm(contour);
    }
  }
  const local = Math.max(-1, Math.min(1, family));
  // These tables use 32 steps per doubling. Clipping the sum of eight
  // transitions after only a few steps gives many surnames identical
  // best scores. Saturate each set of four signals separately. A very
  // strong result on one side cannot mask disagreement on the other.
  const relative = calibrated
    ? 0.625 * (Math.tanh((transition - usual) / 6 + local) + Math.tanh(contrast / 6 + local))
    : Math.max(-2, Math.min(2, (transition - usual + contrast) / 2 + local));
  return { transition, relative };
}

// The current model keeps emphasis separate so a strong pair cannot
// mask the surname signal. Preserve the earlier blended costs for replay.
export function familyAdjustment(reading: ReturnType<typeof familyReading> | undefined, pairing: number,
  model: 'matched' | 'guarded' | 'balanced' | 'contrast') {
  if (!reading) return { family: 0, emphasis: 0 };
  const marked = Math.min(2.5, 2 * pairing);
  if (model === 'contrast') return { family: reading.balanced, emphasis: Math.max(0, marked - 0.75) };
  if (model === 'balanced') return { family: Math.max(reading.balanced, marked), emphasis: 0 };
  const residual = Math.min(2.5, 2 * (pairing - 0.75));
  const family = model === 'guarded' ? Math.max(reading.guarded, residual) : reading.cost + Math.max(0, residual);
  return { family, emphasis: 0 };
}

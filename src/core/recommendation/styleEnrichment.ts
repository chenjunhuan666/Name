import type { GeneratedName } from '../../types';
import type { CandidatePair } from './pairPool';
import { pairContext } from './pairCatalog';
import { themeFit } from './styleImagery';
import { frequency, profile } from './structureOrder';
import availability from './style-availability.json';
import { MAX_READING_USES, READING_GAP } from './selectNames';
import type { PhoneticSyllable } from '../naming/phonetic';

export type Focus = '自然' | '温润' | '中性';
export interface StyleSupply {
  previous: GeneratedName[];
  alternatives: GeneratedName[];
}

export const images = {
  自然: /[山川江河湖海泉溪洲林森木柏桦竹花草薇蕾兰莲雪霜露霁雨云霞虹雯月星晨昕晖晗晴风春夏秋冬帆舟]/u,
  温润: /[温润柔和安宁恬静善暖慈恩悦婉舒怡涵煦熙欣惠谦]/u,
};

export function focusStyle(style?: string): style is Focus {
  return style === '自然' || style === '温润' || style === '中性';
}

// Search the admitted, ordered pairs again after the first 60 have
// reserved their characters. Unknown gender is never inferred from a glyph.
export function reserveFilter(style: Focus, previous: GeneratedName[]) {
  const names = new Set(previous.map((n) => n.givenName));
  return ({ first, last }: CandidatePair) => {
    const given = first.char + last.char;
    if (names.has(given)) return false;
    const { peak, seen, exposure } = frequency(style, given);
    if (seen > 2 || exposure > 12 || peak > 20) return false;
    if (style === '中性') return pairContext.expression(first.char, last.char) === 'neutral';
    return images[style].test(given) && themeFit(first, last, style) > 0;
  };
}

// First five, first twenty, and qualifying spellings across both pools
// in the independent surname sample. These are not preference votes.
const observations: Record<Focus, Record<string, number[]>> = availability;
export function describeStyle(name: GeneratedName, id: number, style: Focus, ending?: PhoneticSyllable) {
  const item = profile(name, id, style, ending);
  const [lead = 0, band = 0, common = 0] = observations[style][item.given] ?? [];
  return { ...item, lead, band, common };
}
type Item = ReturnType<typeof describeStyle>;

export function eligibleAlternative(n: GeneratedName, style: Focus) {
  const b = describeStyle(n, 0, style);
  return b.modern >= 92 && b.meaning >= 90 && b.phonetic >= 95 && !b.concern && b.fit >= -0.5 &&
    (style === '中性' ? b.gender === 'neutral' : b.theme > 0 && images[style].test(b.given));
}

function admission(a: Item, b: Item, style: Focus, fresh: boolean, front: boolean) {
  if (b.concern || b.fit < -0.6 || (b.gender !== a.gender && b.gender === 'neutral') || b.coherent < a.coherent ||
      b.modern < Math.max(a.modern, 92) || b.meaning < Math.max(a.meaning, 90) ||
      b.phonetic < Math.max(a.phonetic, 95) || b.theme < a.theme) return 0;
  const quality = 4 * (b.modern - a.modern) + 1.5 * (b.meaning - a.meaning) +
    0.5 * (b.phonetic - a.phonetic) + 3 * (b.coherent - a.coherent);
  if (!front) {
    if (b.band > a.band || b.common > Math.max(a.common, 5) || b.lead > a.lead || b.total > a.total + 3) return 0;
  } else if (style === '自然') {
    if (b.lead > a.lead + 1 || b.band > a.band + 1 || b.peak > a.peak + 2 ||
        b.total > a.total + 4 || b.other > a.other + 5) return 0;
  } else if (b.lead > Math.max(1, a.lead) || b.band > a.band + 3 || b.common > Math.max(a.common, 12)) return 0;
  const fit = b.transition - a.transition;
  if (style === '中性') {
    // Guard common endings (at least 3% of the 300 independent first-five slots).
    if (front && b.last >= 9 && b.last > a.last) return 0;
    if (b.gender !== 'neutral' || b.exposure > 12 || b.seen > 2 || !quality || b.total > a.total + 4 ||
        b.fit < -0.25 || (front && b.common > 8 && !a.band)) return 0;
    return quality + fit + (fresh ? 2 : 0) + (a.cost - b.cost) / 3;
  }
  const image = images[style];
  if (!image.test(b.given) || b.exposure > 45 || b.seen > 4 || b.other > a.other + 10 ||
      b.peak > Math.max(19, a.peak) || b.total > a.total + 13) return 0;
  if (style === '温润' && (b.other > a.other + 1 || b.total > a.total || b.first > a.first + 5)) return 0;
  const clearer = Number(!image.test(a.given));
  if (!clearer && b.theme === a.theme && !(a.peak > b.peak + 5 && b.total < a.total) &&
      (!fresh || front || !quality)) return 0;
  return 8 * clearer + 4 * (b.theme - a.theme) + quality + fit + (a.cost - b.cost) / 3;
}

// Replacing an existing first character can release its old partner.
// Keep the proposed head, then use the earliest legal continuation.
export function spaced<T extends Item>(list: T[], fixed = 5) {
  const used = new Map<string, number>(), pairs = new Set<string>();
  for (const [index, item] of list.entries()) {
    const key = [...item.sounds].sort().join('-');
    if (pairs.has(key)) return;
    pairs.add(key);
    for (const sound of new Set(item.sounds)) {
      const count = used.get(sound) ?? 0;
      if (count >= MAX_READING_USES || (index < fixed && count)) return;
      used.set(sound, count + 1);
    }
  }
  const head = list.slice(0, fixed), tail = list.slice(fixed);
  while (tail.length) {
    const recent = head.slice(1 - READING_GAP);
    const at = tail.findIndex((x) => recent.every((y) => !x.sounds.some((s) => y.sounds.includes(s))));
    if (at < 0) return;
    head.push(tail.splice(at, 1)[0]);
  }
  return head;
}

function preservesWindows(list: Item[], proposed: Item[], balance: boolean) {
  if (balance && ['masculine', 'feminine'].some((gender) => list.slice(0, 5).some((x) => x.gender === gender) &&
      !proposed.slice(0, 5).some((x) => x.gender === gender))) return false;
  for (const size of [10, 20]) {
    const delta = (f: (x: Item) => number) =>
      proposed.slice(0, size).reduce((sum, x, i) => sum + f(x) - f(list[i]), 0);
    for (const field of ['modern', 'meaning', 'phonetic', 'coherent', 'theme'] as const) {
      if (delta((x) => x[field]) < 0) return false;
    }
    if (delta((x) => Number(x.concern)) > 0 || delta((x) => x.band) > 2 || delta((x) => x.common) > 10) return false;
  }
  return true;
}

export function enrichStyle({ previous, alternatives }: StyleSupply, style: Focus, balance: boolean, ending?: PhoneticSyllable) {
  const names = [...previous, ...alternatives];
  const all = names.map((n, i) => describeStyle(n, i, style, ending));
  let list = all.slice(0, previous.length);
  const offers = [];
  for (let i = 1; i < Math.min(20, list.length); i++) {
    const a = list[i];
    for (const b of all.slice(i < 5 ? 5 : i < 10 ? 10 : previous.length)) {
      const gain = admission(a, b, style, b.id >= previous.length, i < 5);
      if (gain > 0) offers.push({ a, b, i, gain });
    }
  }
  for (const { a, b, i } of offers.sort((x, y) => y.gain - x.gain)) {
    if (list[i] !== a) continue;
    const at = list.findIndex((x) => x.given[0] === b.given[0]);
    if (at >= 0 && at !== i && at < (i < 5 ? 5 : i < 10 ? 10 : 20)) continue;
    const next = list.slice();
    if (at >= 0 && at !== i) {
      const old = list[at];
      if (old !== b && (b.coherent < old.coherent || b.theme < old.theme)) continue;
      next[at] = a;
    }
    next[i] = b;
    const valid = spaced(next);
    if (valid && preservesWindows(list, valid, balance)) list = valid;
  }
  return list.map((x) => names[x.id]);
}

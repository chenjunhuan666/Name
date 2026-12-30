import type { GeneratedName, NamingPreference } from '../../types';
import type { PhoneticSyllable } from '../naming/phonetic';
import { classicalCues } from './classicalReading';
import { familyTransition } from './familyFit';
import { extendReadingOrder, readingGroups } from './fineOrder';
import { pairContext } from './pairCatalog';
import { recommendationExposure } from './styleExposure';
import { themeFit } from './styleImagery';
import { surnameFit } from './surnameUsage';
import sample from './style-structures.json';

type Style = keyof typeof sample.byStyle;
export function structureStyle(preference?: NamingPreference): Style | undefined {
  if (preference?.styles.length !== 1 || preference.rarityPreference !== 'balanced') return;
  const [style] = preference.styles;
  if (Object.hasOwn(sample.byStyle, style)) return style as Style;
}

// Literal families for measuring repeated constructions. Never use these
// as definitions, or as evidence in the semantic or style score.
const groups = {
  品行: '礼诚德谦靖信仁义慈善孝贤恭廉正贞毅恒敬惠忠谨和恩泰',
  文思: '诗书文翰艺韬博哲睿慧思智颖敏学斐言理知儒才章雅',
  性情: '静婉柔宁安恬淑娴怡乐悦欢逸畅悠馨纯欣洁舒谐',
  时光: '晓星晨曦霁晖昕昱旭阳昊天宇晗景煜熙煦烨晔光晴明朗耀昭辰秋春夏冬',
  草木: '梓桐柏楠梅竹林桦禾薇蕊莎菲芸茜芷莲蕾菡兰萱芳萌松枫杉菁森柳蓉',
  山水: '山川溪江河海波湖源洋洲泉岳峰雨霖雪雯露云霜冰清润涵泽浩沁渊潇',
  志向: '秉志承守铭立怀念尚仰慕崇远卓达建凌晋扬飞帆翔航舟鸿鹏展凯',
  玉石: '琳琛瑾瑜琪琦璇玮钰瑞珊琼珂瑶珺珍瑛',
  姿仪: '奕楚嘉佳俊美婷仪曼媛妍倩绮娜秀姿丽俏',
  家世: '家世宗孟庭祖国邦'
};
const tags = new Map(Object.entries(groups).flatMap(([tag, chars]) => [...chars].map((c) => [c, tag] as const)));
export function structureKeys([a, b]: string) {
  const left = tags.get(a), right = tags.get(b);
  return [...(right ? [a + '·' + right] : []), ...(left ? [left + '·' + b] : [])];
}

function counts(items: string[]) {
  const table = new Map<string, number>();
  for (const item of items) table.set(item, (table.get(item) ?? 0) + 1);
  return (value: string) => table.get(value) ?? 0;
}

// V32 first five on 20 disjoint surnames. Store only the sorted spellings.
const byStyle = new Map<Style, ReturnType<typeof frequencies>>();
function frequencies(style: Style) {
  const names = sample.byStyle[style].match(/../gu) ?? [];
  const first = counts(names.map((s) => s[0])), last = counts(names.map((s) => s[1]));
  const single = counts(names.flatMap((s) => [...s])), pattern = counts(names.flatMap(structureKeys));
  const seen = counts(names);
  const other = counts(Object.entries(sample.byStyle).flatMap(([key, row]) => key === style ? [] : row.match(/../gu) ?? []));
  return (given: string) => {
    const [a, b] = given;
    const exposure = style === '中性' || style === '自然' || style === '儒雅' ? recommendationExposure(style, given) : 0;
    const templates = structureKeys(given).reduce((s, key) => s + pattern(key), 0);
    const cost = 0.22 * exposure + 0.42 * (first(a) + last(b)) + 0.45 * templates +
      1.5 * seen(given) + 0.16 * (single(a) + single(b));
    return { exposure, cost, seen: seen(given), other: other(given), templates, first: first(a), last: last(b),
      peak: Math.max(single(a), single(b)), total: single(a) + single(b) };
  };
}

export function frequency(style: Style, given: string) {
  if (!byStyle.has(style)) byStyle.set(style, frequencies(style));
  return byStyle.get(style)!(given);
}

const available: Record<string, number> = sample.neutral;
export function neutralAnchors(head: GeneratedName[]) {
  const sorted = head.map((n) => n.givenName).sort((a, b) => frequency('中性', b).cost - frequency('中性', a).cost);
  return new Set([head[0].givenName, ...sorted.slice(2)]);
}

// Strict nonnegative lower bound of neutralSearchCost computable before verify().
export function neutralSearchLowerBound(
  givenName: string,
  anchors: ReadonlySet<string>,
  modernUpper: number,
  phonetic: number,
  meaningUpper = 100,
) {
  if (anchors.has(givenName)) return 0;
  const { seen, exposure } = frequency('中性', givenName);
  return 11 + Math.min(32, seen * 5 + exposure * 0.4 + (available[givenName] ?? 0) * 0.4) +
    4 * Math.max(0, 96 - modernUpper) + 2 * Math.max(0, 94 - meaningUpper) + 0.5 * Math.max(0, 98 - phonetic);
}

// Reopen the most congested slots while keeping the lead. Only add costs
// after ordinary admission so lazy upper bounds remain valid.
export function neutralSearchCost(name: GeneratedName, anchors: ReadonlySet<string>) {
  if (anchors.has(name.givenName)) return 0;
  const { modern = 0, meaning, phonetic } = name.scoreBreakdown;
  const { seen, exposure } = frequency('中性', name.givenName);
  return 11 + Math.min(32, seen * 5 + exposure * 0.4 + (available[name.givenName] ?? 0) * 0.4) +
    4 * Math.max(0, 96 - modern) + 2 * Math.max(0, 94 - meaning) + 0.5 * Math.max(0, 98 - phonetic);
}

export function profile(name: GeneratedName, id: number, style: Style, ending?: PhoneticSyllable) {
  const [a, b] = name.characters;
  const given = name.givenName;
  const { modern = 0, meaning, phonetic } = name.scoreBreakdown;
  const gender = pairContext.expression(a.char, b.char);
  const fit = surnameFit(name.surname, a.char, b.char).total;
  const family = Math.min(1.5, Math.max(-1, fit));
  const cadence = familyTransition(ending, a, b, 0, gender === 'masculine', true).relative;
  const theme = themeFit(a, b, style);
  const coherent = Number(name.semanticAssessment?.roleRelation === 'coherent');
  const { spoken, context } = classicalCues(name);
  const concern = spoken || context;
  const { exposure, cost, seen, other, templates, peak, total, first, last } = frequency(style, given);
  const merit = 5 * modern + 1.85 * meaning + 0.5 * phonetic + 4 * (coherent + theme) +
    5 * family + 1.2 * cadence - 0.56 * cost;
  const rare = Number(!seen && exposure < 20 && (available[given] ?? 0) <= 15 &&
    modern >= 92 && phonetic >= 95 && meaning >= 90 && !concern);
  const neutral = 6 * modern + 1.6 * Math.min(97, meaning) + 0.55 * phonetic + 5 * coherent + 3 * family +
    cadence - 0.34 * cost + 12 * rare - 15 * Number(concern) - 10 * Number(modern < 90);
  return { id, given, modern, meaning, phonetic, gender, fit, transition: family + cadence, coherent, concern, cost, exposure, seen, other, theme, first, last,
    merit, rare, neutral, cadence, templates, peak, total, sounds: readingGroups([name])[0] };
}

type Item = ReturnType<typeof profile>;
type List = Item[];
const sum = (list: List, get: (n: Item) => number) => list.slice(0, 5).reduce((s, item) => s + get(item), 0);
const modern = (x: Item) => x.modern, meaning = (x: Item) => x.meaning;
const intersects = (a: Item, b: Item) => a.sounds.some((s) => b.sounds.includes(s));

function swap(list: List, i: number, j: number, wide: boolean, keep = 5, protectNeutral = false) {
  const next = list.slice();
  [next[i], next[j]] = [next[j], next[i]];
  const head = next.slice(0, 10);
  if (head.every((x, k) => k === i || !intersects(x, next[i]))) {
    const order = extendReadingOrder(head.map((_, k) => k), next.map((x) => x.sounds), 9);
    if (order) return order.map((k) => next[k]);
  }
  if (!wide) return;
  // Preserve the proposed prefix. Fill the rest with the earliest legal
  // reading, rejecting the entire swap if any suffix gets stuck.
  const fixed = next.slice(0, keep), tail = next.slice(keep);
  if (fixed.some((x, k) => k !== i && intersects(x, fixed[i]))) return;
  while (tail.length) {
    const recent = fixed.slice(-9);
    // A sound conflict can indirectly promote an overused name from
    // beyond the shortlist. Screen those additional admissions too.
    const edge = fixed.length < 10 ? 10 : 20;
    const at = tail.findIndex((x) => {
      if (!recent.every((y) => !intersects(x, y))) return false;
      if (!protectNeutral || fixed.length >= edge) return true;
      const original = list.indexOf(x);
      if (original >= 5 && original < edge) return true;
      return !x.concern && x.modern >= 90 && x.meaning >= 90 && x.phonetic >= 95 &&
        x.exposure < 15 && x.seen <= 2;
    });
    if (at < 0) return;
    fixed.push(tail.splice(at, 1)[0]);
  }
  return fixed;
}

function balancePatterns(list: List, style: Style, balance: boolean) {
  const wide = style === '儒雅' || style === '自然';
  const swaps: { i: number; j: number; gain: number }[] = [];
  for (let i = 0; i < 5; i++) for (let j = 5; j < (wide ? list.length : Math.min(10, list.length)); j++) {
    const a = list[i], b = list[j];
    // An unrestricted list balances different gender expressions. Retain
    // both the slot's expression and its surname transition.
    if (balance && b.transition < a.transition) continue;
    if (b.seen > a.seen || b.exposure > 25 || b.cost > a.cost - 6 ||
        b.modern < Math.max(91, a.modern - 1) || b.meaning < Math.max(90, a.meaning - 1) ||
        b.phonetic < Math.max(94, a.phonetic - 2) || b.concern || b.fit < -0.5 || b.coherent < a.coherent ||
        (a.gender !== b.gender && (balance || b.gender === 'neutral'))) continue;
    if (wide ? a.cost < 14 || b.fit < 0.1 || (!b.theme && style === '自然') : b.other > a.other) continue;
    // A weaker theme needs a compensating surname match and an explicit
    // literary or character cue. Frequency alone cannot justify both losses.
    if (b.theme < a.theme && !(style === '儒雅' && b.fit >= a.fit && b.theme === a.theme - 1 &&
        [...b.given].some((c) => ['文思', '品行'].includes(tags.get(c) ?? '')))) continue;
    if (!i && (a.gender !== b.gender || b.modern < a.modern || b.meaning < a.meaning || b.phonetic < a.phonetic)) continue;
    const gain = b.merit - a.merit - 0.09 * (j - 5);
    if (gain > 0) swaps.push({ i, j, gain });
  }
  let order = list;
  for (const { i, j } of swaps.sort((a, b) => b.gain - a.gain)) {
    if (order[i] !== list[i]) continue;
    const at = order.indexOf(list[j]);
    if (at < 5) continue;
    const next = swap(order, i, at, wide);
    if (next && sum(next, modern) >= sum(list, modern) && sum(next, meaning) >= sum(list, meaning)) order = next;
  }
  return order;
}

function neutralOrder(list: List, candidates: List) {
  const head = list.slice(0, 5);
  const lead = candidates.findIndex((n) => n.given === head[0].given);
  if (lead < 0) return;
  const start = lead ? swap(candidates, 0, lead, true) : candidates;
  if (!start) return;
  let best: List | undefined;
  const value = (x: Item) => x.neutral;
  function consider(next: List) {
    const delta = (fn: (x: Item) => number) => sum(next, fn) - sum(head, fn);
    const d = delta(modern), m = delta(meaning), seen = delta((n) => n.seen), rare = delta((n) => n.rare);
    if (sum(next, value) <= sum(best ?? head, value) || d < -1 || m < -1 || d + m < -1 ||
        delta((n) => n.phonetic) < -3 || delta((n) => n.coherent) < 0 ||
        seen > 0 || delta((n) => n.exposure) > 10) return;
    // Either add a supported underrepresented spelling, or require both
    // better aesthetics and a clear drop in concentration.
    if (rare <= 0 && (rare < 0 || d < 1 || m < 0 || seen >= -4 || delta((n) => n.cost) >= -12)) return;
    const top = next.slice(0, 5);
    if (head.some((a) => a.modern >= 92 && !a.concern && a.seen <= 1 && !top.some((b) => b.given === a.given))) return;
    if (top.every((b) => (b.modern >= 91 && b.meaning >= 89 && !b.concern) || head.some((a) => a.given === b.given))) {
      best = next;
    }
  }
  consider(start);
  let current = start;
  const swaps = start.slice(1, 5).flatMap((a) => start.slice(5).flatMap((b) =>
    b.neutral > a.neutral && b.modern >= 92 && b.meaning >= 90 && b.phonetic >= 94 && !b.concern && b.fit >= -0.5
      ? [{ a, b, gain: b.neutral - a.neutral }] : []));
  for (const { a, b } of swaps.sort((a, b) => b.gain - a.gain)) {
    const i = current.indexOf(a), j = current.indexOf(b);
    if (i >= 5 || j < 5) continue;
    const next = swap(current, i, j, true);
    if (next) { current = next; consider(next); }
  }
  return best;
}

// Every proposed order uses indices from exactly one source. The second
// search is compared against the same frozen V32 window as the first.
export function structurePlan(names: GeneratedName[], order: number[], style: Style, balance: boolean,
  ending?: PhoneticSyllable, reference?: GeneratedName[]) {
  if (order.length < 5) return { order, value: -Infinity };
  const list = order.map((id) => profile(names[id], id, style, ending));
  if (style !== '中性') return { order: balancePatterns(list, style, balance).map((n) => n.id), value: 0 };
  const baseline = reference?.map((n, i) => profile(n, i, style, ending)) ?? list;
  const best = neutralOrder(baseline, list);
  return { order: best?.map((n) => n.id) ?? order, value: best ? sum(best, (x) => x.neutral) : -Infinity };
}

// V34 reviews the winning V33 list only. The counts are occurrences in the
// independent calibration sample, never scores inferred from a user's vote.
const scenery = /[霁曦晨雪云天星昱辰帆山川江洋海河雨春夏秋冬昕日旭阳林草木森柳岚湖莎彤月荷霖燕夕霓露桐桦菡莲蕊莺芷花萱杉菲竹蕾泉溪霏虹冰涛润芸松映晖晴晶]/u;
const warmth = /[和宁安舒悦怡清柔惠善恩暖润恬静婉妍馨淑如欣慈谦娴琬]/u;

export function reviewsStyle(style?: string) {
  return style === '自然' || style === '温润' || style === '中性';
}

function reviewGain(a: Item, b: Item, style: Style, balance: boolean, rank: number) {
  if (b.concern || b.fit < -0.5 || b.coherent < a.coherent ||
      b.modern < Math.max(91, a.modern) || b.meaning < Math.max(style === '中性' ? 88 : 89, a.meaning) ||
      b.phonetic < Math.max(94, a.phonetic) || (b.gender !== a.gender && (balance || b.gender === 'neutral'))) return 0;
  const quality = 3 * (b.modern - a.modern) + Math.min(2, 1.5 * (b.meaning - a.meaning)) +
    0.4 * (b.phonetic - a.phonetic) + 3 * (b.coherent - a.coherent) + 1.5 * (b.fit - a.fit) + b.cadence - a.cadence;
  const relief = a.total - b.total;
  if (style === '中性') {
    if (b.modern < 92) return 0;
    if (a.peak >= 20 && b.peak < a.peak && relief > 4 && b.exposure <= a.exposure + 6 &&
        b.seen <= a.seen && b.meaning >= 90 && b.fit >= -0.25) return quality + 0.3 * relief - 0.1 * rank;
    // Protect uncommon good options. A new spelling has to improve at
    // least one score and cannot simply recycle another common name.
    if ((b.modern === a.modern && b.meaning === a.meaning) || b.exposure > 9 || b.seen > Math.max(2, a.seen) ||
        (a.modern >= 92 && a.exposure < 10 && (b.seen > a.seen || b.exposure > a.exposure)) ||
        (a.modern >= 90 && (b.fit < a.fit - 1 || (b.fit < 0 && b.meaning >= 90)))) return 0;
    return quality + 3 * Math.max(0, 93 - a.modern) + 0.05 * relief + 0.2 * (a.exposure - b.exposure) +
      1.2 * (a.seen - b.seen) - 0.03 * rank;
  }
  if (a.peak < 14 || b.peak >= a.peak || relief < 4 || b.seen > a.seen + 2 || b.templates > a.templates + 3) return 0;
  if (style === '自然') {
    if (!scenery.test(b.given) || (a.peak < 18 && !a.seen) || b.seen > a.seen || b.other > a.other + 5 ||
        b.exposure > Math.max(a.exposure + 6, a.peak >= 25 && b.theme >= a.theme ? 60 : 8) ||
        (b.theme < a.theme && b.fit < 0)) return 0;
  } else if (b.peak >= 14 || b.other > a.other + 2 || (b.theme < a.theme && !warmth.test(b.given))) return 0;
  return 0.4 * relief + quality + 2 * (b.theme - a.theme) + 0.25 * (a.templates - b.templates) +
    0.5 * (a.seen - b.seen) - 0.12 * (rank - 5);
}

function reviewNeutralTen(list: List) {
  const offers = [];
  for (let i = 5; i < Math.min(10, list.length); i++) {
    const a = list[i];
    if (a.modern >= 92) continue;
    for (let j = 10; j < Math.min(30, list.length); j++) {
      const b = list[j];
      if (b.modern < 92 || b.meaning < Math.max(a.meaning, 90) || b.phonetic < Math.max(a.phonetic, 95) ||
          b.coherent < a.coherent || b.concern || b.fit < 0 || b.seen || b.exposure > 5 || (available[b.given] ?? 0) > 10) continue;
      const gain = 4 * (b.modern - a.modern) + 1.5 * (b.meaning - a.meaning) + b.fit +
        0.3 * (a.total - b.total) + 0.08 * (a.exposure - b.exposure) - 0.12 * (j - 10);
      if (gain > 0) offers.push({ i, j, gain });
    }
  }
  for (const { i, j } of offers.sort((a, b) => b.gain - a.gain)) {
    const next = swap(list, i, j, true, 10, true);
    if (next) return next;
  }
  return list;
}

export function refineStyleChoices(names: GeneratedName[], order: number[], style: Style, balance: boolean,
  ending?: PhoneticSyllable) {
  if (!reviewsStyle(style) || order.length <= 5) return order;
  const list = order.map((id) => profile(names[id], id, style, ending));
  const offers = [];
  // Never move the lead. Compare a single substitution and compatible
  // pairs, always using the original identities after the tail is re-sorted.
  for (let i = 1; i < 5; i++) for (let j = 5; j < list.length; j++) {
    const gain = reviewGain(list[i], list[j], style, balance, j);
    if (gain > 0) offers.push({ i, j, gain, theme: list[j].theme - list[i].theme });
  }
  let best = list, value = 0;
  for (const [index, a] of offers.entries()) {
    const first = swap(list, a.i, a.j, true, 5, style === '中性');
    if (!first) continue;
    if (a.theme >= -1 && a.gain > value) { best = first; value = a.gain; }
    for (let pos = index + 1; pos < offers.length; pos++) {
      const b = offers[pos];
      if (a.i === b.i || a.j === b.j || a.theme + b.theme < -1 || a.gain + b.gain <= value) continue;
      const next = swap(first, b.i, first.indexOf(list[b.j]), true, 5, style === '中性');
      if (next) { best = next; value = a.gain + b.gain; }
    }
  }
  return (style === '中性' ? reviewNeutralTen(best) : best).map((x) => x.id);
}

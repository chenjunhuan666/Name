import type { GeneratedName } from '../../types';
import type { PhoneticSyllable } from '../naming/phonetic';
import { classicalCues } from './classicalReading';
import { familyTransition } from './familyFit';
import { extendReadingOrder, readingGroups } from './fineOrder';
import { pairContext } from './pairCatalog';
import { READING_GAP } from './selectNames';
import { recommendationExposure, type ExposureStyle } from './styleExposure';
import { themeFit } from './styleImagery';
import { surnameFit } from './surnameUsage';

const SHORTLIST = 5;
const landscape = /[山川江河湖海泉溪洲林森木柏桦竹花草薇蕾兰莲雪霜露霁雨云霞虹雯月星晨昕晖晗晴风春夏秋冬帆舟]/u;

function profile(name: GeneratedName, style: ExposureStyle, ending?: PhoneticSyllable) {
  const [a, b] = name.characters;
  const { modern = 0, meaning, phonetic } = name.scoreBreakdown;
  const gender = pairContext.expression(a.char, b.char);
  const family = Math.min(1.5, surnameFit(name.surname, a.char, b.char).total);
  const cadence = familyTransition(ending, a, b, 0, gender === 'masculine', true).relative;
  const theme = themeFit(a, b, style);
  const image = Number(style === '自然' && landscape.test(name.givenName));
  const coherent = Number(name.semanticAssessment?.roleRelation === 'coherent');
  const { spoken, context } = classicalCues(name);
  const exposure = recommendationExposure(style, name.givenName);
  const merit = modern * (style === '中性' ? 8 : 5) + 2 * (meaning - 90) + (phonetic - 100) / 2 +
    2 * Math.max(-1, family) + 1.5 * cadence + 9 * theme + 2 * image + 2 * coherent -
    (gender === 'neutral' && style !== '中性' ? 1.5 : 0);
  return { given: name.givenName, gender, modern, meaning, phonetic, family, cadence, theme, image,
    coherent, concern: spoken || context, exposure, merit };
}

type Profile = ReturnType<typeof profile>;

function summarize(top: Profile[], style: ExposureStyle) {
  const sum = (value: (n: Profile) => number) => top.reduce((total, n) => total + value(n), 0);
  const modern = sum((n) => n.modern), meaning = sum((n) => n.meaning), phonetic = sum((n) => n.phonetic);
  const theme = sum((n) => n.theme);
  // Judge the whole window against the original. A single excellent pair
  // must not make up for multiple weak names. Break ties in favour of V31.
  const merit = modern * (style === '中性' ? 10 : 6) + 2.5 * meaning + phonetic / 2 + 11 * theme +
    6 * top[0].modern + sum((n) => 3 * (n.image + n.coherent) + 2 * n.family + n.cadence -
      1.1 * Math.min(80, n.exposure) - (n.modern < 90 ? 8 : 0) - (n.concern ? 10 : 0));
  return { top, modern, meaning, phonetic, theme, merit };
}

type Window = ReturnType<typeof summarize>;
function eligible(before: Window, next: Window, style: ExposureStyle) {
  const a = before.top[0], b = next.top[0];
  return b.modern >= a.modern - 2 && b.meaning >= a.meaning - 4 && b.theme >= a.theme &&
    next.modern >= before.modern - 2 && next.phonetic >= before.phonetic - 4 && next.theme >= before.theme - 1 &&
    next.meaning >= before.meaning - (style === '中性' ? 1 : 8) &&
    next.modern + next.meaning >= before.modern + before.meaning - 8 &&
    next.top.every((n) => (!n.concern && n.modern >= 90) || before.top.some((x) => n.given === x.given));
}

function proposals(profiles: Profile[], style: ExposureStyle, balance: boolean) {
  const swaps: { i: number; j: number; gain: number }[] = [];
  for (let i = 0; i < SHORTLIST; i++) for (let j = SHORTLIST; j < profiles.length; j++) {
    const a = profiles[i], b = profiles[j];
    const frequent = a.exposure >= 12 && b.exposure < 0.6 * a.exposure;
    if (b.concern || b.modern < 90 || b.meaning < Math.min(90, a.meaning) ||
        b.phonetic < Math.min(95, a.phonetic) || b.family < -0.5 ||
        (balance && a.gender !== b.gender) ||
        (style !== '中性' && b.gender === 'neutral' && a.gender !== 'neutral')) continue;
    if (b.modern < a.modern - (frequent ? 3 : 1) || b.meaning < a.meaning - (frequent ? 10 : 2) ||
        b.theme < a.theme - Number(frequent) || b.exposure >= (style === '中性' ? 36 : 24)) continue;
    const gain = b.merit - a.merit + Math.min(42, (a.exposure - b.exposure) * 0.8) - 0.08 * (j - SHORTLIST);
    if (gain > 0) swaps.push({ i, j, gain });
  }
  return swaps.sort((a, b) => b.gain - a.gain);
}

// Each plan is a permutation of ONE complete list. Keep the intermediate
// plans too, since a subsequent exchange may exceed the quality allowance.
export function diversityPlans(names: readonly GeneratedName[], initial: number[], style: ExposureStyle,
  balance: boolean, ending?: PhoneticSyllable) {
  if (initial.length < SHORTLIST) return [];
  const profiles = initial.map((i) => profile(names[i], style, ending));
  const sounds = readingGroups(names);
  let order = initial.map((_, i) => i);
  function plan() {
    const top = order.slice(0, SHORTLIST).map((i) => profiles[i]);
    return { order: order.map((i) => initial[i]), window: summarize(top, style) };
  }
  const plans = [plan()];
  for (const { i, j } of proposals(profiles, style, balance)) {
    const at = order.indexOf(j);
    if (order[i] !== i || at < SHORTLIST) continue;
    const next = order.slice();
    [next[i], next[at]] = [next[at], next[i]];
    const readings = next.map((id) => sounds[initial[id]]);
    const head = readings.slice(0, READING_GAP);
    if (head.some((v, k) => k !== i && v.some((s) => head[i].includes(s)))) continue;
    const full = extendReadingOrder(head.map((_, k) => k), readings, READING_GAP - 1);
    if (!full) continue;
    order = full.map((k) => next[k]);
    plans.push(plan());
  }
  return plans;
}

export function bestDiversityPlan(original: ReturnType<typeof diversityPlans>, reserve: ReturnType<typeof diversityPlans>,
  style: ExposureStyle) {
  const baseline = original[0];
  let best = { ...baseline, reserve: false };
  for (const plans of [original, reserve]) for (const plan of plans) {
    if (plan.order.length < baseline.order.length || plan.window.merit <= best.window.merit ||
        !eligible(baseline.window, plan.window, style)) continue;
    best = { ...plan, reserve: plans === reserve };
  }
  return best;
}

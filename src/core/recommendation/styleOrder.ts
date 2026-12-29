import type { GeneratedName, NamingCharacter, NamingPreference, NamingStyle } from '../../types';
import type { PhoneticSyllable } from '../naming/phonetic';
import { extendReadingOrder, readingGroups } from './fineOrder';
import { pairContext } from './pairCatalog';
import { READING_GAP } from './selectNames';
import { themeFit } from './styleImagery';
import { styleEvidence } from './styleQuality';
import { surnameFit } from './surnameUsage';
import { wholeStyleFit } from './wholeStyle';
import { refineClassicalOrder } from './classicalReading';

const SHORTLIST = 5;
const MODERN_FLOOR = 90;
const MAX_LOSS = 3;

// A disposition is a stronger cue than a pleasant feeling. A second
// complementary gloss contributes less than the main one.
function gentleReading({ meaning }: NamingCharacter) {
  if (/温和|温柔|和顺|温润|柔美|柔和|安宁|仁慈|慈爱|平和|安静|恬静|谦和|仁爱|平安|和谐|善良|包容/u.test(meaning)) return 2;
  return Number(/滋润|安泰|喜悦|舒适|愉悦|欢欣|恩惠|微笑|恬淡|和睦|友善|情深|温暖/u.test(meaning));
}

function distinction(name: GeneratedName, style: NamingStyle, distance: number) {
  const [a, b] = name.characters;
  if (style === '温润') {
    const x = gentleReading(a), y = gentleReading(b);
    return 4 * Math.max(x, y) + 2 * Math.min(x, y);
  }
  if (style === '古典') return 0;
  const gender = pairContext.expression(a.char, b.char);
  const simple = wholeStyleFit('简约', a, b, gender) !== undefined;
  const both = a.styleTags.includes(style) && b.styleTags.includes(style);
  let evidence = 1.2 * (Number(a.styleTags.includes(style)) + Number(b.styleTags.includes(style)));
  if (style === '简约') evidence = Math.min(4, (16 - (a.strokes ?? 8) - (b.strokes ?? 8)) * 0.7);
  if (style === '书卷') evidence = both ? 2 : 0;
  if (style === '自然' || style === '儒雅') evidence = 1.7 * themeFit(a, b, style);
  // A versatile pair has less reason to lead several lists. The comparison
  // uses the pair's own evidence and never depends on previous requests.
  return evidence - 1.4 * Math.min(6, distance) - (gender === 'neutral' ? 4 : 0)
    - (simple && style !== '简约' ? 2 : 0) - (name.classic ? 2.5 : 0);
}

function profile(name: GeneratedName, style: NamingStyle) {
  const [a, b] = name.characters;
  const { modern = 0, phonetic, meaning } = name.scoreBreakdown;
  const fit = surnameFit(name.surname, a.char, b.char).total;
  const family = Math.max(-1, Math.min(1.5, fit));
  const { distance } = styleEvidence(a, b, style, !!name.classic, undefined, family);
  const match = distinction(name, style, distance);
  const reading = modern + Math.min(1.5, (meaning - 90) / 5) - Math.max(0, 98 - phonetic) / 4 + 6 * family;
  const onlyGentle = style === '儒雅' && themeFit(a, b, '温润') && !themeFit(a, b, style);
  return {
    modern, phonetic, meaning, fit, family, match, distance,
    citation: name.classic ? (name.classic.level === 'A' ? 2 : 1) : 0,
    gender: pairContext.expression(a.char, b.char),
    merit: reading + 2 * family,
    lead: reading + 1.5 * match - (onlyGentle ? 4 : 0),
  };
}

type Profile = ReturnType<typeof profile>;

function eligible(a: Profile, b: Profile, style: NamingStyle) {
  return b.modern >= MODERN_FLOOR && b.phonetic >= Math.min(a.phonetic, 95) &&
    b.meaning >= Math.min(a.meaning, 86) && (style !== '古典' || b.citation >= a.citation);
}

// Choose exchanges using independent evidence, without changing scores.
// A weak reading gets first access to the alternatives. Never fill a slot
// with a worse reading just to reach a quota.
function exchanges(head: Profile[], style: NamingStyle, balance: boolean) {
  const options: { i: number; j: number; repair: boolean; gain: number }[] = [];
  for (let i = 0; i < SHORTLIST; i++) for (let j = SHORTLIST; j < head.length; j++) {
    const a = head[i], b = head[j];
    if (!eligible(a, b, style) || (balance && a.gender !== b.gender)) continue;
    if (style === '古典' && ((b.fit < 0.2 && a.fit > b.fit) || b.fit + 1.25 < a.fit)) continue;
    const difference = b.merit - a.merit;
    const repair = a.modern < MODERN_FLOOR;
    let gain: number;
    if (repair) {
      gain = (MODERN_FLOOR - a.modern) * 3 + difference + b.match * 0.35 - (j - SHORTLIST) * 0.4;
    } else if (style === '温润') {
      if (b.match <= a.match || b.modern < a.modern - MAX_LOSS) continue;
      gain = difference + b.match - a.match - 1.5;
    } else {
      if (!i || b.modern < a.modern - 1 || b.family <= a.family + 0.35 || b.match < a.match ||
          (b.gender === 'neutral' && a.gender !== 'neutral')) continue;
      gain = difference + Math.min(4, b.match - a.match) - 1 - 0.35 * (j - i);
    }
    if (repair || gain > 0) options.push({ i, j, repair, gain });
  }
  return options.sort((a, b) => Number(b.repair) - Number(a.repair) || b.gain - a.gain);
}

function firstWindow(names: readonly GeneratedName[], preference?: NamingPreference) {
  let order = names.map((_, i) => i);
  const style = preference?.styles.length === 1 ? preference.styles[0] : undefined;
  if (!style || style === '中性' || names.length < 2) return order;
  const sounds = readingGroups(names);
  const head = names.slice(0, READING_GAP).map((name) => profile(name, style));
  function swap(i: number, j: number) {
    const next = order.slice(0, READING_GAP);
    [next[i], next[j]] = [next[j], next[i]];
    const complete = extendReadingOrder(next, sounds, SHORTLIST);
    if (!complete) return false;
    order = complete;
    return true;
  }
  const moved = new Set<number>();
  for (const { i, j } of exchanges(head, style, preference?.genderExpression === 'neutral')) {
    if (moved.has(i) || moved.has(j) || !swap(i, j)) continue;
    moved.add(i);
    moved.add(j);
  }
  const current = head[order[0]];
  if (style === '古典' && current.modern >= MODERN_FLOOR) return order;
  const rivals = order.slice(1, SHORTLIST).sort((i, j) => head[j].lead - head[i].lead);
  for (const i of rivals) {
    const other = head[i];
    if (other.modern < current.modern && other.meaning <= current.meaning && other.distance >= current.distance) continue;
    if (other.modern >= current.modern - MAX_LOSS && eligible(current, other, style) &&
        other.lead > current.lead + 1.25 && swap(0, order.indexOf(i))) break;
  }
  return order;
}

export function planStyleOrder(names: readonly GeneratedName[], preference?: NamingPreference, classicalReading = false,
  review?: { ending?: PhoneticSyllable }) {
  const order = firstWindow(names, preference);
  return classicalReading && preference?.styles.length === 1 && preference.styles[0] === '古典'
    ? refineClassicalOrder(names, order, preference.genderExpression === 'neutral',
      preference.rarityPreference === 'balanced' ? review : undefined) : order;
}

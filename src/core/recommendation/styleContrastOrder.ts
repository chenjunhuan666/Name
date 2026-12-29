import type { GeneratedName } from '../../types';
import type { PhoneticSyllable } from '../naming/phonetic';
import { describeStyle, images, spaced } from './styleEnrichment';

type Style = keyof typeof images;
type Entry = ReturnType<typeof describeStyle> & { image: number; qualified: number };
type Swap = { i: number; j: number; incoming: Entry; outgoing: Entry };

// Frequency is measured on a separate surname sample. "other" counts
// occurrences in other styles, not queries by this user.
function value(slots: Swap[], style: Style, front: boolean) {
  const delta = (key: 'image' | 'theme' | 'other' | 'band' | 'lead' | 'templates' | 'total' |
    'last' | 'coherent' | 'modern' | 'meaning' | 'fit') =>
    slots.reduce((s, { outgoing, incoming }) => s + (incoming[key] - outgoing[key]), 0);
  const scene = style === '自然';
  const literal = delta('image'), theme = delta('theme'), other = delta('other');
  if (delta('templates') > 9) return 0;
  if (scene) {
    if (delta('band') > 3 || delta('total') > 0 || delta('last') > 10 || other > 12 ||
        (!literal && !theme && other > -6)) return 0;
  } else if ((!literal && other >= 0) || other > 5 || delta('lead') > 3 ||
      delta('band') > 10 || delta('last') > 0) return 0;
  // Give preference to names that express the requested style in both
  // spelling and meaning. A mere improvement in score cannot win a swap.
  const depth = slots.reduce((s, n) => s + n.j, 0);
  return (scene && front ? 30 : 0) + 12 * literal + 6 * theme - (scene ? 1.5 : 0.8) * other +
    delta('coherent') + 0.5 * delta('modern') + 0.25 * delta('meaning') - 0.2 * delta('total') -
    0.2 * delta('templates') - 0.12 * depth - 0.8 * delta('lead') + delta('fit');
}

function maintainsQuality(before: Entry[], after: Entry[], balanced: boolean) {
  if (balanced && ['masculine', 'feminine'].some((gender) =>
    before.slice(0, 5).some((x) => x.gender === gender) && !after.slice(0, 5).some((x) => x.gender === gender))) return false;
  for (const size of [5, 10, 20]) {
    const a = before.slice(0, size), b = after.slice(0, size);
    const delta = (f: (x: Entry) => number) => b.reduce((sum, item, i) => sum + f(item) - f(a[i]), 0);
    for (const key of ['modern', 'meaning', 'phonetic', 'coherent', 'theme', 'image', 'qualified'] as const) {
      if (delta((x) => x[key]) < 0) return false;
    }
    if (delta((x) => Number(x.concern)) > 0 || delta((x) => Number(x.modern < 93)) > 0 ||
        Math.min(...b.map((x) => x.modern)) < Math.min(...a.map((x) => x.modern))) return false;
  }
  return true;
}

// Preserve both V35 candidate sets. One move below the first five, or
// up to two compatible substitutions there, followed by a spacing check.
export function distinguishStyles(names: GeneratedName[], order: number[], style: Style,
  balanced: boolean, ending?: PhoneticSyllable) {
  if (order.length < 10) return order;
  const items = order.map((id) => {
    const x = describeStyle(names[id], id, style, ending);
    return { ...x, image: Number(images[style].test(x.given)),
      qualified: Number(x.modern >= 92 && x.meaning >= 90 && x.phonetic >= 95 && !x.concern) };
  });
  let best = order, score = 0;
  for (const end of [5, 10]) {
    const swaps: Swap[] = [];
    for (let i = end === 5 ? 1 : 5; i < end; i++) for (let j = end; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (!b.qualified || b.modern < a.modern - 2 || b.meaning < a.meaning - 3 || b.phonetic < a.phonetic - 3 ||
          b.coherent < a.coherent || b.theme < a.theme || b.image < a.image ||
          (!b.image && b.other >= a.other && b.theme === a.theme)) continue;
      if (style === '自然' ? !b.theme || b.fit < -0.4 :
        b.fit < -0.25 || (!b.image && images.自然.test(b.given))) continue;
      swaps.push({ i, j, incoming: b, outgoing: a });
    }
    const consider = (slots: Swap[]) => {
      const gain = value(slots, style, end === 5);
      if (gain <= score) return;
      const proposed = items.slice();
      for (const { i, j, incoming, outgoing } of slots) {
        proposed[i] = incoming;
        proposed[j] = outgoing;
      }
      const next = spaced(proposed, end);
      if (next && maintainsQuality(items, next, balanced)) {
        best = next.map((x) => x.id);
        score = gain;
      }
    };
    for (const [index, a] of swaps.entries()) {
      consider([a]);
      if (end === 5) for (const b of swaps.slice(index + 1)) {
        if (a.i !== b.i && a.j !== b.j) consider([a, b]);
      }
    }
  }
  return best;
}

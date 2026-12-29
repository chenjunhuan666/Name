import type { NamingCharacter } from '../../types';
import { splitPinyin } from '../naming/phonetic';

type Glyph = Pick<NamingCharacter, 'char' | 'tone' | 'pinyin' | 'strokes' | 'styleTags'>;
type Candidate = { givenName: string; scoreBreakdown?: { modern?: number } };

// Every feature uses BOTH positions. Do not learn a blacklist of glyphs,
// or interpret a frequent name or a high algorithm score as an endorsement.
function features(given: string, library: Map<string, Glyph>) {
  const [left, right] = [...given].map((c) => library.get(c));
  if (!left || !right) return [];
  const a = splitPinyin(left.pinyin), b = splitPinyin(right.pinyin);
  const values = [
    '调序/' + left.tone + right.tone,
    '起音/' + a.initial + '/' + b.initial,
    '韵尾/' + a.final + '/' + b.final,
    '起落/' + left.tone + '/' + b.final,
    '衔接/' + a.final + '/' + right.tone,
  ];
  if (left.strokes && right.strokes) {
    const gap = right.strokes - left.strokes;
    const slope = Math.abs(gap) <= 2 ? 0 : Math.sign(gap);
    values.push('字形/' + slope + '/' + Math.floor((left.strokes + right.strokes) / 6));
  }
  for (const tag of left.styleTags) if (right.styleTags.includes(tag)) values.push('共同风格/' + tag);
  return values;
}

export function learnOrder<T extends Candidate>(original: T[], characters: Glyph[], reviewed: Set<string>,
  positives: string[], negatives: string[], questions: number) {
  const ordered = original.slice();
  const estimates = new Map<string, number>();
  const promoted: string[] = [];
  const result = { ordered, promoted, estimates };
  if (questions < 2 || !positives.length || !negatives.length || !characters.length) return result;
  const library = new Map(characters.map((c) => [c.char, c]));
  const vectors = (names: string[]) => names.map((n) => features(n, library)).filter((x) => x.length);
  const liked = vectors(positives), disliked = vectors(negatives);
  if (!liked.length || !disliked.length) return result;

  // A smoothed difference of feature frequencies. A single observation
  // has bounded weight. Missing evidence contributes zero on either side.
  const rates = (samples: string[][]) => {
    const map = new Map<string, number>();
    for (const row of samples) for (const key of row) map.set(key, (map.get(key) ?? 0) + 1 / (samples.length + 2));
    return map;
  };
  const up = rates(liked), down = rates(disliked);
  for (const { givenName } of original) {
    if (reviewed.has(givenName)) continue;
    const values = features(givenName, library);
    const evidence = new Map<string, number>();
    for (const key of values) {
      const channel = key.split('/')[0];
      const weight = (up.get(key) ?? 0) - (down.get(key) ?? 0);
      // Multiple matching style tags describe one aspect of the name.
      evidence.set(channel, (evidence.get(channel) ?? 0) + weight);
    }
    // Require corroboration. One repeated tone or one tag is insufficient.
    const weights = [...evidence.values()];
    if (weights.filter((x) => Math.abs(x) > 0.05).length < 2) continue;
    const score = weights.reduce((sum, x) => sum + Math.max(-0.5, Math.min(0.5, x)), 0);
    if (Math.abs(score) >= 0.25) estimates.set(givenName, score);
  }

  // Only compare adjacent, previously unseen candidates within the first
  // twenty. A hint can move a name once and cannot override a direct vote.
  for (let i = 0; i + 1 < Math.min(20, ordered.length); i++) {
    const a = ordered[i], b = ordered[i + 1];
    if (reviewed.has(a.givenName) || reviewed.has(b.givenName)) continue;
    const x = a.scoreBreakdown?.modern, y = b.scoreBreakdown?.modern;
    if (x === undefined || y === undefined || y < Math.max(92, x - 2)) continue;
    const gap = (estimates.get(b.givenName) ?? 0) - (estimates.get(a.givenName) ?? 0);
    if (gap < 0.45) continue;
    ordered[i] = b;
    ordered[++i] = a;
    promoted.push(b.givenName);
  }
  return result;
}

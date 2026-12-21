import type { GeneratedName } from '../../types';
import { comparisonProfile } from './compareCandidates';
import { contemporarySupport, eraPenalty } from './eraContext';
import { pairContext } from './pairCatalog';
import { readLanguage } from './languageContext';
import { sharedImage } from './nameContext';

// Aggregate features only. No spelling, syllable, surname, pair identifier,
// search rank, user settings, or individual favourite enters the model.
export function preferenceFeatures(name: GeneratedName) {
  const [left, right] = name.characters;
  const a = left.char, b = right.char;
  const pair = pairContext.evidence(a, b);
  const { fit, spelling, ambiguity, support, trend, phonetic, naturalness } = comparisonProfile(name);
  const { either, ending } = contemporarySupport(a, b);
  const { link, independent } = readLanguage(name.surname, name.givenName);
  const first = pairContext.tendency(a, 'first', 'masculine', b);
  const last = pairContext.tendency(b, 'last', 'masculine', a);
  const history = pairContext.slotHistory(a, b);
  const direction = history ? Math.min(history.start, history.end) : 0.5;
  const common = left.styleTags.filter((tag) => right.styleTags.includes(tag));
  const has = (tag: typeof left.styleTags[number]) =>
    Number(left.styleTags.includes(tag)) + Number(right.styleTags.includes(tag));
  return {
    naturalness: ((naturalness ?? 90) - 90) / 8,
    pronunciation: (phonetic - 100) / 12,
    ambiguity: Math.max(Number(ambiguity), spelling),
    script: (name.scoreBreakdown.shape - 100) / 20,
    familiarity: trend / 2,
    support, direction,
    fit: fit / 2, strength: (pair?.strength ?? 0) / 3,
    affinity: pairContext.affinity(a, b),
    coverage: Math.min(2, Math.log2((pair?.surnames ?? 5) / 5)) / 2,
    era: eraPenalty(a, b, []) / 2,
    either, ending, first, last, emphasis: Math.min(first, last),
    shared: sharedImage(left, right),
    similar: common.length / Math.max(1, Math.min(left.styleTags.length, right.styleTags.length)),
    expression: independent ? Math.min(1, link / 2) : 0,
    rarity: (left.rarity + right.rarity) / 2,
    bold: has('大气'), gentle: has('温润'), scholarly: has('书卷'), simple: has('简约'),
    elegant: has('清雅'), natural: has('自然'), classic: has('古典'),
  };
}

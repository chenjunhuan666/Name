import type { GeneratedName, NamingCharacter, NamingStyle } from '../../types';
import type { PhoneticSyllable } from '../naming/phonetic';
import { contemporarySupport } from './eraContext';
import { familyTransition, recentPair, recentPairs } from './familyFit';
import { pairContext } from './pairCatalog';
import type { StyleGender } from './styleEvidence';
import { supportedPairs } from './stylePairs';

// The contemporary sample can overlap the small style samples. A spelling
// gets one opportunity, never an extra frequency vote for that overlap.
// The two positions must also have independent support in the main index.
const supplements = new Map<StyleGender, ReadonlySet<string>>();

export function additionalPairs(gender: StyleGender): ReadonlySet<string> {
  const previous = supplements.get(gender);
  if (previous) return previous;
  const selected = new Set<string>();
  const label = gender === 'masculine' ? 'male' : 'female';
  const opposite = gender === 'masculine' ? 'feminine' : 'masculine';
  for (const [a, endings] of recentPairs(gender)) for (const b of endings) {
    if (!recentPair(a, b, gender) || recentPair(a, b, opposite) || supportedPairs[opposite].get(a)?.includes(b)) continue;
    const { direct, start, end } = pairContext.genderHistory(a, b);
    if (direct || Math.min(start[label], end[label]) < 6 || contemporarySupport(a, b).either < 0.5) continue;
    if (pairContext.tendency(a, 'first', gender, b) < 0 || pairContext.tendency(b, 'last', gender, a) < 0) continue;
    selected.add(a + b);
  }
  supplements.set(gender, selected);
  return selected;
}

export function expandedStyle(style?: NamingStyle) {
  return style === '古典' || style === '大气' || style === '简约' || style === '书卷' || style === '自然';
}

// Compare the connected reading with the normal transitions for the same
// given name. Keep distinctions above the point where V25 caps its bonus.
export function familyContrast(a: NamingCharacter, b: NamingCharacter, style: NamingStyle | undefined,
  ending: PhoneticSyllable | undefined, family: number, distance = 0, hasTendencies = false) {
  const specificity = Math.min(6, distance * 0.8);
  const local = Math.max(-1, Math.min(1.5, family));
  if (!style) {
    const male = pairContext.expression(a.char, b.char) === 'masculine';
    const transition = familyTransition(ending, a, b, 0, male, true).relative;
    // Leave room for the element preference when supplied. Otherwise
    // the connected reading is the only preference specific to this request.
    return hasTendencies ? local + 0.5 * transition : 3.5 * local + transition;
  }
  // The warm and classical profiles give less weight to cadence in
  // styleEvidence. Resolve close choices using local position support.
  const strength = style === '温润' || style === '古典' ? 6 : 3.5;
  return strength * local - specificity;
}

const ornatePattern = /财富|富贵|兴旺|显贵|尊贵|权势|功名|帝王|爵位|龙腾|冠军|王妃/u;
const ornateCache = new WeakMap<NamingCharacter, number>();
function isOrnate(c: NamingCharacter): number {
  let cached = ornateCache.get(c);
  if (cached === undefined) {
    cached = Number(ornatePattern.test(c.meaning));
    ornateCache.set(c, cached);
  }
  return cached;
}

// Strict nonnegative lower bound of firstChoiceCost computable before verify().
export function firstChoiceLowerBound(
  a: NamingCharacter,
  b: NamingCharacter,
  modernUpper: number,
  phonetic: number,
  meaningUpper = 100,
  coherenceLower = 0,
) {
  const reading = Math.max(0, 96 - modernUpper) / 2 + Math.max(0, 97 - phonetic) / 5;
  const display = isOrnate(a) + isOrnate(b);
  return Math.min(7, reading + Math.max(0, 92 - meaningUpper) / 6 + coherenceLower + display * 1.5);
}

// Apply only after verification. This nonnegative cost cannot cause an
// unevaluated candidate to outrank its bound, or change the published score.
export function firstChoiceCost(name: GeneratedName) {
  const { modern = 0, phonetic, meaning } = name.scoreBreakdown;
  const reading = Math.max(0, 96 - modern) / 2 + Math.max(0, 97 - phonetic) / 5;
  const relation = name.semanticAssessment?.roleRelation;
  const coherence = relation === 'coherent' ? 0 : relation === 'neutral' ? 1 : 2;
  const [a, b] = name.characters;
  const display = isOrnate(a) + isOrnate(b);
  const historical = name.classic && /祭祀|祀事|祀典|丧葬|殡葬|既没|既殁|亡故|殉葬|哀悼/u.test(name.classic.text);
  if (historical) return 7;
  return Math.min(7, reading + Math.max(0, 92 - meaning) / 6 + coherence + display * 1.5);
}

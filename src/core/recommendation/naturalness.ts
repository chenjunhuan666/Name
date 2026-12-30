import { MODERN_AESTHETIC_SCORE } from '../../config/namingScore';
import type { GeneratedName, NamingCharacter, SemanticPairAssessment } from '../../types';
import { calculateModernScore } from '../naming/scorer';
import { eraPenalty } from './eraContext';
import { surnameEnding } from './conversation';
import { readLanguage } from './languageContext';
import { assessNameContext } from './nameContext';
import { assessNameUsage } from './nameUsage';
import { surnameFit } from './surnameUsage';
import { defaultWeights } from '../scoreWeights';

type Context = ReturnType<typeof assessNameContext>;

export const NATURAL_REFERENCE = MODERN_AESTHETIC_SCORE.base + MODERN_AESTHETIC_SCORE.naturalBonus;

// The score answers "how does this full name read today?". Keep it stable
// across modes, previews, user weights, favourites and neighbouring names.
// The selector can relax a preference without rewriting the score.
export function assessNaturalness(name: GeneratedName, surnameChar?: NamingCharacter, conversationScoring = false) {
  return assessNameReading(name, surnameChar, conversationScoring).naturalness;
}

export interface ReadingHints {
  language?: ReturnType<typeof readLanguage>;
  context?: Context;
  family?: { total: number; bonus: number };
  era?: number;
  phrase?: boolean;
}

export function assessNameReading(
  name: GeneratedName,
  surnameChar?: NamingCharacter,
  conversationScoring = false,
  hints?: ReadingHints,
) {
  const { surname, givenName, characters: [first, last] } = name;
  const language = hints?.language ?? readLanguage(surname, givenName);
  const ending = conversationScoring ? surnameEnding(name) : name.pinyin.split(' ').at(-3);
  const context = hints?.context ?? assessNameContext(surname, first, last, surnameChar, { reading: language, ending, conversationScoring });
  const family = hints?.family ?? surnameFit(surname, first.char, last.char);
  const era = hints?.era ?? eraPenalty(first.char, last.char, []);
  // Explicit previews can contain a phrase rejected in automatic mode.
  // Keep the existing safety decision visible even for a requested pair.
  const phrase = hints?.phrase ?? (assessNameUsage(surname, givenName, name.characters, language)?.kind === 'phrase');
  const base = name.scoreBreakdown.modern ?? MODERN_AESTHETIC_SCORE.base;
  const { pairing, semantic, periodCost, expression, fit } = contextEffects(context, family.total, era, phrase);
  const { wholeName, emphasis, redundancy, affinity } = context;
  const prior = NATURAL_REFERENCE + (base - NATURAL_REFERENCE) / 3;
  const score = Math.round(Math.min(MODERN_AESTHETIC_SCORE.maximum,
    Math.max(MODERN_AESTHETIC_SCORE.minimum, prior + pairing - semantic - periodCost)));
  // Keep the decisions with the score. Both the dimension summary and the
  // detailed explanation use these same observations, including weak cues.
  const notes: Partial<Record<'surname' | 'echo' | 'voice' | 'expression' | 'position' |
    'emphasis' | 'repeated' | 'period' | 'order' | 'fit', string>> = {};
  if (wholeName >= 1) notes.surname = '连姓后有意象重复或词语连读的倾向';
  if (context.echo) notes.echo = '姓和末字收音相近，连叫全名时有押韵感';
  const strongest = context.conversation?.strongest ?? context.calling;
  if (strongest && strongest.strength >= 0.5 && strongest.strength >= expression) {
    notes.voice = strongest.detail;
  } else if (expression >= 2) notes.expression = '日常表达的读法较突出';
  else if (context.language.position >= 2) notes.position = '这两个字在这个位置更常见于日常表达';
  if (emphasis >= 1) notes.emphasis = '两字都在突出相近的寓意，连读时稍显用力';
  else if (redundancy >= 1.5) notes.repeated = '两字表达的意思有些重复';
  if (periodCost >= 6) notes.period = '相似搭配集中在特定年代';
  if (affinity > 0.25) notes.order = '从两个字各自的其他搭配看，这个字序比较自然';
  if (fit < -0.75) notes.fit = '这两个字在该姓氏下的常用位置与当前字序有差异';
  const observations = Object.values(notes);
  const detail = observations.length ? observations.join('。') + '。'
    : '结合姓氏、用字顺序和相近人名的搭配习惯，未见突出的连读冲突。';
  // A requested preview relaxes selection only. Its reading must remain
  // visible in both the explanation and the page's signal counts.
  const naturalness = { score, prior, pairing, semantic, periodCost, detail, emphasis, wholeName, expression,
    notes, affinity, fit, familyFit: family.total, harmony: context.harmony, boundary: context.language.boundary };
  return { naturalness, context, phrase };
}

export type NaturalnessAssessment = ReturnType<typeof assessNaturalness>;

function contextEffects(context: Context, familyFit: number, era: number, phrase: boolean) {
  const { wholeName, emphasis, redundancy, language, affinity, harmony, routine } = context;
  // A strong surname preference or many recorded pairs cannot cancel
  // a conflicting reading. Missing observations give no bonus or veto.
  const expression = Math.max(phrase ? 6 : 0, language.expression, context.calling?.strength ?? 0);
  const conflict = Math.max(wholeName, emphasis, expression);
  const family = Math.max(-2, Math.min(2, familyFit + harmony));
  const fit = family > 0 ? family * Math.max(0, 1 - conflict / 4) : family;
  const pairing = 5 * affinity + 1.5 * fit;
  // Treat overlapping evidence as competing explanations. Do not charge
  // the same sense twice just because it occurs in both text and dialogue.
  const meaning = Math.max(redundancy, routine, context.relation === 'conflicting' ? 2 : 0);
  const voice = context.echo ? 1 : context.conversation?.strongest?.strength ?? 0;
  const semantic = Math.max(expression, language.position, meaning, wholeName, voice) * 4;
  const periodCost = Math.min(18, era * 3);
  return { pairing, semantic, periodCost, expression, fit };
}

// Compare the combined evidence against the costs already paid. Charge
// only the excess. The selector's upper bound must never be increased.
export function naturalnessAdjustment(
  context: Context, familyFit: number, era: number, paid: number, weight = defaultWeights.modern,
  supportCost?: number,
) {
  const { pairing, semantic, periodCost } = contextEffects(context, familyFit, era, false);
  // The full score combines semantic and period evidence. Looking at each
  // shortfall separately can let a weak pair pass on both dimensions.
  // Fixed completions keep the previous single-signal policy.
  const semanticGap = 0.8 * (semantic - pairing) - paid;
  const periodGap = 0.8 * (periodCost - pairing) - paid - era;
  const combinedGap = supportCost !== undefined
    ? 1.25 * (semantic + periodCost) - Math.min(1, pairing) - era - paid : 0;
  const excess = Math.max(0, semanticGap, periodGap, combinedGap, supportCost ?? 0);
  // Increased weights are already handled at full verification.
  return Math.min(5, excess) * Math.min(1, weight / defaultWeights.modern);
}

// Strict upper bound of assessNameReading().naturalness.score for v2
// (exact whenever phrase is false, since phrase=true can only lower modern).
export function modernScoreUpperBound(
  semantic: SemanticPairAssessment,
  context: Context,
  familyTotal: number,
  era: number,
) {
  const base = calculateModernScore(semantic, false, 0);
  const { pairing, semantic: semanticCost, periodCost } = contextEffects(context, familyTotal, era, false);
  const prior = NATURAL_REFERENCE + (base - NATURAL_REFERENCE) / 3;
  return Math.round(Math.min(MODERN_AESTHETIC_SCORE.maximum,
    Math.max(MODERN_AESTHETIC_SCORE.minimum, prior + pairing - semanticCost - periodCost)));
}

export function withNaturalness(name: GeneratedName, assessment: ReturnType<typeof assessNaturalness>): GeneratedName {
  return {
    ...name,
    scoreBreakdown: { ...name.scoreBreakdown, modern: assessment.score },
    scoreExplanations: { ...name.scoreExplanations, modern: '按全名评估当代语感。' + assessment.detail },
  };
}

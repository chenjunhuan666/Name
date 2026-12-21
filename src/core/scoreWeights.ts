import { CLASSIC_LEVEL_SCORES, NAMING_SCORE_DIMENSIONS, SCORE_ROUNDING_FACTOR } from '../config/namingScore';
import type { ClassicReference, GeneratedName, NameScoreBreakdown, NameScoreDimension } from '../types';

// Percentages, in half-point increments. Historical records have no snapshot.
export type ScoreWeights = Readonly<Record<NameScoreDimension, number>>;
type ScoredName = GeneratedName & { scoreWeights?: ScoreWeights };

export const defaultWeights: ScoreWeights = Object.fromEntries(
  NAMING_SCORE_DIMENSIONS.map(({ key, weight }) => [key, weight]),
) as ScoreWeights;

export function isDefaultWeights(weights: ScoreWeights) {
  return NAMING_SCORE_DIMENSIONS.every(({ key, weight }) => weights[key] === weight);
}

export function weightTotal(weights: ScoreWeights) {
  return NAMING_SCORE_DIMENSIONS.reduce((sum, { key }) => sum + weights[key], 0);
}

function validEntries(weights: ScoreWeights) {
  return NAMING_SCORE_DIMENSIONS.every(({ key }) =>
    Number.isFinite(weights[key]) && weights[key] >= 0 && weights[key] <= 100);
}

// Apportion 200 half-points by largest remainder. Ties follow display order.
export function normalizeWeights(weights: ScoreWeights): ScoreWeights | undefined {
  if (!validEntries(weights)) return undefined;
  const total = weightTotal(weights);
  if (!total) return undefined;
  const rows = NAMING_SCORE_DIMENSIONS.map(({ key }) => {
    const exact = weights[key] * 200 / total;
    return { key, units: Math.floor(exact), remainder: exact % 1 };
  });
  const remaining = 200 - rows.reduce((sum, row) => sum + row.units, 0);
  rows.sort((a, b) => b.remainder - a.remainder);
  const result = { ...defaultWeights };
  rows.forEach(({ key, units }, i) => { result[key] = (units + Number(i < remaining)) / 2; });
  return result;
}

export function weightsFor({ scoreWeights }: ScoredName): ScoreWeights {
  return scoreWeights && validEntries(scoreWeights) && weightTotal(scoreWeights) === 100
    ? scoreWeights : defaultWeights;
}

// Sum percentage points before dividing. A 2.5% share is exact in this
// representation, so a half-tenth cannot slip below the rounding boundary.
export function weightedScore(scores: NameScoreBreakdown, weights: ScoreWeights = defaultWeights) {
  const total = NAMING_SCORE_DIMENSIONS.reduce((sum, { key }) => sum + (scores[key] ?? 0) * weights[key], 0);
  return Math.round(total * SCORE_ROUNDING_FACTOR / 100) / SCORE_ROUNDING_FACTOR;
}

export function withScoreWeights(name: GeneratedName, weights?: ScoreWeights): ScoredName {
  const score = weightedScore(name.scoreBreakdown, weights);
  return weights ? { ...name, score, scoreWeights: weights } : { ...name, score };
}

// Only increased weights steer the natural shortlist. A lower weight should
// never reward a worse reading. The final sort uses all eight exact shares.
function weightCost(weightIncrease: number, score: number) {
  return 5 * Math.max(0, weightIncrease) * (100 - score) / 10_000;
}

// The phrase index knows this score before verification. Charging it once
// here avoids generating thousands of names just to find a cited pair.
export function classicWeightCost(increase: number, reference?: ClassicReference) {
  return weightCost(increase, reference ? CLASSIC_LEVEL_SCORES[reference.level ?? 'A'] : 0);
}

export function remainingWeightCost(scores: NameScoreBreakdown, weights: ScoreWeights) {
  return NAMING_SCORE_DIMENSIONS.reduce((sum, { key, weight }) =>
    key === 'classic' ? sum : sum + weightCost(weights[key] - weight, scores[key] ?? 0), 0);
}

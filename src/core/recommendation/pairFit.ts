import type { NamingPreference } from '../../types';
import { minimumPairSamples, pairContext } from './pairCatalog';

type Expression = NamingPreference['genderExpression'];
const OPPOSITE_PENALTY = 10;

// Estimate the fit of the two positions without letting a pair validate
// itself. A position that usually goes the other way needs more support.
function positionFit(first: string, last: string, preferred: Expression) {
  const left = pairContext.tendency(first, 'first', preferred, last);
  const right = pairContext.tendency(last, 'last', preferred, first);
  const conflict = -Math.min(0, left, right);
  return { conflict, agreement: Math.max(left, right), score: left + right - 3 * conflict };
}

export function pairFit(
  first: string, last: string, preferred: Expression, requiredCount: number, knownStrength?: number,
): number | undefined {
  const pair = pairContext.evidence(first, last);
  if (!pair) return positionFit(first, last, preferred).score;

  // Free combinations leave more room for previously unseen partners.
  const strength = knownStrength ?? (pair.strength ?? 0) * 0.4;
  if (preferred === 'neutral') return strength + 2;
  if (pair.gender !== preferred && pair.gender !== 'neutral') {
    // When completing one character, don't fill a short list with names
    // labeled predominantly the other way. Keep explicit two-letter previews.
    return requiredCount === 1 ? undefined : strength - OPPOSITE_PENALTY;
  }

  const observed = strength + (pair.gender === preferred ? 2 : 0);
  if (requiredCount === 2 || pair.surnames >= 2 * minimumPairSamples) return observed;
  // At the sample floor, shrink a disputed match towards its independent
  // estimate. Stronger direct evidence gradually takes precedence.
  const estimate = positionFit(first, last, preferred);
  // One strongly marked partner can account for a small sample's label
  // on its own. When completing a single character, prefer a corroborated
  // pairing. Opposing position profiles alone cannot settle this question.
  const split = Math.min(estimate.conflict, estimate.agreement);
  if (requiredCount === 1 && split >= 0.5 && pairContext.affinity(first, last) < 0) {
    return strength - OPPOSITE_PENALTY * split;
  }
  const uncertainty = 2 - pair.surnames / minimumPairSamples;
  return observed - uncertainty * estimate.conflict * Math.max(0, observed - estimate.score);
}

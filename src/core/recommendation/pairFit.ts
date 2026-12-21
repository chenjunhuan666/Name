import type { NamingPreference } from '../../types';
import { eraPenalty } from './eraContext';
import { minimumPairSamples, pairContext } from './pairCatalog';

type Expression = NamingPreference['genderExpression'];
type Evidence = NonNullable<ReturnType<typeof pairContext.evidence>>;
const OPPOSITE_PENALTY = 10;

// Estimate the fit of the two positions without letting a pair validate
// itself. A position that usually goes the other way needs more support.
function positionFit(first: string, last: string, preferred: Expression) {
  const left = pairContext.tendency(first, 'first', preferred, last);
  const right = pairContext.tendency(last, 'last', preferred, first);
  const conflict = -Math.min(0, left, right);
  return { conflict, agreement: Math.max(left, right), score: left + right - 3 * conflict };
}

function genderFit(
  first: string, last: string, preferred: Expression, requiredCount: number, pair: Evidence, strength: number,
): number | undefined {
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

// The catalogue provides a direct strength only for everyday retrieval.
// Free combinations already attenuate that signal and need no second discount.
export function createPairFit(preferred: Expression, required: readonly string[], useEra: boolean) {
  return (first: string, last: string, knownStrength?: number, supplemental = false) => {
    const pair = pairContext.evidence(first, last);
    // In the small-sample style pool shrink the observed match towards the
    // independent slot estimate. Never give a spread or rarity bonus.
    const fit = pair
      ? genderFit(first, last, preferred, required.length, pair, knownStrength ?? (pair.strength ?? 0) * 0.4)
      : supplemental ? (2 + positionFit(first, last, preferred).score) / 2
        : positionFit(first, last, preferred).score;
    if (fit === undefined || !useEra) return fit;
    const era = eraPenalty(first, last, required, knownStrength);
    if (!pair || required.length || knownStrength === undefined || knownStrength <= 0) return fit - era;

    // Five surnames earn half the positive bonus, ten earn it in full.
    // Never soften negative evidence or discount the gender match itself.
    const uncertainty = Math.max(0, 2 - pair.surnames / minimumPairSamples);
    return fit - era - knownStrength * uncertainty / 2;
  };
}

import type { GeneratedName } from '../../types';
import { preferenceFeatures } from './preferenceFeatures';
import model from './preference-model.json';
import { pairContext } from './pairCatalog';

export interface MasculineOptions {
  masculineFit?: boolean;
}

type History = ReturnType<typeof pairContext.genderHistory>;

// The exact expression takes precedence. For an unclassified pair require
// independent agreement from both positions. Shrink sparse histories and
// cap the cost so scarce candidates can still be returned.
export function fitCost({ direct, start, end }: History) {
  if (direct === 'masculine' || !direct) return 0;
  if (direct === 'feminine') return 10;
  function pressure({ male, female }: History['start']) {
    if (male + female < 5 || female <= male) return 0;
    return (female - male) / Math.sqrt(male + female + 6);
  }
  const a = pressure(start), b = pressure(end);
  return a && b && a + b >= 2 ? Math.min(10, (a + b) * 4) : 0;
}

const coefficients = Object.entries(model.weights) as [keyof ReturnType<typeof preferenceFeatures>, number][];
export const REFILL_MARGIN = 0.6;

// This is a centred preference margin, not a probability or a new public
// score. The training examples cover labelled masculine names only.
export function preferenceMargin(name: GeneratedName) {
  const features = preferenceFeatures(name);
  return coefficients.reduce((score, [key, weight]) => score + features[key] * weight, model.bias);
}

export function masculineFitCost(name: GeneratedName) {
  const [a, b] = name.givenName;
  return fitCost(pairContext.genderHistory(a, b));
}

export function headCost(name: GeneratedName) {
  const [a, b] = name.givenName;
  const history = pairContext.genderHistory(a, b);
  if (history.direct !== 'masculine') return fitCost(history);
  // Keep a margin of indifference around the development mean. A swap
  // requires another candidate well above it in the same sound window.
  return Math.min(4, 4 * Math.max(0, 0.5 - preferenceMargin(name)));
}

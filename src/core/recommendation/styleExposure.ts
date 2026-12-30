import type { GeneratedName, NamingPreference } from '../../types';
import counts from './style-exposure.json';

export type ExposureStyle = keyof typeof counts;
export function exposureStyle(preference?: NamingPreference): ExposureStyle | undefined {
  if (preference?.styles.length !== 1 || preference.rarityPreference !== 'balanced') return;
  const [style] = preference.styles;
  if (style === '自然' || style === '儒雅' || style === '中性') return style;
}

// Frozen counts from 40 other surnames. The two columns measure appearances
// in V31's first five and in the reserve's quality shortlist respectively.
// Neither column is population frequency or a record of user activity.
const exposure: Record<ExposureStyle, Record<string, number[]>> = counts;
export function recommendationExposure(style: ExposureStyle, given: string) {
  const [first = 0, reserve = 0] = exposure[style][given] ?? [];
  return first * 0.6 + reserve;
}

// Strict nonnegative lower bound of reserveCost computable before verify().
export function reserveLowerBound(
  givenName: string,
  style: ExposureStyle,
  modernUpper: number,
  phonetic: number,
  meaningUpper = 100,
) {
  const first = exposure[style][givenName]?.[0] ?? 0;
  const quality = 2.2 * Math.max(0, 97 - modernUpper) + 1.55 * Math.max(0, 96 - meaningUpper) +
    0.3 * Math.max(0, 98 - phonetic);
  return Math.min(22, Math.max(0, first - 5) * 0.42) + Math.min(19, quality);
}

// Reopen starts and sounds consumed by frequent winners. The second search
// uses the same eligibility filters and scorer, with nonnegative costs only.
// It depends solely on the baseline column so the reserve can be reproduced.
export function reserveCost(name: GeneratedName, style: ExposureStyle) {
  const { modern = 0, meaning, phonetic } = name.scoreBreakdown;
  const first = exposure[style][name.givenName]?.[0] ?? 0;
  const quality = 2.2 * Math.max(0, 97 - modern) + 1.55 * Math.max(0, 96 - meaning) +
    0.3 * Math.max(0, 98 - phonetic);
  return Math.min(22, Math.max(0, first - 5) * 0.42) + Math.min(19, quality);
}

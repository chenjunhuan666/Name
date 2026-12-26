import type { GeneratedName } from '../../types';
import { contemporarySupport } from './eraContext';
import { minimumPairSamples, pairContext } from './pairCatalog';
import { NATURAL_REFERENCE } from './naturalness';
import { comparisonProfile } from './compareCandidates';

// A conventional pair can be quite specific even when both characters
// are ordinary. Compare the two slots to their other, independent partners.
// No new lists of desirable or undesirable characters are involved.
export function partnerEvidence(first: string, last: string) {
  const evidence = pairContext.evidence(first, last);
  if (!evidence) return;
  const slots = pairContext.slotHistory(first, last);
  if (!slots) return;
  const affinity = pairContext.affinity(first, last);
  const { start, end, left, right } = slots;
  const a = pairContext.tendency(first, 'first', 'masculine', last);
  const b = pairContext.tendency(last, 'last', 'masculine', first);
  const { either, ending } = contemporarySupport(first, last);
  const mismatch = Math.max(0, 0.65 - Math.min(start, end));
  const imbalance = Math.abs(Math.log2((left + 6) / (right + 6)));
  const marked = Math.max(0, Math.min(a, b));
  const doubling = Math.max(0, marked - 0.45) * (1 - Math.max(0, affinity));
  const support = Math.min(1, Math.max(0, affinity) / 0.35);
  const established = Math.min(1, evidence.surnames / (2 * minimumPairSamples));
  const dated = (1 - either) * (1 - ending);
  const pressure = Math.max(0, imbalance - 3) * (1 - support);
  // Compare the breadth of this exact spelling with the geometric mean
  // of alternative partners, capping direct coverage to avoid popularity.
  const alternatives = Math.sqrt((left + 6) * (right + 6));
  const reach = Math.min(3 * minimumPairSamples, evidence.surnames);
  const specificity = Math.min(1, Math.max(0, Math.log2(16 * reach / alternatives) / 3));
  const corroboration = (specificity + support + established) / 3;
  // Only costs are used at admission. The lazy selector relies on this
  // being a lower bound of zero and never a bonus above the current cap.
  const cost = Math.max(4 * mismatch, 0.5 * pressure, 2 * doubling, 2 * dated) * (1 - corroboration / 2);
  return { cost, corroboration, conflict: Math.max(0, -Math.min(a, b)) };
}

// Apply only after the full name (including the surname) was verified.
// A position preference in the graph alone cannot demote a good reading.
export function admissionCost(name: GeneratedName) {
  const [first, last] = name.givenName;
  const evidence = partnerEvidence(first, last);
  if (!evidence) return 0;
  const { ambiguity, spelling, naturalness } = comparisonProfile(name);
  const shortfall = Math.max(0, NATURAL_REFERENCE + 3 - (naturalness ?? NATURAL_REFERENCE));
  const risk = Math.max(ambiguity ? 2 : 0, spelling, Math.min(1, shortfall / 3));
  const conflict = Math.max(0, evidence.conflict - 0.15);
  return risk * Math.max(0, evidence.cost - 0.5, conflict) * (1 - evidence.corroboration);
}

type Prior = {
  orderCost: number;
  preferenceCost: number;
  familiarityCost: number;
  elementAdjustment?: number;
  priority: number;
};

export function refinementPriority(name: GeneratedName, prior: Prior, daily?: { familiarity: number; usageCost: number }) {
  const [a, b] = name.givenName;
  const evidence = partnerEvidence(a, b);
  if (!evidence) return daily
    ? 0.7 * (prior.priority + prior.familiarityCost) - daily.familiarity - daily.usageCost
    : 0.55 * prior.priority;
  const voice = daily ?? comparisonProfile(name);
  const cost = 'usageCost' in voice ? voice.usageCost : 2 * voice.spelling + (voice.ambiguity ? 3 : 0);
  const scale = daily ? 0.7 : 0.55;
  // Keep naturalness as the main signal but reduce its spread within an
  // already selected band. Strong evidence can distinguish close scores.
  return scale * ((name.scoreBreakdown.modern ?? 0) + (prior.elementAdjustment ?? 0))
    - 0.4 * prior.orderCost - (daily?.familiarity ?? prior.familiarityCost)
    - 0.4 * prior.preferenceCost - 1.6 * evidence.cost + 3 * evidence.corroboration
    - cost;
}

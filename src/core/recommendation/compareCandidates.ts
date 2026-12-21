import type { GeneratedName } from '../../types';
import { assessConversation, surnameEnding } from './conversation';
import { minimumPairSamples, pairContext, pairUsage } from './pairCatalog';
import { surnameFit } from './surnameUsage';

// Compare already-admitted names only. Neither these comparisons nor
// the surrounding list change the displayed score of an individual name.
export function comparisonProfile(name: GeneratedName) {
  const [first, last] = name.characters;
  const affinity = pairContext.affinity(first.char, last.char);
  const conversation = assessConversation(name.surname, first, last, surnameEnding(name), affinity);
  const observed = pairContext.evidence(first.char, last.char)?.surnames ?? 0;
  const usage = pairUsage();
  return {
    ambiguity: conversation.ambiguity,
    spelling: conversation.spellingPressure,
    trend: usage.popularity(name.givenName).joint,
    // Saturate early. Coverage confirms an established spelling, it does
    // not mean a more popular name is preferable.
    established: observed >= 2 * minimumPairSamples,
    support: 1.5 - usage.supportCost(name.givenName, affinity),
    fit: surnameFit(name.surname, first.char, last.char).total,
    phonetic: name.scoreBreakdown.phonetic,
    naturalness: name.scoreBreakdown.modern,
  };
}

type Profile = ReturnType<typeof comparisonProfile>;
type Prior = { preferenceCost: number; familiarityCost: number; priority: number };

export function compareCandidates(current: Profile, other: Profile, prior: Prior, next: Prior) {
  if (other.ambiguity || current.naturalness === undefined || other.naturalness === undefined) return;
  const gain = other.naturalness - current.naturalness;
  const margin = next.priority - prior.priority;
  // The prior already includes the request's ordering and familiarity.
  // Preserve fit, articulation and style rather than trading a clear loss
  // in any one of them for an accumulation of minor improvements.
  if (gain <= 0 || margin <= 0 || next.preferenceCost > prior.preferenceCost) return;
  if (other.spelling > current.spelling || (other.trend >= 2 && other.trend > current.trend) ||
      next.familiarityCost > prior.familiarityCost + 0.5) return;
  if (other.fit < current.fit - 1 || other.phonetic < Math.max(90, current.phonetic - 8)) return;
  if (other.support < current.support - 0.5 && (!other.established || current.established)) return;

  const strongerPair = other.support >= current.support + 0.4 || (other.established && !current.established);
  const clearer = other.phonetic >= current.phonetic + 5;
  const betterFit = other.fit >= current.fit + 0.5;
  const closerStyle = next.preferenceCost < prior.preferenceCost;
  // No credits for the absence of a rhyme or an isolated prompt echo.
  // Only a confirmed competing reading can relax the required margin.
  if (!current.ambiguity) {
    if (current.established && current.support >= 1 &&
        (!other.established || (other.support < current.support && !closerStyle))) return;
    if (gain < 2 || margin < 1) {
      if (!other.established || !(closerStyle || other.support >= current.support + 0.75)) return;
    } else if (!(strongerPair || clearer || betterFit || closerStyle || (margin >= 3 && other.established))) return;
  }
  return { gain, margin, strongerPair, clearer, betterFit, closerStyle, resolvedAmbiguity: current.ambiguity };
}

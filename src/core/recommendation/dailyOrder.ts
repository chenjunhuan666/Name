import type { GeneratedName, NamingCharacter, NamingPreference } from '../../types';
import { personalReadingSupport } from './callingContext';
import { assessConversation, surnameEnding } from './conversation';
import type { FinalRank } from './finalRanking';
import { hasPairedExamples } from './meaningContext';
import { meaningTerms } from './nameContext';
import { pairContext, pairUsage } from './pairCatalog';
import { refinementPriority } from './partnerEvidence';
import { contemporarySupport } from './eraContext';
import { readLanguage } from './languageContext';

// true replays the first trial. Only the supported comparison is enabled
// for new recommendations. An absent setting keeps historical ordering.
export type DailyOrder = boolean | 'supported';
type Gender = NamingPreference['genderExpression'];

// The two corpora can share dictionary sources. Use them to confirm the
// reading, then look for independent evidence in other personal names.
export function wordReading(first: NamingCharacter, last: NamingCharacter) {
  const given = first.char + last.char;
  const head = meaningTerms(first).includes(given) ? first : meaningTerms(last).includes(given) ? last : undefined;
  if (!head) return;
  const paired = hasPairedExamples(given);
  const { firstPartners, lastPartners } = pairUsage().familiarity(given);
  const other = Math.min(firstPartners, lastPartners);
  const observed = pairContext.evidence(first.char, last.char)?.surnames;
  const affinity = pairContext.affinity(first.char, last.char);
  const confidence = personalReadingSupport(observed ?? 0, affinity);
  // Absence from the main sample is not proof of a fixed expression.
  const fixed = paired && observed !== undefined && other === 0 && confidence < 1;
  return { head: head.char, fixed, cost: (paired ? 5 : 2) * (1 - confidence / 2) };
}

// Keep this independent of admission and of the score shown in the UI.
// Popularity uses the full population. Family, roll call and spelling
// can refer to the very same alternative reading, so charge only the peak.
export function dailyPriority(name: GeneratedName, prior: FinalRank, distinct: boolean,
  policy: DailyOrder = 'supported', gender: Gender = 'neutral') {
  const { surname, givenName, characters: [a, b] } = name;
  const usage = pairUsage();
  const affinity = pairContext.affinity(a.char, b.char);
  const { written } = usage.familiarity(givenName, affinity);
  const { cues, ambiguity, spellingPressure } = assessConversation(surname, a, b, surnameEnding(name), affinity);
  const voice = Math.max(cues.introduction?.strength ?? 0, cues.rollCall?.strength ?? 0, cues.family?.strength ?? 0);
  const calling = ambiguity ? 4 : Math.max(0, voice - 0.5);
  const spelling = 2 * spellingPressure;
  const language = readLanguage(surname, givenName);
  const text = language.independent && language.link >= 3 ? Math.max(0, language.link - language.usage / 2) : 0;
  const wording = Math.max(wordReading(a, b)?.cost ?? 0, policy === 'supported' ? text : 0);
  const support = 1.5 - usage.supportCost(givenName, affinity);
  const ordinary = Math.min(4, usage.penalty(givenName, affinity, false) + 0.5 * written);
  const familiarity = 1.5 * Math.max(usage.orderCost(givenName, distinct), ordinary);
  // An explicit distinct preference already covers some alternate spellings.
  // Charge only pressure beyond that, never erase the underlying cue.
  const usageCost = Math.max(calling, wording, spelling - (distinct ? familiarity - 1.5 * ordinary : 0));
  // Replace overlapping costs rather than adding the same observation twice.
  const order = prior.refinement
    ? refinementPriority(name, prior, { familiarity, usageCost }) - (prior.refinement.protection ?? 0)
    : (name.scoreBreakdown.modern ?? 0) + (prior.elementAdjustment ?? 0) - prior.orderCost - prior.preferenceCost - familiarity - usageCost;
  const signals = { familiarity, wording, calling, spelling, support, usageCost, order };
  if (policy !== 'supported') return signals;
  // A very small coverage count can reflect an unusual combination or
  // incomplete data. Look for support outside this exact pair before
  // letting a less common spelling displace a familiar one.
  const first = pairContext.tendency(a.char, 'first', gender, b.char);
  const last = pairContext.tendency(b.char, 'last', gender, a.char);
  const era = contemporarySupport(a.char, b.char);
  const history = pairContext.slotHistory(a.char, b.char);
  const position = history ? Math.min(history.start, history.end) : 0;
  const mismatch = Math.max(0, -first - last);
  const rare = Math.max(a.rarity, b.rarity);
  const backing = Math.min(1, support / 1.5) + Math.min(1, position * 2);
  const contemporary = (era.either + era.ending) / 2;
  return { ...signals, backing, contemporary, mismatch, rare,
    order: order + backing + 2 * contemporary - 3 * mismatch - 2 * rare };
}

// Close calls stay in the established order. A minor rhyme or a thin
// sample alone cannot make a better-supported name lose its place.
export function improvesDailyUse(current: ReturnType<typeof dailyPriority>, other: ReturnType<typeof dailyPriority>,
  naturalnessGain: number) {
  if (other.order - current.order < 0.5 || other.support + 0.5 < current.support ||
      other.spelling > current.spelling || other.usageCost > current.usageCost) return false;
  if ('backing' in current && 'backing' in other) {
    if (other.mismatch > current.mismatch || other.rare > current.rare ||
        other.contemporary < current.contemporary || other.backing < current.backing - 0.25) return false;
    const clearer = other.usageCost + 1 <= current.usageCost;
    const established = other.backing >= 1 && other.contemporary >= 0.5;
    if (!established && !(clearer && other.backing >= 0.75)) return false;
    if (other.familiarity > current.familiarity + 0.5 && !clearer) return false;
    if (naturalnessGain >= 0 && other.contemporary - current.contemporary >= 0.5 &&
        other.familiarity <= current.familiarity && other.backing >= current.backing) return true;
    if (naturalnessGain >= 1 && other.contemporary > current.contemporary) return true;
    if (naturalnessGain < 0 && !clearer) return false;
  }
  if (naturalnessGain >= 2) return true;
  if (current.familiarity < 2.25 && current.usageCost < 1) return false;
  const relief = current.familiarity + current.usageCost - other.familiarity - other.usageCost;
  return relief >= 0.5 && naturalnessGain >= (current.usageCost >= 2 ? -2 : -1);
}

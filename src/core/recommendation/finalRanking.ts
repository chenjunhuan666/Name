import type { GeneratedName, NamingPreference } from '../../types';
import { splitPinyin } from '../naming/phonetic';
import { compareCandidates, comparisonProfile } from './compareCandidates';
import { dailyPriority, improvesDailyUse, type DailyOrder } from './dailyOrder';
import { meaningTerms } from './nameContext';
import { NATURAL_REFERENCE } from './naturalness';
import { pairContext, pairUsage } from './pairCatalog';
import { refinementPriority } from './partnerEvidence';
import { headCost, preferenceMargin, REFILL_MARGIN } from './masculineQuality';
import { READING_GAP } from './selectNames';
import type { GentleContext } from './gentleStyle';
import { fineOrderEnabled, fineProfile, planFineOrder } from './fineOrder';
import { firstChoiceCost } from './firstChoices';
import { themeFit } from './styleImagery';

export interface FinalRank {
  rank: number;
  orderCost: number;
  preferenceCost: number;
  familiarityCost: number;
  elementAdjustment?: number;
  daily?: ReturnType<typeof dailyPriority> & { from: number };
  fine?: ReturnType<typeof fineProfile> & { from: number };
  spacingFrom?: number;
  priority: number;
  promoted?: { from: number; gain: number; fewer: Repetitions };
  comparison?: NonNullable<ReturnType<typeof compareCandidates>> & { from: number; against: string };
  refinement?: { from: number; order: number; protection?: number };
  refill?: { from: number; against: string; margin: number };
  balanced?: { from: number; against: string };
  lead?: { from: number; against: string; gain: number };
}

export function baziElementAdjustment(elementScore: number | undefined, hasTendencies: boolean): number {
  if (!hasTendencies) return 0;
  const score = elementScore ?? 70;
  return score < 70 ? -Math.min(2, (70 - score) / 15) : score >= 90 ? 0.5 : 0;
}

function describe(
  name: GeneratedName,
  index: number,
  gender: NamingPreference['genderExpression'],
  distinct: boolean,
  gentle?: GentleContext,
  hasTendencies = false,
  balanceGender = false,
) {
  const letters = name.characters;
  const readings = letters.map(({ pinyin }) => splitPinyin(pinyin));
  // Carry the first-stage evidence as a diminishing rank prior. A strong
  // spelling alone should not erase the user's preference for a gender.
  const orderCost = 1.5 * Math.log2(1 + index / 5);
  const evidence = pairContext.evidence(letters[0].char, letters[1].char);
  const expressionCost = gender === 'neutral' || !evidence || gender === evidence.gender
    ? 0 : evidence.gender === 'neutral' ? 2 : 5;
  const elementAdjustment = baziElementAdjustment(name.scoreBreakdown.element, hasTendencies);
  const preferenceCost = expressionCost + (gentle?.assess(name.surname, letters[0].char, letters[1].char).cost ?? 0);
  const naturalness = name.scoreBreakdown.modern ?? 0;
  // Familiarity breaks close choices within a group. It must not make an
  // otherwise weaker name eligible for a cross-group promotion.
  const familiarityCost = pairUsage().orderCost(name.givenName, distinct);
  const basePriority = naturalness - orderCost - preferenceCost + elementAdjustment;
  const final: FinalRank = {
    rank: index + 1, orderCost, preferenceCost, familiarityCost,
    ...(elementAdjustment ? { elementAdjustment } : {}),
    priority: basePriority - familiarityCost,
  };
  return {
    name, index, naturalness, basePriority, final, terms: new Set(letters.flatMap(meaningTerms)),
    balanceGroup: balanceGender ? evidence?.gender : undefined,
    sounds: readings.map(({ plain }, i) => plain || letters[i].char),
    tones: letters.map(({ tone }) => tone).join('-'), ending: readings.at(-1)?.final,
  };
}

type Entry = ReturnType<typeof describe>;

// Only the two moved names acquire new neighbours. Their mutual distance
// is unchanged, and every other syllable retains its position.
function canSwap(list: Entry[], left: number, right: number) {
  function fits(slot: number, entry: Entry) {
    for (let i = Math.max(0, slot - READING_GAP + 1); i < Math.min(list.length, slot + READING_GAP); i++) {
      if (i !== left && i !== right && entry.sounds.some((sound) => list[i].sounds.includes(sound))) return false;
    }
    return true;
  }
  return fits(left, list[right]) && fits(right, list[left]);
}

function repetitions(entry: Entry, peers: Entry[], previous: Entry[]) {
  const tones = peers.filter((other) => entry.tones === other.tones).length;
  const rhyme = peers.filter((other) => entry.ending && entry.ending === other.ending).length;
  const meaning = peers.filter((other) => [...entry.terms].some((term) => other.terms.has(term))).length;
  const letters = previous.filter((other) =>
    entry.name.characters.some((a) => other.name.characters.some((b) => a.char === b.char))).length;
  return { tones, rhyme, meaning, letters };
}

type Repetitions = ReturnType<typeof repetitions>;

// A new member must improve both the individual reading and the group.
// Never trade a worse rhyme or image cluster for more variety elsewhere.
function improveGroup(list: Entry[], start: number, end: number, hasTendencies = false) {
  const previous = list.slice(Math.max(0, start - READING_GAP), start);
  let best: { left: number; right: number; value: number; fewer: Repetitions } | undefined;
  for (let left = start; left < end; left++) {
    const current = list[left];
    if (current.index < start || current.index >= end) continue;
    const peers = list.slice(start, end).filter((item) => item !== current);
    const before = repetitions(current, peers, previous);
    if (!Object.values(before).some(Boolean)) continue;
    for (let right = end; right < Math.min(list.length, end + READING_GAP); right++) {
      const other = list[right];
      // The selector has already balanced the ten-name window. Cross-window
      // replacements should keep its mix while improving the individual names.
      if (current.balanceGroup !== other.balanceGroup) continue;
      if (
        hasTendencies &&
        start === 0 &&
        (current.name.scoreBreakdown.element ?? 70) >= 80 &&
        (other.name.scoreBreakdown.element ?? 70) < 65
      ) {
        continue;
      }
      const gain = other.basePriority - current.basePriority;
      if (other.naturalness <= current.naturalness || gain <= 0 || !canSwap(list, left, right)) continue;
      const after = repetitions(other, peers, previous);
      const fewer = {
        tones: before.tones - after.tones, rhyme: before.rhyme - after.rhyme,
        meaning: before.meaning - after.meaning, letters: before.letters - after.letters,
      };
      if (Object.values(fewer).some((count) => count < 0) || !Object.values(fewer).some(Boolean)) continue;
      // A common cadence alone is weak evidence. Require a larger margin
      // unless the move also removes a repeated character or meaning.
      if (!fewer.letters && !fewer.meaning &&
          (current.naturalness >= NATURAL_REFERENCE || other.naturalness < NATURAL_REFERENCE ||
            other.naturalness - current.naturalness < 3 || gain < 2)) continue;
      const value = gain + 1.5 * (fewer.tones + fewer.rhyme) + 8 * fewer.meaning + 6 * fewer.letters;
      if (!best || value > best.value) best = { left, right, value, fewer };
    }
  }
  if (!best) return false;
  const { left, right, fewer } = best;
  const next = list[right];
  next.final.promoted = { from: next.index + 1, gain: next.naturalness - list[left].naturalness, fewer };
  [list[left], list[right]] = [list[right], list[left]];
  return true;
}

function preservesVariety(list: Entry[], i: number, j: number, start: number, boundary: number) {
  const current = list[i];
  const other = list[j];
  const peers = list.slice(start, boundary).filter((item) => item !== current);
  if (start === 0) {
    const before = repetitions(current, peers, []);
    const after = repetitions(other, peers, []);
    return after.tones <= before.tones && after.rhyme <= before.rhyme && after.meaning <= before.meaning;
  }
  // Across the first twenty protect distinct characters and distinct
  // endings separately. Rebuild the sets after each accepted exchange.
  const rest = [...list.slice(0, start), ...peers];
  const letters = new Set(rest.flatMap(({ name }) => [...name.givenName]));
  const fresh = (item: Entry) => [...item.name.givenName].filter((char) => !letters.has(char)).length;
  const endings = new Set(rest.map(({ name }) => name.characters[1].char));
  return fresh(other) >= fresh(current) &&
    (!endings.has(other.name.characters[1].char) || endings.has(current.name.characters[1].char));
}

// Hold the existing order fixed while comparing alternatives. Only
// disjoint, reversible exchanges near the two visible boundaries qualify.
function compareBands(list: Entry[], hasTendencies = false) {
  if (list.length <= READING_GAP) return;
  const profiles = new Map(list.slice(0, READING_GAP * 3).map((item) => [item, comparisonProfile(item.name)]));
  const moved = new Set<number>();
  for (const boundary of [READING_GAP, 2 * READING_GAP]) {
    const start = boundary - READING_GAP;
    const end = Math.min(list.length, boundary + READING_GAP);
    if (boundary >= end) break;
    const choices = [];
    for (let i = start; i < boundary; i++) {
      const current = list[i];
      if (moved.has(i) || current.index < start || current.index >= boundary) continue;
      for (let j = boundary; j < end; j++) {
        const other = list[j];
        if (current.balanceGroup !== other.balanceGroup) continue;
        if (other.index < boundary || other.index >= end) continue;
        if (
          hasTendencies &&
          start === 0 &&
          (current.name.scoreBreakdown.element ?? 70) >= 80 &&
          (other.name.scoreBreakdown.element ?? 70) < 65
        ) {
          continue;
        }
        const decision = compareCandidates(profiles.get(current)!, profiles.get(other)!, current.final, other.final);
        if (decision) choices.push({ i, j, decision, established: profiles.get(other)!.established });
      }
    }
    choices.sort((a, b) => Number(b.decision.resolvedAmbiguity) - Number(a.decision.resolvedAmbiguity)
      || Number(b.established) - Number(a.established)
      || b.decision.margin - a.decision.margin);
    for (const { i, j, decision } of choices) {
      if (moved.has(i) || moved.has(j) || !canSwap(list, i, j)) continue;
      if (!preservesVariety(list, i, j, start, boundary)) continue;
      const current = list[i];
      const other = list[j];
      other.final.comparison = { ...decision, from: j + 1, against: current.name.givenName };
      other.final.rank = i + 1;
      current.final.rank = j + 1;
      [list[i], list[j]] = [other, current];
      moved.add(i);
      moved.add(j);
    }
  }
}

// Resolve close choices within each already selected band. A name can
// improve its place without changing admission, scores or band membership.
function refineBands(list: Entry[]) {
  const top = Math.min(list.length, 2 * READING_GAP);
  for (let i = 0; i < top; i++) {
    const { name, final } = list[i];
    final.refinement = { from: i + 1, order: refinementPriority(name, final) };
  }
  function sortBand(start: number) {
    for (let i = start; i < Math.min(start + READING_GAP, top); i++) {
      let best = i;
      for (let j = i + 1; j < Math.min(start + READING_GAP, top); j++) {
        if (list[j].final.refinement!.order > list[best].final.refinement!.order &&
            canSwap(list, i, j)) best = j;
      }
      [list[i], list[best]] = [list[best], list[i]];
      list[i].final.rank = i + 1;
    }
  }
  for (let start = 0; start < top; start += READING_GAP) sortBand(start);
}

// Compare complete, already verified candidates. Holding the whole pool
// fixed avoids reserving a different first syllable during generation.
function refillSecondBand(list: Entry[]) {
  const end = 2 * READING_GAP;
  if (list.length <= end) return;
  const reserved = new Set(list.flatMap(({ name, final }) =>
    final.comparison ? [name.givenName, final.comparison.against] : []));
  const eligible = list.map(({ name, final }, i) => {
    if (i < READING_GAP || final.preferenceCost || reserved.has(name.givenName)) return;
    return { i, margin: preferenceMargin(name), profile: comparisonProfile(name) };
  }).filter((item) => item !== undefined);
  const weaker = eligible.filter(({ i, margin }) => i < end && margin < 0.15)
    .sort((a, b) => a.margin - b.margin);
  const alternatives = eligible.filter(({ i, margin, profile }) => i >= end && margin >= 0.25 &&
    !profile.ambiguity && profile.spelling < 0.5)
    .sort((a, b) => b.margin - a.margin);
  let changed = 0;
  for (const { i, margin, profile } of weaker) {
    const current = list[i];
    const next = alternatives.find(({ i: j, margin: other, profile: p }) => !list[j].final.refill &&
      other - margin >= REFILL_MARGIN && list[j].naturalness >= current.naturalness - 2 &&
      p.fit >= profile.fit - 1 && p.trend <= Math.max(1, profile.trend) &&
      canSwap(list, i, j) && preservesVariety(list, i, j, READING_GAP, end));
    if (!next) continue;
    const j = next.i;
    const other = list[j];
    const gain = next.margin - margin;
    other.final.refill = { from: j + 1, against: current.name.givenName, margin: gain };
    current.final.refill = { from: i + 1, against: other.name.givenName, margin: -gain };
    other.final.rank = i + 1;
    current.final.rank = j + 1;
    [list[i], list[j]] = [other, current];
    if (++changed >= 2) break;
  }
}

function protectFirstBand(list: Entry[]) {
  // Resolve the next ten first. Otherwise moving a syllable near the
  // boundary can change the legal swaps in positions 11–20.
  for (const { name, final } of list.slice(0, READING_GAP)) {
    const refinement = final.refinement!;
    refinement.protection = headCost(name);
    refinement.order -= refinement.protection;
  }
  // Do not reshuffle other good options when one risky reading moves.
  // Only a clearer alternative which also wins on adjusted priority can
  // take that specific place. Check syllable spacing after every swap.
  const end = Math.min(READING_GAP, list.length);
  const head = READING_GAP / 2;
  for (let i = 0; i < Math.min(head, end); i++) {
    const current = list[i].final.refinement!;
    if (!current.protection || current.protection < 1.5) continue;
    const next = list.findIndex(({ name, final, naturalness }, j) => {
      if (j < head || j >= end || final.preferenceCost || final.refinement!.protection ||
          final.refinement!.order <= current.order || naturalness < list[i].naturalness - 3) return false;
      const profile = comparisonProfile(name);
      return !profile.ambiguity && profile.spelling < 0.5 && canSwap(list, i, j);
    });
    if (next < 0) continue;
    [list[i], list[next]] = [list[next], list[i]];
    list[i].final.rank = i + 1;
    list[next].final.rank = next + 1;
  }
}

// Compare after the bands have been selected. A slightly less common spelling
// should not replace an established name in the next band or displace the
// requested style. Re-check both syllable neighbours for every exchange.
function rankDaily(list: Entry[], distinct: boolean, policy: DailyOrder, gender?: NamingPreference['genderExpression']) {
  for (const { name, final } of list) {
    final.daily = { from: final.rank, ...dailyPriority(name, final, distinct, policy, gender) };
  }
  for (let start = 0; start < list.length; start += READING_GAP) {
    const end = Math.min(list.length, start + READING_GAP);
    for (let i = start; i < end; i++) {
      let winner = i;
      const current = list[i];
      for (let j = i + 1; j < end; j++) {
        const other = list[j];
        if (other.final.daily!.order <= list[winner].final.daily!.order) continue;
        if (other.final.preferenceCost > current.final.preferenceCost ||
            !improvesDailyUse(current.final.daily!, other.final.daily!, other.naturalness - current.naturalness)) continue;
        if (canSwap(list, i, j)) winner = j;
      }
      [list[i], list[winner]] = [list[winner], list[i]];
      list[i].final.rank = i + 1;
    }
  }
}

// The first ten already respect style and syllable spacing. Consider one
// exchange across fifth place, with a clear improvement on both readings.
function refineFirstFive(list: Entry[]) {
  let best: { left: number; right: number; gain: number } | undefined;
  const end = Math.min(READING_GAP, list.length);
  for (let left = 0; left < Math.min(5, end); left++) {
    const current = list[left];
    const before = current.name.scoreBreakdown;
    if (current.naturalness >= 94) continue;
    for (let right = 5; right < end; right++) {
      const next = list[right];
      const after = next.name.scoreBreakdown;
      if (next.balanceGroup !== current.balanceGroup || next.naturalness < current.naturalness + 2 ||
          after.meaning < before.meaning || after.phonetic < before.phonetic ||
          next.final.preferenceCost > current.final.preferenceCost ||
          (next.final.elementAdjustment ?? 0) < (current.final.elementAdjustment ?? 0) ||
          (next.final.daily?.usageCost ?? 0) > (current.final.daily?.usageCost ?? 0)) continue;
      const gain = firstChoiceCost(current.name) - firstChoiceCost(next.name);
      if (gain < 1 || (best && gain <= best.gain) || !canSwap(list, left, right) ||
          !preservesVariety(list, left, right, 0, 5)) continue;
      best = { left, right, gain };
    }
  }
  if (!best) return;
  const { left, right } = best;
  [list[left], list[right]] = [list[right], list[left]];
  list[left].final.rank = left + 1;
  list[right].final.rank = right + 1;
}

// Only compare the five already chosen. A second matching image or a
// coherent reading can break a near tie, never remove a candidate.
export function leadValue(name: GeneratedName, style?: NamingPreference['styles'][number]) {
  const { modern = 0, meaning, phonetic } = name.scoreBreakdown;
  const fit = style ? themeFit(name.characters[0], name.characters[1], style) : 0;
  const linked = name.semanticAssessment?.roleRelation === 'coherent';
  return modern + Math.max(2 * fit, linked ? 2.5 : 0)
    + Math.min(1, (meaning - 92) / 6) - Math.max(0, 98 - phonetic) / 3;
}

function refineLead(list: Entry[], style?: NamingPreference['styles'][number]) {
  const head = list.slice(0, 5);
  const values = head.map(({ name }) => leadValue(name, style));
  const current = head[0];
  let winner = 0;
  for (let j = 1; j < head.length; j++) {
    const next = head[j];
    if (values[j] - values[0] < 1.5 || values[j] <= values[winner] ||
        next.balanceGroup !== current.balanceGroup || next.naturalness < current.naturalness - 2 ||
        next.final.preferenceCost > current.final.preferenceCost ||
        (next.final.elementAdjustment ?? 0) < Math.min(0, current.final.elementAdjustment ?? 0) ||
        (next.final.daily?.usageCost ?? 0) > (current.final.daily?.usageCost ?? 0) + 0.5 ||
        !canSwap(list, 0, j)) continue;
    winner = j;
  }
  if (!winner) return;
  const gain = values[winner] - values[0];
  const next = head[winner];
  next.final.lead = { from: winner + 1, against: current.name.givenName, gain };
  current.final.lead = { from: 1, against: next.name.givenName, gain: -gain };
  [list[0], list[winner]] = [next, current];
  next.final.rank = 1;
  current.final.rank = winner + 1;
}

// A naturalness sort can put all the names of one expression first again.
// Move at most one close alternative into the first five, keeping the same
// ten names, the leading choice and every neighbouring sound gap.
function balanceFirstFive(list: Entry[]) {
  const head = list.slice(0, 5);
  for (const missing of ['masculine', 'feminine']) {
    if (head.some((entry) => entry.balanceGroup === missing)) continue;
    const opposite = missing === 'masculine' ? 'feminine' : 'masculine';
    if (head.filter((entry) => entry.balanceGroup === opposite).length < 3) continue;
    for (let j = 5; j < Math.min(READING_GAP, list.length); j++) {
      const next = list[j];
      if (next.balanceGroup !== missing) continue;
      for (let i = 4; i > 0; i--) {
        const current = list[i];
        if (current.balanceGroup !== opposite || current.naturalness - next.naturalness > 3 ||
            current.final.priority - next.final.priority > 3 || !canSwap(list, i, j)) continue;
        list[i] = next;
        list[j] = current;
        next.final.balanced = { from: j + 1, against: current.name.givenName };
        current.final.balanced = { from: i + 1, against: next.name.givenName };
        next.final.rank = i + 1;
        current.final.rank = j + 1;
        return;
      }
    }
  }
}

interface RankingOptions {
  styleImagery?: boolean;
  firstChoices?: boolean;
  balanceGender?: boolean;
  fineOrder?: boolean;
  femaleWarmFine?: boolean;
  dailyOrder?: DailyOrder;
  gentle?: GentleContext;
  hasTendencies?: boolean;
  masculineSupply?: boolean;
  preferDistinct?: boolean;
  pairedRanking?: boolean;
  refineOrder?: boolean;
  protectHead?: boolean;
}

// Bound cross-group replacements separately from within-group ordering.
// A short request is truncated by the engine only after this entire pass.
export function rankEveryday(
  names: readonly GeneratedName[], preference?: NamingPreference, trace?: Map<string, FinalRank>,
  { preferDistinct = false, pairedRanking = false, refineOrder = false, protectHead = false, masculineSupply = false,
    gentle, dailyOrder, fineOrder, femaleWarmFine = false, hasTendencies = false, balanceGender = false,
    firstChoices = false, styleImagery = false }: RankingOptions = {},
) {
  const list = names.map((name, index) => describe(name, index, preference?.genderExpression ?? 'neutral',
    preferDistinct, gentle, hasTendencies, balanceGender));
  for (let start = 0; start < list.length; start += READING_GAP) {
    const end = Math.min(start + READING_GAP, list.length);
    for (let swaps = 0; swaps < 2; swaps++) {
      if (!improveGroup(list, start, end, hasTendencies)) break;
    }
    for (let i = start; i < end; i++) {
      let winner = i;
      for (let j = i + 1; j < end; j++) {
        if (list[j].final.priority > list[winner].final.priority && canSwap(list, i, j)) winner = j;
      }
      [list[i], list[winner]] = [list[winner], list[i]];
      list[i].final.rank = i + 1;
      trace?.set(list[i].name.givenName, list[i].final);
    }
  }
  if (pairedRanking) compareBands(list, hasTendencies);
  if (refineOrder) refineBands(list);
  if (masculineSupply) refillSecondBand(list);
  if (refineOrder && protectHead) protectFirstBand(list);
  if (dailyOrder) rankDaily(list, preferDistinct, dailyOrder, preference?.genderExpression);
  if (firstChoices) refineFirstFive(list);
  if (styleImagery) refineLead(list, preference?.styles[0]);
  if (balanceGender) balanceFirstFive(list);
  if (gentle && preference && dailyOrder === 'supported' && fineOrderEnabled(preference, fineOrder, femaleWarmFine)) {
    const before = list.slice();
    const profiles = before.slice(0, READING_GAP).map(({ name, final }, index) => {
      final.fine = { ...fineProfile(name, final.orderCost, final.daily!, gentle, preference.genderExpression), from: index + 1 };
      return final.fine;
    });
    planFineOrder(before.map((row) => row.name), profiles).forEach((original, index) => {
      list[index] = before[original];
      if (original >= READING_GAP && index !== original) list[index].final.spacingFrom = original + 1;
      list[index].final.rank = index + 1;
    });
  }
  return list.map(({ name }) => name);
}

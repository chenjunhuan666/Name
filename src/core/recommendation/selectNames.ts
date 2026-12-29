import type { GeneratedName } from '../../types';
import { createCandidateScorer, type CandidateScorer } from './scoring';
import { normalizePinyin } from '../naming/phonetic';
import { prefersBalancedEndings, usesContemporaryStyle } from './everydayStyle';
import { createStyleWindow } from './nameSimilarity';
import { admissionCost } from './partnerEvidence';
import { masculineFitCost, type MasculineOptions } from './masculineQuality';
import { pairContext } from './pairCatalog';
import { CLASSICAL_MINIMUM } from './wholeStyle';
import { meaningCost } from './wholeMeaning';
import { styleQualityCost } from './styleQuality';
import { firstChoiceCost } from './firstChoices';
import { imageryCost } from './styleImagery';
import { reserveCost } from './styleExposure';
import { neutralSearchCost } from './structureOrder';
import type { FinalRank } from './finalRanking';
import type { CandidatePair, PairDetails, PairPool, PairRequest } from './pairPool';

export const READING_GAP = 10;
export const MAX_READING_USES = 3;
// The top twenty look ahead into the next band and check a further
// sound window. Keep those candidates fixed before diversifying the rest.
export const STYLE_TAIL_START = 5 * READING_GAP;

interface Proposal {
  pair: CandidatePair;
  tailCost?: number;
  verified?: ReturnType<CandidateScorer['verify']>;
  partnerCost?: number;
  styleQuality?: ReturnType<typeof styleQualityCost>;
  fitCost?: number;
  reading: string;
  freeSounds: string[];
  priority: number;
}

export interface SelectionTrace {
  givenName: string;
  selectionRank: number;
  styleFrom?: number;
  final?: FinalRank;
  upperBound: number;
  citationCost: number;
  contextCost: number;
  usageCost: number;
  styleCost: number;
  gentle?: PairDetails['gentle'];
  distinctCost: number;
  styleMatch: number;
  styleDiscount: number;
  naturalnessCost: number;
  partnerCost: number;
  fitCost: number;
  remainingWeightCost: number;
  meaningCost?: number;
  evidence?: CandidatePair['evidence'];
  contrast?: number;
  imageryAdjustment?: number;
  supplemental?: boolean;
  choiceCost?: number;
  styleQuality?: ReturnType<typeof styleQualityCost>;
  spacingCost: number;
  tailCost?: number;
  priority: number;
  naturalness: NonNullable<ReturnType<CandidateScorer['verify']>>['naturalness'];
}

export interface SelectionPolicy {
  keepBothOrders?: boolean;
  maxVerified: number;
  sortAfterSelection?: boolean;
  accept(names: readonly GeneratedName[], name: GeneratedName): boolean;
}

export function selectNames(
  { candidates, evaluate, details, scorer: poolScorer, masculineAdmission }: PairPool,
  request: PairRequest,
  limit: number,
  policy?: SelectionPolicy,
  trace?: SelectionTrace[],
  masculine?: MasculineOptions,
): GeneratedName[] {
  const scorer = poolScorer ?? createCandidateScorer(request);
  const required = new Set(request.preference?.includeCharacters);
  const balanceEndings = !policy && !request.scoreWeights && prefersBalancedEndings(request.preference);
  // The window only makes sense when selection order is preserved.
  const styles = policy?.sortAfterSelection || required.size >= 2
    ? undefined : createStyleWindow(required, READING_GAP - 1, usesContemporaryStyle(request.preference));
  const usage = new Map<string, { position: number; count: number }>();
  const usedReadings = new Set<string>();
  const usedStarts = new Set<string>();
  // Reuse the scored proposals. Spacing can only reduce a priority, so once
  // a whole score band is below the current winner there is no need to scan it.
  const pending = new Map<number, Set<Proposal>>();
  const names: GeneratedName[] = [];
  let hasReserve = false;
  let useReserve = false;
  let verified = 0;
  let cursor = 0;
  let genderGap = 0;

  function enqueue(proposal: Proposal) {
    const key = Math.floor(proposal.priority);
    const band = pending.get(key) ?? new Set<Proposal>();
    band.add(proposal);
    pending.set(key, band);
    return band;
  }

  function nextProposal(): { proposal: Proposal; priority: number } | undefined {
    let best: Proposal | undefined;
    let bestPriority = -Infinity;
    function consider(proposal: Proposal, band: Set<Proposal>) {
      const { pair, reading, freeSounds } = proposal;
      if (proposal.fitCost && !useReserve) return;
      if (usedStarts.has(pair.first.char) || usedReadings.has(reading)) {
        band.delete(proposal);
        return;
      }
      let priority = proposal.priority;
      for (const sound of freeSounds) {
        const previous = usage.get(sound);
        if (!previous) continue;
        if (previous.count >= MAX_READING_USES) {
          band.delete(proposal);
          return;
        }
        const distance = names.length - previous.position;
        if (distance < READING_GAP) return;
        priority -= previous.count + READING_GAP / distance;
        // After the hard sound gap, an identical ending can still crowd
        // the next ten. Hold the cost for those ten, then fade it out.
        if (balanceEndings && sound === freeSounds[1] && distance < 3 * READING_GAP &&
          names[previous.position].characters[1].char === pair.last.char) {
          priority -= Math.min(1, 3 - distance / READING_GAP);
        }
      }
      if (priority < bestPriority) return;
      // Charge only the overrepresented direction in this sound window.
      // Never impose a quota, invent a label or change a displayed score.
      if (!policy && request.balanceGender && genderGap) {
        const over = genderGap > 0 ? 'masculine' : 'feminine';
        if (pairContext.expression(pair.first.char, pair.last.char) === over) {
          priority -= Math.min(6, Math.abs(genderGap) * 2);
        }
      }
      priority -= styles?.penalty(pair) ?? 0;
      if (!best || priority > bestPriority || (priority === bestPriority && pair.order < best.pair.order)) {
        best = proposal;
        bestPriority = priority;
      }
    }

    // Only repetition costs change between slots. Keep the earlier checks and readings
    // for candidates that can still return later.
    for (const key of [...pending.keys()].sort((a, b) => b - a)) {
      if (key + 1 <= bestPriority) break;
      const band = pending.get(key)!;
      for (const proposal of band) consider(proposal, band);
      if (!band.size) pending.delete(key);
    }
    while (cursor < candidates.length && candidates[cursor].upperBound >= bestPriority) {
      const pair = candidates[cursor++];
      // A strong opposite label belongs to the full ordered spelling.
      // Checking the individual character filters alone misses these.
      if (masculine?.masculineFit && pairContext.expression(pair.first.char, pair.last.char) === 'feminine') continue;
      if (usedStarts.has(pair.first.char)) continue;
      const priority = evaluate(pair);
      if (priority === undefined) continue;
      const characters = [pair.first, pair.last];
      const sounds = characters.map(({ char, pinyin }) => normalizePinyin(pinyin) || char);
      const reading = [...sounds].sort().join('-');
      const freeSounds = sounds.filter((_, i) => !required.has(characters[i].char));
      const proposal = { pair, priority, reading, freeSounds };
      consider(proposal, enqueue(proposal));
    }
    return best && { proposal: best, priority: bestPriority };
  }

  while (names.length < limit && (!policy || verified < policy.maxVerified)) {
    const winner = nextProposal();
    // A narrow style may leave only uncertain spellings. Keep them
    // as a last resort, never consuming a letter ahead of a good match
    // or letting final sorting promote them past verified alternatives.
    if (!winner && !names.length && hasReserve && !useReserve) {
      useReserve = true;
      continue;
    }
    if (!winner) break;
    const { proposal, priority } = winner;
    const { pair, reading, freeSounds } = proposal;
    pending.get(Math.floor(proposal.priority))!.delete(proposal);
    const { first, last } = pair;
    const result = proposal.verified ?? scorer.verify(first, last);
    if (!result) continue;
    if (request.wholeStyle === '古典' && result.naturalness.score < CLASSICAL_MINIMUM) continue;
    if (request.gentle?.minimum && result.naturalness.score < request.gentle.minimum(first.char, last.char)) continue;
    const { name, cost } = result;
    if (pair.supplemental && (result.naturalness.score < 90 || name.scoreBreakdown.meaning < 86 ||
        name.scoreBreakdown.phonetic < 90 || result.naturalness.expression > 0)) continue;
    // Keep the first sound window intact. Changing its first choices
    // reserves syllables and removes entire families of later candidates.
    const compareFill = masculineAdmission && balanceEndings && names.length >= READING_GAP;
    const fitCost = proposal.fitCost ?? (masculine?.masculineFit ? masculineFitCost(name) : 0);
    const partnerCost = proposal.partnerCost ?? (compareFill ? admissionCost(name) : 0);
    const meaning = request.wholeMeaning && !policy && !request.scoreWeights && !required.size
      ? meaningCost(name) : 0;
    const styleQuality = proposal.styleQuality ?? (request.styleQuality
      ? styleQualityCost(name, result.naturalness.affinity, request.preference?.styles[0], policy ? 'combined' : 'everyday')
      : undefined);
    const choiceCost = request.firstChoices && !policy ? firstChoiceCost(name)
      + (request.reserveStyle ? reserveCost(name, request.reserveStyle) : 0)
      + (request.neutralAnchors ? neutralSearchCost(name, request.neutralAnchors) : 0)
      + (request.styleImagery ? imageryCost(name, request.preference?.styles[0]) : 0) : undefined;
    const adjustment = (styleQuality ?? 0) + (choiceCost ?? 0);
    const fixedCost = cost + partnerCost + fitCost + meaning + adjustment;
    // A provisional winner cannot reserve a sound before its full cost is known.
    const tailCost = names.length >= STYLE_TAIL_START
      ? proposal.tailCost ?? request.gentle?.tailCost?.(first.char, last.char, result.naturalness.score) : undefined;
    const pendingTail = proposal.tailCost === undefined ? tailCost ?? 0 : 0;
    if ((!proposal.verified && fixedCost > 0) || pendingTail > 0) {
      if (fitCost) hasReserve = true;
      const adjusted = proposal.verified ? proposal.priority : proposal.priority - cost - partnerCost - fitCost - meaning
        - adjustment;
      enqueue({ ...proposal, priority: adjusted - pendingTail, verified: result, partnerCost, fitCost, tailCost, styleQuality });
      continue;
    }
    verified++;
    if (policy && !policy.accept(names, name)) continue;
    styles?.accept(name);
    if (!required.has(first.char)) usedStarts.add(first.char);
    if (!policy?.keepBothOrders) usedReadings.add(reading);
    for (const sound of new Set(freeSounds)) {
      usage.set(sound, { position: names.length, count: (usage.get(sound)?.count ?? 0) + 1 });
    }
    names.push(name);
    if (!policy && request.balanceGender) {
      const label = pairContext.expression(first.char, last.char);
      genderGap += label === 'masculine' ? 1 : label === 'feminine' ? -1 : 0;
      if (names.length % READING_GAP === 0) genderGap = 0;
    }
    if (trace && details) {
      const assessment = details(pair)!;
      const { context, usageCost, styleCost } = assessment;
      trace.push({
        givenName: name.givenName, selectionRank: names.length, upperBound: pair.upperBound,
        citationCost: scorer.citationCost(name.givenName), contextCost: context.penalty,
        usageCost, styleCost, gentle: assessment.gentle, remainingWeightCost: cost, tailCost,
        ...(meaning && { meaningCost: meaning }),
        ...(styleQuality !== undefined && { styleQuality }), ...(pair.evidence && { evidence: pair.evidence }),
        ...(choiceCost !== undefined && { choiceCost, contrast: pair.contrast, supplemental: pair.supplemental,
          imageryAdjustment: pair.imageryAdjustment }),
        spacingCost: proposal.priority - priority, priority,
        distinctCost: assessment.distinctCost, styleMatch: pair.styleMatch ?? 0, styleDiscount: assessment.styleDiscount,
        naturalness: result.naturalness, naturalnessCost: assessment.naturalnessCost, partnerCost, fitCost,
      });
    }
  }
  return names;
}

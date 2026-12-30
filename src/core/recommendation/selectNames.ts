import type { GeneratedName } from '../../types';
import { createCandidateScorer, type CandidateScorer } from './scoring';
import { normalizePinyin } from '../naming/phonetic';
import { calculateMeaningScore } from '../naming/scorer';
import { prefersBalancedEndings, usesContemporaryStyle } from './everydayStyle';
import { createStyleWindow } from './nameSimilarity';
import { admissionCost } from './partnerEvidence';
import { masculineFitCost, type MasculineOptions } from './masculineQuality';
import { pairContext } from './pairCatalog';
import { CLASSICAL_MINIMUM } from './wholeStyle';
import { assessWholeMeaning, meaningCost } from './wholeMeaning';
import { styleQualityCost, styleQualityLowerBound } from './styleQuality';
import { firstChoiceCost, firstChoiceLowerBound } from './firstChoices';
import { imageryCost, imageryLowerBound } from './styleImagery';
import { reserveCost, reserveLowerBound } from './styleExposure';
import { neutralSearchCost, neutralSearchLowerBound } from './structureOrder';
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
  basePriority: number;
  priority: number;
}

interface RankedEntry {
  proposal: Proposal;
  score: number;
  order: number;
}

function higherProposal(a: Proposal, b: Proposal): boolean {
  return a.priority > b.priority || (a.priority === b.priority && a.pair.order < b.pair.order);
}

function pushProposal(heap: Proposal[], item: Proposal): void {
  let i = heap.length;
  heap.push(item);
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (!higherProposal(item, heap[parent])) break;
    heap[i] = heap[parent];
    i = parent;
  }
  heap[i] = item;
}

function popProposal(heap: Proposal[]): Proposal | undefined {
  const n = heap.length;
  if (!n) return undefined;
  const top = heap[0];
  const last = heap.pop()!;
  if (n > 1) {
    let i = 0;
    const half = (n - 1) >> 1;
    while (i < half) {
      let child = (i << 1) + 1;
      const right = child + 1;
      if (right < n - 1 && higherProposal(heap[right], heap[child])) child = right;
      if (!higherProposal(heap[child], last)) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = last;
  }
  return top;
}

function heapifyProposals(heap: Proposal[]): void {
  const n = heap.length;
  for (let start = (n >> 1) - 1; start >= 0; start -= 1) {
    let i = start;
    const item = heap[i];
    const half = n >> 1;
    while (i < half) {
      let child = (i << 1) + 1;
      const right = child + 1;
      if (right < n && higherProposal(heap[right], heap[child])) child = right;
      if (!higherProposal(heap[child], item)) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = item;
  }
}

function higherEntry(a: RankedEntry, b: RankedEntry): boolean {
  return a.score > b.score || (a.score === b.score && a.order < b.order);
}

function pushEntry(heap: RankedEntry[], item: RankedEntry): void {
  let i = heap.length;
  heap.push(item);
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (!higherEntry(item, heap[parent])) break;
    heap[i] = heap[parent];
    i = parent;
  }
  heap[i] = item;
}

function popEntry(heap: RankedEntry[]): RankedEntry | undefined {
  const n = heap.length;
  if (!n) return undefined;
  const top = heap[0];
  const last = heap.pop()!;
  if (n > 1) {
    let i = 0;
    const half = (n - 1) >> 1;
    while (i < half) {
      let child = (i << 1) + 1;
      const right = child + 1;
      if (right < n - 1 && higherEntry(heap[right], heap[child])) child = right;
      if (!higherEntry(heap[child], last)) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = last;
  }
  return top;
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
  { candidates, sortedBySearchBound, evaluate, details, hints, scorer: poolScorer, masculineAdmission }: PairPool,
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
  // Reuse scored proposals across slots via branch-and-bound heaps.
  // Within the same slot (while names.length is unchanged during lazy
  // verification deferrals), dynamic spacing/style/gender penalties are
  // invariant, so slotHeap preserves evaluated candidates in O(log M)
  // without rescanning pending proposals on every deferral.
  const baseHeap: Proposal[] = [];
  const reserveHeap: Proposal[] = [];
  const slotDeferredHeap: RankedEntry[] = [];
  const slotHeap: RankedEntry[] = [];
  const blockedUntil = new Map<number, Proposal[]>();
  const names: GeneratedName[] = [];
  let hasReserve = false;
  let useReserve = false;
  let verified = 0;
  let cursor = 0;
  let genderGap = 0;

  function enqueue(proposal: Proposal) {
    if (proposal.fitCost && !useReserve) {
      pushProposal(reserveHeap, proposal);
    } else {
      pushProposal(baseHeap, proposal);
    }
  }

  function evaluateBase(proposal: Proposal) {
    const { pair, reading, freeSounds } = proposal;
    if (usedStarts.has(pair.first.char) || usedReadings.has(reading)) return;
    let priority = proposal.priority;
    let blockedUntilSlot = 0;
    const secondSound = freeSounds[1];
    for (let i = 0; i < freeSounds.length; i += 1) {
      const sound = freeSounds[i];
      const previous = usage.get(sound);
      if (!previous) continue;
      if (previous.count >= MAX_READING_USES) return;
      const distance = names.length - previous.position;
      if (distance < READING_GAP) {
        const unlock = previous.position + READING_GAP;
        if (unlock > blockedUntilSlot) blockedUntilSlot = unlock;
        continue;
      }
      priority -= previous.count + READING_GAP / distance;
      // After the hard sound gap, an identical ending can still crowd
      // the next ten. Hold the cost for those ten, then fade it out.
      if (balanceEndings && sound === secondSound && distance < 3 * READING_GAP &&
        names[previous.position].characters[1].char === pair.last.char) {
        priority -= Math.min(1, 3 - distance / READING_GAP);
      }
    }
    if (blockedUntilSlot > 0) {
      if (blockedUntilSlot < limit) {
        let bucket = blockedUntil.get(blockedUntilSlot);
        if (!bucket) {
          bucket = [];
          blockedUntil.set(blockedUntilSlot, bucket);
        }
        bucket.push(proposal);
      }
      return;
    }
    // Charge only the overrepresented direction in this sound window.
    // Never impose a quota, invent a label or change a displayed score.
    if (!policy && request.balanceGender && genderGap) {
      const over = genderGap > 0 ? 'masculine' : 'feminine';
      if (pairContext.expression(pair.first.char, pair.last.char) === over) {
        priority -= Math.min(6, Math.abs(genderGap) * 2);
      }
    }
    if (styles) {
      const top = slotHeap[0];
      if (top && (priority < top.score || (priority === top.score && pair.order > top.order))) {
        pushEntry(slotDeferredHeap, { proposal, score: priority, order: pair.order });
        return;
      }
      priority -= styles.penalty(pair);
    }
    pushEntry(slotHeap, { proposal, score: priority, order: pair.order });
  }

  function canBeatTop(upperScore: number, order: number): boolean {
    const top = slotHeap[0];
    return !top || upperScore > top.score || (upperScore === top.score && order < top.order);
  }

  function drainPending() {
    for (;;) {
      const baseTop = baseHeap[0];
      const defTop = slotDeferredHeap[0];
      const takeBase = Boolean(baseTop && canBeatTop(baseTop.priority, baseTop.pair.order));
      const takeDef = Boolean(defTop && canBeatTop(defTop.score, defTop.order));
      if (!takeBase && !takeDef) break;
      if (takeDef && (!takeBase || defTop!.score > baseTop!.priority ||
          (defTop!.score === baseTop!.priority && defTop!.order < baseTop!.pair.order))) {
        const entry = popEntry(slotDeferredHeap)!;
        const score = entry.score - styles!.penalty(entry.proposal.pair);
        pushEntry(slotHeap, { proposal: entry.proposal, score, order: entry.order });
      } else {
        evaluateBase(popProposal(baseHeap)!);
      }
    }
  }

  function advanceSlot() {
    const before = baseHeap.length;
    for (let i = 0; i < slotHeap.length; i += 1) {
      const proposal = slotHeap[i].proposal;
      if (!usedStarts.has(proposal.pair.first.char) && !usedReadings.has(proposal.reading)) {
        baseHeap.push(proposal);
      }
    }
    slotHeap.length = 0;
    for (let i = 0; i < slotDeferredHeap.length; i += 1) {
      const proposal = slotDeferredHeap[i].proposal;
      if (!usedStarts.has(proposal.pair.first.char) && !usedReadings.has(proposal.reading)) {
        baseHeap.push(proposal);
      }
    }
    slotDeferredHeap.length = 0;
    const unblocked = blockedUntil.get(names.length);
    if (unblocked) {
      blockedUntil.delete(names.length);
      for (let i = 0; i < unblocked.length; i += 1) {
        const proposal = unblocked[i];
        if (!usedStarts.has(proposal.pair.first.char) && !usedReadings.has(proposal.reading)) {
          baseHeap.push(proposal);
        }
      }
    }
    const added = baseHeap.length - before;
    if (added > 0) {
      if (added >= 16 || before === 0) {
        heapifyProposals(baseHeap);
      } else {
        for (let k = before; k < baseHeap.length; k += 1) {
          let i = k;
          const item = baseHeap[i];
          while (i > 0) {
            const parent = (i - 1) >> 1;
            if (!higherProposal(item, baseHeap[parent])) break;
            baseHeap[i] = baseHeap[parent];
            i = parent;
          }
          baseHeap[i] = item;
        }
      }
    }
  }

  const useMeaningCost = Boolean(request.wholeMeaning && !policy && !request.scoreWeights && !required.size);
  const useChoiceCost = Boolean(request.firstChoices && !policy);
  const useStyleQuality = Boolean(request.styleQuality);
  const needPreCost = useStyleQuality || useChoiceCost || useMeaningCost;
  const targetStyle = request.preference?.styles[0];
  const qualitySource = policy ? 'combined' : 'everyday';
  const exactPhonetic = scorer.isV2 && scorer.synergyOrder === Boolean(request.synergyOrder);

  function computePreCost(pair: CandidatePair): number {
    if (!needPreCost) return 0;
    const pairHints = hints?.(pair);
    const phonetic = exactPhonetic && pair.rhythmScore !== undefined ? pair.rhythmScore : 100;
    const modernUpper = scorer.isV2 && pairHints?.modernUpper !== undefined ? pairHints.modernUpper : 100;
    let cost = 0;
    if (useStyleQuality) {
      const affinity = pairHints?.context ? pairHints.context.affinity : 1;
      cost += styleQualityLowerBound(
        pair.first,
        pair.last,
        affinity,
        modernUpper,
        targetStyle,
        qualitySource,
        pairHints?.ambiguousUsage ?? false,
      );
    }
    if (useChoiceCost || useMeaningCost) {
      let meaningUpper = 100;
      let coherenceLower = 0;
      let wmScoreUpper = 94;
      if (scorer.isV2 && pairHints) {
        if (request.wholeMeaning) {
          if (pairHints.context) {
            let wm = pairHints.wholeMeaning;
            if (!wm) {
              wm = assessWholeMeaning([pair.first, pair.last], { context: pairHints.context, phrase: false });
              pairHints.wholeMeaning = wm;
            }
            wmScoreUpper = wm.score;
            meaningUpper = pairHints.meaningUpper ??= calculateMeaningScore([pair.first, pair.last], wm);
            coherenceLower = wm.roleRelation === 'coherent' ? 0 : wm.roleRelation === 'neutral' ? 1 : 2;
          }
        } else {
          const sem = pairHints.semantic;
          wmScoreUpper = sem.score;
          meaningUpper = pairHints.meaningUpper ??= calculateMeaningScore([pair.first, pair.last], sem);
          coherenceLower = sem.roleRelation === 'coherent' ? 0 : sem.roleRelation === 'neutral' ? 1 : 2;
        }
      }
      if (useMeaningCost) {
        cost += Math.max(0, 94 - Math.max(76, wmScoreUpper)) / 12;
      }
      if (useChoiceCost) {
        const given = pair.first.char + pair.last.char;
        cost += firstChoiceLowerBound(pair.first, pair.last, modernUpper, phonetic, meaningUpper, coherenceLower);
        if (request.reserveStyle) {
          cost += reserveLowerBound(given, request.reserveStyle, modernUpper, phonetic, meaningUpper);
        }
        if (request.neutralAnchors) {
          cost += neutralSearchLowerBound(given, request.neutralAnchors, modernUpper, phonetic, meaningUpper);
        }
        if (request.styleImagery) {
          cost += imageryLowerBound(modernUpper, phonetic, targetStyle);
        }
      }
    }
    return cost > 1e-9 ? cost - 1e-9 : 0;
  }

  const useSearchBound = Boolean(sortedBySearchBound);

  function nextProposal(): { proposal: Proposal; priority: number } | undefined {
    drainPending();
    while (cursor < candidates.length) {
      const pair = candidates[cursor];
      const bound = useSearchBound ? (pair.searchBound ?? pair.upperBound) : pair.upperBound;
      if (bound < (slotHeap[0]?.score ?? -Infinity)) break;
      cursor++;
      // A strong opposite label belongs to the full ordered spelling.
      // Checking the individual character filters alone misses these.
      if (masculine?.masculineFit && pairContext.expression(pair.first.char, pair.last.char) === 'feminine') continue;
      if (usedStarts.has(pair.first.char)) continue;
      const basePriority = evaluate(pair);
      if (basePriority === undefined) continue;
      const p0 = normalizePinyin(pair.first.pinyin) || pair.first.char;
      const p1 = normalizePinyin(pair.last.pinyin) || pair.last.char;
      const reading = p0 <= p1 ? `${p0}-${p1}` : `${p1}-${p0}`;
      if (usedReadings.has(reading)) continue;
      const freeSounds: string[] = [];
      if (!required.has(pair.first.char)) freeSounds.push(p0);
      if (!required.has(pair.last.char)) freeSounds.push(p1);
      const priority = basePriority - computePreCost(pair);
      const proposal: Proposal = { pair, basePriority, priority, reading, freeSounds };
      if (!canBeatTop(priority, pair.order)) {
        pushProposal(baseHeap, proposal);
      } else {
        evaluateBase(proposal);
      }
    }
    const best = popEntry(slotHeap);
    return best && { proposal: best.proposal, priority: best.score };
  }

  while (names.length < limit && (!policy || verified < policy.maxVerified)) {
    const winner = nextProposal();
    // A narrow style may leave only uncertain spellings. Keep them
    // as a last resort, never consuming a letter ahead of a good match
    // or letting final sorting promote them past verified alternatives.
    if (!winner && !names.length && hasReserve && !useReserve) {
      useReserve = true;
      while (reserveHeap.length) pushProposal(baseHeap, reserveHeap.pop()!);
      continue;
    }
    if (!winner) break;
    const { proposal, priority } = winner;
    const { pair, reading, freeSounds } = proposal;
    const { first, last } = pair;
    const pairHints = hints?.(pair);
    const result = proposal.verified ?? scorer.verify(first, last, pairHints);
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
      ? styleQualityCost(
          name,
          result.naturalness.affinity,
          request.preference?.styles[0],
          policy ? 'combined' : 'everyday',
          pairHints?.reading,
          pairHints?.ambiguousUsage,
        )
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
      const adjusted = proposal.verified ? proposal.priority : proposal.basePriority - cost - partnerCost - fitCost - meaning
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
    advanceSlot();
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

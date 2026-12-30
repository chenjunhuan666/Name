import type { GeneratedName, NamingCharacter } from '../../types';
import { createClassicPhraseLookup } from '../classics/classicRepository';
import { createPairVerifierV2 } from '../naming/nameGenerator';
import { searchNamePairs, type PairSearchOptions } from '../naming/retrieval/pairSearch';
import { assessSemanticPair, assessSemanticPairRepair, assessSemanticPairV3 } from '../naming/semanticPair';
import { classicWeightCost, defaultWeights, remainingWeightCost, withScoreWeights } from '../scoreWeights';
import type { AssessHints, PairRequest } from './pairPool';
import { wordReading } from './dailyOrder';
import { assessNameReading, withNaturalness, type NaturalnessAssessment } from './naturalness';
import { withWholeMeaning } from './wholeMeaning';

export type RankingModel = NonNullable<PairSearchOptions['rankingModel']>;
const semanticModels = { v2: assessSemanticPair, v3: assessSemanticPairV3, repair: assessSemanticPairRepair };

// Every source shares one request-scoped scorer. A reverse order is only
// reusable if the generator independently verified it for this surname.
export function createCandidateScorer(
  request: PairRequest, rankingModel: RankingModel = 'v2', conversationScoring = false,
  avoidFixedExpressions = false, synergyOrder = Boolean(request.synergyOrder),
) {
  const { scoreWeights: weights } = request;
  const increase = weights ? weights.classic - defaultWeights.classic : 0;
  const classicWorks = request.classicWorks ?? [];
  const classicLookup = classicWorks.length ? createClassicPhraseLookup(classicWorks) : undefined;
  const citations = increase > 0 ? classicLookup : undefined;
  const cache = new Map<string, GeneratedName | undefined>();
  // Retain the original calculation through selection and final ordering.
  // Scoring the adjusted modern dimension a second time changes the prior.
  const readings = new Map<string, NaturalnessAssessment>();
  let skippedExpression = false;
  const surnameChar = request.surnameChar ?? request.characters.find((item) => item.char === request.surname.trim());
  const resolveSurname = synergyOrder && !request.surnamePronunciationsResolved;
  const verifyPairV2 = rankingModel === 'v2'
    ? createPairVerifierV2({
        ...request,
        surnameReadings: resolveSurname,
        toneSandhi: synergyOrder,
      })
    : undefined;
  const canUseMemo = Boolean(
    request.memo &&
    verifyPairV2 &&
    (!request.preference?.classicPreference || request.preference.classicPreference === 'none'),
  );
  const verifiedMemo = canUseMemo ? request.memo!.verifiedBase : undefined;
  const isPass1 = Boolean(verifiedMemo && !classicLookup);

  function verify(first: NamingCharacter, last: NamingCharacter, hints?: AssessHints) {
    const given = first.char + last.char;
    if (!cache.has(given)) {
      if (verifiedMemo && !isPass1 && verifiedMemo.has(given)) {
        const base = verifiedMemo.get(given);
        if (base === null) {
          cache.set(given, undefined);
        } else if (base) {
          if (avoidFixedExpressions && wordReading(first, last)?.fixed) {
            skippedExpression = true;
            return;
          }
          if (!classicLookup!.has(given)) {
            cache.set(given, base.finalRaw);
            readings.set(given, base.reading.naturalness);
          } else {
            const freshRaw = verifyPairV2!(first, last, base.raw.semanticAssessment);
            if (!freshRaw) {
              cache.set(given, undefined);
            } else {
              readings.set(given, base.reading.naturalness);
              cache.set(given, request.wholeMeaning ? withWholeMeaning(freshRaw, base.reading) : freshRaw);
            }
          }
        }
      } else if (verifyPairV2) {
        const verified = verifyPairV2(first, last, hints?.semantic);
        cache.set(given, verified);
        if (isPass1 && !verified) verifiedMemo!.set(given, null);
      } else {
        const options = { ...request, characters: [first, last], limit: 2 };
        const names = searchNamePairs({
          ...options, rankingModel, beamWidthPerFirst: 1,
          surnameReadings: resolveSurname,
          toneSandhi: synergyOrder,
        }).names;
        cache.set(given, undefined);
        cache.set(last.char + first.char, undefined);
        for (const name of names) cache.set(name.givenName, name);
      }
    }
    const raw = cache.get(given);
    if (!raw) return;
    if (avoidFixedExpressions && wordReading(first, last)?.fixed) {
      skippedExpression = true;
      return;
    }
    let naturalness = readings.get(given);
    if (!naturalness) {
      const reading = assessNameReading(raw, surnameChar, conversationScoring, hints && {
        language: hints.reading,
        context: hints.context,
        family: hints.family,
        era: hints.era,
        phrase: hints.phrase,
      });
      naturalness = reading.naturalness;
      readings.set(given, naturalness);
      const finalRaw = request.wholeMeaning ? withWholeMeaning(raw, reading, hints?.wholeMeaning) : raw;
      if (request.wholeMeaning) cache.set(given, finalRaw);
      if (isPass1) verifiedMemo!.set(given, { raw, reading, finalRaw });
    }
    const name = withScoreWeights(withNaturalness(cache.get(given)!, naturalness), weights);
    return {
      name, naturalness,
      cost: weights ? remainingWeightCost(name.scoreBreakdown, weights) : 0,
    };
  }
  return {
    conversationScoring,
    isV2: rankingModel === 'v2',
    synergyOrder,
    hasCitationCost: increase > 0,
    get skippedExpression() { return skippedExpression; },
    readings,
    assessSemantic: semanticModels[rankingModel],
    // The lazy search needs an upper bound. Charge the citation before
    // shortlisting and only the remaining dimensions after verification.
    citationCost: (given: string) => citations ? classicWeightCost(increase, citations.get(given)) : 0,
    verify,
  };
}

export type CandidateScorer = ReturnType<typeof createCandidateScorer>;

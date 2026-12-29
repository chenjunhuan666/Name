import {
  NAMING_BENCHMARK_CLASS_GAIN as grades,
  NAMING_BENCHMARK_LIMITS,
  NAMING_BENCHMARK_RELEVANT_CLASSES,
} from '../../config/namingBenchmark';
import { GENERATOR_LIMITS, NAMING_SCORE_DIMENSIONS } from '../../config/namingScore';
import type { GeneratedName, NameBenchmarkClass, NameBenchmarkJudgement } from '../../types';
import { surnameReadingContext } from '../../data/surnamePronunciations';
import { normalizePinyin } from '../naming/phonetic';
import { MAX_READING_USES, READING_GAP, STYLE_TAIL_START } from './selectNames';
import { defaultWeights, isDefaultWeights, normalizeWeights, weightedScore, weightsFor } from '../scoreWeights';
import { usesContemporaryStyle } from './everydayStyle';
import { dailyPriority, wordReading } from './dailyOrder';
import { fineOrderEnabled, fineProfile, MAX_SPACING_SHIFT, planFineOrder } from './fineOrder';
import { baziElementAdjustment, leadValue, type FinalRank } from './finalRanking';
import { eraPenalty } from './eraContext';
import type { NameFilters } from './filters';
import type { inspectRecommendations, RecommendationRequest } from './index';
import { fullNameWarning, nameUsagePriority } from './nameUsage';
import { pairContext, pairUsage, soundKey } from './pairCatalog';
import { refinementPriority } from './partnerEvidence';
import { headCost, masculineFitCost, preferenceMargin, REFILL_MARGIN } from './masculineQuality';
import { visibleRecommendations } from './presentation';
import { gentleContext, selectStyleSource } from './gentleStyle';
import { CLASSICAL_MINIMUM, wholeStyleFit, wholeStyleSource } from './wholeStyle';
import { assessWholeMeaning, meaningCost } from './wholeMeaning';
import { assessNameReading } from './naturalness';
import { calculateMeaningScore } from '../naming/scorer';
import { styleQualityCost, styleEvidence } from './styleQuality';
import { surnameFit } from './surnameUsage';
import { additionalPairs, expandedStyle, familyContrast, firstChoiceCost } from './firstChoices';
import { imageryAdjustment, imageryCost, styleSupplements } from './styleImagery';
import { planStyleOrder } from './styleOrder';
import { neutralAnchors, neutralSearchCost, refineStyleChoices, structurePlan, structureStyle } from './structureOrder';
import { distinguishStyles } from './styleContrastOrder';
import { eligibleAlternative, enrichStyle, focusStyle } from './styleEnrichment';
import { exposureStyle, reserveCost } from './styleExposure';
import { diversityPlans } from './styleDiversity';
import { createClassicPhraseIndex } from '../classics/classicRepository';
import { classicalPairs } from './classicalReading';

type Inspection = ReturnType<typeof inspectRecommendations>;
type Display = Pick<NameFilters, 'sortBy' | 'visibleLimit'>;

// Audit the entire generated set (including the second page). Summarize
// language signals only on the first ten actually shown in the chosen order.
export function evaluateRecommendations(request: RecommendationRequest, result: Inspection, display: Display) {
  const { names, diagnostics, source } = result;
  const required = [...new Set(request.preference?.includeCharacters)];
  const excluded = new Set(request.preference?.excludeCharacters);
  const expectedWeights = (request.scoreWeights && normalizeWeights(request.scoreWeights)) ?? defaultWeights;
  const expectDaily = diagnostics.config.dailyOrder && source === 'everyday' && required.length === 0 &&
    isDefaultWeights(expectedWeights) && usesContemporaryStyle(request.preference);
  const starts = new Set<string>();
  const readings = new Map<string, number[]>();
  const seen = new Set<string>();
  const dailyOrigins = new Set<number>();
  const traces = new Map(diagnostics.rows.map((row) => [row.givenName, row]));
  const guard = source === 'everyday' && diagnostics.config.masculineFit && !required.length &&
    request.preference?.genderExpression === 'masculine' && (!request.scoreWeights || isDefaultWeights(expectedWeights));
  const hasMatch = guard && names.some((n) => masculineFitCost(n) === 0);
  const config = diagnostics.config;
  const wholeMeaning = config.wholeMeaning && config.rankingModel === 'v2';
  const styleQuality = config.styleQuality && config.balancedStyles && config.rankingModel === 'v2' &&
    !required.length && isDefaultWeights(expectedWeights) && !request.preferDistinct && !request.styleSource?.preview &&
    (diagnostics.stages[0]?.source === 'combined' || request.favoritePreference?.surname !== request.surname.trim()) &&
    (!request.preference?.classicPreference || request.preference.classicPreference === 'none');
  const surnameChar = request.surnameChar ?? request.characters.find(({ char }) => char === request.surname.trim());
  const automatic = config.balancedStyles && diagnostics.stages.some((stage) => stage.source === 'everyday');
  const whole = automatic ? wholeStyleSource(request.styleSource, request.preference) : undefined;
  const styleRequest = config.masculineFit && isDefaultWeights(expectedWeights)
    ? selectStyleSource(request.styleSource, request.preference, config) : undefined;
  const scope = source === 'everyday' ? styleRequest : undefined;
  const { ending: surnameEnding } = surnameReadingContext(
    request.surname, request.pronunciations, Boolean(config.synergyOrder),
  );
  const context = styleRequest && diagnostics.stages[0]?.source === 'everyday'
    ? gentleContext(styleRequest.library, styleRequest.style, config,
      surnameEnding, styleRequest.gender,
      request.favoritePreference?.surname === request.surname.trim() || !!request.preferDistinct) : undefined;
  const gentle = scope && context;
  const firstChoices = config.firstChoices && styleQuality && source === 'everyday';
  const styleImagery = firstChoices && config.styleImagery && (request.preference?.styles.length ?? 0) <= 1;
  const gender = request.preference?.genderExpression;
  const classicalReading = config.classicalReading && config.styleOrder && styleImagery && whole?.style === '古典' &&
    Boolean(request.classicWorks?.length);
  const supplement = firstChoices && !gentle && gender && gender !== 'neutral' && expandedStyle(request.preference?.styles[0])
    ? classicalReading ? classicalPairs(gender, createClassicPhraseIndex(request.classicWorks ?? []))
      : styleImagery ? styleSupplements(gender, request.preference?.styles[0]) : additionalPairs(gender)
    : undefined;
  const allowed = new Set((whole?.eligible ?? scope?.eligible ?? request.characters).map(({ char }) => char));
  const violations: string[] = [];
  if (whole && (source !== 'everyday' || result.matchedStyle !== whole.style)) violations.push('整名风格回退或标记不符');
  const fine = gentle && scope?.gender && config.dailyOrder === 'supported' && !request.preferDistinct &&
    request.favoritePreference?.surname !== request.surname.trim() &&
    fineOrderEnabled(request.preference, config.fineOrder, Boolean(config.synergyOrder));
  const expectBalance = Boolean(
    automatic &&
    request.preference?.genderExpression === 'neutral' &&
    !required.length &&
    isDefaultWeights(expectedWeights) &&
    request.favoritePreference?.surname !== request.surname.trim() &&
    !request.preferDistinct &&
    whole?.style !== '中性' &&
    (!request.preference?.classicPreference || request.preference.classicPreference === 'none'),
  );
  let balancedCount = 0;
  const fineRows = new Map<number, NonNullable<FinalRank['fine']>>();
  const fineOrigins = new Map<number, number>();
  const origins = names.map((n, i) => (traces.get(n.givenName)?.styleFrom ?? i + 1) - 1);
  const diversity = styleImagery && config.styleOrder && config.styleDiversity && !config.candidateSubset
    ? exposureStyle(request.preference) : undefined;
  if (diagnostics.reserve && !diversity) violations.push('候补搭配不符合当前筛选条件');
  const structure = styleImagery && config.styleOrder && config.styleDiversity === true && config.structureOrder &&
    !config.candidateSubset ? structureStyle(request.preference) : undefined;
  const reference = diagnostics.neutralReference;
  const supply = diagnostics.supply;
  if (supply || result.alternatives) {
    if (!config.enrichStyles || !config.reviewChoices || !focusStyle(structure)) {
      violations.push('候补整名不符合筛选条件');
    } else {
      const used = new Set(names.map((n) => n.givenName));
      for (const n of result.alternatives ?? []) {
        if (used.has(n.givenName) || n.surname !== request.surname.trim() || !n.homophoneAssessment.safe ||
            !eligibleAlternative(n, structure) || n.characters.some((c) => excluded.has(c.char) || !allowed.has(c.char))) {
          violations.push('候补整名重复或未达到质量要求');
        }
        used.add(n.givenName);
      }
      if (supply) {
        const admitted = enrichStyle(supply, structure, gender === 'neutral', surnameEnding);
        const proposed = config.distinguishStyles && structure !== '中性'
          ? distinguishStyles(admitted, admitted.map((_, i) => i), structure, gender === 'neutral', surnameEnding)
            .map((id) => admitted[id]) : admitted;
        if (proposed.length !== supply.origins.length || proposed.length < names.length ||
            names.some((n, i) => proposed[i]?.givenName !== n.givenName || supply.origins[origins[i]] !== n.givenName)) {
          violations.push('整名扩充顺序无法复算');
        }
      }
    }
  }
  const wideReview = diversity || (config.reviewChoices && structure === '温润');
  const anchors = reference?.length === 5 ? neutralAnchors(reference) : undefined;
  if (reference && (structure !== '中性' || !anchors || diagnostics.reserve || reference[0].givenName !== names[0]?.givenName)) {
    violations.push('中性候补与原名单不符');
  }
  const styleOrder = styleImagery && config.styleOrder && request.preference?.styles.length === 1 &&
    (request.preference.styles[0] !== '中性' || !!diversity);
  const full = request.limit === undefined || names.length < request.limit || request.limit >= GENERATOR_LIMITS.defaultResultLimit;
  const beforeStyle = names.slice();
  // A reserve promoted into the first five can be displaced again by
  // the second review. Full lists must still reproduce every origin.
  const repeatedReview = classicalReading && config.classicalAssociations && request.preference?.rarityPreference === 'balanced';
  const valid = new Set(origins).size === names.length && origins.every((from, i) =>
    Number.isInteger(from) && from >= 0 && (Math.floor(from / READING_GAP) === Math.floor(i / READING_GAP) ||
      ((wideReview || (classicalReading && (i < 5 || from < READING_GAP || repeatedReview))) &&
        from < Math.max(names.length, GENERATOR_LIMITS.defaultResultLimit))) &&
    (!full || from < names.length) && (styleOrder || from === i));
  if (!valid) violations.push('风格复排位置异常');
  else if (full && styleOrder) {
    origins.forEach((from, i) => { beforeStyle[from] = names[i]; });
    const review = config.classicalAssociations ? { ending: surnameEnding } : undefined;
    const initial = planStyleOrder(beforeStyle, request.preference, classicalReading, review);
    const plans = !reference && diversity && config.styleDiversity === true && names.length >= 5
      ? diversityPlans(beforeStyle, initial, diversity, gender === 'neutral', surnameEnding) : [{ order: initial }];
    if (!supply && !plans.some(({ order }) => {
      if (!structure) return order.every((from, i) => from === origins[i]);
      const plan = structurePlan(beforeStyle, order, structure, gender === 'neutral', surnameEnding, anchors ? reference : undefined);
      const reviewed = config.reviewChoices
        ? refineStyleChoices(beforeStyle, plan.order, structure, gender === 'neutral', surnameEnding) : plan.order;
      const final = config.distinguishStyles && config.reviewChoices && config.enrichStyles &&
        (structure === '自然' || structure === '温润')
        ? distinguishStyles(beforeStyle, reviewed, structure, gender === 'neutral', surnameEnding) : reviewed;
      return (!reference || Number.isFinite(plan.value)) && final.every((from, i) => from === origins[i]);
    })) {
      violations.push('风格复排顺序无法复算');
    }
  }
  if (traces.size !== names.length || diagnostics.rows.length !== names.length) violations.push('轨迹数量不符');

  for (const [index, name] of names.entries()) {
    const { fullName, givenName, characters, scoreBreakdown } = name;
    const [first, last] = characters.map(({ char }) => char);
    const fail = (reason: string) => violations.push(fullName + ' · ' + reason);
    if (seen.has(fullName)) fail('姓名重复');
    seen.add(fullName);
    if (starts.has(first) && !required.includes(first)) fail('非指定首字重复');
    starts.add(first);
    if (givenName !== first + last || fullName !== request.surname.trim() + givenName ||
        required.some((char) => !givenName.includes(char)) ||
        [first, last].some((char) => excluded.has(char) || !allowed.has(char))) fail('违反用字条件');
    if (!name.homophoneAssessment.safe) fail('命中负面谐音');
    if (!scope && context?.allowFallback && !context.allowFallback(name)) fail('自动回退绕过温润男名筛选');
    if (diagnostics.config.dailyOrder && required.length < 2 && wordReading(...characters)?.fixed) fail('固定词语占据自动推荐');
    const pop = required.length < 2 ? pairUsage().popularity(givenName, request.preferDistinct, required.length === 1) : undefined;
    const softHomophone = Boolean(
      config.synergyOrder &&
      gentle &&
      !request.preferDistinct &&
      pop?.reason === 'homophone' &&
      (pop.surnames ?? 0) <= pairUsage().median,
    );
    if (pop?.reason && !softHomophone) {
      fail('命中高频搭配或读音');
    }
    if (request.preferDistinct && required.length < 2 && request.styleExamples?.surname === name.surname &&
        request.styleExamples.sounds.has(soundKey(givenName))) fail('与风格参考同名或同音同调');
    const supplied = !!supplement?.has(givenName);
    const additional = gentle?.isExtra(first, last) || supplied;
    const direct = supplied ? gender : pairContext.expression(first, last);
    const target = request.preference?.genderExpression;
    if (automatic && required.length < 2 && target && target !== 'neutral' &&
        direct && direct !== 'neutral' && direct !== target) fail('自动推荐与指定性别不符');
    if (whole && (wholeStyleFit(whole.style, characters[0], characters[1], direct, name.classic) === undefined ||
        (whole.style === '古典' && (scoreBreakdown.modern ?? 0) < CLASSICAL_MINIMUM))) {
      fail('整名搭配未达到所选风格条件');
    }
    if (styleRequest?.gender && diagnostics.stages.some((s) => s.source === 'everyday') &&
        direct && direct !== 'neutral' && direct !== styleRequest.gender) fail('风格搭配与性别不符');
    if (source === 'everyday' && !pairContext.evidence(first, last) && !additional) fail('缺少顺序搭配记录');
    // Verify the engine order, before the user applies a separate display sort.
    if (source === 'everyday') {
      const sounds = characters.filter(({ char }) => !required.includes(char))
        .map(({ char, pinyin }) => normalizePinyin(pinyin) || char);
      for (const sound of new Set(sounds)) {
        const positions = readings.get(sound) ?? [];
        if (positions.length && index - positions.at(-1)! < READING_GAP) fail('推荐顺序同音间隔过短');
        if (positions.length >= MAX_READING_USES) fail('同音使用次数超限');
        readings.set(sound, [...positions, index]);
      }
    }
    if (nameUsagePriority(name.surname, givenName, required, characters, undefined, wholeMeaning) === 'skip') fail('应避让的日常用语');
    const weights = weightsFor(name);
    if (NAMING_SCORE_DIMENSIONS.some(({ key }) => weights[key] !== expectedWeights[key])) fail('权重与请求不符');
    if (NAMING_SCORE_DIMENSIONS.some(({ key }) => !Number.isFinite(scoreBreakdown[key])) ||
        weightedScore(scoreBreakdown, weights) !== name.score) fail('综合分无法复算');
    const row = traces.get(givenName);
    if (!row) {
      fail('缺少入选轨迹');
      continue;
    }
    if (Boolean(row.supplemental) !== supplied || (supplied && (row.naturalness.score < 90 ||
        scoreBreakdown.meaning < 86 || scoreBreakdown.phonetic < 90 || row.naturalness.expression > 0))) {
      fail('新增搭配依据或质量不符');
    }
    // The upper bound already accounts for citations and era. The language
    // sub-signals overlap and are included once inside contextCost.
    const assessment = gentle?.assess(name.surname, first, last);
    if (gentle && scope && assessment) {
      const anchored = characters.some((c) => c.styleTags.includes(scope.style));
      if (assessment.conflict || !gentle.accepts(first, last) || row.naturalness.score < (gentle.minimum?.(first, last) ?? 0) ||
          (!anchored && (!gentle.infer || !assessment.inferred ||
            (!additional && pairContext.expression(first, last) !== 'masculine'))) ||
          (Object.keys(assessment) as (keyof typeof assessment)[]).some((k) => row.gentle?.[k] !== assessment[k])) {
        fail('整名风格校验失败');
      }
      const expression = pairContext.expression(first, last) === 'neutral' ? 2 : 0;
      if (row.final?.preferenceCost !== expression + assessment.cost) fail('风格与性别排序无法复算');
    }
    const tail = !diagnostics.retainedOriginal && row.selectionRank > STYLE_TAIL_START
      ? gentle?.tailCost?.(first, last, row.naturalness.score) : undefined;
    if (row.tailCost !== tail) fail('长列表风格比较无法复算');
    if (wholeMeaning) {
      const evidence = assessWholeMeaning(characters, assessNameReading(name, surnameChar, config.conversationScoring));
      const saved = name.semanticAssessment;
      if (!saved || saved.score !== evidence.score || saved.roleRelation !== evidence.roleRelation ||
          saved.wholeMeaning !== evidence.wholeMeaning || calculateMeaningScore(characters, saved) !== scoreBreakdown.meaning) {
        fail('整名语义或字义分无法复算');
      }
    }
    const meaning = wholeMeaning && source === 'everyday' && !required.length && isDefaultWeights(expectedWeights)
      ? meaningCost(name) : 0;
    if ((row.meaningCost ?? 0) !== meaning) fail('整名语义排序无法复算');
    const fit = styleQuality
      ? styleQualityCost(name, pairContext.affinity(first, last), request.preference?.styles[0], source) : undefined;
    const targetStyle = styleQuality && source === 'everyday' && request.preference?.styles.length === 1
      ? request.preference.styles[0] : undefined;
    const evidence = targetStyle && styleEvidence(characters[0], characters[1], targetStyle, Boolean(name.classic),
      surnameEnding, surnameFit(name.surname, first, last).total);
    if (fit !== row.styleQuality || evidence?.distance !== row.evidence?.distance ||
        evidence?.cadence !== row.evidence?.cadence) fail('风格与语感排序无法复算');
    const choice = firstChoices ? firstChoiceCost(name) + (diversity && diagnostics.reserve ? reserveCost(name, diversity) : 0)
      + (anchors ? neutralSearchCost(name, anchors) : 0)
      + (styleImagery ? imageryCost(name, targetStyle) : 0) : undefined;
    const contrast = firstChoices ? familyContrast(characters[0], characters[1], targetStyle, surnameEnding,
      surnameFit(name.surname, first, last).total, evidence?.distance, !!request.tendencies?.length) : undefined;
    if (choice !== row.choiceCost || contrast !== row.contrast) fail('整名审美与姓氏搭配无法复算');
    const theme = styleImagery && targetStyle
      ? imageryAdjustment(characters[0], characters[1], targetStyle, surnameFit(name.surname, first, last).total, !!name.classic)
      : undefined;
    if (theme !== row.imageryAdjustment) fail('风格意象与用字位置无法复算');
    const priority = row.upperBound - row.contextCost - row.usageCost - row.styleCost - (assessment?.cost ?? 0) - (tail ?? 0)
      - row.naturalnessCost - row.distinctCost - row.styleDiscount - row.partnerCost - row.fitCost - row.remainingWeightCost - meaning
      - (fit ?? 0) - (choice ?? 0) - row.spacingCost;
    if (guard && (pairContext.expression(first, last) === 'feminine' ||
        row.fitCost !== masculineFitCost(name) || (hasMatch && row.fitCost > 0))) fail('男宝搭配与性别协调判断不符');
    if (row.naturalness.score !== scoreBreakdown.modern) fail('整名语感与现代审美分不符');
    if (expectDaily && !row.final) fail('缺少日常使用比较记录');
    if (row.final) {
      const final = row.final;
      const prior = origins[index];
      if (fine && gentle && scope?.gender && final.daily && prior < READING_GAP) {
        const profile = fineProfile(name, final.orderCost, final.daily, gentle, scope.gender);
        const record = final.fine;
        if (!record || !Number.isInteger(record.from) || record.from < 1 || record.from > READING_GAP || fineRows.has(record.from) ||
            Object.entries(profile).some(([key, value]) => value !== record[key as keyof typeof profile])) {
          fail('首屏细排依据无法复算');
        } else fineRows.set(record.from, record);
      } else if (final.fine) fail('超出首屏细排范围');
      const from = final.fine?.from ?? final.spacingFrom ?? prior + 1;
      if (fineOrigins.has(from) || (final.spacingFrom !== undefined && (!fine || prior < READING_GAP ||
          !Number.isInteger(from) || Math.abs(from - prior - 1) > MAX_SPACING_SHIFT || from === prior + 1 ||
          Math.floor((from - 1) / READING_GAP) !== Math.floor(prior / READING_GAP)))) {
        fail('首屏细排读音间隔调整异常');
      }
      fineOrigins.set(from, prior);
      const daily = expectDaily ? dailyPriority(name, final, Boolean(request.preferDistinct),
        diagnostics.config.dailyOrder, request.preference?.genderExpression) : undefined;
      const initialRank = final.daily?.from ?? final.rank;
      const validOrigin = Number.isInteger(initialRank) && !dailyOrigins.has(initialRank) &&
        Math.floor((initialRank - 1) / READING_GAP) === Math.floor(prior / READING_GAP);
      if (daily ? !final.daily || !validOrigin ||
          Object.entries(daily).some(([key, value]) => value !== final.daily?.[key as keyof typeof daily]) : final.daily) {
        fail('日常使用或流行度判断无法复算');
      }
      dailyOrigins.add(initialRank);
      const expectedElement = baziElementAdjustment(
        scoreBreakdown.element,
        Boolean(config.synergyOrder && request.tendencies?.length),
      );
      const expected = row.naturalness.score - final.orderCost - final.preferenceCost - final.familiarityCost + expectedElement;
      if (final.rank !== index + 1 || !Number.isFinite(expected) ||
          Math.abs((final.elementAdjustment ?? 0) - expectedElement) > 1e-8 ||
          !Number.isFinite(final.priority) || Math.abs(expected - final.priority) > 1e-8) {
        fail('最终推荐顺序或优先级无法复算');
      }
      if (final.comparison) {
        const { from, against, gain, margin } = final.comparison;
        const other = traces.get(against);
        const complete = (!final.refinement && !final.daily) || Boolean(other) ||
          names.length >= Math.ceil(from / READING_GAP) * READING_GAP;
        if (from <= (final.refinement?.from ?? initialRank) || !(gain > 0 && margin > 0) ||
            (from <= names.length && complete && (!other?.final || (other.final.refinement?.from ?? other.final.daily?.from ?? other.final.rank) !== from ||
              row.naturalness.score - other.naturalness.score !== gain ||
              Math.abs(final.priority - other.final.priority - margin) > 1e-8))) fail('候选比较结果无法复算');
      }
      if (final.refill) {
        const { against, from, margin } = final.refill;
        const other = final.daily ? names.find((n) => traces.get(n.givenName)?.final?.daily?.from === from) : names[from - 1];
        const earlier = Math.min(from, initialRank);
        if (earlier <= READING_GAP || earlier > 2 * READING_GAP || Math.max(from, initialRank) <= 2 * READING_GAP ||
            !Number.isFinite(margin) || Math.abs(margin) < REFILL_MARGIN || (margin > 0) !== (from > initialRank) ||
            (other && (other.givenName !== against ||
              Math.abs(preferenceMargin(name) - preferenceMargin(other) - margin) > 1e-8))) fail('补位比较无法复算');
      }
      if (final.refinement) {
        const { from, order, protection } = final.refinement;
        const cost = protection === undefined ? 0 : headCost(name);
        if ((protection ?? 0) !== cost || !Number.isFinite(order) || Math.abs(order + cost - refinementPriority(name, final)) > 1e-8 ||
            Math.floor((from - 1) / READING_GAP) !== Math.floor(((final.refill?.from ?? prior + 1) - 1) / READING_GAP)) fail('组内细排无法复算');
      }
      if (final.lead) {
        const { from, gain, against } = final.lead;
        const other = names.find((item) => item.givenName === against);
        const peer = traces.get(against)?.final?.lead;
        if (!styleImagery || from < 1 || from > 5 || !Number.isInteger(from) || (gain > 0) !== (from > 1) ||
            !Number.isFinite(gain) || Math.abs(gain) < 1.5 || (!other && (wideReview ? full : names.length >= READING_GAP)) ||
            (other && (!peer || peer.against !== givenName || peer.gain !== -gain ||
              Math.abs(leadValue(name, targetStyle) - leadValue(other, targetStyle) - gain) > 1e-8))) {
          fail('前五名语感与意象比较无法复算');
        }
      }
      if (final.balanced) {
        balancedCount++;
        const { from, against } = final.balanced;
        const other = traces.get(against);
        const promoted = prior < 5;
        const oppositeDir = direct === 'masculine' ? 'feminine' : direct === 'feminine' ? 'masculine' : undefined;
        if (!expectBalance || prior === 0 || prior >= READING_GAP || from < 2 || from > READING_GAP ||
            promoted !== (from > 5) || !oppositeDir ||
            ((full || other) && (!other?.final?.balanced || other.final.balanced.from !== prior + 1 ||
              other.final.balanced.against !== givenName ||
              pairContext.expression(other.givenName[0], other.givenName[1]) !== oppositeDir ||
              (promoted && (other.naturalness.score - row.naturalness.score > 3 ||
                other.final.priority - final.priority > 3 + 1e-8))))) {
          fail('首屏性别均衡无法复算');
        }
      }
    }
    if (!Number.isFinite(priority) || !Number.isFinite(row.priority) || Math.abs(priority - row.priority) > 1e-8) {
      fail('入选优先级无法复算');
    }
  }

  if (balancedCount !== 0 && balancedCount !== 2 && !((wideReview ? !full : names.length < READING_GAP) && balancedCount === 1)) {
    violations.push('首屏性别均衡互换数量异常');
  }
  // A truncated view cannot reconstruct unseen syllables in the suffix.
  if (valid && full && fine && fineRows.size === Math.min(READING_GAP, names.length) && fineOrigins.size === names.length) {
    const profiles = [...fineRows.values()].sort((a, b) => a.from - b.from);
    const order = [...fineOrigins].sort((a, b) => a[1] - b[1]).map(([position]) => position - 1);
    const original = order.map((_, i) => beforeStyle[order.indexOf(i)]);
    if (original.some((name) => !name) ||
        planFineOrder(original, profiles).some((from, i) => order[i] !== from)) {
      violations.push('首屏成对偏好顺序无法复算');
    }
  }
  const visible = visibleRecommendations(names, display);
  const rows = visible.map((name, index) => {
    const [first, last] = name.characters.map(({ char }) => char);
    const evidence = pairContext.evidence(first, last);
    const era = usesContemporaryStyle(request.preference)
      ? eraPenalty(first, last, required, source === 'everyday' ? evidence?.strength : undefined) : 0;
    return {
      name, rank: index + 1, trace: traces.get(name.givenName), era,
      recorded: Boolean(evidence || gentle?.isExtra(first, last) || supplement?.has(name.givenName)), warning: fullNameWarning(name),
    };
  });
  const head = rows.slice(0, 10);
  const top10 = {
    count: head.length,
    recorded: head.filter((row) => row.recorded).length,
    warnings: head.filter((row) => row.warning).length,
    emphasis: head.filter((row) => (row.trace?.naturalness.emphasis ?? 0) > 0).length,
    wholeName: head.filter((row) => (row.trace?.naturalness.wholeName ?? 0) > 0).length,
    expression: head.filter((row) => (row.trace?.naturalness.expression ?? 0) > 0).length,
    meanEraCost: head.length ? Number((head.reduce((sum, row) => sum + row.era, 0) / head.length).toFixed(3)) : null,
  };
  return { visible, rows, top10, violations };
}

type Judgment = Pick<NameBenchmarkJudgement, 'givenName' | 'expectedClass' | 'shouldPassHardFilter'>;
const relevantClasses = new Set<NameBenchmarkClass>(NAMING_BENCHMARK_RELEVANT_CLASSES);

function discountedGain(gains: number[]) {
  return gains.reduce((total, gain, index) => total + (2 ** gain - 1) / Math.log2(index + 2), 0);
}

// Unjudged recommendations give no evidence either way. Report denominators
// and only compare pairs with different grades that both made the top 20.
export function evaluateJudgments(names: readonly Pick<GeneratedName, 'givenName'>[], labels: readonly Judgment[]) {
  const index = new Map(labels.map((label) => [label.givenName, label]));
  const top = names.slice(0, NAMING_BENCHMARK_LIMITS.topK);
  const matched = top.flatMap(({ givenName }) => index.get(givenName) ?? []);
  const relevant = (label: Judgment) => label.shouldPassHardFilter && relevantClasses.has(label.expectedClass);
  const hits = matched.filter(relevant).length;
  const positives = labels.filter(relevant).length;
  let pairs = 0;
  let correct = 0;
  matched.forEach((left, i) => {
    for (const right of matched.slice(i + 1)) {
      const difference = grades[left.expectedClass] - grades[right.expectedClass];
      if (!difference) continue;
      pairs++;
      if (difference > 0) correct++;
    }
  });
  // Strip unjudged slots before discounting. Comparing only the same
  // matched set isolates ordering from recall and avoids grading unknowns.
  const gains = matched.map((label) => grades[label.expectedClass]);
  const ideal = discountedGain([...gains].sort((a, b) => b - a));
  return {
    labels: labels.length, returned: top.length, judged: matched.length, hits, positives,
    unsafe: matched.filter((label) => !label.shouldPassHardFilter).length,
    judgedPrecision: matched.length ? hits / matched.length : null,
    judgedNdcg: pairs && ideal ? discountedGain(gains) / ideal : null,
    recall: positives ? hits / positives : null,
    pairs, correct, agreement: pairs ? correct / pairs : null,
  };
}

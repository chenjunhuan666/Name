import {
  NAMING_BENCHMARK_CLASS_GAIN as grades,
  NAMING_BENCHMARK_LIMITS,
  NAMING_BENCHMARK_RELEVANT_CLASSES,
} from '../../config/namingBenchmark';
import { GENERATOR_LIMITS, NAMING_SCORE_DIMENSIONS } from '../../config/namingScore';
import type { GeneratedName, NameBenchmarkClass, NameBenchmarkJudgement } from '../../types';
import { resolveSurnamePronunciations } from '../../data/surnamePronunciations';
import { normalizePinyin } from '../naming/phonetic';
import { MAX_READING_USES, READING_GAP, STYLE_TAIL_START } from './selectNames';
import { defaultWeights, isDefaultWeights, normalizeWeights, weightedScore, weightsFor } from '../scoreWeights';
import { usesContemporaryStyle } from './everydayStyle';
import { dailyPriority, wordReading } from './dailyOrder';
import { fineOrderEnabled, fineProfile, MAX_SPACING_SHIFT, planFineOrder } from './fineOrder';
import { baziElementAdjustment, sandhiAdjustment, type FinalRank } from './finalRanking';
import { eraPenalty } from './eraContext';
import type { NameFilters } from './filters';
import type { inspectRecommendations, RecommendationRequest } from './index';
import { fullNameWarning, nameUsagePriority } from './nameUsage';
import { pairContext, pairUsage, soundKey } from './pairCatalog';
import { refinementPriority } from './partnerEvidence';
import { headCost, masculineFitCost, preferenceMargin, REFILL_MARGIN } from './masculineQuality';
import { visibleRecommendations } from './presentation';
import { gentleContext, selectStyleSource } from './gentleStyle';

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
  const styleRequest = config.masculineFit && isDefaultWeights(expectedWeights)
    ? selectStyleSource(request.styleSource, request.preference, config) : undefined;
  const scope = source === 'everyday' ? styleRequest : undefined;
  const ending = [...request.surname.trim()].at(-1);
  const surnameEnding = config.synergyOrder
    ? resolveSurnamePronunciations(request.surname, request.pronunciations).at(-1)
    : request.pronunciations?.find((c) => c.char === ending);
  const context = styleRequest && diagnostics.stages[0]?.source === 'everyday'
    ? gentleContext(styleRequest.library, styleRequest.style, config,
      surnameEnding, styleRequest.gender,
      request.favoritePreference?.surname === request.surname.trim() || !!request.preferDistinct) : undefined;
  const gentle = scope && context;
  const allowed = new Set((scope ? scope.eligible : request.characters).map(({ char }) => char));
  const violations: string[] = [];
  const fine = gentle && scope?.gender && config.dailyOrder === 'supported' && !request.preferDistinct &&
    request.favoritePreference?.surname !== request.surname.trim() &&
    fineOrderEnabled(request.preference, config.fineOrder, Boolean(config.synergyOrder));
  const fineRows = new Map<number, NonNullable<FinalRank['fine']>>();
  const fineOrigins = new Set<number>();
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
    const additional = gentle?.isExtra(first, last);
    const direct = pairContext.expression(first, last);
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
    if (nameUsagePriority(name.surname, givenName, required, characters) === 'skip') fail('应避让的日常用语');
    const weights = weightsFor(name);
    if (NAMING_SCORE_DIMENSIONS.some(({ key }) => weights[key] !== expectedWeights[key])) fail('权重与请求不符');
    if (NAMING_SCORE_DIMENSIONS.some(({ key }) => !Number.isFinite(scoreBreakdown[key])) ||
        weightedScore(scoreBreakdown, weights) !== name.score) fail('综合分无法复算');
    const row = traces.get(givenName);
    if (!row) {
      fail('缺少入选轨迹');
      continue;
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
    const priority = row.upperBound - row.contextCost - row.usageCost - row.styleCost - (assessment?.cost ?? 0) - (tail ?? 0)
      - row.naturalnessCost - row.distinctCost - row.styleDiscount - row.partnerCost - row.fitCost - row.remainingWeightCost - row.spacingCost;
    if (guard && (pairContext.expression(first, last) === 'feminine' ||
        row.fitCost !== masculineFitCost(name) || (hasMatch && row.fitCost > 0))) fail('男宝搭配与性别协调判断不符');
    if (row.naturalness.score !== scoreBreakdown.modern) fail('整名语感与现代审美分不符');
    if (expectDaily && !row.final) fail('缺少日常使用比较记录');
    if (row.final) {
      const final = row.final;
      if (fine && gentle && scope?.gender && final.daily && index < READING_GAP) {
        const profile = fineProfile(name, final.orderCost, final.daily, gentle, scope.gender);
        const record = final.fine;
        if (!record || !Number.isInteger(record.from) || record.from < 1 || record.from > READING_GAP || fineRows.has(record.from) ||
            Object.entries(profile).some(([key, value]) => value !== record[key as keyof typeof profile])) {
          fail('首屏细排依据无法复算');
        } else fineRows.set(record.from, record);
      } else if (final.fine) fail('超出首屏细排范围');
      const from = final.fine?.from ?? final.spacingFrom ?? index + 1;
      if (fineOrigins.has(from) || (final.spacingFrom !== undefined && (!fine || index < READING_GAP ||
          !Number.isInteger(from) || Math.abs(from - index - 1) > MAX_SPACING_SHIFT || from === index + 1 ||
          Math.floor((from - 1) / READING_GAP) !== Math.floor(index / READING_GAP)))) {
        fail('首屏细排读音间隔调整异常');
      }
      fineOrigins.add(from);
      const daily = expectDaily ? dailyPriority(name, final, Boolean(request.preferDistinct),
        diagnostics.config.dailyOrder, request.preference?.genderExpression) : undefined;
      const initialRank = final.daily?.from ?? final.rank;
      const validOrigin = Number.isInteger(initialRank) && !dailyOrigins.has(initialRank) &&
        Math.floor((initialRank - 1) / READING_GAP) === Math.floor(index / READING_GAP);
      if (daily ? !final.daily || !validOrigin ||
          Object.entries(daily).some(([key, value]) => value !== final.daily?.[key as keyof typeof daily]) : final.daily) {
        fail('日常使用或流行度判断无法复算');
      }
      dailyOrigins.add(initialRank);
      const expectedElement =
        baziElementAdjustment(
          scoreBreakdown.element,
          Boolean(config.synergyOrder && request.tendencies?.length),
        ) + sandhiAdjustment(name.tones, Boolean(config.synergyOrder));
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
            Math.floor((from - 1) / READING_GAP) !== Math.floor(((final.refill?.from ?? final.rank) - 1) / READING_GAP)) fail('组内细排无法复算');
      }
    }
    if (!Number.isFinite(priority) || !Number.isFinite(row.priority) || Math.abs(priority - row.priority) > 1e-8) {
      fail('入选优先级无法复算');
    }
  }

  // A truncated view cannot reconstruct unseen syllables in the suffix.
  if (fine && fineRows.size === Math.min(READING_GAP, names.length) && fineOrigins.size === names.length &&
      (request.limit === undefined || names.length < request.limit || request.limit >= GENERATOR_LIMITS.defaultResultLimit)) {
    const profiles = [...fineRows.values()].sort((a, b) => a.from - b.from);
    const order = [...fineOrigins].map((position) => position - 1);
    const original = order.map((_, i) => names[order.indexOf(i)]);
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
      recorded: Boolean(evidence || gentle?.isExtra(first, last)), warning: fullNameWarning(name),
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

import { BAZI_STRENGTH_CONFIG } from '../../../config/baziStrength';
import { FIVE_ELEMENTS, GENERATING_CYCLE } from '../../../data/fiveElements';
import type {
  BaziStrength,
  BasicTiaohouAnalysis,
  ElementRelation,
  ElementTendency,
  FiveElement,
  SpecialPatternAnalysis,
  StrengthEvidence,
} from '../../../types';
import { clampEvidenceLevel, getElementRelation } from './evidence';

function guidance(
  strength: BaziStrength,
  relation: ElementRelation,
  specialPattern?: SpecialPatternAnalysis,
): string {
  if (specialPattern?.kind === 'dominant-gang') {
    return relation === '日主所生'
      ? '四柱同党气势专旺，顺势泄秀可流通全局生机'
      : relation === '同类' || relation === '生扶日主'
        ? '四柱专旺成势，顺应本气与印比不悖其性'
        : '四柱气势专旺，不宜逆势强克或耗损以免激旺';
  }
  if (specialPattern?.kind === 'follow-weak') {
    return relation === '同类' || relation === '生扶日主'
      ? '日主失令无根成从势候选，生硬帮扶易逆全局旺势（如按扶抑流派则可人工切换）'
      : '日主从势候选，顺应局中克泄主导气势更为流通';
  }
  if (strength === '偏弱' || strength === '稍弱') {
    return relation === '同类' || relation === '生扶日主'
      ? '日主偏弱，宜取印比生扶以固本培元'
      : '日主偏弱，克泄耗方向宜审慎节制';
  }
  if (strength === '偏旺' || strength === '稍旺') {
    return relation === '同类' || relation === '生扶日主'
      ? '日主偏旺，同类与印星已足，不宜继续叠加强化'
      : '日主偏旺，食伤泄秀或财官疏导有助于损有余而补不足';
  }
  return '日主中和，各五行以流通平衡为贵';
}

function shouldApplyConcentrationPenalty(
  strength: BaziStrength,
  relation: ElementRelation,
  specialPattern?: SpecialPatternAnalysis,
): boolean {
  if (specialPattern) {
    return false;
  }
  // 日主偏弱或稍弱时，生扶力量本身不足，不对同类/印星作过载下调
  if (
    (strength === '偏弱' || strength === '稍弱') &&
    (relation === '同类' || relation === '生扶日主')
  ) {
    return false;
  }
  // 日主中和时，同类帮身若仅因月令与通根达标，不下调至低于克伐日主的方向
  if (strength === '中和' && relation === '同类') {
    return false;
  }
  return true;
}

export function createNamingTendencies(
  strength: BaziStrength,
  dayMasterElement: FiveElement,
  evidence: readonly StrengthEvidence[],
  tiaohou?: BasicTiaohouAnalysis,
  specialPattern?: SpecialPatternAnalysis,
): ElementTendency[] {
  const evidenceScores = Object.fromEntries(
    FIVE_ELEMENTS.map((element) => [
      element,
      evidence
        .filter((item) => item.element === element)
        .reduce((sum, item) => sum + item.level, 0),
    ]),
  ) as Record<FiveElement, number>;
  const average =
    Object.values(evidenceScores).reduce((sum, score) => sum + score, 0) /
    FIVE_ELEMENTS.length;

  return FIVE_ELEMENTS.map((element) => {
    const relation = getElementRelation(element, dayMasterElement);
    const baseLevel = specialPattern
      ? BAZI_STRENGTH_CONFIG.specialPatternTendencyBase[specialPattern.kind][
          relation
        ]
      : BAZI_STRENGTH_CONFIG.namingTendencyBase[strength][relation];
    const evidenceScore = evidenceScores[element];
    const concentrated =
      shouldApplyConcentrationPenalty(strength, relation, specialPattern) &&
      average > 0 &&
      evidenceScore >=
        average * BAZI_STRENGTH_CONFIG.namingTendencyConcentrationMultiplier;
    const isSpecialCautious = Boolean(
      specialPattern?.cautiousElements.includes(element),
    );
    const tiaohouAdjusted =
      !isSpecialCautious && Boolean(tiaohou?.favoredElements.includes(element));
    const specialFavoredBonus =
      specialPattern?.kind === 'follow-weak' &&
      specialPattern.favoredElements[0] === element
        ? 1
        : 0;
    const level = clampEvidenceLevel(
      baseLevel +
        specialFavoredBonus -
        (concentrated
          ? BAZI_STRENGTH_CONFIG.namingTendencyConcentrationAdjustment
          : 0) +
        (tiaohouAdjusted ? (tiaohou?.adjustment ?? 0) : 0),
    );
    const relatedRuleIds = evidence
      .filter((item) => item.element === element)
      .flatMap((item) => item.ruleIds);

    return {
      element,
      level,
      relation,
      weightedPresence: evidenceScore,
      evidenceScore,
      reason: `${guidance(strength, relation, specialPattern)}；${concentrated ? '局中该行气势已较集中，适度下调一档以防过偏' : '局中分布未见失衡堆积'}；${tiaohouAdjusted ? `结合${tiaohou?.monthCommand}月${tiaohou?.climate}调候所需上调一档` : '调候未额外加权该行'}。`,
      ruleIds: [
        ...new Set([
          'bazi.naming-tendency.fuyi',
          ...(specialPattern ? specialPattern.ruleIds : []),
          ...(tiaohouAdjusted ? (tiaohou?.ruleIds ?? []) : []),
          ...relatedRuleIds,
        ]),
      ],
    };
  }).sort(
    (left, right) =>
      right.level - left.level ||
      FIVE_ELEMENTS.indexOf(left.element) - FIVE_ELEMENTS.indexOf(right.element),
  );
}

export function supportingElements(dayMasterElement: FiveElement): FiveElement[] {
  return FIVE_ELEMENTS.filter(
    (element) =>
      element === dayMasterElement ||
      GENERATING_CYCLE[element] === dayMasterElement,
  );
}

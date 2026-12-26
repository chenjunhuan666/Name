import type {
  Bazi,
  BaziAnalysis,
  BaziStrengthAnalysis,
  CompleteBaziAnalysis,
  StrengthEvidence,
} from '../../../types';
import { FEATURES, type FeatureFlags } from '../../../config/featureFlags';
import { analyzeBasicBazi } from '../basicAnalysis';
import { analyzeBaziRelations } from '../relations';
import { analyzeTenGods } from '../tenGods';
import { createConstraintEvidence } from './control';
import { createNamingTendencies } from './namingTendency';
import { createRootingEvidence } from './rooting';
import { createSeasonalEvidence } from './seasonalStrength';
import { detectSpecialPattern } from './specialPattern';
import { resolveStrength } from './strengthResolver';
import { createSupportEvidence } from './support';
import { analyzeBasicTiaohou } from './tiaohou';
import { createBaziExplanationBundle } from '../../explanation/baziExplanation';

function summarizeEvidence(
  evidence: readonly StrengthEvidence[],
  effect: StrengthEvidence['effect'],
): string {
  const reasons = evidence
    .filter((item) => item.effect === effect)
    .sort((left, right) => right.level - left.level)
    .slice(0, 2)
    .map(({ reason }) => reason.replace(/。$/, ''));

  return reasons.length > 0 ? reasons.join('；') : '无显著生克项';
}

export function analyzeStrength(
  bazi: Bazi,
  analysis: BaziAnalysis,
): BaziStrengthAnalysis {
  const evidence = [
    ...createSeasonalEvidence(analysis, bazi),
    ...createRootingEvidence(bazi, analysis),
    ...createSupportEvidence(bazi, analysis),
    ...createConstraintEvidence(bazi, analysis),
  ];
  const resolution = resolveStrength(evidence);
  const monthCommandElement = analysis.pillars.month.branchElement;
  const rawTiaohou = analyzeBasicTiaohou(analysis.monthCommand, analysis);
  const specialPattern = detectSpecialPattern(
    bazi,
    analysis,
    evidence,
    resolution,
  );
  const namingTendencies = createNamingTendencies(
    resolution.strength,
    analysis.dayMaster.element,
    evidence,
    rawTiaohou,
    specialPattern,
  );
  const suppressedTiaohou =
    rawTiaohou.favoredElements.length > 0 &&
    rawTiaohou.favoredElements.every((element) => {
      const matched = namingTendencies.find((item) => item.element === element);
      return Boolean(matched && matched.level <= 2);
    });
  const tiaohou = suppressedTiaohou
    ? {
        ...rawTiaohou,
        suppressedByStructure: true,
        reason: specialPattern
          ? `${rawTiaohou.monthCommand}月节候气势归为${rawTiaohou.climate}；虽按节候宜见${rawTiaohou.favoredElements.join('、')}调候，但因局中呈现「${specialPattern.name}」，强行逆势取用反易破局，故起名倾向仍以顺势为主，未强行拉高${rawTiaohou.favoredElements.join('、')}行。`
          : `${rawTiaohou.monthCommand}月节候气势归为${rawTiaohou.climate}；虽按节候宜见${rawTiaohou.favoredElements.join('、')}微调，但受日主${resolution.strength}的扶抑大势所限，起名仍以主方向平衡为先，${rawTiaohou.favoredElements.join('、')}行仅作次要参考。`,
      }
    : rawTiaohou;
  const specialNote = specialPattern
    ? `局势同时呈现「${specialPattern.name}」特征，起名倾向已按顺势原则校准并附人工复核提示。`
    : '';

  return {
    strength: resolution.strength,
    strengthRuleIds: [
      'bazi.strength.five-levels',
      ...(specialPattern ? specialPattern.ruleIds : []),
    ],
    strengthBreakdown: {
      supportScore: resolution.supportScore,
      weakenScore: resolution.weakenScore,
      netScore: resolution.netScore,
      monthCommandElement,
      evidence,
    },
    tiaohou,
    ...(specialPattern ? { specialPattern } : {}),
    strengthReason: `综合判断为${resolution.strength}（生扶力量 ${resolution.supportScore}，克泄耗力量 ${resolution.weakenScore}，净差 ${resolution.netScore}）。主要生扶依据：${summarizeEvidence(evidence, 'support')}。主要克泄耗依据：${summarizeEvidence(evidence, 'weaken')}。${specialNote}`,
    namingTendencies,
  };
}

export function analyzeBazi(
  bazi: Bazi,
  features: Readonly<FeatureFlags> = FEATURES,
): CompleteBaziAnalysis {
  const basicAnalysis = analyzeBasicBazi(bazi);
  const analysis: CompleteBaziAnalysis = {
    ...basicAnalysis,
    ...analyzeStrength(bazi, basicAnalysis),
    relations: analyzeBaziRelations(bazi),
    ...(features.tenGods ? { tenGods: analyzeTenGods(bazi) } : {}),
  };

  return features.advancedExplanation
    ? { ...analysis, explanations: createBaziExplanationBundle(analysis) }
    : analysis;
}

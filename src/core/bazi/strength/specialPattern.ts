import { EARTHLY_BRANCHES } from '../../../data/earthlyBranches';
import { FIVE_ELEMENTS } from '../../../data/fiveElements';
import { HEAVENLY_STEMS } from '../../../data/heavenlyStems';
import type {
  Bazi,
  BaziAnalysis,
  FiveElement,
  PillarKey,
  SpecialPatternAnalysis,
  StrengthEvidence,
} from '../../../types';
import { getElementRelation } from './evidence';
import type { StrengthResolution } from './strengthResolver';

const VISIBLE_STEM_KEYS: readonly PillarKey[] = ['year', 'month', 'hour'];
const ALL_PILLAR_KEYS: readonly PillarKey[] = ['year', 'month', 'day', 'hour'];

const DOMINANT_PATTERN_NAMES: Record<FiveElement, string> = {
  木: '曲直专旺结构候选',
  火: '炎上专旺结构候选',
  土: '稼穑专旺结构候选',
  金: '从革专旺结构候选',
  水: '润下专旺结构候选',
};

/**
 * 检测极端单边气势结构（专旺格候选 / 弃命从势格候选）。
 * 仅在四柱完全无逆势破格根气或显干时触发，用于防止常规扶抑在极端命局上给出反向五行推荐。
 */
export function detectSpecialPattern(
  bazi: Bazi,
  analysis: BaziAnalysis,
  evidence: readonly StrengthEvidence[],
  resolution: StrengthResolution,
): SpecialPatternAnalysis | undefined {
  const dayElement = analysis.dayMaster.element;
  const monthElement = EARTHLY_BRANCHES[analysis.monthCommand].element;
  const monthRelation = getElementRelation(monthElement, dayElement);

  const visibleRelations = VISIBLE_STEM_KEYS.map((key) =>
    getElementRelation(HEAVENLY_STEMS[bazi[key].stem].element, dayElement),
  );
  const mainBranchRelations = ALL_PILLAR_KEYS.map((key) => {
    const mainHidden = EARTHLY_BRANCHES[bazi[key].branch].hiddenStems[0];
    return getElementRelation(HEAVENLY_STEMS[mainHidden.stem].element, dayElement);
  });

  const rootItems = evidence.filter((item) => item.type === 'root');
  const strongRoots = rootItems.filter((item) => item.level >= 2);
  const controlAndWealthScore = evidence
    .filter((item) => item.type === 'control' || item.type === 'wealth')
    .reduce((sum, item) => sum + item.level, 0);

  // 1. 专旺结构候选：月令同党、四柱地支主气至少三支为同党（最多允许一支食神泄秀）、不见财官破势
  const hasVisibleOrMainControlOrWealth =
    visibleRelations.some((rel) => rel === '制约日主' || rel === '日主所制') ||
    mainBranchRelations.some((rel) => rel === '制约日主' || rel === '日主所制');
  const supportMainBranchCount = mainBranchRelations.filter(
    (rel) => rel === '同类' || rel === '生扶日主',
  ).length;

  if (
    (monthRelation === '同类' || monthRelation === '生扶日主') &&
    strongRoots.length >= 2 &&
    supportMainBranchCount >= 3 &&
    !hasVisibleOrMainControlOrWealth &&
    resolution.supportScore >= 22 &&
    controlAndWealthScore <= 6
  ) {
    const outputElement = FIVE_ELEMENTS.find(
      (el) => getElementRelation(el, dayElement) === '日主所生',
    )!;
    const resourceElement = FIVE_ELEMENTS.find(
      (el) => getElementRelation(el, dayElement) === '生扶日主',
    )!;
    const controlElement = FIVE_ELEMENTS.find(
      (el) => getElementRelation(el, dayElement) === '制约日主',
    )!;
    const wealthElement = FIVE_ELEMENTS.find(
      (el) => getElementRelation(el, dayElement) === '日主所制',
    )!;

    return {
      kind: 'dominant-gang',
      name: DOMINANT_PATTERN_NAMES[dayElement],
      favoredElements: [outputElement, dayElement, resourceElement],
      cautiousElements: [controlElement, wealthElement],
      summary: `四柱${dayElement}气与生扶一气专旺，不见财官逆势破局，属传统“${DOMINANT_PATTERN_NAMES[dayElement]}”特征。`,
      detail: `此类极端专旺结构在子平法中多取“顺势泄秀（${outputElement}）或顺其旺势（${dayElement}、${resourceElement}）”，不宜生硬用${controlElement}强克激旺。因专旺格真假对行运与微根敏感，建议结合人工复核起名主方向。`,
      ruleIds: ['bazi.pattern.special'],
    };
  }

  // 2. 弃命从势结构候选：月令异党、四柱地支全无本/中/余气通根且无本/中气印星，天干不见印星生扶（纵有虚浮比劫亦坐绝无根）
  const hasVisibleResource = visibleRelations.some((rel) => rel === '生扶日主');
  const hasMainOrMiddleResource = ALL_PILLAR_KEYS.some((key) =>
    analysis.pillars[key].hiddenStems.some(
      ({ role, element }) =>
        (role === 'main' || role === 'middle') &&
        getElementRelation(element, dayElement) === '生扶日主',
    ),
  );

  if (
    monthRelation !== '同类' &&
    monthRelation !== '生扶日主' &&
    rootItems.length === 0 &&
    !hasVisibleResource &&
    !hasMainOrMiddleResource &&
    resolution.supportScore <= 6 &&
    resolution.weakenScore >= 18
  ) {
    const heteroElements = FIVE_ELEMENTS.filter((el) => {
      const rel = getElementRelation(el, dayElement);
      return rel === '日主所生' || rel === '日主所制' || rel === '制约日主';
    }).sort((left, right) => {
      const scoreOf = (el: FiveElement) =>
        analysis.surfaceElements[el] * 2 + analysis.hiddenElements[el];
      return scoreOf(right) - scoreOf(left);
    });
    const peerAndResource = FIVE_ELEMENTS.filter((el) => {
      const rel = getElementRelation(el, dayElement);
      return rel === '同类' || rel === '生扶日主';
    });

    return {
      kind: 'follow-weak',
      name: '从势（从弱）结构候选',
      favoredElements: heteroElements.slice(0, 2),
      cautiousElements: peerAndResource,
      summary: `日主${analysis.dayMaster.stem}${dayElement}失令且四柱无强根、无印比透干生扶，全局异党气势专一，属传统“从势（从弱）”候选结构。`,
      detail: `传统从格多顺应局中旺势（优先关注${heteroElements.slice(0, 2).join('、')}），忌用${peerAndResource.join('、')}强行帮身逆势；但若考虑胎元、真太阳时微差或流派按假从/扶抑取用，结论会完全相反，请务必结合专业复核或按家庭偏好微调五行筛选。`,
      ruleIds: ['bazi.pattern.special'],
    };
  }

  return undefined;
}

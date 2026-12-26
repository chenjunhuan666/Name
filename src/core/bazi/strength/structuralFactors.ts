import { BRANCH_CLASH_PAIRS } from '../../../data/baziRelations';
import { EARTHLY_BRANCHES } from '../../../data/earthlyBranches';
import { CONTROLLING_CYCLE } from '../../../data/fiveElements';
import type {
  Bazi,
  BaziAnalysis,
  EarthlyBranch,
  PillarKey,
} from '../../../types';

const ADJACENT_PILLARS: Record<PillarKey, readonly PillarKey[]> = {
  year: ['month'],
  month: ['year', 'day'],
  day: ['month', 'hour'],
  hour: ['day'],
};

const BRANCH_LABELS: Record<PillarKey, string> = {
  year: '年支',
  month: '月支',
  day: '日支',
  hour: '时支',
};

function isBranchClash(a: EarthlyBranch, b: EarthlyBranch): boolean {
  return BRANCH_CLASH_PAIRS.some(
    ([left, right]) => (a === left && b === right) || (a === right && b === left),
  );
}

/**
 * 统计指定柱位受到相邻地支“六冲且主五行克入”的次数（如申冲克寅、子冲克午、酉冲克卯、亥冲克巳）。
 */
export function getAdjacentControllingClashes(
  bazi: Bazi,
  targetPillar: PillarKey,
): { count: number; descriptions: string[] } {
  const targetBranch = bazi[targetPillar].branch;
  const targetElement = EARTHLY_BRANCHES[targetBranch].element;
  const descriptions: string[] = [];

  for (const neighbor of ADJACENT_PILLARS[targetPillar]) {
    const neighborBranch = bazi[neighbor].branch;
    const neighborElement = EARTHLY_BRANCHES[neighborBranch].element;
    if (
      isBranchClash(targetBranch, neighborBranch) &&
      CONTROLLING_CYCLE[neighborElement] === targetElement
    ) {
      descriptions.push(`${BRANCH_LABELS[neighbor]}${neighborBranch}`);
    }
  }

  return { count: descriptions.length, descriptions };
}

/**
 * 判断火炎缺水局中的燥土（未、戌）或午火中气己土是否对金日主构成“燥土不生金 / 火炎土燥脆金”。
 */
export function isScorchedEarthForMetal(
  analysis: BaziAnalysis,
  branch: EarthlyBranch,
): boolean {
  if (analysis.dayMaster.element !== '金') {
    return false;
  }

  const surfaceFire = analysis.surfaceElements.火;
  const surfaceWater = analysis.surfaceElements.水;
  const hiddenWater = analysis.hiddenElements.水;
  const blazingFireLackWater =
    (surfaceFire >= 3 && hiddenWater === 0) ||
    (surfaceFire >= 2 && surfaceWater === 0 && hiddenWater === 0);

  if (!blazingFireLackWater) {
    return false;
  }

  return branch === '未' || branch === '戌' || branch === '午';
}

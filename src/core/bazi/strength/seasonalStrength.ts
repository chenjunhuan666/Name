import {
  BAZI_STRENGTH_CONFIG,
  type SeasonalPhase,
} from '../../../config/baziStrength';
import { EARTHLY_BRANCHES } from '../../../data/earthlyBranches';
import {
  CONTROLLING_CYCLE,
  GENERATING_CYCLE,
} from '../../../data/fiveElements';
import type {
  Bazi,
  BaziAnalysis,
  FiveElement,
  StrengthEvidence,
} from '../../../types';
import { clampEvidenceLevel, getElementRelation, relationEffect } from './evidence';
import {
  getAdjacentControllingClashes,
  isScorchedEarthForMetal,
} from './structuralFactors';

export function resolveSeasonalPhase(
  element: FiveElement,
  rulingElement: FiveElement,
): SeasonalPhase {
  if (element === rulingElement) {
    return '旺';
  }
  if (GENERATING_CYCLE[rulingElement] === element) {
    return '相';
  }
  if (GENERATING_CYCLE[element] === rulingElement) {
    return '休';
  }
  if (CONTROLLING_CYCLE[rulingElement] === element) {
    return '囚';
  }
  return '死';
}

export function createSeasonalEvidence(
  analysis: BaziAnalysis,
  bazi?: Bazi,
): StrengthEvidence[] {
  const monthElement = EARTHLY_BRANCHES[analysis.monthCommand].element;
  const dayElement = analysis.dayMaster.element;
  const relation = getElementRelation(monthElement, dayElement);
  const phase = resolveSeasonalPhase(dayElement, monthElement);
  const phaseEvidence = BAZI_STRENGTH_CONFIG.seasonalPhaseEvidence[phase];

  if (isScorchedEarthForMetal(analysis, analysis.monthCommand)) {
    return [
      {
        type: 'month-command',
        element: monthElement,
        effect: 'weaken',
        level: 2,
        reason: `月令${analysis.monthCommand}为燥土，局中火旺缺水润泽，燥土不生${dayElement}日主反成脆金之势。`,
        ruleIds: ['bazi.month-command.priority', 'bazi.earth.moisture'],
      },
      {
        type: 'season',
        element: dayElement,
        effect: 'weaken',
        level: 2,
        reason: `${analysis.monthCommand}月火炎土燥，${dayElement}日主虽处土令却不得相气生扶。`,
        ruleIds: ['bazi.seasonal-strength.phase', 'bazi.earth.moisture'],
      },
    ];
  }

  const baseMonthLevel = BAZI_STRENGTH_CONFIG.monthCommandLevel[relation];
  const monthClashes =
    bazi && relationEffect(relation) === 'support'
      ? getAdjacentControllingClashes(bazi, 'month')
      : { count: 0, descriptions: [] };
  const clashPenalty =
    monthClashes.count * BAZI_STRENGTH_CONFIG.adjacentClashPenalty;
  const monthLevel = clampEvidenceLevel(baseMonthLevel - clashPenalty);
  const clashNote =
    monthClashes.count > 0
      ? `（逢${monthClashes.descriptions.join('、')}紧贴冲克，提纲之力受损折减）`
      : '';

  const seasonLevel =
    monthClashes.count > 0 && phaseEvidence.effect === 'support'
      ? clampEvidenceLevel(phaseEvidence.level - monthClashes.count)
      : phaseEvidence.level;

  return [
    {
      type: 'month-command',
      element: monthElement,
      effect: relationEffect(relation),
      level: monthLevel,
      reason: `月令${analysis.monthCommand}主${monthElement}，与${dayElement}日主属于“${relation}”${clashNote}；月令为提纲，优先审视但不单断旺衰。`,
      ruleIds:
        monthClashes.count > 0
          ? ['bazi.month-command.priority', 'bazi.rooting.clash-attenuation']
          : ['bazi.month-command.priority'],
    },
    {
      type: 'season',
      element: dayElement,
      effect: phaseEvidence.effect,
      level: seasonLevel,
      reason: `${analysis.monthCommand}月以${monthElement}司权，${dayElement}在四时休旺中处于“${phase}”态。`,
      ruleIds:
        monthClashes.count > 0 && seasonLevel < phaseEvidence.level
          ? ['bazi.seasonal-strength.phase', 'bazi.rooting.clash-attenuation']
          : ['bazi.seasonal-strength.phase'],
    },
  ];
}

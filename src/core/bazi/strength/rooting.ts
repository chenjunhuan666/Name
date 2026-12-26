import { BAZI_STRENGTH_CONFIG } from '../../../config/baziStrength';
import type {
  Bazi,
  BaziAnalysis,
  PillarKey,
  StrengthEvidence,
} from '../../../types';
import { clampEvidenceLevel } from './evidence';
import { hiddenStemPowerLevel } from './hiddenStemPower';
import { getAdjacentControllingClashes } from './structuralFactors';

const PILLAR_KEYS: PillarKey[] = ['year', 'month', 'day', 'hour'];
const PILLAR_LABELS: Record<PillarKey, string> = {
  year: '年支',
  month: '月支',
  day: '日支',
  hour: '时支',
};
const ROLE_LABELS = { main: '主气', middle: '中气', residual: '余气' } as const;

export function createRootingEvidence(
  bazi: Bazi,
  analysis: BaziAnalysis,
): StrengthEvidence[] {
  const dayMaster = analysis.dayMaster;

  return PILLAR_KEYS.flatMap((key) => {
    const clashes = getAdjacentControllingClashes(bazi, key);
    const clashPenalty =
      clashes.count * BAZI_STRENGTH_CONFIG.adjacentClashPenalty;
    return analysis.pillars[key].hiddenStems
      .filter(({ element }) => element === dayMaster.element)
      .map(({ stem, role }) => {
        const rawLevel = clampEvidenceLevel(
          hiddenStemPowerLevel(role) + (stem === dayMaster.stem ? 1 : 0),
        );
        const level = clampEvidenceLevel(rawLevel - clashPenalty);
        const attenuated = level < rawLevel;
        return {
          type: 'root' as const,
          element: dayMaster.element,
          effect: 'support' as const,
          level,
          reason: `日主${dayMaster.stem}在${PILLAR_LABELS[key]}${bazi[key].branch}的${ROLE_LABELS[role]}${stem}通${dayMaster.element}根${attenuated ? `（受${clashes.descriptions.join('、')}邻冲克，根气受损折减）` : ''}。`,
          ruleIds: attenuated
            ? [
                'bazi.hidden-stems.roles',
                'bazi.rooting.evidence',
                'bazi.rooting.clash-attenuation',
              ]
            : ['bazi.hidden-stems.roles', 'bazi.rooting.evidence'],
        };
      });
  });
}

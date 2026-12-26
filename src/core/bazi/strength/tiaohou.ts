import { BAZI_STRENGTH_CONFIG } from '../../../config/baziStrength';
import type {
  BasicClimate,
  BasicTiaohouAnalysis,
  BaziAnalysis,
  EarthlyBranch,
  FiveElement,
} from '../../../types';

const RULE_ID = 'bazi.tiaohou.basic';

/**
 * 寒暖燥湿调候分析：以月令节候为纲，并结合四柱水火寒暖实况动态校准。
 * 调候结果仅对起名倾向微调至多一档，不改变日主旺衰分值。
 */
export function analyzeBasicTiaohou(
  monthCommand: EarthlyBranch,
  analysis?: BaziAnalysis,
): BasicTiaohouAnalysis {
  const config = BAZI_STRENGTH_CONFIG.basicTiaohou[monthCommand];
  let climate: BasicClimate = config.climate;
  let favoredElements: FiveElement[] = [...config.favoredElements];
  let customContextNote = '';

  if (analysis) {
    const surfaceWater = analysis.surfaceElements.水;
    const hiddenWater = analysis.hiddenElements.水;
    const surfaceFire = analysis.surfaceElements.火;
    const hiddenFire = analysis.hiddenElements.火;

    // 秋令（申酉戌）或夏末（未）默认偏燥喜水，但若局中金水汪洋而无火，反成寒湿/平和，不宜再言“偏燥喜水”
    if (favoredElements.includes('水')) {
      if (surfaceWater >= 3 && surfaceFire === 0) {
        climate = '偏寒';
        favoredElements = ['火'];
        customContextNote = `虽生于${monthCommand}月，但四柱水势叠见而无火温煦，全局反呈寒凉之象`;
      } else if (surfaceWater >= 2 && hiddenWater >= 2 && surfaceFire === 0) {
        climate = '平和';
        favoredElements = [];
        customContextNote = `${monthCommand}月本带燥暖之气，因局中水气丰沛得以润泽中和`;
      }
    } else if (favoredElements.includes('火')) {
      // 冬令（亥子丑）或湿春（辰）月支本藏水气，若局中火势炽盛且水气不重（仅月令单水），寒气已解
      if (surfaceFire >= 3 && surfaceWater <= 1 && hiddenWater <= 2) {
        climate = '平和';
        favoredElements = [];
        customContextNote = `${monthCommand}月本偏寒湿，因局中火气炽盛已解寒凝，趋于中和`;
      }
    } else if (monthCommand === '寅') {
      // 初春寅月余寒未尽，若四柱无火而水气重，需火暄暖
      if (surfaceFire === 0 && hiddenFire <= 1 && (surfaceWater >= 2 || hiddenWater >= 3)) {
        climate = '偏寒';
        favoredElements = ['火'];
        customContextNote = '寅月孟春余寒未退，且局中水盛缺火温煦，气势偏寒';
      }
    }
  }

  const adjustment = favoredElements.length
    ? BAZI_STRENGTH_CONFIG.basicTiaohouAdjustment
    : 0;
  const direction = favoredElements.length
    ? `调候宜兼顾${favoredElements.join('、')}以平寒暖燥湿，在起名五行倾向中上调一档`
    : '寒暖燥湿大体适中，无需额外调候加权';
  const prefix = customContextNote || `${monthCommand}月节候气势归为${climate}`;

  return {
    monthCommand,
    climate,
    favoredElements,
    adjustment,
    reason: `${prefix}；${direction}（不改变日主旺衰分值）。`,
    ruleIds: [RULE_ID],
  };
}

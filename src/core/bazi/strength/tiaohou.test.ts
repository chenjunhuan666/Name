import { describe, expect, it } from 'vitest';
import { BAZI_STRENGTH_CONFIG } from '../../../config/baziStrength';
import { analyzeBasicBazi } from '../basicAnalysis';
import { createNamingTendencies } from './namingTendency';
import { analyzeBasicTiaohou } from './tiaohou';

describe('月令与全局寒暖燥湿调候', () => {
  it('冬月与夏月输出不同方向并携带固定规则 ID', () => {
    expect(analyzeBasicTiaohou('子')).toMatchObject({
      climate: '偏寒',
      favoredElements: ['火'],
      adjustment: 1,
      ruleIds: ['bazi.tiaohou.basic'],
    });
    expect(analyzeBasicTiaohou('午')).toMatchObject({
      climate: '偏暖',
      favoredElements: ['水'],
      adjustment: 1,
      ruleIds: ['bazi.tiaohou.basic'],
    });
  });

  it('秋月满盘金水无火时不再机械判偏燥喜水，转按金寒水冷调候取火', () => {
    const coldAutumn = analyzeBasicBazi({
      year: { stem: '庚', branch: '申' },
      month: { stem: '乙', branch: '酉' },
      day: { stem: '壬', branch: '子' },
      hour: { stem: '辛', branch: '亥' },
    });
    expect(analyzeBasicTiaohou('酉', coldAutumn)).toMatchObject({
      climate: '偏寒',
      favoredElements: ['火'],
      adjustment: 1,
    });
  });

  it('冬月满盘火势炽盛且水气不重时解寒趋于平和', () => {
    const warmWinter = analyzeBasicBazi({
      year: { stem: '甲', branch: '寅' },
      month: { stem: '丙', branch: '子' },
      day: { stem: '丙', branch: '午' },
      hour: { stem: '甲', branch: '午' },
    });
    expect(analyzeBasicTiaohou('子', warmWinter)).toMatchObject({
      climate: '平和',
      favoredElements: [],
      adjustment: 0,
    });
  });

  it('只上调对应起名倾向一档，不生成旺衰证据', () => {
    const neutral = createNamingTendencies('中和', '金', []);
    const adjusted = createNamingTendencies(
      '中和',
      '金',
      [],
      analyzeBasicTiaohou('子'),
    );
    const neutralFire = neutral.find(({ element }) => element === '火');
    const adjustedFire = adjusted.find(({ element }) => element === '火');

    expect(adjustedFire?.level).toBe((neutralFire?.level ?? 0) + 1);
    expect(adjustedFire?.ruleIds).toContain('bazi.tiaohou.basic');
  });

  it('起名倾向的基准档位与集中度调整统一由配置驱动', () => {
    const tendencies = createNamingTendencies('中和', '金', [
      {
        type: 'season',
        element: '火',
        effect: 'weaken',
        level: 5,
        reason: '测试集中度',
        ruleIds: ['test.concentration'],
      },
    ]);
    const fire = tendencies.find(({ element }) => element === '火');
    const configuredBase =
      BAZI_STRENGTH_CONFIG.namingTendencyBase['中和']['制约日主'];

    expect(fire?.level).toBe(
      configuredBase -
        BAZI_STRENGTH_CONFIG.namingTendencyConcentrationAdjustment,
    );
    expect(fire?.reason).toContain('适度下调一档');
  });
});

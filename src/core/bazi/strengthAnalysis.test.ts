import { describe, expect, it } from 'vitest';
import type { Bazi, FiveElement } from '../../types';
import { analyzeBazi } from './strengthAnalysis';

const strongMetalBazi: Bazi = {
  year: { stem: '甲', branch: '辰' },
  month: { stem: '壬', branch: '申' },
  day: { stem: '辛', branch: '酉' },
  hour: { stem: '丙', branch: '申' },
};

const weakMetalBazi: Bazi = {
  year: { stem: '甲', branch: '寅' },
  month: { stem: '乙', branch: '卯' },
  day: { stem: '庚', branch: '申' },
  hour: { stem: '丙', branch: '午' },
};

const balancedWoodBazi: Bazi = {
  year: { stem: '戊', branch: '辰' },
  month: { stem: '丙', branch: '寅' },
  day: { stem: '甲', branch: '子' },
  hour: { stem: '庚', branch: '申' },
};

function tendencyLevels(
  bazi: Bazi,
): Record<FiveElement, number> {
  return Object.fromEntries(
    analyzeBazi(bazi).namingTendencies.map(({ element, level }) => [
      element,
      level,
    ]),
  ) as Record<FiveElement, number>;
}

describe('analyzeBazi', () => {
  it('综合月令、季节和根气，识别偏旺的金日主', () => {
    const analysis = analyzeBazi(strongMetalBazi);

    expect(analysis.strength).toBe('偏旺');
    expect(analysis.strengthBreakdown.supportScore).toBeGreaterThan(
      analysis.strengthBreakdown.weakenScore,
    );
    expect(analysis.strengthBreakdown.evidence.map(({ type }) => type)).toEqual(
      expect.arrayContaining(['month-command', 'season', 'root', 'support', 'control']),
    );
  });

  it('识别偏弱日主，并只优先推荐生扶关系', () => {
    const analysis = analyzeBazi(weakMetalBazi);

    expect(analysis.strength).toBe('偏弱');
    expect(analysis.strengthBreakdown.weakenScore).toBeGreaterThan(
      analysis.strengthBreakdown.supportScore,
    );
    expect(tendencyLevels(weakMetalBazi).土).toBeGreaterThan(
      tendencyLevels(weakMetalBazi).火,
    );
  });

  it('在支持与制约同时明显时保留稍旺档位', () => {
    const analysis = analyzeBazi(balancedWoodBazi);

    expect(analysis.strength).toBe('偏旺');
    expect(analysis.strengthBreakdown.netScore).toBeGreaterThan(0);
  });

  it('起名倾向按星级降序输出，并为每项提供规则理由', () => {
    const analysis = analyzeBazi(strongMetalBazi);

    const levels = analysis.namingTendencies.map(({ level }) => level);
    expect(levels).toEqual([...levels].sort((left, right) => right - left));
    analysis.namingTendencies.forEach(({ reason, ruleIds }) => {
      expect(reason.length).toBeGreaterThan(20);
      expect(ruleIds).toContain('bazi.naming-tendency.fuyi');
    });
    analysis.strengthBreakdown.evidence.forEach(({ ruleIds }) => {
      expect(ruleIds.length).toBeGreaterThan(0);
    });
    expect(analysis.strengthRuleIds).toContain('bazi.strength.five-levels');
    expect(analysis.strengthReason).toContain(`综合判断为${analysis.strength}`);
    expect(analysis.strengthReason).not.toMatch(/V\d|Phase|工程证据|项目模型/u);
    expect(JSON.stringify(analysis.explanations)).not.toMatch(
      /工程证据|项目模型|基础季节表/u,
    );
  });

  it('火旺缺水燥土局区分燥湿土，不误判未月庚金得生扶', () => {
    const scorchedMetal: Bazi = {
      year: { stem: '丙', branch: '午' },
      month: { stem: '乙', branch: '未' },
      day: { stem: '庚', branch: '午' },
      hour: { stem: '壬', branch: '午' },
    };
    const analysis = analyzeBazi(scorchedMetal);
    expect(analysis.strength).toBe('偏弱');
    expect(analysis.strengthBreakdown.weakenScore).toBeGreaterThan(
      analysis.strengthBreakdown.supportScore,
    );
  });

  it('月令逢相邻双冲克时折减提纲与根气，不误把受制日主排到最低倾向', () => {
    const clashedWood: Bazi = {
      year: { stem: '庚', branch: '申' },
      month: { stem: '戊', branch: '寅' },
      day: { stem: '甲', branch: '申' },
      hour: { stem: '庚', branch: '午' },
    };
    const analysis = analyzeBazi(clashedWood);
    const levels = tendencyLevels(clashedWood);
    expect(analysis.strength).toBe('偏弱');
    expect(levels.水).toBeGreaterThan(levels.金);
    expect(levels.木).toBeGreaterThan(levels.金);
  });

  it('识别专旺与从势极端结构候选，避免常规扶抑反向推荐并输出复核警示', () => {
    const dominantWood: Bazi = {
      year: { stem: '甲', branch: '寅' },
      month: { stem: '丙', branch: '寅' },
      day: { stem: '甲', branch: '寅' },
      hour: { stem: '乙', branch: '亥' },
    };
    const dominantAnalysis = analyzeBazi(dominantWood);
    expect(dominantAnalysis.specialPattern?.kind).toBe('dominant-gang');
    expect(tendencyLevels(dominantWood).火).toBe(5);
    expect(tendencyLevels(dominantWood).金).toBe(1);

    const followKill: Bazi = {
      year: { stem: '乙', branch: '酉' },
      month: { stem: '乙', branch: '酉' },
      day: { stem: '乙', branch: '酉' },
      hour: { stem: '辛', branch: '巳' },
    };
    const followAnalysis = analyzeBazi(followKill);
    expect(followAnalysis.specialPattern?.kind).toBe('follow-weak');
    expect(tendencyLevels(followKill).金).toBe(5);
    expect(tendencyLevels(followKill).水).toBe(1);
    expect(tendencyLevels(followKill).木).toBe(1);
    expect(followAnalysis.tiaohou.suppressedByStructure).toBe(true);
    expect(followAnalysis.tiaohou.reason).toContain('未强行拉高');

    // 地支两支强食神泄秀的普通身旺局（庚子 甲申 壬寅 壬寅）不得误判为专旺格
    const normalOutputStrong: Bazi = {
      year: { stem: '庚', branch: '子' },
      month: { stem: '甲', branch: '申' },
      day: { stem: '壬', branch: '寅' },
      hour: { stem: '壬', branch: '寅' },
    };
    const normalStrongAnalysis = analyzeBazi(normalOutputStrong);
    expect(normalStrongAnalysis.specialPattern).toBeUndefined();
    expect(normalStrongAnalysis.strength).toBe('偏旺');
  });
});

import { describe, expect, it } from 'vitest';
import { generateZiweiChart, getSanFangSiZhengBranches } from './index';

describe('紫微斗数本命排盘引擎', () => {
  const sampleBirth = {
    calendar: 'lunar' as const,
    lunarDate: { year: 2026, month: 7, day: 5, isLeapMonth: false },
    hour: 15,
    minute: 28,
    location: '深圳',
  };

  it('生成完整十二宫、命身宫、五行局、生年四化与古籍参考', () => {
    const chart = generateZiweiChart(sampleBirth, 'male');

    expect(chart.palaces).toHaveLength(12);
    expect(chart.palaces.filter((palace) => palace.isMingGong)).toHaveLength(1);
    expect(chart.palaces.filter((palace) => palace.isShenGong)).toHaveLength(1);
    expect(chart.fiveElementsClass).toMatch(/^[木火土金水][二三四五六]局$/);
    expect(chart.siHua).toHaveLength(4);
    expect(chart.siHua.map((item) => item.siHua)).toEqual(['禄', '权', '科', '忌']);
    expect(chart.siHua.every((item) => Boolean(item.starName) && item.palaceName !== '—')).toBe(true);
    expect(chart.classics.length).toBeGreaterThan(0);

    // 验证空宫均有对宫借星说明，非空宫至少含一颗主星
    for (const palace of chart.palaces) {
      if (palace.isEmpty) {
        expect(palace.borrowedStars?.length ?? 0).toBeGreaterThan(0);
      } else {
        expect(palace.majorStars.length).toBeGreaterThan(0);
      }
      expect(palace.daXianRange[1]).toBeGreaterThan(palace.daXianRange[0]);
      expect(palace.changSheng12).toBeTruthy();
      expect(palace.boShi12).toBeTruthy();
    }
  });

  it('三方四正索引计算符合对宫与三合关系', () => {
    expect(getSanFangSiZhengBranches(2)).toEqual({
      self: 2,
      opposite: 8,
      trineA: 6,
      trineB: 10,
    });
  });

  it('支持联动真太阳时排盘，跨时辰时命宫随之更新', () => {
    const boundaryBirth = {
      calendar: 'lunar' as const,
      lunarDate: { year: 2026, month: 5, day: 1, isLeapMonth: false },
      hour: 1,
      minute: 15,
      location: '乌鲁木齐',
    };
    const standardChart = generateZiweiChart(boundaryBirth, 'female');
    const trueSolarChart = generateZiweiChart(
      { ...boundaryBirth, useTrueSolarTime: true },
      'female',
    );

    expect(trueSolarChart.calendarResult.trueSolarTime?.enabled).toBe(true);
    expect(trueSolarChart.mingGongBranch).not.toBe(standardChart.mingGongBranch);
  });

  it('公有领域古籍节选不含非商业现代课堂引文', () => {
    const chart = generateZiweiChart(sampleBirth, 'female');
    const combinedText = chart.classics.map((item) => `${item.book}${item.chapter}${item.text}`).join('');
    expect(combinedText).not.toMatch(/天纪|倪师|倪海厦/);
  });
});

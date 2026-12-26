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

  it('支持联动真太阳时排盘，跨日时同步更新实际排盘农历并附跨日说明', () => {
    const boundaryBirth = {
      calendar: 'lunar' as const,
      lunarDate: { year: 2026, month: 5, day: 2, isLeapMonth: false },
      hour: 0,
      minute: 30,
      location: '乌鲁木齐',
    };
    const standardChart = generateZiweiChart(boundaryBirth, 'female');
    const trueSolarChart = generateZiweiChart(
      { ...boundaryBirth, useTrueSolarTime: true },
      'female',
    );

    expect(trueSolarChart.calendarResult.trueSolarTime?.enabled).toBe(true);
    expect(trueSolarChart.mingGongBranch).not.toBe(standardChart.mingGongBranch);
    expect(trueSolarChart.chartLunarDateText).not.toBe(standardChart.chartLunarDateText);
    expect(trueSolarChart.calendarNotices.some((note) => note.includes('真太阳时跨日'))).toBe(true);
  });

  it('晚子时归次日排盘并输出晚子时提示，与次日早子时主星一致', () => {
    const lateZi = generateZiweiChart(
      {
        calendar: 'lunar',
        lunarDate: { year: 2026, month: 7, day: 5, isLeapMonth: false },
        hour: 23,
        minute: 30,
      },
      'male',
    );
    const nextEarlyZi = generateZiweiChart(
      {
        calendar: 'lunar',
        lunarDate: { year: 2026, month: 7, day: 6, isLeapMonth: false },
        hour: 0,
        minute: 30,
      },
      'male',
    );

    expect(lateZi.isLateZishi).toBe(true);
    expect(lateZi.chartLunarDateText).toBe(nextEarlyZi.chartLunarDateText);
    expect(lateZi.mingGongBranch).toBe(nextEarlyZi.mingGongBranch);
    expect(lateZi.palaces[lateZi.mingGongBranch].majorStars.map((s) => s.name)).toEqual(
      nextEarlyZi.palaces[nextEarlyZi.mingGongBranch].majorStars.map((s) => s.name),
    );
    expect(lateZi.calendarNotices.some((note) => note.includes('晚子时'))).toBe(true);
  });

  it('立春后春节前按正月初一取紫微年干，并与八字立春年干差异明确说明', () => {
    // 农历 2025 年腊月二十 = 公历 2026-02-07（立春已过、春节未到）
    const chart = generateZiweiChart(
      {
        calendar: 'lunar',
        lunarDate: { year: 2025, month: 12, day: 20, isLeapMonth: false },
        hour: 12,
        minute: 0,
      },
      'male',
    );
    expect(chart.calendarResult.bazi.year.stem).toBe('丙');
    expect(chart.yearStem).toBe('乙');
    expect(chart.siHua.map((item) => `${item.starName}化${item.siHua}`)).toEqual([
      '天机化禄',
      '天梁化权',
      '紫微化科',
      '太阴化忌',
    ]);
    expect(chart.calendarNotices.some((note) => note.includes('立春与春节交界'))).toBe(true);
  });

  it('应用《紫微斗数全书》星曜亮度校准表（覆盖太阴寅/酉位与铃星修正）', () => {
    // 抽样多个生辰验证太阴若落寅宫必标「陷」、落酉宫必标「旺」
    let checkedTaiYin = 0;
    for (let day = 1; day <= 28; day += 1) {
      const chart = generateZiweiChart(
        {
          calendar: 'lunar',
          lunarDate: { year: 2026, month: 6, day, isLeapMonth: false },
          hour: 10,
          minute: 0,
        },
        'male',
      );
      const taiYinPalace = chart.palaces.find((palace) =>
        palace.majorStars.some((star) => star.name === '太阴'),
      );
      const taiYin = taiYinPalace?.majorStars.find((star) => star.name === '太阴');
      if (taiYinPalace?.branch === '寅') {
        expect(taiYin?.brightness).toBe('陷');
        checkedTaiYin += 1;
      }
      if (taiYinPalace?.branch === '酉') {
        expect(taiYin?.brightness).toBe('旺');
        checkedTaiYin += 1;
      }
    }
    expect(checkedTaiYin).toBeGreaterThan(0);
  });

  it('公有领域古籍节选不含非商业现代课堂引文', () => {
    const chart = generateZiweiChart(sampleBirth, 'female');
    const combinedText = chart.classics.map((item) => `${item.book}${item.chapter}${item.text}`).join('');
    expect(combinedText).not.toMatch(/天纪|倪师|倪海厦/);
  });

  it('十二神按《全书》通行名称输出官符与岁破', () => {
    const chart = generateZiweiChart(sampleBirth, 'male');
    const boShiSet = new Set(chart.palaces.map((palace) => palace.boShi12));
    const suiQianSet = new Set(chart.palaces.map((palace) => palace.suiQian12));

    expect(boShiSet.has('官符')).toBe(true);
    expect(boShiSet.has('官府')).toBe(false);
    expect(suiQianSet.has('岁破')).toBe(true);
    expect(suiQianSet.has('大耗')).toBe(false);
  });

  it('府相朝垣格与紫府朝垣格严格排除命宫坐星情况', () => {
    let seenTianXiangInMing = 0;
    let seenFuXiangChaoYuan = 0;
    let seenZiFuChaoYuan = 0;

    for (const month of [1, 4, 7]) {
      for (let hour = 0; hour < 24; hour += 2) {
        const chart = generateZiweiChart(
          {
            calendar: 'lunar',
            lunarDate: { year: 2026, month, day: 15, isLeapMonth: false },
            hour,
            minute: 0,
          },
          'male',
        );
        const ming = chart.palaces[chart.mingGongBranch];
        const mingMajor = new Set(ming.majorStars.map((star) => star.name));
        const patternIds = new Set(chart.patterns.map((pattern) => pattern.id));

        if (mingMajor.has('天相')) {
          seenTianXiangInMing += 1;
          expect(patternIds.has('fu-xiang-chao-yuan')).toBe(false);
        }
        if (patternIds.has('fu-xiang-chao-yuan')) {
          seenFuXiangChaoYuan += 1;
          expect(mingMajor.has('天府')).toBe(false);
          expect(mingMajor.has('天相')).toBe(false);
        }
        if (patternIds.has('zi-fu-chao-yuan')) {
          seenZiFuChaoYuan += 1;
          expect(mingMajor.has('紫微')).toBe(false);
          expect(mingMajor.has('天府')).toBe(false);
        }
      }
    }

    expect(seenTianXiangInMing).toBeGreaterThan(0);
    expect(seenFuXiangChaoYuan).toBeGreaterThan(0);
    expect(seenZiFuChaoYuan).toBeGreaterThan(0);
  });

  it('真太阳时回退落入前日晚子时，合并为单条无歧义历法说明', () => {
    // 农历 2026 年五月初二 01:15（乌鲁木齐开启真太阳时）-> 换算为五月初一 23:05（晚子时）-> 归回五月初二子时
    const chart = generateZiweiChart(
      {
        calendar: 'lunar',
        lunarDate: { year: 2026, month: 5, day: 2, isLeapMonth: false },
        hour: 1,
        minute: 15,
        location: '乌鲁木齐',
        useTrueSolarTime: true,
      },
      'male',
    );

    expect(chart.isLateZishi).toBe(true);
    expect(chart.calendarNotices.filter((note) => note.includes('晚子时'))).toHaveLength(1);
    expect(chart.calendarNotices.some((note) => note.includes('真太阳时跨日与晚子时叠加'))).toBe(
      true,
    );
  });

  it('闰月生人按月中分界规则排盘并明确披露分界口径', () => {
    // 2025 年闰六月初六（<=15 归本月）与闰六月廿二（>=16 归下月）
    const firstHalf = generateZiweiChart(
      {
        calendar: 'lunar',
        lunarDate: { year: 2025, month: 6, day: 6, isLeapMonth: true },
        hour: 10,
        minute: 0,
      },
      'male',
    );
    const secondHalf = generateZiweiChart(
      {
        calendar: 'lunar',
        lunarDate: { year: 2025, month: 6, day: 22, isLeapMonth: true },
        hour: 10,
        minute: 0,
      },
      'male',
    );

    expect(firstHalf.mingGongBranch).not.toBe(secondHalf.mingGongBranch);
    expect(firstHalf.calendarNotices.some((note) => note.includes('前 15 日归本月'))).toBe(true);
    expect(secondHalf.calendarNotices.some((note) => note.includes('16 日起归下月'))).toBe(true);
  });
});

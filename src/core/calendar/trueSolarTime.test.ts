import { describe, expect, it } from 'vitest';
import { resolveChinaCityLocation } from '../../data/chinaCities';
import { calculateCalendarResult, isLunarDateInChinaDST } from './calendarEngine';
import {
  calculateTrueSolarTime,
  chinaDSTRange,
  equationOfTimeMinutes,
  isChinaDST,
  shiftGregorianDate,
} from './trueSolarTime';

describe('真太阳时、中国夏令时与城市经纬度', () => {
  it('能从常见地名与省市写法中解析东经度数', () => {
    expect(resolveChinaCityLocation('深圳市')?.longitude).toBeCloseTo(114.1, 1);
    expect(resolveChinaCityLocation('北京海淀')?.longitude).toBeCloseTo(116.3, 1);
    expect(resolveChinaCityLocation('乌鲁木齐')?.longitude).toBeCloseTo(87.6, 1);
    expect(resolveChinaCityLocation('抚远')?.longitude).toBeCloseTo(134.3, 1);
    expect(resolveChinaCityLocation('三沙')?.longitude).toBeCloseTo(112.3, 1);
    expect(resolveChinaCityLocation('塔什库尔干')?.longitude).toBeCloseTo(75.2, 1);
    // 防止“X州”被截断为单字错误劫持未收录区县（如顺德->德州、台山->台州）
    expect(resolveChinaCityLocation('顺德')).toBeUndefined();
    expect(resolveChinaCityLocation('台山')).toBeUndefined();
    expect(resolveChinaCityLocation('不存在的城市名')).toBeUndefined();
  });

  it('按东经 120° 中央经线与 NOAA 均时差计算真太阳时及跨日偏移', () => {
    // 乌鲁木齐（约 87.6°E）比北京时间慢约 130 分钟；北京时间 00:30 换算后跨回前一日
    const urumqi = calculateTrueSolarTime({
      year: 2026,
      month: 6,
      day: 15,
      clockHour: 0,
      clockMinute: 30,
      longitude: 87.6,
    });
    expect(urumqi.corrected).toBe(true);
    expect(urumqi.longitudeCorrectionMinutes).toBeCloseTo((87.6 - 120) * 4, 3);
    expect(urumqi.dayOffset).toBe(-1);
    expect(urumqi.hour).toBe(22);
    expect(shiftGregorianDate({ year: 2026, month: 6, day: 15 }, urumqi.dayOffset)).toEqual({
      year: 2026,
      month: 6,
      day: 14,
    });

    // 均时差全年在约 [-15, +17] 分钟合理范围内
    const eotNov = equationOfTimeMinutes(2026, 11, 3, 12, 0);
    expect(eotNov).toBeGreaterThan(14);
    expect(eotNov).toBeLessThan(18);
  });

  it('准确识别中国大陆历史夏令时日期（仅提示不自动扣减）', () => {
    expect(isChinaDST(1986, 5, 4)).toBe(true);
    expect(isChinaDST(1986, 5, 3)).toBe(false);
    expect(isChinaDST(1991, 9, 15)).toBe(true);
    expect(isChinaDST(1991, 9, 16)).toBe(false);
    expect(isChinaDST(2026, 7, 1)).toBe(false);
    expect(chinaDSTRange(1990)).toEqual({ start: '4 月 15 日', end: '9 月 16 日' });
  });

  it('自动排盘默认关闭真太阳时，开启后按城市经度修正时辰与四柱并保留明细', () => {
    const baseInput = {
      calendar: 'lunar' as const,
      lunarDate: { year: 2026, month: 5, day: 1, isLeapMonth: false },
      hour: 1,
      minute: 15,
      location: '乌鲁木齐',
    };

    const standard = calculateCalendarResult(baseInput);
    expect(standard.trueSolarTime).toBeUndefined();
    expect(standard.hourBranch).toBe('丑');

    const adjusted = calculateCalendarResult({
      ...baseInput,
      useTrueSolarTime: true,
    });
    expect(adjusted.trueSolarTime?.enabled).toBe(true);
    expect(adjusted.trueSolarTime?.dayOffset).toBe(-1);
    // 北京时间 01:15 在乌鲁木齐（87.6°E）真太阳时约前一日 23:05（晚子时）
    expect(adjusted.hourBranch).toBe('子');
    expect(adjusted.bazi.day).not.toEqual(standard.bazi.day);

    // 北京时间 00:30 在乌鲁木齐换算后约前一日 22:20（亥时）
    const earlier = calculateCalendarResult({
      ...baseInput,
      hour: 0,
      minute: 30,
      useTrueSolarTime: true,
    });
    expect(earlier.hourBranch).toBe('亥');
  });

  it('开启真太阳时后，年柱月柱与节气仍按全球绝对时刻判定，仅日柱时柱随地方真太阳时校准', () => {
    // 2026 年立春为北京时间 2026-02-04 04:02:08（农历 2025 年腊月十七）
    // 乌鲁木齐（87.6°E）北京时间 04:30 已过立春 28 分钟，但地方真太阳时约 02:07（丑时）
    const urumqiAfterLichun = calculateCalendarResult({
      calendar: 'lunar',
      lunarDate: { year: 2025, month: 12, day: 17, isLeapMonth: false },
      hour: 4,
      minute: 30,
      location: '乌鲁木齐',
      useTrueSolarTime: true,
    });
    expect(urumqiAfterLichun.solarTerm?.name).toBe('立春');
    expect(urumqiAfterLichun.bazi.year).toEqual({ stem: '丙', branch: '午' });
    expect(urumqiAfterLichun.bazi.month).toEqual({ stem: '庚', branch: '寅' });
    expect(urumqiAfterLichun.hourBranch).toBe('丑');
  });

  it('命中 1986–1991 夏令时日期时在结果中输出核对提示，同年份冬季日期不误报', () => {
    const summer = calculateCalendarResult({
      calendar: 'lunar',
      lunarDate: { year: 1990, month: 6, day: 1, isLeapMonth: false },
      hour: 10,
      minute: 0,
    });
    expect(summer.dstWarning).toContain('1990 年');
    expect(summer.dstWarning).toContain('夏令时');
    expect(isLunarDateInChinaDST({ year: 1990, month: 6, day: 1, isLeapMonth: false })).toBe(true);

    // 1990 年正月初一在公历 1 月下旬，不属于夏令时
    const winter = calculateCalendarResult({
      calendar: 'lunar',
      lunarDate: { year: 1990, month: 1, day: 1, isLeapMonth: false },
      hour: 10,
      minute: 0,
    });
    expect(winter.dstWarning).toBeUndefined();
    expect(isLunarDateInChinaDST({ year: 1990, month: 1, day: 1, isLeapMonth: false })).toBe(false);
  });
});

import { Lunar, LunarYear, Solar } from 'lunar-typescript';
import { resolveChinaCityLocation } from '../../data/chinaCities';
import { parseJiaZi } from '../bazi/ganzhi';
import {
  calculateTrueSolarTime,
  chinaDSTRange,
  formatSignedMinutes,
  isChinaDST,
  isValidGregorianDate,
  shiftGregorianDate,
} from './trueSolarTime';
import type {
  Bazi,
  BirthInfo,
  CalendarResult,
  LunarDate,
  LunarMonthOption,
  Pillar,
  SolarTerm,
  TrueSolarTimeSummary,
} from '../../types';

export const MIN_LUNAR_YEAR = 1901;
export const MAX_LUNAR_YEAR = 2100;

const LUNAR_MONTH_NAMES = [
  '正',
  '二',
  '三',
  '四',
  '五',
  '六',
  '七',
  '八',
  '九',
  '十',
  '冬',
  '腊',
] as const;
const LUNAR_DAY_NAMES = [
  '初一',
  '初二',
  '初三',
  '初四',
  '初五',
  '初六',
  '初七',
  '初八',
  '初九',
  '初十',
  '十一',
  '十二',
  '十三',
  '十四',
  '十五',
  '十六',
  '十七',
  '十八',
  '十九',
  '二十',
  '廿一',
  '廿二',
  '廿三',
  '廿四',
  '廿五',
  '廿六',
  '廿七',
  '廿八',
  '廿九',
  '三十',
] as const;

const HOUR_LABELS: Record<string, string> = {
  子: '子时（23:00–00:59）',
  丑: '丑时（01:00–02:59）',
  寅: '寅时（03:00–04:59）',
  卯: '卯时（05:00–06:59）',
  辰: '辰时（07:00–08:59）',
  巳: '巳时（09:00–10:59）',
  午: '午时（11:00–12:59）',
  未: '未时（13:00–14:59）',
  申: '申时（15:00–16:59）',
  酉: '酉时（17:00–18:59）',
  戌: '戌时（19:00–20:59）',
  亥: '亥时（21:00–22:59）',
};

function assertIntegerInRange(
  value: number,
  minimum: number,
  maximum: number,
  message: string,
) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(message);
  }
}

function parseRequiredPillar(value: string, label: string): Pillar {
  const pillar = parseJiaZi(value);

  if (!pillar) {
    throw new Error(`${label}计算结果不是合法六十甲子`);
  }

  return pillar;
}

function toSolarTerm(name: string, occurredAt: string): SolarTerm {
  return { name, occurredAt };
}

function toChinaStandardDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): Date {
  return new Date(
    Date.UTC(year, month - 1, day, hour - 8, minute, second),
  );
}

export function getLunarMonthOptions(year: number): LunarMonthOption[] {
  assertIntegerInRange(
    year,
    MIN_LUNAR_YEAR,
    MAX_LUNAR_YEAR,
    `农历年份必须在 ${MIN_LUNAR_YEAR}～${MAX_LUNAR_YEAR} 之间`,
  );

  return LunarYear.fromYear(year)
    .getMonthsInYear()
    .map((lunarMonth) => {
      const signedMonth = lunarMonth.getMonth();
      const month = Math.abs(signedMonth);
      const isLeapMonth = signedMonth < 0;

      return {
        month,
        isLeapMonth,
        dayCount: lunarMonth.getDayCount(),
        label: `${isLeapMonth ? '闰' : ''}${LUNAR_MONTH_NAMES[month - 1]}月`,
      };
    });
}

export function formatLunarDate(lunarDate: LunarDate): string {
  const monthName = LUNAR_MONTH_NAMES[lunarDate.month - 1] ?? '';
  const dayName = LUNAR_DAY_NAMES[lunarDate.day - 1] ?? '';

  return `农历 ${lunarDate.year} 年${lunarDate.isLeapMonth ? '闰' : ''}${monthName}月${dayName}`;
}

/** 返回指定公历年月的天数（自动处理平闰年 2 月）。 */
export function getGregorianDaysInMonth(year: number, month: number): number {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return 31;
  }
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 将公历日期转换为本项目标准农历日期（自动识别闰月，并校验农历年份范围）。 */
export function solarToLunarDate(
  year: number,
  month: number,
  day: number,
): LunarDate {
  if (!isValidGregorianDate(year, month, day)) {
    throw new Error('请选择合法的公历日期');
  }
  const lunar = Solar.fromYmd(year, month, day).getLunar();
  const lunarYear = lunar.getYear();
  assertIntegerInRange(
    lunarYear,
    MIN_LUNAR_YEAR,
    MAX_LUNAR_YEAR,
    `换算后的农历年份（${lunarYear}）超出支持范围 ${MIN_LUNAR_YEAR}～${MAX_LUNAR_YEAR}`,
  );
  const signedMonth = lunar.getMonth();
  return {
    year: lunarYear,
    month: Math.abs(signedMonth),
    day: lunar.getDay(),
    isLeapMonth: signedMonth < 0,
  };
}

/** 将本项目标准农历日期转换为公历年月日。 */
export function lunarToSolarDate(lunarDate: LunarDate): {
  year: number;
  month: number;
  day: number;
} {
  const signedMonth = lunarDate.isLeapMonth ? -lunarDate.month : lunarDate.month;
  const solar = Lunar.fromYmd(lunarDate.year, signedMonth, lunarDate.day).getSolar();
  return {
    year: solar.getYear(),
    month: solar.getMonth(),
    day: solar.getDay(),
  };
}

/** 精确判断指定农历日期对应的公历日是否处于中国大陆历史夏令时区间内。 */
export function isLunarDateInChinaDST(lunarDate: LunarDate): boolean {
  try {
    const signedMonth = lunarDate.isLeapMonth
      ? -lunarDate.month
      : lunarDate.month;
    const solar = Lunar.fromYmd(
      lunarDate.year,
      signedMonth,
      lunarDate.day,
    ).getSolar();
    return isChinaDST(solar.getYear(), solar.getMonth(), solar.getDay());
  } catch {
    return false;
  }
}

export function calculateCalendarResult(
  birthInfo: BirthInfo,
): CalendarResult {
  const { lunarDate, hour, minute } = birthInfo;

  assertIntegerInRange(
    lunarDate.year,
    MIN_LUNAR_YEAR,
    MAX_LUNAR_YEAR,
    `农历年份必须在 ${MIN_LUNAR_YEAR}～${MAX_LUNAR_YEAR} 之间`,
  );
  assertIntegerInRange(lunarDate.month, 1, 12, '农历月份必须在 1～12 之间');
  assertIntegerInRange(hour, 0, 23, '出生小时必须在 0～23 之间');
  assertIntegerInRange(minute, 0, 59, '出生分钟必须在 0～59 之间');

  const monthName = LUNAR_MONTH_NAMES[lunarDate.month - 1];
  const lunarYear = LunarYear.fromYear(lunarDate.year);
  if (
    lunarDate.isLeapMonth &&
    lunarYear.getLeapMonth() !== lunarDate.month
  ) {
    throw new Error(`${lunarDate.year} 年没有闰${monthName}月`);
  }

  const signedMonth = lunarDate.isLeapMonth
    ? -lunarDate.month
    : lunarDate.month;
  const lunarMonth = lunarYear.getMonth(signedMonth);
  if (!lunarMonth) {
    throw new Error('农历月份不存在');
  }
  assertIntegerInRange(
    lunarDate.day,
    1,
    lunarMonth.getDayCount(),
    '农历日期超出当月天数',
  );

  const lunar = Lunar.fromYmdHms(
    lunarDate.year,
    signedMonth,
    lunarDate.day,
    hour,
    minute,
    0,
  );
  const clockSolar = lunar.getSolar();
  const clockTimeText = clockSolar.toYmdHms().slice(0, 16);

  const matchedLocation = resolveChinaCityLocation(birthInfo.location);
  const resolvedLongitude =
    birthInfo.longitude !== undefined && Number.isFinite(birthInfo.longitude)
      ? birthInfo.longitude
      : matchedLocation?.longitude;

  let effectiveLunar = lunar;
  let effectiveSolar = clockSolar;
  let trueSolarTime: TrueSolarTimeSummary | undefined;

  if (birthInfo.useTrueSolarTime && resolvedLongitude !== undefined) {
    const solarCalc = calculateTrueSolarTime({
      year: clockSolar.getYear(),
      month: clockSolar.getMonth(),
      day: clockSolar.getDay(),
      clockHour: clockSolar.getHour(),
      clockMinute: clockSolar.getMinute(),
      longitude: resolvedLongitude,
    });
    const shiftedDate = shiftGregorianDate(
      {
        year: clockSolar.getYear(),
        month: clockSolar.getMonth(),
        day: clockSolar.getDay(),
      },
      solarCalc.dayOffset,
    );
    effectiveSolar = Solar.fromYmdHms(
      shiftedDate.year,
      shiftedDate.month,
      shiftedDate.day,
      solarCalc.hour,
      solarCalc.minute,
      solarCalc.second,
    );
    effectiveLunar = effectiveSolar.getLunar();
    trueSolarTime = {
      enabled: true,
      longitude: resolvedLongitude,
      locationLabel: matchedLocation?.label ?? birthInfo.location?.trim(),
      longitudeCorrectionMinutes: Math.round(solarCalc.longitudeCorrectionMinutes * 10) / 10,
      equationOfTimeMinutes: Math.round(solarCalc.equationOfTimeMinutes * 10) / 10,
      totalCorrectionMinutes: Math.round(solarCalc.totalCorrectionMinutes * 10) / 10,
      clockTimeText,
      trueSolarDateText: effectiveSolar.toYmdHms().slice(0, 16),
      dayOffset: solarCalc.dayOffset,
    };
  }

  const lateRatDayBoundary = birthInfo.lateRatDayBoundary ?? 'midnight';
  // 年柱、月柱与节气交接属全球同一天文绝对时刻，须按中国标准时间（UTC+8）判定；
  // 日柱换日与时辰（时柱）取决于当地太阳位置，启用真太阳时后按地方真太阳时判定。
  const clockEightChar = lunar.getEightChar();
  const localEightChar = effectiveLunar.getEightChar();
  localEightChar.setSect(lateRatDayBoundary === '23h' ? 1 : 2);
  const bazi: Bazi = {
    year: parseRequiredPillar(clockEightChar.getYear(), '年柱'),
    month: parseRequiredPillar(clockEightChar.getMonth(), '月柱'),
    day: parseRequiredPillar(localEightChar.getDay(), '日柱'),
    hour: parseRequiredPillar(localEightChar.getTime(), '时柱'),
  };
  const isLateRatHour = effectiveSolar.getHour() === 23;
  let lateRatNotice: string | undefined;
  if (isLateRatHour) {
    const altEightChar = effectiveSolar.getLunar().getEightChar();
    altEightChar.setSect(lateRatDayBoundary === '23h' ? 2 : 1);
    const altDay = altEightChar.getDay();
    lateRatNotice =
      lateRatDayBoundary === '23h'
        ? `排盘时刻处于晚子时（23:00–23:59），当前采用「23:00 子初换日」口径，日柱已切入次日 ${localEightChar.getDay()}（时柱 ${localEightChar.getTime()}）；若采用「00:00 午夜换日（早晚子时）」口径，日柱则为当日 ${altDay}。`
        : `排盘时刻处于晚子时（23:00–23:59），当前采用「00:00 午夜换日（早晚子时）」口径，日柱保留当日 ${localEightChar.getDay()}、时干按次日子时起为 ${localEightChar.getTime()}；若采用大陆常见「23:00 子初换日」口径，日柱则为次日 ${altDay}。`;
  }
  const previousJie = lunar.getPrevJie();
  const nextJie = lunar.getNextJie();
  const solarDateText = effectiveSolar.toYmdHms().slice(0, 16);

  const dstSpan = isChinaDST(
    clockSolar.getYear(),
    clockSolar.getMonth(),
    clockSolar.getDay(),
  )
    ? chinaDSTRange(clockSolar.getYear())
    : null;
  const dstWarning = dstSpan
    ? `公历 ${clockSolar.getYear()} 年 ${dstSpan.start} 至 ${dstSpan.end} 中国大陆实行夏令时，若出生证记录为当年夏令时钟表读数，请核对是否需提前 1 小时。`
    : undefined;

  const dayBoundaryNote =
    lateRatDayBoundary === '23h'
      ? '日柱按 23:00 子初换日口径计算'
      : '日柱按公历自然日（00:00 午夜）换日';

  return {
    lunarDate: { ...lunarDate },
    solarDate: toChinaStandardDate(
      effectiveSolar.getYear(),
      effectiveSolar.getMonth(),
      effectiveSolar.getDay(),
      effectiveSolar.getHour(),
      effectiveSolar.getMinute(),
      effectiveSolar.getSecond(),
    ),
    solarDateText,
    solarTerm: toSolarTerm(
      previousJie.getName(),
      previousJie.getSolar().toYmdHms(),
    ),
    nextSolarTerm: toSolarTerm(
      nextJie.getName(),
      nextJie.getSolar().toYmdHms(),
    ),
    hourBranch: bazi.hour.branch,
    hourLabel: HOUR_LABELS[bazi.hour.branch],
    bazi,
    ...(trueSolarTime ? { trueSolarTime } : {}),
    ...(dstWarning ? { dstWarning } : {}),
    ...(birthInfo.lateRatDayBoundary ? { lateRatDayBoundary } : {}),
    ...(isLateRatHour ? { isLateRatHour: true, lateRatNotice } : {}),
    calculationNotes: trueSolarTime
      ? [
          `已按东经 ${trueSolarTime.longitude.toFixed(2)}° 启用真太阳时校准：经度修正 ${formatSignedMinutes(trueSolarTime.longitudeCorrectionMinutes)} 分，均时差 ${formatSignedMinutes(trueSolarTime.equationOfTimeMinutes)} 分，合计 ${formatSignedMinutes(trueSolarTime.totalCorrectionMinutes)} 分。`,
          `年柱、月柱与节气交接按天文绝对时刻（中国标准时间 ${trueSolarTime.clockTimeText}）判定；日柱与时柱按地方真太阳时 ${trueSolarTime.trueSolarDateText} 校准排定。`,
          `${dayBoundaryNote}；如处于节气交接、晚子时或夏令时争议区间，可在结果确认页核对并切换到手动四柱修正。`,
        ]
      : [
          '农历先转换为中国标准时间下的公历日期，再按节气交接计算年柱与月柱。',
          `${dayBoundaryNote}；真太阳时未启用，出生地点不参与时差换算。`,
          '如处于节气交接、23 时换日或真太阳时争议区间，请在确认页人工核对并可切换到手动四柱修正。',
        ],
  };
}

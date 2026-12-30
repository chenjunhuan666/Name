import type { LunarDate } from '../../types';

export const LUNAR_MONTH_NAMES = [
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

export function formatLunarDate(lunarDate: LunarDate): string {
  const monthName = LUNAR_MONTH_NAMES[lunarDate.month - 1] ?? '';
  const dayName = LUNAR_DAY_NAMES[lunarDate.day - 1] ?? '';

  return `农历 ${lunarDate.year} 年${lunarDate.isLeapMonth ? '闰' : ''}${monthName}月${dayName}`;
}

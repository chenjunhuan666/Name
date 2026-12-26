import type { Bazi, EarthlyBranch } from './bazi';

export type CalendarType = 'lunar';

export type LateRatDayBoundary = 'midnight' | '23h';

export interface LunarDate {
  year: number;
  month: number;
  day: number;
  isLeapMonth: boolean;
}

export interface BirthInfo {
  calendar: CalendarType;
  lunarDate: LunarDate;
  hour: number;
  minute: number;
  location?: string;
  useTrueSolarTime?: boolean;
  longitude?: number;
  lateRatDayBoundary?: LateRatDayBoundary;
}

export interface SolarTerm {
  name: string;
  occurredAt: string;
}

export interface TrueSolarTimeSummary {
  enabled: boolean;
  longitude: number;
  locationLabel?: string;
  longitudeCorrectionMinutes: number;
  equationOfTimeMinutes: number;
  totalCorrectionMinutes: number;
  clockTimeText: string;
  trueSolarDateText: string;
  dayOffset: number;
}

export interface CalendarResult {
  lunarDate: LunarDate;
  solarDate: Date;
  solarDateText: string;
  solarTerm?: SolarTerm;
  nextSolarTerm?: SolarTerm;
  hourBranch: EarthlyBranch;
  hourLabel: string;
  bazi: Bazi;
  calculationNotes: string[];
  trueSolarTime?: TrueSolarTimeSummary;
  dstWarning?: string;
  lateRatDayBoundary?: LateRatDayBoundary;
  isLateRatHour?: boolean;
  lateRatNotice?: string;
}

export interface LunarMonthOption {
  month: number;
  isLeapMonth: boolean;
  dayCount: number;
  label: string;
}

export interface TrueSolarTimeOptions {
  enabled: boolean;
  longitude?: number;
}

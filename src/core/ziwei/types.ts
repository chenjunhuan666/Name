import type { CalendarResult, EarthlyBranch, FiveElement, Gender, HeavenlyStem } from '../../types';

export type ZiweiSiHua = '禄' | '权' | '科' | '忌';
export type ZiweiStarCategory = 'major' | 'lucky' | 'sha' | 'minor';
export type ZiweiYearDivide = 'normal' | 'exact';
export type ZiweiDayDivide = 'forward' | 'current';
export type ZiweiLeapMonthMode = 'split' | 'current';
export type ZiweiSiHuaSchool = 'quanshu' | 'zhongzhou';

export interface ZiweiSchoolOptions {
  /** 换年分界：normal=农历正月初一（默认），exact=立春交节 */
  yearDivide: ZiweiYearDivide;
  /** 晚子时（23:00–23:59）归属：forward=归次日（默认），current=归当日 */
  dayDivide: ZiweiDayDivide;
  /** 闰月分界：split=月中分界（15 日及以前归本月、16 日起归下月，默认），current=整月归本月 */
  leapMonthMode: ZiweiLeapMonthMode;
  /** 安星与四化流派：quanshu=《全书》通行（默认），zhongzhou=中州派 */
  sihuaSchool: ZiweiSiHuaSchool;
}

export interface ZiweiStar {
  name: string;
  category: ZiweiStarCategory;
  brightness?: string;
  siHua?: ZiweiSiHua;
}

export interface ZiweiSelfSihua {
  siHua: ZiweiSiHua;
  starName: string;
}

export interface ZiweiPalace {
  /** 地支索引：0=子 … 11=亥 */
  branchIndex: number;
  branch: EarthlyBranch;
  stem: HeavenlyStem;
  name: string;
  isMingGong: boolean;
  isShenGong: boolean;
  isLaiYinGong: boolean;
  isEmpty: boolean;
  oppositeBranchIndex: number;
  borrowedFromName?: string;
  borrowedStars?: string[];
  majorStars: ZiweiStar[];
  luckyStars: ZiweiStar[];
  shaStars: ZiweiStar[];
  minorStars: ZiweiStar[];
  selfSihua: ZiweiSelfSihua[];
  daXianRange: [number, number];
  changSheng12: string;
  boShi12: string;
  jiangQian12: string;
  suiQian12: string;
}

export interface ZiweiSiHuaEntry {
  siHua: ZiweiSiHua;
  starName: string;
  palaceName: string;
  branch: EarthlyBranch;
}

export interface ZiweiDecadalItem {
  index: number;
  branchIndex: number;
  branch: EarthlyBranch;
  stem: HeavenlyStem;
  palaceName: string;
  ageRange: [number, number];
  yearRange: [number, number];
  /** 12 宫大限宫名，按地支顺序 0=子 … 11=亥 排列 */
  palaceNamesByBranch: string[];
  siHua: ZiweiSiHuaEntry[];
}

export interface ZiweiYearlyItem {
  year: number;
  nominalAge: number;
  branchIndex: number;
  branch: EarthlyBranch;
  stem: HeavenlyStem;
  /** 12 宫流年宫名，按地支顺序 0=子 … 11=亥 排列 */
  palaceNamesByBranch: string[];
  siHua: ZiweiSiHuaEntry[];
  decadalIndex?: number;
}

export interface ZiweiPattern {
  id: string;
  name: string;
  category: 'major-structure' | 'sihua-structure' | 'auxiliary-structure';
  palaces: string[];
  conditions: string[];
  summary: string;
  source: string;
}

export interface ZiweiClassicExcerpt {
  id: string;
  book: '紫微斗数全书' | '紫微斗数全集' | '骨髓赋';
  chapter: string;
  text: string;
  matchedBy: string;
}

export interface ZiweiChart {
  gender: Gender;
  yinYangGender: string;
  /** 用户输入的原始农历日期文本 */
  lunarDateText: string;
  /** 实际排盘对应的农历日期文本（已反映真太阳时跨日或晚子时归次日） */
  chartLunarDateText: string;
  chartLunarYear: number;
  solarDateText: string;
  timeLabel: string;
  isLateZishi: boolean;
  /** 历法与流派口径说明 */
  calendarNotices: string[];
  options: ZiweiSchoolOptions;
  fiveElementsClass: string;
  wuxingElement: FiveElement;
  mingZhu: string;
  shenZhu: string;
  mingGongBranch: number;
  shenGongBranch: number;
  laiYinGongBranch: number;
  laiYinGongName: string;
  yearStem: HeavenlyStem;
  siHua: ZiweiSiHuaEntry[];
  /** 12 宫，按地支顺序 0=子 … 11=亥 排列 */
  palaces: ZiweiPalace[];
  /** 12 步大限列表（按起运先后排序） */
  decadals: ZiweiDecadalItem[];
  patterns: ZiweiPattern[];
  classics: ZiweiClassicExcerpt[];
  calendarResult: CalendarResult;
}

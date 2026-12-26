import type { CalendarResult, EarthlyBranch, FiveElement, Gender, HeavenlyStem } from '../../types';

export type ZiweiSiHua = '禄' | '权' | '科' | '忌';
export type ZiweiStarCategory = 'major' | 'lucky' | 'sha' | 'minor';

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
  lunarDateText: string;
  solarDateText: string;
  timeLabel: string;
  fiveElementsClass: string;
  wuxingElement: FiveElement;
  mingZhu: string;
  shenZhu: string;
  mingGongBranch: number;
  shenGongBranch: number;
  yearStem: HeavenlyStem;
  siHua: ZiweiSiHuaEntry[];
  /** 12 宫，按地支顺序 0=子 … 11=亥 排列 */
  palaces: ZiweiPalace[];
  patterns: ZiweiPattern[];
  classics: ZiweiClassicExcerpt[];
  calendarResult: CalendarResult;
}

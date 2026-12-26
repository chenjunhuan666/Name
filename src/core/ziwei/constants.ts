import type { ConfigBrightness, ConfigMutagens } from 'iztro/lib/data/types';
import type { StarName } from 'iztro/lib/i18n';
import type { EarthlyBranch, FiveElement, HeavenlyStem } from '../../types';
import type { ZiweiSchoolOptions, ZiweiSiHua, ZiweiSiHuaSchool } from './types';

export const ZIWEI_STEMS: readonly HeavenlyStem[] = [
  '甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸',
];

export const ZIWEI_BRANCHES: readonly EarthlyBranch[] = [
  '子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥',
];

/**
 * 传统十二宫 4×4 外圈方位布局（地支索引 0=子 … 11=亥）：
 *   巳(5) 午(6) 未(7) 申(8)
 *   辰(4) [  中宫  ] 酉(9)
 *   卯(3) [  中宫  ] 戌(10)
 *   寅(2) 丑(1) 子(0) 亥(11)
 */
export const PALACE_GRID_POSITIONS: ReadonlyArray<{
  branchIndex: number;
  row: number;
  col: number;
}> = [
  { branchIndex: 5, row: 1, col: 1 },
  { branchIndex: 6, row: 1, col: 2 },
  { branchIndex: 7, row: 1, col: 3 },
  { branchIndex: 8, row: 1, col: 4 },
  { branchIndex: 4, row: 2, col: 1 },
  { branchIndex: 9, row: 2, col: 4 },
  { branchIndex: 3, row: 3, col: 1 },
  { branchIndex: 10, row: 3, col: 4 },
  { branchIndex: 2, row: 4, col: 1 },
  { branchIndex: 1, row: 4, col: 2 },
  { branchIndex: 0, row: 4, col: 3 },
  { branchIndex: 11, row: 4, col: 4 },
];

/** 生年/宫干四化表（《全书》通行口径：年干 → [化禄, 化权, 化科, 化忌]）。 */
export const SI_HUA_TABLE: Readonly<Record<HeavenlyStem, readonly [string, string, string, string]>> = {
  甲: ['廉贞', '破军', '武曲', '太阳'],
  乙: ['天机', '天梁', '紫微', '太阴'],
  丙: ['天同', '天机', '文昌', '廉贞'],
  丁: ['太阴', '天同', '天机', '巨门'],
  戊: ['贪狼', '太阴', '右弼', '天机'],
  己: ['武曲', '贪狼', '天梁', '文曲'],
  庚: ['太阳', '武曲', '太阴', '天同'],
  辛: ['巨门', '太阳', '文曲', '文昌'],
  壬: ['天梁', '紫微', '左辅', '武曲'],
  癸: ['破军', '巨门', '太阴', '贪狼'],
};

/** 中州派四化表（王亭之常用口径：庚年天府化科、壬年天府化科）。 */
export const ZHONGZHOU_SI_HUA_TABLE: Readonly<
  Record<HeavenlyStem, readonly [string, string, string, string]>
> = {
  ...SI_HUA_TABLE,
  庚: ['太阳', '武曲', '天府', '天同'],
  壬: ['天梁', '紫微', '天府', '武曲'],
};

export const DEFAULT_ZIWEI_OPTIONS: Readonly<ZiweiSchoolOptions> = {
  yearDivide: 'normal',
  dayDivide: 'forward',
  leapMonthMode: 'split',
  sihuaSchool: 'quanshu',
};

export const PALACE_NAME_SEQUENCE = [
  '命宫', '兄弟宫', '夫妻宫', '子女宫', '财帛宫', '疾厄宫',
  '迁移宫', '交友宫', '官禄宫', '田宅宫', '福德宫', '父母宫',
] as const;

export function getSiHuaTable(
  school: ZiweiSiHuaSchool = 'quanshu',
): Readonly<Record<HeavenlyStem, readonly [string, string, string, string]>> {
  return school === 'zhongzhou' ? ZHONGZHOU_SI_HUA_TABLE : SI_HUA_TABLE;
}

export function toIztroMutagens(school: ZiweiSiHuaSchool): ConfigMutagens {
  const table = getSiHuaTable(school);
  const result: ConfigMutagens = {};
  for (const stem of ZIWEI_STEMS) {
    result[stem] = [...table[stem]] as StarName[];
  }
  return result;
}

export const SI_HUA_ORDER: readonly ZiweiSiHua[] = ['禄', '权', '科', '忌'];

export const SIX_LUCKY_STARS = new Set(['左辅', '右弼', '文昌', '文曲', '天魁', '天钺', '禄存', '天马']);
export const SIX_SHA_STARS = new Set(['擎羊', '陀罗', '火星', '铃星', '地空', '地劫']);

/**
 * 《紫微斗数全书》通行星曜亮度校准表（索引从寅宫起：0=寅 1=卯 … 10=子 11=丑）。
 * 参考 Renhuai123/ziwei-doushu（MIT License，commit 048daec203f9073a12246fadf579318942d650bf）
 * 修正 iztro 默认亮度表与《全书》的 24 处差异（含太阴寅/酉/午位、铃星及文曲/擎羊等）。
 */
export const QUANSHU_BRIGHTNESS: ConfigBrightness = {
  紫微: ['庙', '旺', '得', '旺', '庙', '庙', '旺', '旺', '得', '旺', '平', '庙'],
  天机: ['得', '旺', '庙', '平', '庙', '陷', '得', '旺', '庙', '平', '庙', '陷'],
  太阳: ['旺', '庙', '旺', '旺', '庙', '得', '得', '陷', '不', '陷', '陷', '不'],
  武曲: ['得', '利', '庙', '平', '旺', '庙', '得', '利', '庙', '平', '旺', '庙'],
  天同: ['旺', '平', '平', '庙', '不', '不', '旺', '平', '平', '庙', '旺', '不'],
  廉贞: ['庙', '平', '利', '陷', '平', '利', '庙', '平', '利', '陷', '平', '利'],
  天府: ['庙', '得', '旺', '得', '旺', '庙', '得', '旺', '旺', '得', '庙', '庙'],
  太阴: ['陷', '陷', '陷', '陷', '陷', '不', '利', '旺', '旺', '庙', '庙', '庙'],
  贪狼: ['不', '平', '得', '平', '平', '庙', '不', '平', '得', '利', '平', '庙'],
  巨门: ['庙', '庙', '陷', '旺', '旺', '不', '庙', '庙', '陷', '旺', '旺', '不'],
  天相: ['庙', '平', '得', '得', '庙', '得', '庙', '平', '得', '得', '庙', '庙'],
  天梁: ['庙', '得', '庙', '陷', '庙', '旺', '陷', '得', '得', '陷', '庙', '旺'],
  七杀: ['庙', '旺', '庙', '平', '旺', '庙', '庙', '旺', '庙', '平', '旺', '庙'],
  破军: ['得', '陷', '旺', '平', '庙', '旺', '得', '陷', '旺', '平', '庙', '旺'],
  文曲: ['平', '旺', '庙', '庙', '陷', '旺', '得', '庙', '陷', '旺', '庙', '庙'],
  铃星: ['庙', '利', '得', '得', '庙', '得', '得', '得', '庙', '陷', '陷', '陷'],
  擎羊: ['', '陷', '庙', '', '陷', '庙', '', '旺', '庙', '', '旺', '庙'],
};

export interface MajorStarProfile {
  name: string;
  group: '北斗' | '南斗' | '中天';
  element: FiveElement;
  imagery: string;
}

/** 十四主星传统文化意象（只作星曜归属与典籍意象说明，不作性格或命运断语）。 */
export const MAJOR_STAR_PROFILES: Readonly<Record<string, MajorStarProfile>> = {
  紫微: { name: '紫微', group: '北斗', element: '土', imagery: '尊贵、统御、端正' },
  天机: { name: '天机', group: '南斗', element: '木', imagery: '善思、机变、筹划' },
  太阳: { name: '太阳', group: '中天', element: '火', imagery: '光明、宏阔、声名' },
  武曲: { name: '武曲', group: '北斗', element: '金', imagery: '刚毅、果决、务实' },
  天同: { name: '天同', group: '南斗', element: '水', imagery: '温润、中和、恬适' },
  廉贞: { name: '廉贞', group: '北斗', element: '火', imagery: '清峻、文武、才艺' },
  天府: { name: '天府', group: '南斗', element: '土', imagery: '厚重、稳健、藏蓄' },
  太阴: { name: '太阴', group: '中天', element: '水', imagery: '清雅、柔和、内敛' },
  贪狼: { name: '贪狼', group: '北斗', element: '木', imagery: '多才、灵动、广涉' },
  巨门: { name: '巨门', group: '北斗', element: '水', imagery: '思辨、言辞、钻研' },
  天相: { name: '天相', group: '南斗', element: '水', imagery: '印绶、辅佐、守礼' },
  天梁: { name: '天梁', group: '南斗', element: '土', imagery: '荫护、持重、清正' },
  七杀: { name: '七杀', group: '南斗', element: '金', imagery: '肃毅、独立、担当' },
  破军: { name: '破军', group: '北斗', element: '水', imagery: '革故、开创、笃行' },
};

export function getSanFangSiZhengBranches(branchIndex: number): {
  self: number;
  opposite: number;
  trineA: number;
  trineB: number;
} {
  const b = ((branchIndex % 12) + 12) % 12;
  return {
    self: b,
    opposite: (b + 6) % 12,
    trineA: (b + 4) % 12,
    trineB: (b + 8) % 12,
  };
}

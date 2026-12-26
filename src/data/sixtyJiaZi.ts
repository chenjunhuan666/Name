import type { EarthlyBranch, Pillar } from '../types';

export const SIXTY_JIA_ZI = [
  '甲子',
  '乙丑',
  '丙寅',
  '丁卯',
  '戊辰',
  '己巳',
  '庚午',
  '辛未',
  '壬申',
  '癸酉',
  '甲戌',
  '乙亥',
  '丙子',
  '丁丑',
  '戊寅',
  '己卯',
  '庚辰',
  '辛巳',
  '壬午',
  '癸未',
  '甲申',
  '乙酉',
  '丙戌',
  '丁亥',
  '戊子',
  '己丑',
  '庚寅',
  '辛卯',
  '壬辰',
  '癸巳',
  '甲午',
  '乙未',
  '丙申',
  '丁酉',
  '戊戌',
  '己亥',
  '庚子',
  '辛丑',
  '壬寅',
  '癸卯',
  '甲辰',
  '乙巳',
  '丙午',
  '丁未',
  '戊申',
  '己酉',
  '庚戌',
  '辛亥',
  '壬子',
  '癸丑',
  '甲寅',
  '乙卯',
  '丙辰',
  '丁巳',
  '戊午',
  '己未',
  '庚申',
  '辛酉',
  '壬戌',
  '癸亥',
] as const;

export type JiaZi = (typeof SIXTY_JIA_ZI)[number];

const JIA_ZI_SET = new Set<string>(SIXTY_JIA_ZI);

export function isJiaZi(value: string): value is JiaZi {
  return JIA_ZI_SET.has(value);
}

/** 六十甲子纳音表（每两柱共一纳音，共 30 组）。 */
const THIRTY_NA_YIN = [
  '海中金',
  '炉中火',
  '大林木',
  '路旁土',
  '剑锋金',
  '山头火',
  '涧下水',
  '城头土',
  '白蜡金',
  '杨柳木',
  '泉中水',
  '屋上土',
  '霹雳火',
  '松柏木',
  '长流水',
  '沙中金',
  '山下火',
  '平地木',
  '壁上土',
  '金箔金',
  '覆灯火',
  '天河水',
  '大驿土',
  '钗钏金',
  '桑柘木',
  '大溪水',
  '沙中土',
  '天上火',
  '石榴木',
  '大海水',
] as const;

const NA_YIN_BY_JIA_ZI = new Map<string, string>(
  SIXTY_JIA_ZI.map((jiaZi, index) => [jiaZi, THIRTY_NA_YIN[Math.floor(index / 2)]]),
);

const ZODIAC_BY_BRANCH: Record<EarthlyBranch, string> = {
  子: '鼠',
  丑: '牛',
  寅: '虎',
  卯: '兔',
  辰: '龙',
  巳: '蛇',
  午: '马',
  未: '羊',
  申: '猴',
  酉: '鸡',
  戌: '狗',
  亥: '猪',
};

/** 返回指定四柱六十甲子对应的纳音五行名称（如“覆灯火”“剑锋金”）。 */
export function getPillarNaYin(pillar: Pillar): string {
  return NA_YIN_BY_JIA_ZI.get(`${pillar.stem}${pillar.branch}`) ?? '';
}

/** 按年支返回立春换年口径下的生肖属相。 */
export function getBranchZodiac(branch: EarthlyBranch): string {
  return ZODIAC_BY_BRANCH[branch];
}

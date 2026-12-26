import { isJiaZi } from '../../data/sixtyJiaZi';
import type {
  Bazi,
  BaziInputValues,
  EarthlyBranch,
  HeavenlyStem,
  Pillar,
} from '../../types';

export const STEM_ORDER: readonly HeavenlyStem[] = [
  '甲',
  '乙',
  '丙',
  '丁',
  '戊',
  '己',
  '庚',
  '辛',
  '壬',
  '癸',
];

export const BRANCH_ORDER: readonly EarthlyBranch[] = [
  '子',
  '丑',
  '寅',
  '卯',
  '辰',
  '巳',
  '午',
  '未',
  '申',
  '酉',
  '戌',
  '亥',
];

export const MONTH_BRANCH_ORDER: readonly EarthlyBranch[] = [
  '寅',
  '卯',
  '辰',
  '巳',
  '午',
  '未',
  '申',
  '酉',
  '戌',
  '亥',
  '子',
  '丑',
];

export const EMPTY_BAZI_INPUT: BaziInputValues = {
  year: '',
  month: '',
  day: '',
  hour: '',
};

export function parseJiaZi(value: string): Pillar | undefined {
  if (!isJiaZi(value)) {
    return undefined;
  }

  const characters = Array.from(value);

  return {
    stem: characters[0] as HeavenlyStem,
    branch: characters[1] as EarthlyBranch,
  };
}

export function formatPillar(pillar: Pillar): string {
  return `${pillar.stem}${pillar.branch}`;
}

/** 五虎遁（年上起月法）：由年干与月支推算唯一合法月干。 */
export function resolveWuHuDunStem(
  yearStem: HeavenlyStem,
  monthBranch: EarthlyBranch,
): HeavenlyStem {
  const yearIndex = STEM_ORDER.indexOf(yearStem);
  const yinMonthStemIndex = ((yearIndex % 5) * 2 + 2) % 10;
  const monthOffset = (BRANCH_ORDER.indexOf(monthBranch) - 2 + 12) % 12;
  return STEM_ORDER[(yinMonthStemIndex + monthOffset) % 10];
}

/** 返回指定年干下按寅月至丑月排列的 12 个合法月柱六十甲子。 */
export function getValidMonthJiaZiList(yearStem: HeavenlyStem): {
  value: string;
  branch: EarthlyBranch;
  label: string;
}[] {
  return MONTH_BRANCH_ORDER.map((branch) => {
    const stem = resolveWuHuDunStem(yearStem, branch);
    const value = `${stem}${branch}`;
    return {
      value,
      branch,
      label: `${branch}月 · ${value}`,
    };
  });
}

/** 五鼠遁（日上起时法）：由日干与时支推算合法时干（子时同时返回早子时与晚子时次日干）。 */
export function resolveWuShuDunStems(
  dayStem: HeavenlyStem,
  hourBranch: EarthlyBranch,
): { standardStem: HeavenlyStem; lateRatStem?: HeavenlyStem } {
  const dayIndex = STEM_ORDER.indexOf(dayStem);
  const ratStemIndex = ((dayIndex % 5) * 2) % 10;
  const branchIndex = BRANCH_ORDER.indexOf(hourBranch);
  const standardStem = STEM_ORDER[(ratStemIndex + branchIndex) % 10];

  if (hourBranch === '子') {
    const nextDayIndex = (dayIndex + 1) % 10;
    const lateRatStem = STEM_ORDER[((nextDayIndex % 5) * 2) % 10];
    return { standardStem, lateRatStem };
  }

  return { standardStem };
}

/** 判断日柱与时柱是否属于“晚子时（00:00换日、时干按次日子时起）”组合。 */
export function isLateRatHourPillar(day: Pillar, hour: Pillar): boolean {
  if (hour.branch !== '子') return false;
  const { standardStem, lateRatStem } = resolveWuShuDunStems(day.stem, '子');
  return hour.stem !== standardStem && hour.stem === lateRatStem;
}

/** 返回指定日干下的合法时柱选项（12 个标准时辰 + 1 个晚子时口径选项）。 */
export function getValidHourJiaZiList(dayStem: HeavenlyStem): {
  value: string;
  branch: EarthlyBranch;
  label: string;
  isLateRat?: boolean;
}[] {
  const standard: {
    value: string;
    branch: EarthlyBranch;
    label: string;
    isLateRat?: boolean;
  }[] = BRANCH_ORDER.map((branch) => {
    const { standardStem } = resolveWuShuDunStems(dayStem, branch);
    const value = `${standardStem}${branch}`;
    return {
      value,
      branch,
      label:
        branch === '子'
          ? `子时 · ${value}（早子时 / 23时换日）`
          : `${branch}时 · ${value}`,
    };
  });

  const { standardStem, lateRatStem } = resolveWuShuDunStems(dayStem, '子');
  if (lateRatStem && lateRatStem !== standardStem) {
    const lateValue = `${lateRatStem}子`;
    standard.push({
      value: lateValue,
      branch: '子',
      label: `晚子时 · ${lateValue}（23:00–23:59 午夜换日口径）`,
      isLateRat: true,
    });
  }

  return standard;
}

export function baziToInputValues(bazi?: Bazi): BaziInputValues {
  if (!bazi) {
    return { ...EMPTY_BAZI_INPUT };
  }

  return {
    year: formatPillar(bazi.year),
    month: formatPillar(bazi.month),
    day: formatPillar(bazi.day),
    hour: formatPillar(bazi.hour),
  };
}

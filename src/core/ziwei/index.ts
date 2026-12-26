/**
 * 纯前端紫微斗数本命排盘引擎。
 *
 * 底层排盘基于 iztro（MIT License），历法/真太阳时复用本项目 calendarEngine，
 * 四化表、十二宫结构与古籍出处参考整理自 Renhuai123/ziwei-doushu（MIT / 公有领域古籍）。
 * 本模块仅输出传统文化结构参考，不预测命运、性格或吉凶，不参与姓名打分。
 */

import { astro } from 'iztro';
import type { BirthInfo, CalendarResult, EarthlyBranch, FiveElement, Gender, HeavenlyStem } from '../../types';
import { calculateCalendarResult, formatLunarDate } from '../calendar/calendarEngine';
import { matchZiweiClassics } from './classics';
import {
  QUANSHU_BRIGHTNESS,
  SI_HUA_ORDER,
  SI_HUA_TABLE,
  SIX_LUCKY_STARS,
  SIX_SHA_STARS,
  ZIWEI_BRANCHES,
  ZIWEI_STEMS,
} from './constants';
import { detectZiweiPatterns } from './patterns';
import type {
  ZiweiChart,
  ZiweiPalace,
  ZiweiSelfSihua,
  ZiweiSiHua,
  ZiweiSiHuaEntry,
  ZiweiStar,
} from './types';

export * from './constants';
export * from './types';

function toIztroTimeIndex(hour: number): number {
  if (hour === 23) return 12; // 晚子时 23:00–23:59
  if (hour === 0) return 0; // 早子时 00:00–00:59
  return Math.floor((hour + 1) / 2);
}

function normalizePalaceName(name: string): string {
  if (name === '仆役' || name === '仆役宫') return '交友宫';
  return name.endsWith('宫') ? name : `${name}宫`;
}

function normalizeBoShi12(name: string): string {
  return name === '官府' ? '官符' : name;
}

function normalizeSuiQian12(name: string): string {
  return name === '大耗' ? '岁破' : name;
}

function extractWuxingFromJu(fiveElementsClass: string): FiveElement {
  const first = fiveElementsClass[0];
  if (first === '木' || first === '火' || first === '土' || first === '金' || first === '水') {
    return first;
  }
  return '水';
}

function toSiHua(mutagen?: string): ZiweiSiHua | undefined {
  if (mutagen === '禄' || mutagen === '权' || mutagen === '科' || mutagen === '忌') {
    return mutagen;
  }
  return undefined;
}

function toYinYangGender(yearStem: HeavenlyStem, gender: Gender): string {
  const stemIndex = ZIWEI_STEMS.indexOf(yearStem);
  const yang = stemIndex >= 0 && stemIndex % 2 === 0;
  return `${yang ? '阳' : '阴'}${gender === 'male' ? '男' : '女'}`;
}

function detectSelfSihua(stem: HeavenlyStem, allStars: readonly ZiweiStar[]): ZiweiSelfSihua[] {
  const table = SI_HUA_TABLE[stem];
  const names = new Set(allStars.map((star) => star.name));
  const result: ZiweiSelfSihua[] = [];
  SI_HUA_ORDER.forEach((siHua, index) => {
    const starName = table[index];
    if (starName && names.has(starName)) {
      result.push({ siHua, starName });
    }
  });
  return result;
}

export function generateZiweiChart(
  birthInfo: BirthInfo,
  gender: Gender,
  existingCalendar?: CalendarResult,
): ZiweiChart {
  const calendarResult = existingCalendar ?? calculateCalendarResult(birthInfo);
  const effectiveDatePart = calendarResult.solarDateText.slice(0, 10);
  const effectiveHour = Number(calendarResult.solarDateText.slice(11, 13));
  const timeIndex = toIztroTimeIndex(Number.isFinite(effectiveHour) ? effectiveHour : birthInfo.hour);

  const isLateZishi = timeIndex === 12;

  const astrolabe = astro.withOptions({
    type: 'solar',
    dateStr: effectiveDatePart,
    timeIndex,
    gender: gender === 'male' ? '男' : '女',
    fixLeap: true,
    language: 'zh-CN',
    config: {
      yearDivide: 'normal',
      dayDivide: 'forward',
      brightness: QUANSHU_BRIGHTNESS,
    },
  });

  const rawByBranch = new Map<number, ZiweiPalace>();

  for (const rawPalace of astrolabe.palaces) {
    const branch = rawPalace.earthlyBranch as EarthlyBranch;
    const stem = rawPalace.heavenlyStem as HeavenlyStem;
    const branchIndex = ZIWEI_BRANCHES.indexOf(branch);
    if (branchIndex < 0) continue;

    const majorStars: ZiweiStar[] = rawPalace.majorStars.map((star) => ({
      name: star.name,
      category: 'major',
      brightness: star.brightness || undefined,
      siHua: toSiHua(star.mutagen),
    }));

    const luckyStars: ZiweiStar[] = [];
    const shaStars: ZiweiStar[] = [];
    const minorStars: ZiweiStar[] = [];

    for (const star of rawPalace.minorStars) {
      const converted: ZiweiStar = {
        name: star.name,
        category: SIX_SHA_STARS.has(star.name)
          ? 'sha'
          : SIX_LUCKY_STARS.has(star.name)
            ? 'lucky'
            : 'minor',
        brightness: star.brightness || undefined,
        siHua: toSiHua(star.mutagen),
      };
      if (converted.category === 'sha') shaStars.push(converted);
      else if (converted.category === 'lucky') luckyStars.push(converted);
      else minorStars.push(converted);
    }

    for (const star of rawPalace.adjectiveStars) {
      const converted: ZiweiStar = {
        name: star.name,
        category: SIX_SHA_STARS.has(star.name)
          ? 'sha'
          : SIX_LUCKY_STARS.has(star.name)
            ? 'lucky'
            : 'minor',
        brightness: star.brightness || undefined,
        siHua: toSiHua(star.mutagen),
      };
      if (converted.category === 'sha') shaStars.push(converted);
      else if (converted.category === 'lucky') luckyStars.push(converted);
      else minorStars.push(converted);
    }

    const name = normalizePalaceName(rawPalace.name);
    const allStars = [...majorStars, ...luckyStars, ...shaStars, ...minorStars];
    rawByBranch.set(branchIndex, {
      branchIndex,
      branch,
      stem,
      name,
      isMingGong: name === '命宫',
      isShenGong: rawPalace.isBodyPalace,
      isEmpty: majorStars.length === 0,
      oppositeBranchIndex: (branchIndex + 6) % 12,
      majorStars,
      luckyStars,
      shaStars,
      minorStars,
      selfSihua: detectSelfSihua(stem, allStars),
      daXianRange: rawPalace.decadal.range,
      changSheng12: rawPalace.changsheng12,
      boShi12: normalizeBoShi12(rawPalace.boshi12),
      jiangQian12: rawPalace.jiangqian12,
      suiQian12: normalizeSuiQian12(rawPalace.suiqian12),
    });
  }

  const palaces: ZiweiPalace[] = ZIWEI_BRANCHES.map((_, branchIndex) => {
    const palace = rawByBranch.get(branchIndex);
    if (!palace) {
      throw new Error(`紫微排盘缺少地支索引 ${branchIndex} 宫位`);
    }
    return palace;
  });

  // 为空宫补充对宫主星借星说明
  for (const palace of palaces) {
    if (palace.isEmpty) {
      const opposite = palaces[palace.oppositeBranchIndex];
      if (opposite && opposite.majorStars.length > 0) {
        palace.borrowedFromName = opposite.name;
        palace.borrowedStars = opposite.majorStars.map((star) => star.name);
      }
    }
  }

  const mingGong = palaces.find((palace) => palace.isMingGong) ?? palaces[0];
  const shenGong = palaces.find((palace) => palace.isShenGong) ?? mingGong;

  // 生年四化总览（按 禄/权/科/忌 固定顺序）
  const yearStem = (astrolabe.rawDates.chineseDate.yearly[0] as HeavenlyStem) || calendarResult.bazi.year.stem;
  const siHuaStars = SI_HUA_TABLE[yearStem];
  const siHua: ZiweiSiHuaEntry[] = SI_HUA_ORDER.map((hua, index) => {
    const starName = siHuaStars[index];
    const owner = palaces.find((palace) =>
      [...palace.majorStars, ...palace.luckyStars, ...palace.shaStars, ...palace.minorStars]
        .some((star) => star.name === starName),
    );
    return {
      siHua: hua,
      starName,
      palaceName: owner?.name ?? '—',
      branch: owner?.branch ?? '子',
    };
  });

  const patterns = detectZiweiPatterns(palaces, mingGong.branchIndex);
  const classics = matchZiweiClassics(mingGong, patterns);
  const inputLunarDateText = formatLunarDate(calendarResult.lunarDate);
  const chartLunarDateText = astrolabe.lunarDate;
  const calendarNotices: string[] = [];

  const hasTrueSolarDayShift = Boolean(
    calendarResult.trueSolarTime && calendarResult.trueSolarTime.dayOffset !== 0,
  );
  if (hasTrueSolarDayShift && isLateZishi && calendarResult.trueSolarTime) {
    const shiftLabel = calendarResult.trueSolarTime.dayOffset < 0 ? '前一日' : '次日';
    calendarNotices.push(
      `真太阳时跨日与晚子时叠加：原输入${inputLunarDateText}（北京时间 ${calendarResult.trueSolarTime.clockTimeText}），换算地方真太阳时 ${calendarResult.trueSolarTime.trueSolarDateText} 落入${shiftLabel}晚子时（23:00–23:59）；紫微斗数按晚子时归次日口径，以农历 ${chartLunarDateText} 子时排盘。`,
    );
  } else if (hasTrueSolarDayShift && calendarResult.trueSolarTime) {
    calendarNotices.push(
      `真太阳时跨日校准：原输入${inputLunarDateText}（北京时间 ${calendarResult.trueSolarTime.clockTimeText}），换算地方真太阳时 ${calendarResult.trueSolarTime.trueSolarDateText} 后按农历 ${chartLunarDateText} 排盘。`,
    );
  } else if (isLateZishi) {
    calendarNotices.push(
      `晚子时（23:00–23:59）：紫微斗数按通行传统归次日子时（农历 ${chartLunarDateText}）排盘。`,
    );
  }

  const chartIsLeapMonth =
    astrolabe.rawDates.lunarDate.isLeap || chartLunarDateText.includes('闰');
  if (chartIsLeapMonth) {
    const leapDay = astrolabe.rawDates.lunarDate.lunarDay;
    const attribution = leapDay <= 15 ? '前 15 日归本月' : '16 日起归下月';
    calendarNotices.push(
      `闰月月中分界口径：实际排盘日期为农历 ${chartLunarDateText}，紫微斗数按通行《全书》「月中分界」规则（15 日及以前归本月、16 日起归下月），本盘按「${attribution}」定命身宫与星曜。`,
    );
  }
  if (yearStem !== calendarResult.bazi.year.stem) {
    calendarNotices.push(
      `立春与春节交界口径：八字四柱按立春取「${calendarResult.bazi.year.stem}」年干，紫微斗数按农历正月初一取「${yearStem}」年干定五行局与生年四化，属传统历法正常差异。`,
    );
  }

  return {
    gender,
    yinYangGender: toYinYangGender(yearStem, gender),
    lunarDateText: inputLunarDateText,
    chartLunarDateText,
    solarDateText: calendarResult.solarDateText,
    timeLabel: isLateZishi ? '晚子时（23:00–23:59）' : calendarResult.hourLabel,
    isLateZishi,
    calendarNotices,
    fiveElementsClass: astrolabe.fiveElementsClass,
    wuxingElement: extractWuxingFromJu(astrolabe.fiveElementsClass),
    mingZhu: astrolabe.soul,
    shenZhu: astrolabe.body,
    mingGongBranch: mingGong.branchIndex,
    shenGongBranch: shenGong.branchIndex,
    yearStem,
    siHua,
    palaces,
    patterns,
    classics,
    calendarResult,
  };
}

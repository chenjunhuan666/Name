/**
 * 纯前端紫微斗数本命与运限排盘引擎。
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
  DEFAULT_ZIWEI_OPTIONS,
  PALACE_NAME_SEQUENCE,
  QUANSHU_BRIGHTNESS,
  SI_HUA_ORDER,
  SIX_LUCKY_STARS,
  SIX_SHA_STARS,
  ZIWEI_BRANCHES,
  ZIWEI_STEMS,
  getSiHuaTable,
  toIztroMutagens,
} from './constants';
import { detectZiweiPatterns } from './patterns';
import type {
  ZiweiChart,
  ZiweiDecadalItem,
  ZiweiPalace,
  ZiweiSchoolOptions,
  ZiweiSelfSihua,
  ZiweiSiHua,
  ZiweiSiHuaEntry,
  ZiweiSiHuaSchool,
  ZiweiStar,
  ZiweiYearlyItem,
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

function detectSelfSihua(
  stem: HeavenlyStem,
  allStars: readonly ZiweiStar[],
  school: ZiweiSiHuaSchool,
): ZiweiSelfSihua[] {
  const table = getSiHuaTable(school)[stem];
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

function buildSiHuaEntries(
  stem: HeavenlyStem,
  palaces: readonly ZiweiPalace[],
  school: ZiweiSiHuaSchool,
): ZiweiSiHuaEntry[] {
  const siHuaStars = getSiHuaTable(school)[stem];
  return SI_HUA_ORDER.map((hua, index) => {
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
}

function buildCounterClockwisePalaceNames(mingBranchIndex: number): string[] {
  const names = new Array<string>(12);
  for (let offset = 0; offset < 12; offset += 1) {
    const branchIndex = ((mingBranchIndex - offset) % 12 + 12) % 12;
    names[branchIndex] = PALACE_NAME_SEQUENCE[offset];
  }
  return names;
}

export function getZiweiYearlyHoroscope(
  chart: ZiweiChart,
  targetYear: number,
): ZiweiYearlyItem {
  const stemIndex = ((targetYear - 4) % 10 + 10) % 10;
  const branchIndex = ((targetYear - 4) % 12 + 12) % 12;
  const stem = ZIWEI_STEMS[stemIndex];
  const branch = ZIWEI_BRANCHES[branchIndex];
  const nominalAge = targetYear - chart.chartLunarYear + 1;
  const decadal = chart.decadals.find(
    (item) => targetYear >= item.yearRange[0] && targetYear <= item.yearRange[1],
  );

  return {
    year: targetYear,
    nominalAge,
    branchIndex,
    branch,
    stem,
    palaceNamesByBranch: buildCounterClockwisePalaceNames(branchIndex),
    siHua: buildSiHuaEntries(stem, chart.palaces, chart.options.sihuaSchool),
    decadalIndex: decadal?.index,
  };
}

export function generateZiweiChart(
  birthInfo: BirthInfo,
  gender: Gender,
  existingCalendar?: CalendarResult,
  partialOptions?: Partial<ZiweiSchoolOptions>,
): ZiweiChart {
  const options: ZiweiSchoolOptions = {
    ...DEFAULT_ZIWEI_OPTIONS,
    ...partialOptions,
  };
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
    fixLeap: options.leapMonthMode === 'split',
    language: 'zh-CN',
    config: {
      yearDivide: options.yearDivide,
      horoscopeDivide: options.yearDivide,
      dayDivide: options.dayDivide,
      algorithm: options.sihuaSchool === 'zhongzhou' ? 'zhongzhou' : 'default',
      mutagens: toIztroMutagens(options.sihuaSchool),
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
      isLaiYinGong: false,
      isEmpty: majorStars.length === 0,
      oppositeBranchIndex: (branchIndex + 6) % 12,
      majorStars,
      luckyStars,
      shaStars,
      minorStars,
      selfSihua: detectSelfSihua(stem, allStars, options.sihuaSchool),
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

  // 生年天干与来因宫（寅至亥 10 宫中宫干与生年干同者，子丑二宫不为来因宫）
  const yearStem = (astrolabe.rawDates.chineseDate.yearly[0] as HeavenlyStem) || calendarResult.bazi.year.stem;
  const laiYinGong =
    palaces.find((palace) => palace.branchIndex >= 2 && palace.stem === yearStem) ?? mingGong;
  laiYinGong.isLaiYinGong = true;

  const siHua = buildSiHuaEntries(yearStem, palaces, options.sihuaSchool);
  const chartLunarYear = astrolabe.rawDates.lunarDate.lunarYear;

  const decadals: ZiweiDecadalItem[] = astrolabe.decadalList().map((item, idx) => {
    const branch = item.earthlyBranch as EarthlyBranch;
    const branchIndex = Math.max(0, ZIWEI_BRANCHES.indexOf(branch));
    const stem = item.heavenlyStem as HeavenlyStem;
    const palaceNamesByBranch = ZIWEI_BRANCHES.map((_, bIndex) => {
      const iztroIdx = (bIndex - 2 + 12) % 12;
      return normalizePalaceName(item.palaceNames[iztroIdx] ?? '');
    });
    return {
      index: idx,
      branchIndex,
      branch,
      stem,
      palaceName: normalizePalaceName(item.palaceName),
      ageRange: item.ageRange,
      yearRange: item.yearRange,
      palaceNamesByBranch,
      siHua: buildSiHuaEntries(stem, palaces, options.sihuaSchool),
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
    const dayRuleText =
      options.dayDivide === 'forward'
        ? `紫微斗数按晚子时归次日口径，以农历 ${chartLunarDateText} 子时排盘。`
        : `当前已切换为「晚子时归当日」口径，按农历 ${chartLunarDateText} 晚子时排盘。`;
    calendarNotices.push(
      `真太阳时跨日与晚子时叠加：原输入${inputLunarDateText}（北京时间 ${calendarResult.trueSolarTime.clockTimeText}），换算地方真太阳时 ${calendarResult.trueSolarTime.trueSolarDateText} 落入${shiftLabel}晚子时（23:00–23:59）；${dayRuleText}`,
    );
  } else if (hasTrueSolarDayShift && calendarResult.trueSolarTime) {
    calendarNotices.push(
      `真太阳时跨日校准：原输入${inputLunarDateText}（北京时间 ${calendarResult.trueSolarTime.clockTimeText}），换算地方真太阳时 ${calendarResult.trueSolarTime.trueSolarDateText} 后按农历 ${chartLunarDateText} 排盘。`,
    );
  } else if (isLateZishi) {
    calendarNotices.push(
      options.dayDivide === 'forward'
        ? `晚子时（23:00–23:59）：紫微斗数按通行传统归次日子时（农历 ${chartLunarDateText}）排盘。`
        : `晚子时（23:00–23:59）：当前已切换为「晚子时归当日」口径，按农历 ${chartLunarDateText} 排盘。`,
    );
  }

  const chartIsLeapMonth =
    astrolabe.rawDates.lunarDate.isLeap || chartLunarDateText.includes('闰');
  if (chartIsLeapMonth) {
    const leapDay = astrolabe.rawDates.lunarDate.lunarDay;
    if (options.leapMonthMode === 'split') {
      const attribution = leapDay <= 15 ? '前 15 日归本月' : '16 日起归下月';
      calendarNotices.push(
        `闰月月中分界口径：实际排盘日期为农历 ${chartLunarDateText}，紫微斗数按通行《全书》「月中分界」规则（15 日及以前归本月、16 日起归下月），本盘按「${attribution}」定命身宫与星曜。`,
      );
    } else {
      calendarNotices.push(
        `闰月归本月口径：实际排盘日期为农历 ${chartLunarDateText}，当前已切换为「闰月整月归本月」规则定命身宫与星曜。`,
      );
    }
  }

  if (yearStem !== calendarResult.bazi.year.stem) {
    calendarNotices.push(
      `立春与春节交界口径：八字四柱按立春取「${calendarResult.bazi.year.stem}」年干，紫微斗数按农历正月初一取「${yearStem}」年干定五行局与生年四化，属传统历法正常差异（可在上方流派口径切换为立春换年）。`,
    );
  } else if (options.yearDivide === 'exact') {
    calendarNotices.push(
      '换年口径：当前已切换为「立春交节换年」，与八字四柱年干保持同一节气分界。',
    );
  }

  if (options.sihuaSchool === 'zhongzhou') {
    calendarNotices.push(
      '流派口径：当前已切换为「中州派」安星与四化（庚年天府化科、壬年天府化科）。',
    );
  }

  return {
    gender,
    yinYangGender: toYinYangGender(yearStem, gender),
    lunarDateText: inputLunarDateText,
    chartLunarDateText,
    chartLunarYear,
    solarDateText: calendarResult.solarDateText,
    timeLabel: isLateZishi ? '晚子时（23:00–23:59）' : calendarResult.hourLabel,
    isLateZishi,
    calendarNotices,
    options,
    fiveElementsClass: astrolabe.fiveElementsClass,
    wuxingElement: extractWuxingFromJu(astrolabe.fiveElementsClass),
    mingZhu: astrolabe.soul,
    shenZhu: astrolabe.body,
    mingGongBranch: mingGong.branchIndex,
    shenGongBranch: shenGong.branchIndex,
    laiYinGongBranch: laiYinGong.branchIndex,
    laiYinGongName: laiYinGong.name,
    yearStem,
    siHua,
    palaces,
    decadals,
    patterns,
    classics,
    calendarResult,
  };
}

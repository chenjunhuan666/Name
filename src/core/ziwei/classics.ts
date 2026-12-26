/**
 * 紫微斗数公有领域古籍节选库。
 *
 * 来源：《紫微斗数全书》（明·罗洪先编）、《紫微斗数全集》（明代刊本）、《骨髓赋》（明代刊本）。
 * 文本参考整理自 Renhuai123/ziwei-doushu（MIT 封装 / 古籍原文属公有领域，commit 048daec203f9073a12246fadf579318942d650bf），
 * 已剥离全部非商业现代课堂评述与引文，仅保留传统古籍基础概念与星曜/格局条文，作文化参考之用。
 */

import type { ZiweiClassicExcerpt, ZiweiPalace, ZiweiPattern } from './types';

interface ClassicSourceEntry {
  id: string;
  book: ZiweiClassicExcerpt['book'];
  chapter: string;
  text: string;
  stars?: readonly string[];
  patterns?: readonly string[];
  general?: boolean;
}

const CLASSIC_ENTRIES: readonly ClassicSourceEntry[] = [
  {
    id: 'qj-1-1',
    book: '紫微斗数全集',
    chapter: '卷一·总论',
    text: '夫紫微斗数者，原以紫微为帝座，统御百星。星曜各有所主，各有庙旺利陷之分，会照之别。看命者，必先安星，次定命宫身宫，三看十二宫结构，四参三方四正之会照。',
    general: true,
  },
  {
    id: 'qs-1-1',
    book: '紫微斗数全书',
    chapter: '十二宫论·命宫',
    text: '命宫者，一身之根本，万事之枢纽。看命宫先看主星，次看辅煞，再看四化与三方四正之会照。',
    general: true,
  },
  {
    id: 'gsf-9-1',
    book: '骨髓赋',
    chapter: '十二宫论',
    text: '命宫为本，三方为用：财帛、官禄、迁移与本宫合称三方四正。某宫无主星时，传统常参看其对宫主星以为结构对照。',
    general: true,
  },
  {
    id: 'gsf-1-1',
    book: '骨髓赋',
    chapter: '总论篇',
    text: '太极星曜，乃群星之主。紫微帝座，为众星之尊。天府令星，南北斗化禄、化权、令星；左辅右弼，辅佐之星。',
    stars: ['紫微', '天府'],
  },
  {
    id: 'gsf-2-1',
    book: '骨髓赋',
    chapter: '紫微星论',
    text: '紫微为帝座之星，得辅弼则相助，得昌曲则文秀，得魁钺则照应。得三方四正之吉星会照，传统称为君臣庆会之象。',
    stars: ['紫微'],
    patterns: ['jun-chen-qing-hui'],
  },
  {
    id: 'qj-3-1',
    book: '紫微斗数全集',
    chapter: '卷三·南斗诸星论',
    text: '天府属土，南斗令星，乃禄库之主。天府与紫微同宫名「紫府同宫」，最喜见禄存或辅弼相会。',
    stars: ['天府'],
    patterns: ['zi-fu-tong-gong', 'zi-fu-chao-yuan'],
  },
  {
    id: 'qj-4-2',
    book: '紫微斗数全集',
    chapter: '卷三·南斗诸星论',
    text: '天机属木，化气为善，乃智慧机变之星，宜文昌文曲会照以成文采。',
    stars: ['天机'],
  },
  {
    id: 'qj-4-3',
    book: '紫微斗数全集',
    chapter: '卷四·中天诸星论',
    text: '太阳属火，化气为贵，在卯辰巳午之位为明旺，与太阴相对会照称「日月并明」。',
    stars: ['太阳'],
    patterns: ['ri-yue-tong-gong', 'ri-yue-bing-ming'],
  },
  {
    id: 'qj-3-2',
    book: '紫微斗数全集',
    chapter: '卷四·中天诸星论',
    text: '太阴为中天主星，属水，化气为富，在酉戌亥子之位得辉。',
    stars: ['太阴'],
    patterns: ['ri-yue-tong-gong', 'ri-yue-bing-ming'],
  },
  {
    id: 'qj-4-4',
    book: '紫微斗数全集',
    chapter: '卷四·北斗诸星论',
    text: '武曲属金，化气为财，主刚毅果决；在卯酉与七杀同宫、在丑未与贪狼同宫，或在三方会照禄存、化禄，传统皆重其结构呼应。',
    stars: ['武曲'],
  },
  {
    id: 'gsf-5-1',
    book: '骨髓赋',
    chapter: '机月同梁',
    text: '天机、太阴、天同、天梁四星齐入命迁财官三方四正，称「机月同梁格」，传统视为文质稳健、循序累积之象。',
    stars: ['天同', '天梁'],
    patterns: ['ji-yue-tong-liang'],
  },
  {
    id: 'qj-4-5',
    book: '紫微斗数全集',
    chapter: '卷四·北斗诸星论',
    text: '廉贞属火木，文武兼备，与天相同宫称「廉相」，取其清正守度之意。',
    stars: ['廉贞'],
  },
  {
    id: 'qj-3-3',
    book: '紫微斗数全集',
    chapter: '卷四·北斗诸星论',
    text: '贪狼属木水，多才艺而善交际；逢火星称「火贪」，逢铃星称「铃贪」。',
    stars: ['贪狼'],
    patterns: ['huo-tan', 'ling-tan'],
  },
  {
    id: 'qj-3-4',
    book: '紫微斗数全集',
    chapter: '卷四·北斗诸星论',
    text: '巨门属水，化气为暗，主思辨与言辞；传统重其与太阳辉映以去暗增明。',
    stars: ['巨门'],
  },
  {
    id: 'qj-3-5',
    book: '紫微斗数全集',
    chapter: '卷三·南斗诸星论',
    text: '天相属水，化气为印，乃辅佐印绶之星，常与天府在三方呼应，称「府相朝垣」。',
    stars: ['天相'],
    patterns: ['fu-xiang-chao-yuan'],
  },
  {
    id: 'qj-3-6',
    book: '紫微斗数全集',
    chapter: '卷三·南斗诸星论',
    text: '天梁属土，化气为荫，乃持重清正之星，喜与太阳、文昌、禄存相会，称「阳梁昌禄」。',
    stars: ['天梁'],
    patterns: ['yang-liang-chang-lu'],
  },
  {
    id: 'gsf-3-2',
    book: '骨髓赋',
    chapter: '七杀星论',
    text: '七杀居子午、寅申，对宫武曲天府或紫微天府相照，称「七杀朝斗格」，取其肃毅独立之象。',
    stars: ['七杀'],
    patterns: ['qi-sha-chao-dou'],
  },
  {
    id: 'qj-4-6',
    book: '紫微斗数全集',
    chapter: '卷四·北斗诸星论',
    text: '破军属水，化气为耗，主革故开创；与七杀、贪狼恒在三方相会，称「杀破狼」。',
    stars: ['破军'],
    patterns: ['sha-po-lang'],
  },
  {
    id: 'qs-7-1',
    book: '紫微斗数全书',
    chapter: '双禄朝垣格',
    text: '化禄与禄存同会命宫三方四正，称「双禄朝垣格」；化禄、化权、化科齐会命宫三方四正，称「三奇嘉会格」。',
    patterns: ['shuang-lu-chao-yuan', 'san-qi-jia-hui'],
  },
];

export function matchZiweiClassics(
  mingPalace: ZiweiPalace,
  patterns: readonly ZiweiPattern[],
): ZiweiClassicExcerpt[] {
  const starNames = new Set(
    mingPalace.isEmpty
      ? (mingPalace.borrowedStars ?? [])
      : mingPalace.majorStars.map((star) => star.name),
  );
  const patternIds = new Set(patterns.map((pattern) => pattern.id));
  const matched: ZiweiClassicExcerpt[] = [];
  const seen = new Set<string>();

  for (const entry of CLASSIC_ENTRIES) {
    if (seen.has(entry.id)) continue;
    const hitPattern = entry.patterns?.find((id) => patternIds.has(id));
    if (hitPattern) {
      const patternName = patterns.find((item) => item.id === hitPattern)?.name ?? hitPattern;
      seen.add(entry.id);
      matched.push({
        id: entry.id,
        book: entry.book,
        chapter: entry.chapter,
        text: entry.text,
        matchedBy: `对应格局：${patternName}`,
      });
      continue;
    }

    const hitStar = entry.stars?.find((star) => starNames.has(star));
    if (hitStar) {
      seen.add(entry.id);
      matched.push({
        id: entry.id,
        book: entry.book,
        chapter: entry.chapter,
        text: entry.text,
        matchedBy: mingPalace.isEmpty
          ? `命宫空宫参看对宫主星：${hitStar}`
          : `对应命宫主星：${hitStar}`,
      });
    }
  }

  for (const entry of CLASSIC_ENTRIES) {
    if (entry.general && !seen.has(entry.id)) {
      seen.add(entry.id);
      matched.push({
        id: entry.id,
        book: entry.book,
        chapter: entry.chapter,
        text: entry.text,
        matchedBy: '紫微排盘通论',
      });
    }
  }

  return matched.slice(0, 6);
}

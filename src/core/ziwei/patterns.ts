/**
 * 紫微斗数传统格局结构识别。
 *
 * 参考 Renhuai123/ziwei-doushu（MIT License，commit 048daec203f9073a12246fadf579318942d650bf）
 * 的三方四正/夹宫条件判定思路；仅输出结构化星曜组合与古籍出处，不输出吉凶、贫富或命运断语。
 */

import { getSanFangSiZhengBranches } from './constants';
import type { ZiweiPalace, ZiweiPattern, ZiweiSiHua } from './types';

function allStarsOf(palace: ZiweiPalace): string[] {
  return [
    ...palace.majorStars,
    ...palace.luckyStars,
    ...palace.shaStars,
    ...palace.minorStars,
  ].map((star) => star.name);
}

function hasStar(palace: ZiweiPalace, name: string): boolean {
  return allStarsOf(palace).includes(name);
}

function palaceHasSiHua(palace: ZiweiPalace, siHua: ZiweiSiHua): boolean {
  return [
    ...palace.majorStars,
    ...palace.luckyStars,
    ...palace.shaStars,
    ...palace.minorStars,
  ].some((star) => star.siHua === siHua);
}

export function detectZiweiPatterns(
  palaces: readonly ZiweiPalace[],
  mingGongBranch: number,
): ZiweiPattern[] {
  const byBranch = new Map(palaces.map((palace) => [palace.branchIndex, palace]));
  const ming = byBranch.get(mingGongBranch);
  if (!ming) return [];

  const sf = getSanFangSiZhengBranches(mingGongBranch);
  const sanFangPalaces = [sf.self, sf.opposite, sf.trineA, sf.trineB]
    .map((branch) => byBranch.get(branch))
    .filter((palace): palace is ZiweiPalace => Boolean(palace));
  const sanFangStars = new Set(sanFangPalaces.flatMap(allStarsOf));
  const sanFangNames = sanFangPalaces.map((palace) => `${palace.name}（${palace.branch}）`);
  const prevPalace = byBranch.get((mingGongBranch + 11) % 12);
  const nextPalace = byBranch.get((mingGongBranch + 1) % 12);

  const patterns: ZiweiPattern[] = [];

  // 1. 紫府同宫 / 紫府朝垣（紫微与天府均不坐命，于三方来朝）
  if (hasStar(ming, '紫微') && hasStar(ming, '天府')) {
    patterns.push({
      id: 'zi-fu-tong-gong',
      name: '紫府同宫格',
      category: 'major-structure',
      palaces: [`${ming.name}（${ming.branch}）`],
      conditions: ['紫微与天府同居命宫'],
      summary: '南北斗两大主星同坐命宫，传统结构讲究稳重持中、内外兼顾。',
      source: '《紫微斗数全集》《骨髓赋》',
    });
  } else if (
    !hasStar(ming, '紫微') &&
    !hasStar(ming, '天府') &&
    sanFangStars.has('紫微') &&
    sanFangStars.has('天府')
  ) {
    const ziweiPalace = sanFangPalaces.find((palace) => hasStar(palace, '紫微'));
    const tianfuPalace = sanFangPalaces.find((palace) => hasStar(palace, '天府'));
    if (ziweiPalace && tianfuPalace) {
      const samePalace = ziweiPalace.branchIndex === tianfuPalace.branchIndex;
      patterns.push({
        id: 'zi-fu-chao-yuan',
        name: '紫府朝垣格',
        category: 'major-structure',
        palaces: samePalace
          ? [`${ming.name}（${ming.branch}）`, `${ziweiPalace.name}（${ziweiPalace.branch}）`]
          : [
              `${ming.name}（${ming.branch}）`,
              `${ziweiPalace.name}（${ziweiPalace.branch}）`,
              `${tianfuPalace.name}（${tianfuPalace.branch}）`,
            ],
        conditions: [
          samePalace
            ? `紫微与天府同居${ziweiPalace.name}（${ziweiPalace.branch}）朝拱命宫`
            : `紫微居${ziweiPalace.name}（${ziweiPalace.branch}）、天府居${tianfuPalace.name}（${tianfuPalace.branch}）分朝命宫`,
        ],
        summary: '紫微与天府在命宫三方朝拱呼应，构成传统双星拱照结构。',
        source: '《紫微斗数全集》',
      });
    }
  }

  // 2. 君臣庆会
  if (hasStar(ming, '紫微') && sanFangStars.has('左辅') && sanFangStars.has('右弼')) {
    patterns.push({
      id: 'jun-chen-qing-hui',
      name: '君臣庆会格',
      category: 'major-structure',
      palaces: sanFangNames,
      conditions: ['紫微坐命', '左辅、右弼会照命宫三方四正'],
      summary: '紫微为主星并得左辅右弼相会，古籍称之为君臣相得之星曜结构。',
      source: '《骨髓赋》《紫微斗数全集》',
    });
  }

  // 3. 机月同梁
  if (['天机', '太阴', '天同', '天梁'].every((star) => sanFangStars.has(star))) {
    patterns.push({
      id: 'ji-yue-tong-liang',
      name: '机月同梁格',
      category: 'major-structure',
      palaces: sanFangNames,
      conditions: ['天机、太阴、天同、天梁四星齐会命宫三方四正'],
      summary: '四星同会三方四正，典籍多以文质温和、循序累积形容其意象。',
      source: '《紫微斗数全书》《骨髓赋》',
    });
  }

  // 4. 杀破狼
  if (['七杀', '破军', '贪狼'].every((star) => sanFangStars.has(star))) {
    patterns.push({
      id: 'sha-po-lang',
      name: '杀破狼结构',
      category: 'major-structure',
      palaces: sanFangNames,
      conditions: ['七杀、破军、贪狼三星会照命宫三方四正'],
      summary: '三星恒居三合位，古籍以主动开创、变化行动力描述其星组特征。',
      source: '《骨髓赋》《紫微斗数全集》',
    });
  }

  // 5. 七杀朝斗
  if (hasStar(ming, '七杀') && [0, 2, 6, 8].includes(ming.branchIndex)) {
    patterns.push({
      id: 'qi-sha-chao-dou',
      name: '七杀朝斗格',
      category: 'major-structure',
      palaces: [`${ming.name}（${ming.branch}）`],
      conditions: [`七杀坐命于${ming.branch}宫（子/午/寅/申位）`],
      summary: '七杀落子午寅申四正/四马位并与对宫相照，为古籍常见主星定格之一。',
      source: '《骨髓赋》《紫微斗数全集》',
    });
  }

  // 6. 府相朝垣（天府、天相均不坐命，分居财帛/官禄三合两宫来朝）
  if (
    !hasStar(ming, '天府') &&
    !hasStar(ming, '天相') &&
    sanFangStars.has('天府') &&
    sanFangStars.has('天相')
  ) {
    const trinePalaces = [sf.trineA, sf.trineB]
      .map((branch) => byBranch.get(branch))
      .filter((palace): palace is ZiweiPalace => Boolean(palace));
    const tianfuPalace = trinePalaces.find((palace) => hasStar(palace, '天府'));
    const tianxiangPalace = trinePalaces.find((palace) => hasStar(palace, '天相'));
    if (
      tianfuPalace &&
      tianxiangPalace &&
      tianfuPalace.branchIndex !== tianxiangPalace.branchIndex
    ) {
      patterns.push({
        id: 'fu-xiang-chao-yuan',
        name: '府相朝垣格',
        category: 'major-structure',
        palaces: [
          `${ming.name}（${ming.branch}）`,
          `${tianfuPalace.name}（${tianfuPalace.branch}）`,
          `${tianxiangPalace.name}（${tianxiangPalace.branch}）`,
        ],
        conditions: [
          `天府居${tianfuPalace.name}（${tianfuPalace.branch}）、天相居${tianxiangPalace.name}（${tianxiangPalace.branch}）分朝命宫`,
        ],
        summary: '天府禄库与天相印绶分居三合财官两宫来朝，传统寓意守成有度、条理清晰。',
        source: '《紫微斗数全集》',
      });
    }
  }

  // 7. 日月同宫 / 日月并明
  if (hasStar(ming, '太阳') && hasStar(ming, '太阴')) {
    patterns.push({
      id: 'ri-yue-tong-gong',
      name: '日月同宫格',
      category: 'major-structure',
      palaces: [`${ming.name}（${ming.branch}）`],
      conditions: ['太阳与太阴同居命宫（丑或未宫）'],
      summary: '日月双主星同守一宫，刚柔并济，典籍常结合宫位亮度观察其平衡。',
      source: '《紫微斗数全集》',
    });
  } else if (sanFangStars.has('太阳') && sanFangStars.has('太阴')) {
    const sunPalace = sanFangPalaces.find((palace) => hasStar(palace, '太阳'));
    const moonPalace = sanFangPalaces.find((palace) => hasStar(palace, '太阴'));
    const sunBright = sunPalace?.majorStars.find((star) => star.name === '太阳')?.brightness;
    const moonBright = moonPalace?.majorStars.find((star) => star.name === '太阴')?.brightness;
    if (
      sunBright && ['庙', '旺'].includes(sunBright) &&
      moonBright && ['庙', '旺'].includes(moonBright)
    ) {
      patterns.push({
        id: 'ri-yue-bing-ming',
        name: '日月并明格',
        category: 'major-structure',
        palaces: sanFangNames,
        conditions: [
          `太阳居${sunPalace?.branch}宫（${sunBright}）`,
          `太阴居${moonPalace?.branch}宫（${moonBright}）`,
        ],
        summary: '太阳与太阴同处于庙旺宫位并会照命宫，传统取其光华相映之意。',
        source: '《紫微斗数全集》',
      });
    }
  }

  // 8. 阳梁昌禄
  if (
    sanFangStars.has('太阳') &&
    sanFangStars.has('天梁') &&
    sanFangStars.has('文昌') &&
    (sanFangStars.has('禄存') || sanFangPalaces.some((palace) => palaceHasSiHua(palace, '禄')))
  ) {
    patterns.push({
      id: 'yang-liang-chang-lu',
      name: '阳梁昌禄格',
      category: 'major-structure',
      palaces: sanFangNames,
      conditions: ['太阳、天梁、文昌与禄存/化禄齐会命宫三方四正'],
      summary: '古籍常以学业文书、典章研究等文化意象形容该星曜组合。',
      source: '《紫微斗数全集》',
    });
  }

  // 9. 三奇嘉会（化禄、化权、化科齐会三方四正）
  if (
    (['禄', '权', '科'] as const).every((hua) =>
      sanFangPalaces.some((palace) => palaceHasSiHua(palace, hua)),
    )
  ) {
    patterns.push({
      id: 'san-qi-jia-hui',
      name: '三奇嘉会格',
      category: 'sihua-structure',
      palaces: sanFangNames,
      conditions: ['生年化禄、化权、化科齐会命宫三方四正'],
      summary: '生年三吉化汇于命宫三方四正，是传统四化体系中的典型聚合结构。',
      source: '《紫微斗数全书》',
    });
  }

  // 10. 双禄朝垣（禄存 + 化禄）
  if (
    sanFangStars.has('禄存') &&
    sanFangPalaces.some((palace) => palaceHasSiHua(palace, '禄'))
  ) {
    patterns.push({
      id: 'shuang-lu-chao-yuan',
      name: '双禄朝垣格',
      category: 'sihua-structure',
      palaces: sanFangNames,
      conditions: ['禄存与生年化禄同会命宫三方四正'],
      summary: '禄存与生年化禄共同会照命宫，传统归为双禄结构。',
      source: '《紫微斗数全书》《骨髓赋》',
    });
  }

  // 11. 辅弼夹命 / 昌曲夹命
  if (
    prevPalace &&
    nextPalace &&
    ((hasStar(prevPalace, '左辅') && hasStar(nextPalace, '右弼')) ||
      (hasStar(prevPalace, '右弼') && hasStar(nextPalace, '左辅')))
  ) {
    patterns.push({
      id: 'fu-bi-jia-ming',
      name: '左右夹命',
      category: 'auxiliary-structure',
      palaces: [
        `${prevPalace.name}（${prevPalace.branch}）`,
        `${ming.name}（${ming.branch}）`,
        `${nextPalace.name}（${nextPalace.branch}）`,
      ],
      conditions: ['左辅与右弼分居命宫左右相邻两宫'],
      summary: '辅星夹拱命宫两侧，传统作为辅佐呼应结构记录。',
      source: '《骨髓赋》',
    });
  }

  if (
    prevPalace &&
    nextPalace &&
    ((hasStar(prevPalace, '文昌') && hasStar(nextPalace, '文曲')) ||
      (hasStar(prevPalace, '文曲') && hasStar(nextPalace, '文昌')))
  ) {
    patterns.push({
      id: 'chang-qu-jia-ming',
      name: '昌曲夹命',
      category: 'auxiliary-structure',
      palaces: [
        `${prevPalace.name}（${prevPalace.branch}）`,
        `${ming.name}（${ming.branch}）`,
        `${nextPalace.name}（${nextPalace.branch}）`,
      ],
      conditions: ['文昌与文曲分居命宫左右相邻两宫'],
      summary: '双文星分夹命宫两侧，古籍多关联书卷文采意象。',
      source: '《紫微斗数全书》',
    });
  }

  // 12. 坐贵向贵（天魁天钺一在命宫一在对宫）
  const opposite = byBranch.get(sf.opposite);
  if (
    opposite &&
    ((hasStar(ming, '天魁') && hasStar(opposite, '天钺')) ||
      (hasStar(ming, '天钺') && hasStar(opposite, '天魁')))
  ) {
    patterns.push({
      id: 'zuo-gui-xiang-gui',
      name: '坐贵向贵',
      category: 'auxiliary-structure',
      palaces: [`${ming.name}（${ming.branch}）`, `${opposite.name}（${opposite.branch}）`],
      conditions: ['天魁与天钺分守命宫与迁移宫相对照'],
      summary: '魁钺双星居于命迁线对拱，传统视作内外呼应之辅星结构。',
      source: '《紫微斗数全书》',
    });
  }

  // 13. 火贪 / 铃贪
  if (hasStar(ming, '贪狼') && hasStar(ming, '火星')) {
    patterns.push({
      id: 'huo-tan',
      name: '火贪同宫',
      category: 'auxiliary-structure',
      palaces: [`${ming.name}（${ming.branch}）`],
      conditions: ['贪狼与火星同居命宫'],
      summary: '贪狼遇火星同守命宫，为古籍专门列名的主辅组合。',
      source: '《紫微斗数全集》',
    });
  } else if (hasStar(ming, '贪狼') && hasStar(ming, '铃星')) {
    patterns.push({
      id: 'ling-tan',
      name: '铃贪同宫',
      category: 'auxiliary-structure',
      palaces: [`${ming.name}（${ming.branch}）`],
      conditions: ['贪狼与铃星同居命宫'],
      summary: '贪狼遇铃星同守命宫，为古籍专门列名的主辅组合。',
      source: '《紫微斗数全集》',
    });
  }

  return patterns;
}

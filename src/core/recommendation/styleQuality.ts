import type { GeneratedName, NamingCharacter, NamingStyle } from '../../types';
import type { PhoneticSyllable } from '../naming/phonetic';
import { contemporarySupport } from './eraContext';
import { pairContext } from './pairCatalog';
import { assessNameUsage } from './nameUsage';
import { wholeStyleFit } from './wholeStyle';
import { familyTransition } from './familyFit';
import type { LanguageReading } from './languageContext';
import type { RecommendationMode } from './index';

// Compare the readings of the same spelling. Only definitions and the
// selected order count here, not the number of style tags on each letter.
const readings = {
  清雅: /清澈|清新|纯净|洁白|清雅|淡雅|优雅|高洁|文雅|幽香|芬芳|秀丽|晶莹|清秀|明净|清凉|宁静/u,
  大气: /广阔|广大|辽阔|宽广|远大|卓越|宏大|高大|光辉|浩瀚|雄伟|盛大|远航|飞翔|山峰|志向/u,
  儒雅: /品德|美德|仁义|诚信|正直|道义|端庄|仪态|礼仪|谦|君子|修养|恭敬|贤|仁爱|德行|儒/u,
  温润: /温暖|温和|温柔|和顺|温润|滋润|柔美|柔和|安宁|安泰|安逸|仁慈|慈爱|友善|亲切|和睦|包容|平和/u,
  自然: /山|川|风|云|水|雨|雪|海|河|湖|泉|溪|洲|树|草|花|竹|木|蝶|鸟|日光|朝霞|天空|天穹|星辰|月亮|晨|天晓|季节|盛夏|秋天|冬天|春天|沙滩|飞翔|珊瑚|甘霖|晴朗|常青|白露/u,
  书卷: /诗|书|文采|文章|文学|典籍|学问|文化|博学|才学|学识|墨|琴|绘画|思考|铭记|智慧|哲理|志学|读书|才华/u,
};

const themes = Object.keys(readings) as (keyof typeof readings)[];

export function styleEvidence(a: NamingCharacter, b: NamingCharacter, style: NamingStyle, cited: boolean,
  ending: PhoneticSyllable | undefined, family: number) {
  const expression = pairContext.expression(a.char, b.char);
  const simple = wholeStyleFit('简约', a, b, expression) !== undefined;
  const neutral = expression === 'neutral';
  const strength = (key: NamingStyle) => {
    if (key === '古典') return cited ? 2 : 0;
    if (key === '中性') return neutral ? 1.5 : 0;
    if (key === '简约') return simple ? (a.strokes! + b.strokes! <= 12 ? 2 : 1) : 0;
    const cue = readings[key];
    return Number(cue.test(a.meaning)) + Number(cue.test(b.meaning));
  };
  const own = strength(style);
  let rival = Math.max(style === '简约' ? 0 : strength('简约'), style === '古典' ? 0 : strength('古典'));
  for (const other of themes) {
    if (other !== style && (a.styleTags.includes(other) || b.styleTags.includes(other))) {
      rival = Math.max(rival, strength(other));
    }
  }
  // A generally attractive name with a clearer reading in another style
  // should make way for an equally natural, more specific match.
  const reserved = neutral && style !== '中性' && own < 2;
  const distance = 1.25 * (2 - own) + Math.max(reserved ? 5 : 0, 2 * (rival - own),
    style === '自然' && !own ? 9 : 0);
  // Warm names already have a dedicated family reading. For classical
  // names keep the cited reading ahead of minor differences in cadence.
  const weight = style === '温润' ? 1.5 : style === '古典' ? 3 : 5.5;
  const cadence = ending ? weight * familyTransition(ending, a, b, family, expression === 'masculine', true).relative
    + Math.max(-1.5, Math.min(1.5, 4 * family)) : 0;
  return { distance, cadence };
}

const statusPattern = /爵位|帝王|王妃|皇后|官职|财富|龙腾|显贵|富贵/u;
const titlePattern = /王妃|皇后|嫔妃|女官|官职/u;
const ritualPattern = /祭祀|祀事|祀典|丧葬|殡葬|既没|既殁|亡故|殉葬|哀悼/u;
const statusCache = new WeakMap<NamingCharacter, number>();
const titleCache = new WeakMap<NamingCharacter, boolean>();

export function isStatusChar(c: NamingCharacter): number {
  let cached = statusCache.get(c);
  if (cached === undefined) {
    cached = Number(statusPattern.test(c.meaning));
    statusCache.set(c, cached);
  }
  return cached;
}

export function isTitleChar(c: NamingCharacter): boolean {
  let cached = titleCache.get(c);
  if (cached === undefined) {
    cached = titlePattern.test(c.meaning);
    titleCache.set(c, cached);
  }
  return cached;
}

// Strict nonnegative lower bound of styleQualityCost computable before verify().
export function styleQualityLowerBound(
  a: NamingCharacter,
  b: NamingCharacter,
  affinity: number,
  modernUpper: number,
  style?: NamingStyle,
  source: RecommendationMode = 'everyday',
  ambiguousUsage = false,
) {
  const { ending, either } = contemporarySupport(a.char, b.char);
  const weak = Math.max(0, 1 - Math.max(0, affinity) * 2);
  const period = (1 - ending) * 1.75 + (1 - either);
  const quality = Math.min(4, period * (0.5 + weak / 2) + Math.max(0, 92 - modernUpper) * 0.5);
  const marked = isStatusChar(a) + isStatusChar(b);
  const pressure = marked ? Math.min(5, 2 * marked + Math.max(0, (a.strokes ?? 0) + (b.strokes ?? 0) - 22) / 4) : 0;
  const fluency = source === 'combined' ? 0 : Math.min(2, Math.max(0, 96 - modernUpper) / 4) * (style ? 1 : 0.5);
  return Math.max(pressure, quality + fluency, isTitleChar(b) || ambiguousUsage ? 6 : 0);
}

export function styleQualityCost(name: GeneratedName, affinity: number, style?: NamingStyle,
  source: RecommendationMode = 'everyday', reading?: LanguageReading, knownAmbiguous?: boolean) {
  const [a, b] = name.characters;
  const { ending, either } = contemporarySupport(a.char, b.char);
  const modern = name.scoreBreakdown.modern ?? 0;
  const weak = Math.max(0, 1 - Math.max(0, affinity) * 2);
  const period = (1 - ending) * 1.75 + (1 - either);
  const quality = Math.min(4, period * (0.5 + weak / 2) + Math.max(0, 92 - modern) * 0.5);
  // A literal title or an accumulation of status symbols can dominate
  // a spoken name. Keep these readings available, with a soft preference.
  const marked = isStatusChar(a) + isStatusChar(b);
  const pressure = marked ? Math.min(5, 2 * marked + Math.max(0, (a.strokes ?? 0) + (b.strokes ?? 0) - 22) / 4) : 0;
  // Only everyday ranking needs a counterweight to thematic cues.
  // Combinations already use the weighted score to order the shortlist.
  const fluency = source === 'combined' ? 0 : Math.min(2, Math.max(0, 96 - modern) / 4) * (style ? 1 : 0.5);
  // A cited passage can describe an offering or a death. It still counts
  // as a real source, but is a poor reason to promote a name for a child.
  const ritual = name.classic && ritualPattern.test(name.classic.text);
  const title = isTitleChar(b);
  const familiar = knownAmbiguous ?? (assessNameUsage(name.surname, name.givenName, name.characters, reading)?.kind === 'ambiguous');
  return Math.max(pressure, quality + fluency, ritual || title || familiar ? 6 : 0);
}

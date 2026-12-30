import type { GeneratedName, NamingCharacter, NamingStyle } from '../../types';
import { contemporarySupport } from './eraContext';
import { recentPair } from './familyFit';
import { additionalPairs, expandedStyle } from './firstChoices';
import { pairContext } from './pairCatalog';
import type { StyleGender } from './styleEvidence';
import { wholeStyleFit } from './wholeStyle';
import { supportedPairs } from './stylePairs';

// Match the definitions actually shipped with the character. A word for
// aspiration or beauty by itself does not supply a landscape or a virtue.
function describe({ meaning }: NamingCharacter) {
  const sky = /天空|天穹|星辰|月亮|明月|云彩|彩云|朝霞|晚霞|阳光|阳春|晴朗|朝阳|日光|天晓|清晨|雨后|春天|夏天|盛夏|秋天|冬天/.test(meaning);
  const land = /高山|山峰|山川|江河|湖泊|大海|海洋|泉水|溪流|小溪|沙洲|河流|波涛|涟漪|白浪|风景|美景/.test(meaning);
  const life = /树木|桦树|松树|常青|竹子|翠竹|芬芳|香草|花朵|花蕾|蔷薇|兰花|莲花|梅花|茉莉|蝴蝶|飞鸟|燕子/.test(meaning);
  const water = /晨露|露珠|雨露|甘霖|雪花|白雪|冰雪|细雨|清泉|润泽|清澈/.test(meaning);
  const movement = /轻舟|远航|飞翔|翱翔|帆船/.test(meaning);
  const virtue = /品德|美德|道德|正直|诚信|真诚|仁爱|仁义|道义|谦虚|谦和|礼仪|贤德|修养|涵养|操守|仁慈/.test(meaning);
  const learning = /书香|学识|学问|儒雅|博学|智慧|哲理|思考|尊敬|秉持|端庄|文雅|高雅|仪态|风度|恭敬/.test(meaning);
  const soft = /温暖|温和|和煦|善良|和顺|柔美|温柔|柔和|安宁|平安|恬静|安静|平和|和谐|仁慈|慈爱|包容|仁爱|安然|滋润|润泽/.test(meaning);
  const calm = /舒适|微笑|喜悦|愉悦|欢欣|恬淡|淡然|亲切|善意|心意|友善|情深|清澈|宁静/.test(meaning);
  return { sky, land, movement, scene: sky || land || life || water, virtue, learning, soft, calm };
}

const cache = new WeakMap<NamingCharacter, ReturnType<typeof describe>>();
function cues(c: NamingCharacter) {
  const previous = cache.get(c);
  if (previous) return previous;
  const value = describe(c);
  cache.set(c, value);
  return value;
}

// A single relevant gloss is useful. Two complementary images or a
// disposition and its expression are stronger evidence for the whole name.
export function themeFit(first: NamingCharacter, last: NamingCharacter, style: NamingStyle) {
  if (style !== '自然' && style !== '儒雅' && style !== '温润') return 0;
  const a = cues(first), b = cues(last);
  if (style === '自然') {
    if ((a.scene && b.scene) || ((a.sky || a.land) && b.movement) || (a.movement && b.land)) return 2;
    return a.scene || b.scene ? 1 : 0;
  }
  if (style === '儒雅') {
    if ((a.virtue && (b.learning || b.virtue)) || (a.learning && (b.virtue || b.learning))) return 2;
    return a.virtue || b.virtue || a.learning || b.learning ? 1 : 0;
  }
  if (style === '温润') {
    if ((a.soft && (b.soft || b.calm)) || (a.calm && b.soft)) return 2;
    return a.soft || b.soft ? 1 : 0;
  }
  return 0;
}

export function imageryAdjustment(a: NamingCharacter, b: NamingCharacter, style: NamingStyle, family: number, cited = false) {
  const local = Math.max(-1, Math.min(1.5, family));
  if (style === '中性') {
    // An unspecified direct label is not evidence for both sexes. Compare
    // distinct other partners in the same two slots, excluding this pair.
    const x = pairContext.tendency(a.char, 'first', 'masculine', b.char);
    const y = pairContext.tendency(b.char, 'last', 'masculine', a.char);
    return 12 * local - 2.5 * Math.abs(x + y);
  }
  if (style !== '自然' && style !== '儒雅') return 0;
  const fit = themeFit(a, b, style);
  const expression = pairContext.expression(a.char, b.char);
  const shared = expression === 'neutral' ? 6 : 0;
  const simple = wholeStyleFit('简约', a, b, expression) !== undefined;
  // Leave strong shared candidates available for neutral, simple or classical lists.
  const other = Math.max(shared, simple ? 1.5 : 0, cited ? 2 : 0);
  if (style === '儒雅') {
    const virtue = cues(a).virtue || cues(b).virtue;
    const books = a.styleTags.includes('书卷') && b.styleTags.includes('书卷');
    return 9 * local + 3 * (fit - 1) + (virtue ? 1 : 0) - Math.max(other, books && !virtue ? 4 : 0);
  }
  return 12 * local + 3 * (fit - 1) - other;
}

// Strict nonnegative lower bound of imageryCost computable before verify().
export function imageryLowerBound(modernUpper: number, phonetic: number, style?: NamingStyle) {
  if (style !== '中性' && style !== '儒雅' && style !== '自然') return 0;
  const reading = style === '儒雅' ? Math.max(0, 95 - modernUpper) * 1.4 : Math.max(0, 94 - modernUpper) * 2;
  return Math.min(9, reading + Math.max(0, 98 - phonetic) * 0.4);
}

// Never reserve a sound on the strength of an image alone. This is a
// nonnegative deduction applied after verifying the full reading.
export function imageryCost(name: GeneratedName, style?: NamingStyle) {
  if (style !== '中性' && style !== '儒雅' && style !== '自然') return 0;
  const { modern = 0, phonetic } = name.scoreBreakdown;
  const reading = style === '儒雅' ? Math.max(0, 95 - modern) * 1.4 : Math.max(0, 94 - modern) * 2;
  return Math.min(9, reading + Math.max(0, 98 - phonetic) * 0.4);
}

let feminine: ReadonlySet<string> | undefined;
export function styleSupplements(gender: StyleGender, style?: NamingStyle) {
  const existing = additionalPairs(gender);
  if (gender !== 'feminine' || !expandedStyle(style) || style === '古典') return existing;
  if (feminine) return feminine;
  const pairs = new Set(existing);
  for (const [a, endings] of supportedPairs.feminine) for (const b of endings) {
    if (recentPair(a, b, 'masculine') || supportedPairs.masculine.get(a)?.includes(b)) continue;
    const { start, end, direct } = pairContext.genderHistory(a, b);
    if (direct || Math.min(start.female, end.female) < 6) continue;
    const usage = contemporarySupport(a, b);
    if (usage.either < 1 || !usage.ending) continue;
    if (pairContext.tendency(a, 'first', gender, b) < 0.15 || pairContext.tendency(b, 'last', gender, a) < 0.15) continue;
    pairs.add(a + b);
  }
  feminine = pairs;
  return pairs;
}

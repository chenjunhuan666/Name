import type { GeneratedName, NamingCharacter, SemanticRoleRelation } from '../../types';
import { calculateMeaningScore } from '../naming/scorer';
import { meaningOverlap } from './meaningContext';
import { meaningRoles } from './nameContext';
import { competingMeaning } from './nameUsage';
import type { assessNameReading } from './naturalness';

type Reading = ReturnType<typeof assessNameReading>;

// In default recommendations prefer a connected reading over a loose pair.
// The context stage already charges ambiguities, so cap further deductions
// at the neutral reading. Manual weights use the dimension itself instead.
export function meaningCost(name: GeneratedName) {
  const score = name.semanticAssessment?.score ?? 94;
  return Math.max(0, 94 - Math.max(76, score)) / 12;
}

// Require a reading in the actual order. A shared style or a generic
// "abstract" role is never evidence for a specific interpretation.
function connection(a: NamingCharacter, b: NamingCharacter) {
  const first = a.meaning, last = b.meaning;
  if (/秉持|坚守|思考|敬仰|铭记|追求|怀念|向往/.test(first) &&
      /谦|正直|诚信|仁爱|仁慈|品德|美德|道义|礼仪|智慧/.test(last)) return '前字表达态度，后字点出所向往的品格';
  if (/佩戴/.test(first) && /美玉|玉石/.test(last)) return '前字有佩戴之意，后字是玉的意象';
  if (/柔美|和顺|端庄|文雅/.test(first) && /仪态|姿态|举止|风度/.test(last)) return '从性情写到举止，含义可以连起来读';
  if (/天空|天穹|海洋|江河/.test(first) && /飞翔|远航|翱翔|飞扬/.test(last)) return '前字铺开景象，后字写出其中的动作';
  if (/晨|天晓|朝阳|日光|夕阳/.test(first) && /霞|花|草|树|山|露珠|蝴蝶/.test(last)) return '时间或光线与后面的景物构成一幅画面';
  if (/志向|理想|意志/.test(first) && /远大|高举|飞扬|进取|成就|坚定/.test(last)) return '前字写志向，后字写追求或行动';
  if (/世代|时光|岁月/.test(first) && /长久|持久|永恒/.test(last)) return '后字沿着时间的意思，表达持久之愿';
  if (/安逸|舒适|安泰|平安/.test(first) && /安宁|宁静|愉快|喜悦/.test(last)) return '前后两字共同描写安适的心境';
  if (/常青|树木|花草/.test(first) && /泉水|源头|雨露|润泽/.test(last)) return '水源滋养草木，两字可以连成一幅画面';
}

export function assessWholeMeaning([a, b]: GeneratedName['characters'], { context, phrase }: Pick<Reading, 'context' | 'phrase'>) {
  const roles: NonNullable<GeneratedName['semanticAssessment']>['semanticRoles'] = [meaningRoles(a), meaningRoles(b)];
  const { sameSense, relation, support, repetition, language, harmony, affinity } = context;
  const linked = connection(a, b);
  const concrete = roles.every((row) => !row.includes('abstract'));
  const overlap = meaningOverlap(a.char, b.char);
  let roleRelation: SemanticRoleRelation = 'neutral';
  let score = 73;
  let reason = '两字各有寓意，现有释义没有显示出明确联系';
  if (relation === 'conflicting') {
    roleRelation = relation;
    score = 49;
    reason = '两字的意象有冲突，连起来较难形成统一的寓意';
  } else if (sameSense || overlap) {
    roleRelation = 'repetitive';
    score = sameSense ? 56 : 72 - 8 * overlap;
    reason = '两字的释义或所表达的愿望有重叠';
  } else if (linked || (concrete && relation === 'coherent' && !roles.some((row) => row.includes('action')))) {
    roleRelation = 'coherent';
    score = linked ? 92 : 87;
    reason = linked ?? '两字的具体意象或品格相互呼应';
  } else if (relation === 'fragment' && !support) {
    roleRelation = relation;
    score = 61;
    reason = '两字连读有残句感，现有搭配记录也较少';
  }
  // Only modestly reinforce an interpretation with evidence for this
  // character order. Frequency alone cannot make an unrelated pair coherent.
  const backing = Math.min(1, Math.max(0, support));
  const order = Math.max(-1, Math.min(1, affinity));
  score += 5 * backing + 6 * order;
  if (order >= 0.5) reason += '。从其他人名的搭配看，这个字序比较自然';
  else if (order < -0.25) reason += '。在其他人名中，这两个字较少按此顺序搭配';
  else if (backing >= 0.75) reason += '。人名语料中有这种搭配的记录';
  const boundary = Math.max(language.boundary, repetition >= 4 ? repetition : 0);
  const other = competingMeaning(a.char + b.char);
  const expression = phrase || other === 'office' ? 6 : Math.max(language.expression, other === 'description' ? 2 : 0);
  const risk = Math.max(boundary, expression);
  if (risk > 0) {
    score -= Math.min(27, 5 * risk);
    reason += boundary >= expression
      ? (repetition >= 4 ? '。连姓后有重复用字或意象堆叠' : '。连姓后容易读成另一种意思')
      : other === 'office' ? '。连读时也容易让人想到办公用语' : '。连读时也容易让人想到日常用语';
  } else if (harmony && (roleRelation === 'neutral' || roleRelation === 'coherent')) {
    score += 3;
    reason += '。姓与名的意象也有呼应';
  }
  return { score: Math.min(100, Math.round(score)), roleRelation, semanticRoles: roles, wholeMeaning: reason + '。' };
}

// Admission, safety and the modern reading keep their original inputs.
// Recompute the meaning dimension before applying default or custom weights.
export function withWholeMeaning(
  name: GeneratedName,
  reading: Reading,
  precomputed?: ReturnType<typeof assessWholeMeaning>,
): GeneratedName {
  const prior = name.semanticAssessment;
  if (!prior) return name;
  const evidence = !reading.phrase && precomputed ? precomputed : assessWholeMeaning(name.characters, reading);
  const semanticAssessment = { ...prior, ...evidence, notes: [...prior.notes, evidence.wholeMeaning] };
  return {
    ...name, semanticAssessment,
    scoreBreakdown: { ...name.scoreBreakdown, meaning: calculateMeaningScore(name.characters, semanticAssessment) },
    scoreExplanations: { ...name.scoreExplanations, meaning: evidence.wholeMeaning + `整名组合分为 ${evidence.score} 分。` },
  };
}

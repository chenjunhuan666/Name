import type { GeneratedName } from '../../types';
import type { ClassicPhraseLookup } from '../classics/classicRepository';
import type { PhoneticSyllable } from '../naming/phonetic';
import { classicalAssociation } from './classicalAssociations';
import { assessConversation, surnameEnding } from './conversation';
import { additionalPairs } from './firstChoices';
import { familyTransition, recentPair } from './familyFit';
import { fullNameWarning } from './nameUsage';
import { pairContext } from './pairCatalog';
import type { StyleGender } from './styleEvidence';
import { supportedPairs } from './stylePairs';
import { surnameFit } from './surnameUsage';
import { extendReadingOrder, readingGroups } from './fineOrder';
import { READING_GAP } from './selectNames';

// Short anchors identify the reviewed passage. A spelling can occur in
// unrelated works, and a change of scope can change the winning reference.
// Never promote a split quotation to an adjacent one.
const passages: Record<StyleGender, Record<string, string>> = {
  masculine: {
    云深: '五云深处', 云旗: '载云旗之委蛇', 以安: '何以安之', 修能: '又重之以修能',
    友声: '求其友声', 同泽: '与子同泽', 自修: '搴玉英兮自修', 江清: '江清月近人',
    海日: '海日生残夜', 行舟: '行舟绿水前', 辰良: '吉日兮辰良', 长天: '长天净',
    书达: '乡书何处达', 云宇: '云霏霏而承宇', 北星: '北斗七星高', 君诚: '昔君与我诚言',
    周翰: '维周之翰', 正帆: '风正一帆悬', 天润: '天街小雨润如酥', 如恒: '如月之恒',
    山源: '随山到水源', 星江: '星月满空江', 星洲: '两三星火是瓜洲', 济舟: '济杨舟于会稽',
  },
  feminine: {
    琼莹: '尚之以琼莹', 素影: '清尊素影', 雪柳: '拈金雪柳', 青柳: '客舍青青柳色新',
    风竹: '风竹敲秋韵', 佩璐: '佩宝璐', 依晴: '依旧赏新晴', 巧倩: '巧笑倩兮',
    玉盈: '美玉兮盈堂', 竹韵: '风竹敲秋韵', 笑盈: '笑语盈盈', 素微: '闻素女兮微歌',
    静微: '静女歌兮微晨', 静晨: '静女歌兮微晨', 依云: '依稀海天云气',
  },
};

export function classicalPairs(gender: StyleGender, references: Pick<ClassicPhraseLookup, 'get'>) {
  const pairs = new Set(additionalPairs(gender));
  const other = gender === 'masculine' ? 'feminine' : 'masculine';
  const label = gender === 'masculine' ? 'male' : 'female';
  for (const [given, anchor] of Object.entries(passages[gender])) {
    const [a, b] = given;
    const ref = references.get(given);
    if (!ref || (ref.level !== 'A' && ref.level !== 'B') || !ref.text.includes(anchor)) continue;
    if (!supportedPairs[gender].get(a)?.includes(b) || supportedPairs[other].get(a)?.includes(b) ||
        recentPair(a, b, other)) continue;
    const { direct, start, end } = pairContext.genderHistory(a, b);
    if (direct || Math.min(start[label], end[label]) < 6 ||
        pairContext.tendency(a, 'first', gender, b) < 0 || pairContext.tendency(b, 'last', gender, a) < 0) continue;
    pairs.add(given);
  }
  return pairs;
}

// Check the passage, not just the two matching characters. A match in
// a lament, epitaph or reproach still retains its real citation and grade.
const sensitiveContext = /死|亡|病|哀|悲|恨|怨|孤|苦|凶|杀|殺|鬼|愁|伤|傷|谗|讒|祭祀|葬|魂乎归来|魂兮归来|谲而不正|奸|伪质|太息|多怼|泪|淚|泣|哭|古丘|彫兮|离家|英雄无觅|祀事|既没|既殁|穷困|毁|青蛇|失伍/u;

export function classicalCues(name: GeneratedName) {
  const [a, b] = name.characters;
  const { cues, ambiguity } = assessConversation(name.surname, a, b, surnameEnding(name), pairContext.affinity(a.char, b.char));
  const voice = Math.max(cues.introduction?.strength ?? 0, cues.rollCall?.strength ?? 0, cues.family?.strength ?? 0);
  return {
    spoken: ambiguity || voice >= 1 || Boolean(fullNameWarning(name)),
    context: sensitiveContext.test(name.classic?.text ?? ''),
  };
}

function profile(name: GeneratedName) {
  const [a, b] = name.characters;
  const { modern = 0, phonetic, meaning } = name.scoreBreakdown;
  const grade = name.classic?.level === 'A' ? 3 : name.classic?.level === 'B' ? 2 : name.classic ? 1 : 0;
  const { spoken, context } = classicalCues(name);
  const fit = surnameFit(name.surname, a.char, b.char).total;
  const expression = pairContext.expression(a.char, b.char);
  const anchor = passages.masculine[name.givenName] ?? passages.feminine[name.givenName];
  const reviewed = anchor && name.classic?.text.includes(anchor);
  const merit = modern + 8 * Math.min(fit, 1.5) + (meaning - 90) / 4 - (100 - phonetic) / 2 +
    grade * 1.5 + Number(name.semanticAssessment?.roleRelation === 'coherent') + (reviewed ? 2 : 0);
  return { modern, phonetic, meaning, grade, fit, expression, merit, spoken, concern: spoken || context,
    eligible: grade >= 2 && (name.classic?.text.length ?? 0) <= 96 && modern >= 90 && !spoken && !context };
}

// Work on the complete admitted list. Exchange two slots only when both
// readings fit their new neighbours. No candidate is appended or discarded.
export function refineClassicalOrder(names: readonly GeneratedName[], initial: readonly number[], balance: boolean,
  review?: { ending?: PhoneticSyllable }) {
  const order = initial.slice();
  if (order.length <= 5) return order;
  const profiles = order.map((i) => profile(names[i]));
  const sounds = readingGroups(names);
  const proposals: { i: number; j: number; repair: boolean; concern: boolean; gain: number }[] = [];
  for (let i = 0; i < 5; i++) {
    const a = profiles[i];
    const repair = a.modern < 90;
    if (!repair && !a.concern && a.grade === 3) continue;
    for (let j = 5; j < order.length; j++) {
      const b = profiles[j];
      // A context flag alone is weaker evidence than clearing an audible
      // problem or moving from an indirect link to a direct quotation.
      const tolerance = a.spoken || b.grade > a.grade ? 2 : 0;
      if (!b.eligible || b.grade < a.grade || b.modern < a.modern - tolerance ||
          b.phonetic < Math.min(a.phonetic, 95) || b.meaning < Math.min(a.meaning, 90) ||
          (balance && b.expression !== a.expression)) continue;
      // For a low score require non-negative surname support. Without a
      // concern, an already strong name needs a stronger source to move.
      if (b.fit < (repair ? 0 : -0.25)) continue;
      if (!repair && !a.concern && (b.grade <= a.grade || b.fit < a.fit)) continue;
      proposals.push({ i, j, repair, concern: a.concern, gain: b.merit - a.modern - (j - 4) / 10 });
    }
  }
  proposals.sort((a, b) => Number(b.repair) - Number(a.repair) || Number(b.concern) - Number(a.concern) || b.gain - a.gain);
  function fits(from: number, to: number) {
    for (let i = Math.max(0, to - READING_GAP + 1); i < Math.min(order.length, to + READING_GAP); i++) {
      if (i !== from && i !== to && sounds[order[from]].some((s) => sounds[order[i]].includes(s))) return false;
    }
    return true;
  }
  for (const { i, j } of proposals) {
    if (order[i] !== initial[i] || order[j] !== initial[j] || !fits(i, j) || !fits(j, i)) continue;
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (!review) return order;

  return reviewReadings(names, initial, profiles, order, sounds, balance, review.ending);
}

function reviewReadings(names: readonly GeneratedName[], initial: readonly number[], profiles: ReturnType<typeof profile>[],
  order: number[], sounds: string[][], balance: boolean, ending?: PhoneticSyllable) {
  // Reuse the same profiles after the first set of exchanges.
  const byName = new Map(initial.map((id, index) => [id, profiles[index]]));
  const reviewed = order.map((id) => {
    const a = byName.get(id)!;
    const name = names[id];
    const [first, last] = name.characters;
    const transition = familyTransition(ending, first, last, 0, a.expression === 'masculine', true).relative;
    return { ...a, transition, association: classicalAssociation(name), merit: a.merit + 5 * transition };
  });
  const choices: { i: number; j: number; gain: number }[] = [];
  for (let i = 0; i < 5; i++) {
    const a = reviewed[i];
    if (!a.association && !a.concern && a.modern >= 90) continue;
    for (let j = 5; j < order.length; j++) {
      const b = reviewed[j];
      if (!b.eligible || b.association || b.grade < a.grade || b.fit < 0 ||
          b.modern < a.modern - Number(!!a.association) || b.phonetic < Math.min(a.phonetic, 95) ||
          b.meaning < Math.min(a.meaning, 90) || (balance && b.expression !== a.expression)) continue;
      // Only a specific person reference can outweigh an unfavourable
      // transition. Independent support for the surname is still required.
      if (a.association?.kind !== '人物' && b.fit + b.transition < 0) continue;
      choices.push({ i, j, gain: b.merit - a.merit - (j - 5) / 10 });
    }
  }
  const start = order.slice();
  for (const { i, j } of choices.sort((a, b) => b.gain - a.gain)) {
    if (order[i] !== start[i]) continue;
    const pos = order.indexOf(start[j]);
    if (pos < 5) continue;
    const next = order.slice();
    [next[i], next[pos]] = [next[pos], next[i]];
    // Only the exchanged names may change bands. Give the remaining
    // readings room to move inside each later band, or reject the exchange.
    const head = next.slice(0, READING_GAP);
    if (head.some((id, k) => k !== i && sounds[id].some((s) => sounds[next[i]].includes(s)))) continue;
    const complete = extendReadingOrder(head.map((_, k) => k), next.map((id) => sounds[id]), READING_GAP - 1);
    if (complete) complete.forEach((k, at) => { order[at] = next[k]; });
  }
  return order;
}

import type { GeneratedName, NamingCharacter } from '../../types';
import { splitPinyin } from '../naming/phonetic';
import { attestedSound, callingContext, echoesSurname, writtenAlternative } from './callingContext';
import { pairContext, pairUsage } from './pairCatalog';

export const conversationLabels = {
  introduction: '自我介绍', rollCall: '老师点名', family: '家人称呼', work: '工作交流',
} as const;
type Scene = keyof typeof conversationLabels;
interface Cue {
  strength: number;
  detail: string;
  ambiguity?: boolean;
}

// Never infer a surname syllable from part of the given name. Old favorites
// may only have readings for the two given characters.
export function surnameEnding(name: Pick<GeneratedName, 'pinyin' | 'surname'>) {
  const sounds = name.pinyin.trim().split(/\s+/u);
  const ending = sounds.at(-3);
  return sounds.length === [...name.surname].length + 2 && ending && splitPinyin(ending).plain
    ? ending : undefined;
}

function stronger(a?: Cue, b?: Cue) {
  return a && (!b || a.strength >= b.strength) ? a : b;
}

// Mandarin sibilant series. A shared articulation across three consecutive
// syllables can be hard to separate on a quick call, even with no identical
// initials. A pair alone is common and does not establish a problem.
function sibilant(initial: string) {
  if (/^[zcs]h$/u.test(initial)) return '翘舌音';
  if (/^[zcs]$/u.test(initial)) return '平舌音';
  if (/^[jqx]$/u.test(initial)) return '舌面音';
}

// Read the two forms people actually hear: a complete name and a call
// without the surname. Only a specific prompt can introduce a suffix echo.
// Keep those echoes weak so a single sentence never rules out a name.
export function assessConversation(
  surname: string, first: NamingCharacter, last: NamingCharacter, ending: string | undefined, affinity: number,
) {
  const a = splitPinyin(first.pinyin);
  const b = splitPinyin(last.pinyin);
  const key = attestedSound(first, last);
  const s = ending && splitPinyin(ending);
  const series = sibilant(a.initial);
  const consecutive = series && series === sibilant(b.initial);
  let introduction: Cue | undefined;
  if (s && s.plain && a.plain === s.plain) {
    introduction = { strength: 1.5, detail: '姓尾和名首的音节相同，介绍时可在姓后稍停' };
  } else if (s && consecutive && series === sibilant(s.initial)) {
    introduction = { strength: 1.5, detail: '连姓有三个' + series + '紧挨着，试试加快语速后是否容易说清' };
  } else if (s && s.final && s.final === a.final) {
    introduction = { strength: 0.5, detail: '姓尾和名首的韵母相同，留意连读的分界' };
  }

  let rollCall: Cue | undefined;
  if (s && s.plain && s.plain === b.plain) {
    rollCall = { strength: 1.25, detail: '姓尾和名尾读音相近，点全名时有回声感' };
  } else if (echoesSurname(ending, last)) {
    rollCall = { strength: 1, detail: '姓和末字收音相近，连叫全名时有押韵感' };
  }
  if (a.plain && a.plain === b.plain) {
    rollCall = stronger(rollCall, { strength: 1.5, ambiguity: Boolean(key && first.tone === last.tone),
      detail: '名字里两个字音节相同，点名时容易听成叠字' });
  } else if (!rollCall && b.plain === 'tong') {
    rollCall = { strength: 0.25, detail: '末字和“同学”的“同”连读时音节重复' };
  }

  const given = first.char + last.char;
  const word = key && writtenAlternative(key, given);
  const call = callingContext(surname, first, last, affinity);
  // Prose alone is weaker than dialogue, particularly if identifying
  // either character would already resolve the competing reading.
  const shared = word && (word.startsWith(first.char) || word.endsWith(last.char));
  const family = stronger(call, word ? {
    strength: (shared ? 1.5 : 0.75) * (1 - Math.max(0, affinity)), detail: '单独叫名时，听起来和“' + word + '”同音',
  } : undefined);

  // Written ambiguity matters most when a colleague needs to find someone
  // after hearing a name. A rare spelling alone is not evidence of confusion.
  const pressure = key ? pairUsage().spellingPressure(given, key) : 0;
  const work = stronger(pressure > 0 ? {
    strength: pressure, detail: '有同音写法在更多姓氏中出现，第一次联系时可说明用字',
  } : undefined, b.plain === 'que' || (consecutive && series === sibilant('q')) ? {
    strength: 0.25, detail: '名字和“确认”连读时发音相近，可在名字后稍停',
  } : undefined);

  const cues = { introduction, rollCall, family, work };
  const strongest = stronger(stronger(family, introduction), stronger(rollCall, work));
  // A notice attached to one particular sentence is not a competing
  // reading. Never convert multiple weak observations to a hard conflict.
  const ambiguity = Boolean(rollCall?.ambiguity || family?.ambiguity);
  return { cues, strongest, ambiguity, spellingPressure: pressure };
}

export function conversationExamples(name: GeneratedName) {
  const { surname, fullName, givenName, characters: [first, last] } = name;
  const { cues } = assessConversation(surname, first, last, surnameEnding(name), pairContext.affinity(first.char, last.char));
  const phrases: Record<Scene, string> = {
    introduction: '你好，我叫' + fullName + '。', rollCall: '请' + fullName + '同学回答。',
    family: givenName + '，回来吃饭了。', work: '麻烦' + fullName + '确认一下。',
  };
  if (cues.work && cues.work.strength > 0.25) {
    const other = pairUsage().describe(givenName).alternatives[0];
    if (other) cues.work.detail = '和“' + other.given + '”同音，第一次联系时可以说明用字';
  }
  return (Object.keys(phrases) as Scene[]).map((id) => ({
    id, label: conversationLabels[id], text: phrases[id], hint: cues[id]?.detail,
    kind: cues[id]?.ambiguity ? '容易混听' : '试读提示',
  }));
}

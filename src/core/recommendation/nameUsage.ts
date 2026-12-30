import type { GeneratedName, NamingCharacter } from '../../types';
import { spokenCall } from './callingContext';
import { everydayPhrases, hasQuantityReading, isLanguagePhrase, readLanguage } from './languageContext';
import { minimumPairSamples, pairContext, soundKey } from './pairCatalog';

// Precise exceptions for concrete everyday readings that are also found in
// personal names. General preference comes from context and meaning, not
// membership in this set. Check complete strings, never every substring.
const expressions = new Map<string, string>();

function register(reason: string, words: string) {
  for (const word of words.trim().split(/\s+/)) expressions.set(word, reason);
}

register('打扫卫生或保持干净', '清洁 保洁 卫生 环卫 清理 清洗 清扫 洗净 洁净 整洁 清净 净化');
register('对物品或外观的日常描述', '清爽 清新 清凉 清香 光洁 清纯 纯洁 美容 明显');
register('日用品、食物或生活设施', `
  清水 开水 可乐 小米 天平 金表 照明 新房 书包 书信 宝洁 手机 电脑
  白开水 花生米 龙井茶 火龙果 孔明灯 方向盘
`);
register('工作、办事或公共服务', `
  安全 治安 保安 安保 保卫 保健 保存 更新 新增 新建 修建 建设 建立 建仓 建行 开发 开业
  治理 文书 远程 联合 声明 文章 中校 公司
`);
register('时间、方位或数量', '天亮 前方 后方 新年 元旦 心中 一同 水平 平均');
register('日常对话里的常用说法', `
  高兴 满意 中意 可信 达标 达成 健康 大雨 大风 火大 高潮 生平 后生 清高
  心思 风水 你好
`);
register('植物或药材', '金银花 万年青 常青树 向日葵 何首乌');
register('历史上的朝代或时期', '满清 大清 明清');
register('固定名称或专门术语', `
  国旗 国徽 中文 英文 水利 文学 金字塔 金刚石 叶绿素 许愿池 方程式 马拉松 夏令营
`);

// Productive patterns are narrow and anchored: 明天 is a time expression,
// while 天明 and 明朗 have independent readings as names.
function everydayMeaning(text: string): string | undefined {
  const known = expressions.get(text);
  if (known) return known;
  if (/^(?:[今明昨前后每][天日]|[上本下每][周月季]|[东南西北][边侧面部方区站路]|[东西][南北]|城[东西南北里外])$/u.test(text)) {
    return '日期或方位';
  }
  if (/^[一二两三四五六七八九十百千万][个件次天周岁点分秒元米层楼班级页号]$/u.test(text)) {
    return '数量、时间或编号';
  }
  if (/^(?:[供停断通用节][水电气]|[开关][灯门窗]|[洗修开停]车)$/u.test(text)) {
    return '日常生活中的操作';
  }
  if (/^(?:[小中大]学生|[初高]中生)$/u.test(text)) return '学生的学段';
  if (/^[高低](?:水平|质量|标准|收入|效率|速度|温度|强度|密度|年级|海拔|气压|科技|风险|成本|学历|分数)$/u.test(text)) {
    return '对条件、指标或程度的描述';
  }
  if (/^(?:[更太很最][好大小高低快慢远近多少]|好用|[能可]否)$/u.test(text)) {
    return '日常对话里的常用说法';
  }
}

// A few conventional formulas also have established personal readings.
const ambiguous = new Set('可达 周全 焕新 立新 建国 国庆 清秀 清丽 清亮 苏宁 凯悦 大方 大宝'.split(' '));

// Supplemental whole-word readings. A missing entry in the prose sample
// is not proof of a personal reading. Never match a single constituent.
const officeTerms = new Set('传真 邮件 短信 文件 发票 合同 印章 报表 快递'.split(' '));
const descriptions = new Set('敏锐 灵敏 聪敏 机敏 敏捷 天真'.split(' '));
export function competingMeaning(given: string) {
  return officeTerms.has(given) ? 'office' : descriptions.has(given) ? 'description' : undefined;
}

// A short set of easy-to-mishear expressions. Compare both tones exactly,
// never the tone-free keys used for spacing similar names.
const everydaySounds = new Map([
  ['qīng jié', '清洁'], ['bǎo jié', '保洁'], ['wèi shēng', '卫生'],
  ['qīng xǐ', '清洗'], ['gān jìng', '干净'], ['kě lè', '可乐'],
  ['ān quán', '安全'], ['zhào míng', '照明'], ['kāi shuǐ', '开水'],
  ['shēng míng', '声明'], ['jiàn shè', '建设'], ['bǎo ān', '保安'],
]);

type Reading = readonly (Pick<NamingCharacter, 'pinyin'> & Partial<Pick<NamingCharacter, 'tone'>>)[];
const phrasesBySound = new Map<string, string[]>();
for (const word of everydayPhrases()) {
  const key = soundKey(word);
  phrasesBySound.set(key, [...(phrasesBySound.get(key) ?? []), word]);
}

// Require the same character in one slot and the same reading in both.
// Saved names may carry different readings from the current library.
function spokenAlternative(given: string, reading: Reading) {
  const key = soundKey(given);
  const words = phrasesBySound.get(key);
  if (!words) return;
  const [first, last] = [...given];
  const keys = key.split(' ');
  if (!reading.every(({ pinyin, tone }, i) =>
    keys[i].slice(0, -1) === pinyin.trim().normalize('NFC').toLowerCase()
    && (tone === undefined || Number(keys[i].at(-1)) === tone))) return;
  const established = (pairContext.evidence(first, last)?.surnames ?? 0) >= 2 * minimumPairSamples;
  return words.find((word) => {
    if (word === given) return false;
    // For a quantity keep the measured unit itself. Even an established
    // name can evoke a duration. This remains advisory, never a veto.
    if (hasQuantityReading(word)) return word.endsWith(last);
    return !established && (word.startsWith(first) || word.endsWith(last));
  });
}

type NameUsage =
  | { kind: 'phrase'; scope: 'fullName' | 'givenName'; text: string; meaning?: string; conversational?: boolean }
  | { kind: 'sound'; text: string; soundsLike: string }
  | { kind: 'repeated' | 'boundaryRepeat' | 'ambiguous' | 'alternative'; text: string };

export function assessNameUsage(
  surname: string, givenName: string, reading?: Reading, language = readLanguage(surname.trim(), givenName),
): NameUsage | undefined {
  const fullName = surname.trim() + givenName;
  const fullMeaning = fullName !== givenName && everydayMeaning(fullName);
  if (fullMeaning || language.fullPhrase) {
    return { kind: 'phrase', scope: 'fullName', text: fullName, meaning: fullMeaning || undefined };
  }
  const meaning = everydayMeaning(givenName);
  if (meaning || language.givenPhrase) {
    return {
      kind: 'phrase', scope: 'givenName', text: givenName, meaning,
      conversational: !language.writtenPhrase && language.dialogue.phrase,
    };
  }
  if (/^[清洁净纯]{2}$/u.test(givenName)) return { kind: 'repeated', text: givenName };
  const first = [...givenName][0];
  if (first && surname.trim().endsWith(first)) return { kind: 'boundaryRepeat', text: first };
  if (reading?.length === 2 && reading[0].pinyin && reading[1].pinyin) {
    const soundsLike = everydaySounds.get(reading[0].pinyin + ' ' + reading[1].pinyin)
      ?? spokenAlternative(givenName, reading);
    if (soundsLike && givenName !== soundsLike) return { kind: 'sound', text: givenName, soundsLike };
  }
  if (language.alternative) return { kind: 'alternative', text: givenName };
  if (ambiguous.has(givenName)) return { kind: 'ambiguous', text: givenName };
}

export function nameUsageWarning(surname: string, givenName: string, reading?: Reading): string | undefined {
  const usage = assessNameUsage(surname, givenName, reading);
  if (usage?.kind === 'phrase') {
    if (usage.conversational && !usage.meaning) {
      return `“${usage.text}”是聊天中常见的说法，连姓读时可能听起来像日常用语。`;
    }
    if (!usage.meaning) {
      return usage.scope === 'fullName'
        ? `“${usage.text}”连起来像一个完整的词，容易听不出姓和名的分界。`
        : `“${usage.text}”在现代汉语样本中更像普通词语，连着姓氏读一读，留意是否容易听错。`;
    }
    const subject = usage.scope === 'fullName' ? `连姓读作“${usage.text}”` : `“${usage.text}”连读时`;
    return `${subject}，容易让人想到${usage.meaning}。`;
  }
  if (usage?.kind === 'repeated') {
    return `“${usage.text}”两字都强调纯净，连读时意思重复。`;
  }
  if (usage?.kind === 'boundaryRepeat') {
    return `姓氏末尾和名字开头都是“${usage.text}”，连读时容易听成叠字。`;
  }
  if (usage?.kind === 'sound') {
    return `按字库标注的单字读音，“${usage.text}”和“${usage.soundsLike}”同音。`;
  }
  if (usage?.kind === 'alternative') {
    return `“${usage.text}”也能单独成词。试着连姓叫几声，听听是否容易让人先想到词义。`;
  }
}

// A strong competing call is worth mentioning even for a requested name.
// Do not feed this display notice back into the hard filter or score it twice.
export function fullNameWarning(name: Pick<GeneratedName, 'surname' | 'givenName' | 'characters' | 'semanticAssessment'>) {
  const usage = nameUsageWarning(name.surname, name.givenName, name.characters);
  if (usage) return usage;
  const reading = name.semanticAssessment?.wholeMeaning && competingMeaning(name.givenName);
  if (reading === 'office') return `“${name.givenName}”是常见办公用语，单独称呼时容易被听成普通名词。`;
  if (reading === 'description') return `“${name.givenName}”也常用来形容人的特点，建议连姓试读。`;
  const [first, last] = name.characters;
  const call = spokenCall(name.surname, first, last);
  return call && call.strength >= 2 ? call.detail + '。' : undefined;
}

// Reversing an ordinary expression does not by itself make a good name.
// A repeated character at the surname boundary only concerns that order.
export function reversesPhrase(surname: string, first: string, last: string) {
  const rev = last + first;
  const trimmed = surname.trim();
  const fullName = trimmed + rev;
  if (fullName !== rev && everydayMeaning(fullName)) return true;
  if (everydayMeaning(rev)) return true;
  if (isLanguagePhrase(trimmed, rev)) return true;
  return /^[清洁净纯]{2}$/u.test(rev);
}

export type NameUsageKind = NameUsage['kind'];

export function classifyNameUsage(
  surname: string, givenName: string, required: readonly string[], reading?: Reading,
  language = readLanguage(surname.trim(), givenName),
  wholeMeaning = false,
): { priority: 'normal' | 'lower' | 'skip'; kind?: NameUsageKind } {
  const usage = assessNameUsage(surname, givenName, reading, language);
  const competing = wholeMeaning && competingMeaning(givenName);
  if (!usage && !competing) return { priority: 'normal', kind: undefined };
  if (competing !== 'office' && (!usage || usage.kind === 'ambiguous' || usage.kind === 'sound' || usage.kind === 'alternative')) {
    return { priority: 'lower', kind: usage?.kind };
  }
  // Only an explicit request for both characters can override avoidance.
  const requested = required.length === 2 && required[0] !== required[1]
    && required.every((char) => givenName.includes(char));
  return { priority: requested ? 'lower' : 'skip', kind: usage?.kind };
}

export function nameUsagePriority(
  surname: string, givenName: string, required: readonly string[], reading?: Reading,
  language = readLanguage(surname.trim(), givenName),
  wholeMeaning = false,
) {
  return classifyNameUsage(surname, givenName, required, reading, language, wholeMeaning).priority;
}

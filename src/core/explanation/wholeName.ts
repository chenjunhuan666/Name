import { MODERN_AESTHETIC_SCORE, RARITY_LIMITS } from '../../config/namingScore';
import type { ExplanationItem, ExplanationLevel, GeneratedName, NamingCharacter } from '../../types';
import { splitPinyin } from '../naming/phonetic';
import { attestedSound } from '../recommendation/callingContext';
import { conversationExamples, surnameEnding } from '../recommendation/conversation';
import { wordReading } from '../recommendation/dailyOrder';
import { meaningTerms } from '../recommendation/nameContext';
import { NATURAL_REFERENCE, type NaturalnessAssessment } from '../recommendation/naturalness';
import { minimumPairSamples } from '../recommendation/pairCatalog';
import { hasSurnameProfile, surnameFit } from '../recommendation/surnameUsage';
import { usageProfile } from '../recommendation/usageProfile';

function signed(n: number) {
  return (n > 0 ? '+' : '') + n.toFixed(2);
}

// A synonym such as 阳光 for 晖 cannot be used to spell out the character.
function spokenSpelling(c: NamingCharacter, given: string) {
  const terms = meaningTerms(c).filter((term) => term !== given && term.includes(c.char));
  const word = terms.find((term) => term.length === 2) ?? terms.find((term) => term.length === 4);
  return word ? word + '的' + c.char : undefined;
}

function callRhythm([a, b]: GeneratedName['characters']) {
  const given = a.char + b.char;
  if (splitPinyin(a.pinyin).plain === splitPinyin(b.pinyin).plain) {
    return `“${given}”两个字的音节相同，点名时可能听成叠字。`;
  }
  if (a.tone === b.tone) {
    return `“${given}”两个字都是第 ${a.tone} 声，${a.tone === 3 ? '连读时前一个字通常读得像第二声' : '单独叫名时可以听听两字的轻重变化'}。`;
  }
  const ending = b.tone === 1 ? '收在平声，适合把尾音稍微拉长'
    : b.tone === 4 ? '收音干脆，叫人时可以自然停住'
    : b.tone === 2 ? '尾音上扬，和前一个字有明显起伏'
    : '收在第三声，可以试试轻声叫和大声叫时的区别';
  return `家里叫“${given}”时，“${b.char}”${ending}。`;
}

// Weak sound similarities help with trial readings. Only a substantive
// concern about the meaning or usage should replace the main conclusion.
function readingConcern(name: GeneratedName, notes?: NaturalnessAssessment['notes']) {
  const { fullName, givenName, characters: [{ char: a }, { char: b }] } = name;
  const relation = name.semanticAssessment?.roleRelation;
  if (notes?.emphasis) return `“${a}”和“${b}”都在强调相近的寓意，放在一起略显用力。`;
  if (notes?.surname) return `“${fullName}”连读时，姓和名的含义容易连在一起。`;
  if (notes?.expression) return `“${givenName}”在日常表达中也很熟悉，单独听时未必马上会想到人名。`;
  if (notes?.position) return `“${a}”在前、“${b}”在后的用法更接近日常表达，建议连姓试读。`;
  if (notes?.repeated || relation === 'repetitive') return `“${a}”和“${b}”的意思有些重叠。`;
  if (relation === 'conflicting') return `“${a}”和“${b}”表达的方向不太一致。`;
  if (notes?.period) return '相近的用字组合集中在特定年代，听感可能带有明显的年代色彩。';
}

function naturalReading(name: GeneratedName, hasTone: boolean, reading?: NaturalnessAssessment) {
  const { fullName, givenName, characters: [{ char: a }, { char: b }] } = name;
  if (reading?.notes.voice) return reading.notes.voice + '。';
  if (reading?.notes.order) return `“${a}”在前、“${b}”收尾，符合这两个字在其他人名里的搭配习惯。`;
  if (reading && reading.score >= NATURAL_REFERENCE && hasTone) return `“${fullName}”连姓读起来比较自然。`;
  if (reading && reading.affinity < -0.25) return `从其他人名的用字习惯看，“${a}”在前、“${b}”收尾的组合不太常见。`;
  return `试着把“${fullName}”和“${givenName}”分别念一遍，听听两种称呼是否都顺口。`;
}

// Each pair of cards describes the same observation. Only recommendation
// results have the original prior and adjustments required to explain a score.
export function explainWholeName(name: GeneratedName, warning?: string, reading?: NaturalnessAssessment) {
  const { surname, givenName: given, fullName, characters: [first, last] } = name;
  const a = first.char, b = last.char;
  const ordinary: ExplanationItem[] = [], professional: ExplanationItem[] = [];
  function add(id: string, title: string, summary: string, detail: string, evidence: string,
    level: ExplanationLevel = 'info') {
    const item = { section: 'wholeName' as const, title, level };
    ordinary.push({ ...item, id: 'name-' + id, summary, detail });
    professional.push({ ...item, id: 'name-evidence-' + id, summary, detail: evidence });
  }

  const usage = usageProfile(given);
  const examples = conversationExamples(name);
  const intro = examples.find((x) => x.id === 'introduction');
  const roll = examples.find((x) => x.id === 'rollCall');
  const call = examples.find((x) => x.id === 'family');
  const work = examples.find((x) => x.id === 'work');
  const end = surnameEnding(name);
  const hasTone = !!end && name.tones.length === [...surname].length + 2;
  const lastOfSurname = [...surname].at(-1)!;
  const term = wordReading(first, last);
  const phrase = term && `“${given}”也出现在“${term.head}”的释义里，单独叫名时可能先让人想到这个词。`
    + (term.fixed ? '这两个字中至少有一个在这个位置没有其他搭配记录，自动推荐时会避开这一组合。' : '');
  const concern = warning || phrase || readingConcern(name, reading?.notes);
  const score = reading?.score;
  const impression = concern || naturalReading(name, hasTone, reading);
  const practical = warning || phrase ? `先只说“我叫${fullName}”，听听对方能否直接听出是人名。`
    : reading?.notes.emphasis ? `如果想要更含蓄的听感，可以只保留“${a}”或“${b}”中的一个，再比较其他搭配。`
    : concern ? '建议先不解释字义，听听别人会怎样理解这个名字。'
    : usage.reason === 'widespread' || usage.reason === 'reported' ? '读起来熟悉，但如果在意同名，可以再比较使用范围较小的搭配。'
    : intro?.hint || roll?.hint ? '单独叫名和连姓点名的听感有些不同，可以用下面的例句试读。'
    : work?.hint ? `可以用“麻烦${fullName}确认一下”试读，听听同事能否听清名字。`
    : end && !call?.hint ? `从“${fullName}”到家里叫的“${given}”，两种叫法都没有明显的连读冲突。`
    : `也可以单独叫一声“${given}”，听听和叫全名时有什么不同。`;
  const adjustment = reading
    ? `基础 ${reading.prior.toFixed(2)} 分，字序与姓氏搭配 ${signed(reading.pairing)}，语义与连读扣 ${reading.semantic.toFixed(2)}，年代差异扣 ${reading.periodCost.toFixed(2)}。按未舍入值合计，限制在 ${MODERN_AESTHETIC_SCORE.minimum} 至 ${MODERN_AESTHETIC_SCORE.maximum} 分后取整。自然度只计入“现代审美”一项。`
    : '这份记录没有保留整名自然度的计算明细。下方沿用已保存的分数，不依据当前规则补算。';
  add('naturalness', '整名自然度', impression,
    reading ? `自然度 ${score} 分。` + practical
      : '当前记录未保留自然度明细，下方列出可核对的读音和用字。',
    (reading ? `整名自然度 ${score} 分。` : '') + adjustment,
    concern ? 'warning' : score !== undefined && score >= NATURAL_REFERENCE ? 'positive' : 'info');

  const profile = hasSurnameProfile(surname);
  const fit = reading?.familyFit ?? surnameFit(surname, a, b).total;
  const boundary = lastOfSurname + a;
  const cue = intro?.hint || roll?.hint;
  const junction = reading && reading.boundary >= 1 ? `“${boundary}”容易被连起来理解，介绍时可在姓后稍停。`
    : reading?.notes.surname ? `“${surname}”与“${given}”有重复的字形或意象，连起来读时更明显。`
    : !end ? `“${surname}”的完整读音未收录，暂时无法判断姓和名的衔接。`
    : cue ? cue + '。'
    : `“${lastOfSurname}”和“${a}”${splitPinyin(end).initial === splitPinyin(first.pinyin).initial
      ? '起音相近，连读时可听听两个字的分界' : '起音不同，连读时容易分清姓和名'}。`;
  const tendency = !profile ? `“${surname}”缺少独立的姓氏搭配统计，不据此判断好坏。`
    : fit < -0.75 ? `在“${surname}”姓样本里，这两个字较少用在现在的位置。`
    : fit > 0.75 ? `“${a}”在前、“${b}”在后的用法与“${surname}”姓样本较吻合。`
    : reading?.harmony ? '姓和名的意象有关联，表达上有呼应。'
    : '样本中未见这个姓氏对两字位置有明显偏好。';
  const contour = hasTone ? `“${lastOfSurname}”读第 ${name.tones.at(-3)} 声，“${a}”${first.tone === name.tones.at(-3) ? '与它同调' : '读第 ' + first.tone + ' 声'}。` : '';
  add('surname', '姓与名的衔接', junction, contour + tendency,
    tendency + (reading ? `字序关联 ${signed(reading.affinity)}，姓氏协调 ${signed(reading.fit)}。综合调整 ${signed(reading.pairing)} 分，已考虑语义冲突。` : ''),
    reading?.notes.surname ? 'warning' : 'info');

  const sample = usage.supplemental ? `“${given}”的${usage.coverage}。`
    : usage.surnames === undefined ? `“${given}”未收录在搭配样本中。`
    : `“${given}”在样本中搭配过 ${usage.surnames} 个不同的姓氏。`;
  const popularity = usage.hint ? usage.hint + '。' : usage.surnames === undefined
    ? '样本不足，常见程度未知。' : usage.pattern >= 1 ? '两字各自在这个位置都很常用，组合起来容易让人觉得熟悉。'
    : '现有样本没有显示出明显的流行趋势。';
  const scope = usage.surnames === undefined ? '样本少也可能是收录有限。'
    : `主库统计至少出现 ${minimumPairSamples} 次且两字均收录的非叠字双字名。除本名外，“${a}”在前还配过 ${usage.firstPartners} 个尾字，“${b}”收尾还配过 ${usage.lastPartners} 个首字。`;
  add('popularity', '流行程度', sample + popularity, '跨姓数量反映搭配的使用范围，不能换算成全国重名率。',
    scope + '流行趋势参考全国分期统计和部分地区的新生儿数据。跨姓数量不等于同名人数。');

  const knownSound = attestedSound(first, last);
  const alternatives = knownSound ? usage.alternatives : [];
  const other = alternatives[0];
  const harder = name.characters.filter((c) => c.rarity > RARITY_LIMITS.balanced).map((c) => c.char);
  const spelling = other ? `“${given}”和“${other.given}”同音同调，听到名字时可能写成另一种形式。`
    : !knownSound ? '当前读音资料不足，无法可靠比较同音写法。'
    : `现有姓名样本里没有找到“${given}”的其他同音同调写法。`;
  const otherChars = other ? [...other.given] : undefined;
  const clarification = name.characters.flatMap((c, i) =>
    otherChars && otherChars[i] === c.char ? [] : spokenSpelling(c, given) ?? []);
  const writing = harder.length ? `“${harder.join('”“')}”较少见，初次登记时可主动说明写法。`
    : clarification.length ? `口头介绍时可以说“${clarification.join('，')}”。`
    : '可请家人听一遍再写下名字，看看是否容易认错字。';
  const variants = alternatives.slice(0, 3).map((v) => `“${v.given}”（${v.surnames} 个姓氏）`);
  add('distinctiveness', '辨识度与听写', spelling, writing,
    (other ? `样本里同音写法包括${variants.join('、')}。` : '') + '按普通话的音节和声调比较，无法覆盖方言和所有多音字读法。' + writing,
    harder.length || (other && usage.surnames && other.surnames > 2 * usage.surnames) ? 'warning' : 'info');

  const cues = examples.filter((e) => e.hint);
  const family = call?.hint ? call.hint + '。' : warning || phrase ? `单独叫“${given}”时，留意别人先想到的是称呼还是词义。`
    : callRhythm(name.characters);
  const workplace = work?.hint ? work.hint + '。' : name.homophoneAssessment.matches.length
    ? '有普通话近音提示，建议再用家乡话核对。' : other ? '第一次和同事联系时，附上中文写法更便于查找。'
    : roll?.hint ? `老师点名时，${roll.hint}。` : `可以用“你好，我叫${fullName}”试读，听听正常语速下是否需要刻意停顿。`;
  add('everyday', '日常称呼', family, workplace,
    (cues.length ? cues.map((e) => `${e.label}时，${e.hint}。`).join('') : '四种试读场景下未发现额外的连读提示。')
      + '试读提示帮助判断实际使用感受，不另加一项分数。',
    cues.some((e) => e.kind === '容易混听') ? 'warning' : 'info');

  return { ordinary, professional };
}

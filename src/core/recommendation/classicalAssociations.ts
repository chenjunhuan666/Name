import type { GeneratedName } from '../../types';

// Match the selected passage, since another edition or work can give the
// same spelling a different reading. These notes never change the citation.
const people: Record<string, [string, string]> = {
  晋文: ['晋文公', '“晋文”是“晋文公”称谓的一部分。'],
  孔文: ['孔文子', '“孔文”是“孔文子”称谓的一部分。'],
  周文: ['遭周文而得举', '“周文”在这里指周文王。'],
  昭文: ['昭文之鼓琴', '“昭文”是原文中鼓琴者的名字。'],
  昭君: ['昭君不惯', '原句写的是王昭君。'],
  仲谋: ['孙仲谋', '原句中的“仲谋”是孙权的字。'],
};

const readings: Record<string, [string, string]> = {
  乐然: ['乐然后笑', '“然”和下一个字组成“然后”，原句是“乐，然后笑”。'],
  正奇: ['蛾眉正奇绝', '“奇”和后面的“绝”连读，原句用“奇绝”形容蛾眉。'],
  公明: ['在公明明', '这里的“明明”叠用，取“公明”会截开叠词。'],
  明周: ['明周召之迹', '“周”与后面的“召”并列，原句谈的是周、召的事迹。'],
  韵诗: ['险韵诗成', '“韵”与前面的“险”组成“险韵”，原句写诗作成。'],
  心如: ['中心如醉', '“如”引出后面的“醉”，原句写的是心中如醉的感受。'],
  思吟: ['客思吟商', '可以按“客思、吟商”理解，两个字分别落在前后两处。'],
  景如: ['迅景如梭', '“如”引出“梭”的比喻，原句感叹时光匆匆。'],
  君如: ['君如彼何', '“如”与后面的“何”呼应，这里是一句问话。'],
  雨梦: ['云雨梦', '“雨”与前面的“云”相连，取名时可一并读读“云雨梦”。'],
  可盈: ['不可以盈', '原句是“不可以盈”，单取两字会漏掉否定之意。'],
  家满: ['黄四娘家花满蹊', '“家”指黄四娘家，“满”写花开满小路，两字分属不同部分。'],
};

const familiar = new Set([
  '心意', '春意', '天意', '正南', '正北', '正东', '正西', '春夏', '秋冬', '大喜', '风波', '通明',
  '雷雨', '玉佩', '大全', '微波', '舒心', '圣贤', '天寿', '伯乐', '天池', '九江', '牧野', '中田',
]);

export function classicalAssociation({ givenName, classic }: Pick<GeneratedName, 'givenName' | 'classic'>) {
  if (!classic) return;
  const person = people[givenName];
  if (person && classic.text.includes(person[0])) return { kind: '人物', note: person[1] };
  if (givenName === '孔明' || givenName === '宝钗') {
    const figure = givenName === '孔明' ? '诸葛亮的字“孔明”' : '《红楼梦》中的薛宝钗';
    return { kind: '人物', note: '用作人名时，容易让人想到' + figure + '。这层联想与原句分开看。' };
  }
  const reading = readings[givenName];
  if (reading && classic.text.includes(reading[0])) return { kind: '原句', note: reading[1] };
  if (familiar.has(givenName)) {
    return { kind: '常用词或地名', note: '“' + givenName + '”也有固定用法。可以连姓读一遍，听听第一反应是称呼还是词义。' };
  }
}

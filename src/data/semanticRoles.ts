import type {
  NamingCharacter,
  SemanticRole,
  SemanticRoleRelation,
} from '../types';

const ROLE_CHARACTERS: Partial<Record<SemanticRole, string>> = {
  nature: '山岳峰岑川原野云月星秋春风雨雪霁潮波帆',
  virtue: '仁义礼智信德善惠恕敬睦靖宁谨诚哲贤贞',
  aspiration: '志望远达显硕卓越承襄',
  time: '时昼夕晨昕晗旭秋春岁',
  space: '垣域宇宙庭堂圩州甬',
  light: '明昭旭昕晗昀煜焕晖曜景',
  water: '水江河海湖泉溪汀泓淇泊溯潮波',
  plant: '木林森枫楠松柏柳樱梅兰竹菊荻苇蕙菁茗麦稼萌荣',
  jade: '玉瑶琪瑜瑾璟琬珩琦',
  action: '立献踏筑召驭报示育治贺归望思知承溯鸣依',
  number: '一二三四五六七八九十百千万亿兆',
  geography: '州郡省县市京粤浙沪甬圩',
  title: '皇帝侯王公后妃相卿',
  body: '肱肢首目耳口心',
  animal: '犀虎龙凤鸾鹤鸿鹿麟麒',
  fire: '燎炽烈焚焰炎',
  art: '画墨琴棋书诗词歌舞徽',
  sound: '鸣音韵歌语言',
  agriculture: '麦稼禾田谷穗',
};

const ROLE_MEANING_KEYWORDS: Partial<Record<SemanticRole, string[]>> = {
  nature: ['自然', '山', '水岸', '天空', '季节', '风', '雨', '雪'],
  virtue: ['品德', '诚信', '和睦', '谨慎', '恭敬', '善良', '贤'],
  aspiration: ['志向', '理想', '显达', '成就', '远大'],
  time: ['时间', '时序', '白昼', '晨', '早晨', '岁月'],
  space: ['空间', '区域', '城垣', '屋宇', '平地'],
  light: ['光明', '明亮', '照耀', '日光', '朝阳', '初晴'],
  water: ['水', '江', '河', '海', '湖', '泉', '溪', '润泽'],
  plant: ['植物', '草本', '草木', '树', '花', '竹', '麦', '庄稼'],
  jade: ['美玉', '玉石'],
  action: ['动作', '站立', '建立', '表示', '建造', '召唤', '驾驭', '回归'],
  number: ['数量', '一千', '一百', '一万', '一亿'],
  geography: ['地名', '行政区', '地域简称'],
  title: ['爵位', '帝号', '称谓'],
  body: ['身体部位', '手臂'],
  animal: ['动物', '鸟', '兽'],
  fire: ['猛烈燃烧', '火势', '炽烈'],
  art: ['绘画', '书写', '琴', '诗歌', '艺术'],
  sound: ['声音', '鸣声', '言语'],
  agriculture: ['农事', '庄稼', '麦穗'],
};

const ROLE_BITS: Record<SemanticRole, number> = {
  nature: 1 << 0,
  virtue: 1 << 1,
  aspiration: 1 << 2,
  time: 1 << 3,
  space: 1 << 4,
  light: 1 << 5,
  water: 1 << 6,
  plant: 1 << 7,
  jade: 1 << 8,
  action: 1 << 9,
  number: 1 << 10,
  geography: 1 << 11,
  title: 1 << 12,
  body: 1 << 13,
  animal: 1 << 14,
  fire: 1 << 15,
  art: 1 << 16,
  sound: 1 << 17,
  agriculture: 1 << 18,
  abstract: 1 << 19,
};

const B_NATURE = ROLE_BITS.nature;
const B_VIRTUE = ROLE_BITS.virtue;
const B_ASPIRATION = ROLE_BITS.aspiration;
const B_TIME = ROLE_BITS.time;
const B_SPACE = ROLE_BITS.space;
const B_LIGHT = ROLE_BITS.light;
const B_WATER = ROLE_BITS.water;
const B_PLANT = ROLE_BITS.plant;
const B_ACTION = ROLE_BITS.action;
const B_NUMBER = ROLE_BITS.number;
const B_GEOGRAPHY = ROLE_BITS.geography;
const B_TITLE = ROLE_BITS.title;
const B_BODY = ROLE_BITS.body;
const B_ANIMAL = ROLE_BITS.animal;
const B_FIRE = ROLE_BITS.fire;
const B_ART = ROLE_BITS.art;
const B_SOUND = ROLE_BITS.sound;
const B_ABSTRACT = ROLE_BITS.abstract;

const roleCache = new WeakMap<NamingCharacter, SemanticRole[]>();
const maskCache = new WeakMap<readonly SemanticRole[], number>();

export function semanticRoleMask(roles: readonly SemanticRole[]): number {
  let mask = maskCache.get(roles);
  if (mask === undefined) {
    mask = 0;
    for (let i = 0; i < roles.length; i += 1) {
      mask |= ROLE_BITS[roles[i]] ?? 0;
    }
    maskCache.set(roles, mask);
  }
  return mask;
}

export function inferSemanticRoles(character: NamingCharacter): SemanticRole[] {
  const cached = roleCache.get(character);
  if (cached) {
    return cached;
  }
  const roles = new Set<SemanticRole>();
  const meaning = character.meaning.replace(/\s+/g, '');

  for (const [role, characters] of Object.entries(ROLE_CHARACTERS) as [
    SemanticRole,
    string,
  ][]) {
    if (characters.includes(character.char)) {
      roles.add(role);
    }
  }
  for (const [role, keywords] of Object.entries(ROLE_MEANING_KEYWORDS) as [
    SemanticRole,
    string[],
  ][]) {
    if (keywords.some((keyword) => meaning.includes(keyword))) {
      roles.add(role);
    }
  }
  if (character.styleTags.includes('自然')) {
    roles.add('nature');
  }
  if (character.styleTags.some((style) => ['儒雅', '温润'].includes(style))) {
    roles.add('virtue');
  }
  if (roles.size === 0) {
    roles.add('abstract');
  }
  const result = [...roles].sort();
  roleCache.set(character, result);
  return result;
}

export function assessSemanticRoleRelationMask(
  m1: number,
  m2: number,
): SemanticRoleRelation {
  if (
    ((m1 & B_FIRE) && (m2 & (B_PLANT | B_VIRTUE | B_ANIMAL))) ||
    ((m2 & B_FIRE) && (m1 & (B_PLANT | B_VIRTUE | B_ANIMAL))) ||
    ((m1 & B_ANIMAL) && (m2 & B_GEOGRAPHY)) ||
    ((m2 & B_ANIMAL) && (m1 & B_GEOGRAPHY))
  ) {
    return 'conflicting';
  }
  if (
    ((m1 | m2) & (B_NUMBER | B_TITLE | B_BODY)) ||
    ((m1 & B_ACTION) && (m2 & (B_ACTION | B_GEOGRAPHY | B_SPACE))) ||
    ((m2 & B_ACTION) && (m1 & (B_GEOGRAPHY | B_SPACE)))
  ) {
    return 'fragment';
  }
  if (
    ((m1 & B_PLANT) && (m2 & (B_WATER | B_LIGHT | B_NATURE | B_ACTION))) ||
    ((m2 & B_PLANT) && (m1 & (B_WATER | B_LIGHT | B_NATURE | B_ACTION))) ||
    ((m1 & B_WATER) && (m2 & (B_LIGHT | B_NATURE))) ||
    ((m2 & B_WATER) && (m1 & (B_LIGHT | B_NATURE))) ||
    ((m1 & B_ART) && (m2 & (B_ABSTRACT | B_SOUND))) ||
    ((m2 & B_ART) && (m1 & (B_ABSTRACT | B_SOUND))) ||
    ((m1 & B_VIRTUE) && (m2 & (B_VIRTUE | B_ASPIRATION | B_SOUND))) ||
    ((m2 & B_VIRTUE) && (m1 & (B_ASPIRATION | B_SOUND))) ||
    ((m1 & B_TIME) && (m2 & (B_LIGHT | B_ACTION))) ||
    ((m2 & B_TIME) && (m1 & (B_LIGHT | B_ACTION)))
  ) {
    return 'coherent';
  }
  return (m1 & m2 & ~B_ABSTRACT) !== 0 ? 'repetitive' : 'neutral';
}

export function assessSemanticRoleRelation(
  first: readonly SemanticRole[],
  second: readonly SemanticRole[],
): SemanticRoleRelation {
  return assessSemanticRoleRelationMask(
    semanticRoleMask(first),
    semanticRoleMask(second),
  );
}

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { ClassicWork, NamingCharacter } from '../../types';
import { generateNames, generateNamesV2 } from './nameGenerator';

// Independent rule fixtures, not copied from train/validation/holdout labels.
const words = [
  ['清', 'qīng', 1, '水', '清澈明净'], ['扬', 'yáng', 2, '火', '向上舒展'],
  ['景', 'jǐng', 3, '火', '日光景明'], ['和', 'hé', 2, '水', '和谐温厚'],
  ['宁', 'níng', 2, '火', '安宁平和'], ['远', 'yuǎn', 3, '土', '志向远大'],
  ['珍', 'zhēn', 1, '火', '珍贵宝物'], ['香', 'xiāng', 1, '木', '芬芳清香'],
  ['苦', 'kǔ', 3, '木', '痛苦艰辛'], ['难', 'nán', 2, '木', '困苦艰难'],
] as const;
const characters: NamingCharacter[] = words.map(([char, pinyin, tone, element, meaning]) => ({
  char, pinyin, tone, element, meaning, elementConfidence: 0.8, elementBasis: ['独立规则测试'],
  strokes: 10, gender: 'neutral', rarity: 0.2, styleTags: ['清雅'], negative: ['苦', '难'].includes(char),
}));
const classicWorks: ClassicWork[] = [{
  id: 'golden-shijing-qingyang', source: 'shijing', book: '诗经', title: '野有蔓草',
  author: '佚名', lines: ['有美一人，清扬婉兮。'], display: '《诗经·野有蔓草》',
}];
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

describe('姓名 Golden Cases（规则锚点，不代表人工审美共识）', () => {
  it('文化锚点清扬进入 Top 20，显式负面字不出现，输入顺序不改变结果', () => {
    const options = { surname: '陈', characters, classicWorks,
      pronunciations: [{ char: '陈', pinyin: 'chén', tone: 2 as const, strokes: 7 }], limit: 20 };
    const names = generateNames(options);
    expect(names.length).toBeGreaterThan(0);
    expect(names.findIndex(({ givenName }) => givenName === '清扬')).toBeGreaterThanOrEqual(0);
    expect(names.every(({ givenName }) => !/[苦难]/u.test(givenName))).toBe(true);
    const anchor = names.find(({ givenName }) => givenName === '清扬')!;
    expect(anchor.classic).toMatchObject({ level: 'A', workId: 'golden-shijing-qingyang' });
    expect(hash(generateNames(options))).toBe(hash(names));
    expect(hash(generateNames({ ...options, characters: [...characters].reverse() }))).toBe(hash(names));
    expect(names.map(({ givenName, score }) => ({ givenName, score })))
      .toEqual(generateNamesV2(options).map(({ givenName, score }) => ({ givenName, score })));
  });

  it('全名谐音风险史珍香不进入任何结果，同时保留可用候选', () => {
    const names = generateNames({ surname: '史', characters, classicWorks,
      pronunciations: [{ char: '史', pinyin: 'shǐ', tone: 3, strokes: 5 }], limit: 60 });
    expect(names.length).toBeGreaterThan(0);
    expect(names.some(({ fullName }) => fullName === '史珍香')).toBe(false);
    expect(names.every(({ homophoneAssessment }) => homophoneAssessment.safe)).toBe(true);
  });

  it('包含、排除和真实典籍限定与质量锚点同时成立', () => {
    const names = generateNames({ surname: '陈', characters, classicWorks, limit: 20,
      preference: { styles: [], rarityPreference: 'balanced', genderExpression: 'neutral',
        includeCharacters: ['清'], excludeCharacters: ['宁'], classicPreference: 'shijing' } });
    expect(names.map(({ givenName }) => givenName)).toEqual(['清扬']);
    expect(names[0].explanations?.ordinary.some(({ id }) => id === 'name-classic')).toBe(true);
  });
});

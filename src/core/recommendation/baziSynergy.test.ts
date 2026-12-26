import { describe, expect, it } from 'vitest';
import type { GeneratedName } from '../../types';
import { rankEveryday } from './finalRanking';

function mockName(
  givenName: string,
  pinyin: [string, string],
  tones: [1 | 2 | 3 | 4, 1 | 2 | 3 | 4],
  modern: number,
  element: number,
): GeneratedName {
  const [a, b] = [...givenName];
  return {
    id: givenName,
    surname: '陈',
    givenName,
    fullName: '陈' + givenName,
    pinyin: `chén ${pinyin[0]} ${pinyin[1]}`,
    tones: [2, tones[0], tones[1]],
    elements: ['木', '水'],
    characters: [
      {
        char: a,
        pinyin: pinyin[0],
        tone: tones[0],
        element: '木',
        elementConfidence: 0.9,
        elementBasis: ['test'],
        strokes: 8,
        meaning: '清朗',
        gender: 'neutral',
        rarity: 0.1,
        styleTags: ['清雅'],
        negative: false,
      },
      {
        char: b,
        pinyin: pinyin[1],
        tone: tones[1],
        element: '水',
        elementConfidence: 0.9,
        elementBasis: ['test'],
        strokes: 9,
        meaning: '明润',
        gender: 'neutral',
        rarity: 0.1,
        styleTags: ['清雅'],
        negative: false,
      },
    ],
    meaning: `${a}；${b}`,
    styleTags: ['清雅'],
    score: 85,
    scoreBreakdown: {
      element,
      meaning: 88,
      phonetic: 92,
      classic: 0,
      homophone: 100,
      modern,
      shape: 95,
      rarity: 90,
    },
    scoreExplanations: {
      element: '',
      meaning: '',
      phonetic: '',
      classic: '',
      homophone: '',
      modern: '',
      shape: '',
      rarity: '',
    },
    phoneticAssessment: { score: 92, initials: ['ch', 'a', 'b'], finals: ['en', 'a', 'b'], notes: [] },
    homophoneAssessment: { safe: true, score: 100, normalizedFullName: '', matches: [], details: [] },
    recommendation: '',
  };
}

describe('八字首屏五行协同保护', () => {
  it('开启八字倾向时，组内高五行契合名字优先于自然度相近但五行偏低的名字', () => {
    const lowElement = mockName('安宁', ['ān', 'níng'], [1, 2], 91, 52);
    const highElement = mockName('景和', ['jǐng', 'hé'], [3, 2], 90.5, 95);
    const withoutBazi = rankEveryday([lowElement, highElement], undefined, undefined, { hasTendencies: false });
    const withBazi = rankEveryday([lowElement, highElement], undefined, undefined, { hasTendencies: true });

    expect(withoutBazi[0].givenName).toBe('安宁');
    expect(withBazi[0].givenName).toBe('景和');
  });

  it('连三声在精排层不会获得反超平仄错落名字的额外加分，且无八字时不写入 elementAdjustment', () => {
    const varied = {
      ...mockName('清和', ['qīng', 'hé'], [1, 2], 90, 75),
      surname: '李',
      fullName: '李清和',
      pinyin: 'lǐ qīng hé',
      tones: [3, 1, 2] as (1 | 2 | 3 | 4)[],
    };
    const tripleThird = {
      ...mockName('雨海', ['yǔ', 'hǎi'], [3, 3], 90, 75),
      surname: '李',
      fullName: '李雨海',
      pinyin: 'lǐ yǔ hǎi',
      tones: [3, 3, 3] as (1 | 2 | 3 | 4)[],
    };
    const trace = new Map();
    const ranked = rankEveryday([varied, tripleThird], undefined, trace, { hasTendencies: false });

    expect(ranked[0].givenName).toBe('清和');
    expect(trace.get('雨海')?.elementAdjustment).toBeUndefined();
  });
});

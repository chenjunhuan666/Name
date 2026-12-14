import { describe, expect, it } from 'vitest';
import type {
  CharacterPronunciation,
  ElementTendency,
  FiveElement,
  NamingCharacter,
  NamingPreference,
} from '../../../types';
import { selectRetrievalCandidates } from './candidateSelector';
import { generateNamesV3WithDiagnostics } from './index';
import { searchNamePairs } from './pairSearch';

const elements: FiveElement[] = ['木', '火', '土', '金', '水'];
const tendencies: ElementTendency[] = elements.map((element, index) => ({
  element,
  level: (5 - index) as 1 | 2 | 3 | 4 | 5,
  relation: '日主所生',
  weightedPresence: index,
  reason: `${element}测试倾向`,
}));
const pronunciations: CharacterPronunciation[] = [
  { char: '陈', pinyin: 'chén', tone: 2, strokes: 7 },
];
const preference: NamingPreference = {
  styles: ['清雅'],
  rarityPreference: 'distinctive',
  genderExpression: 'neutral',
};

function character(index: number): NamingCharacter {
  const codePoint = 0x4e00 + index;
  const char = String.fromCodePoint(codePoint);
  return {
    char,
    pinyin: `p${index}`,
    tone: ((index % 4) + 1) as 1 | 2 | 3 | 4,
    element: elements[index % elements.length],
    elementConfidence: 0.8,
    elementBasis: ['测试'],
    strokes: 5 + (index % 12),
    meaning: `${char}的正向完整含义`,
    gender: 'neutral',
    rarity: (index % 10) / 10,
    styleTags: index % 3 === 0 ? ['清雅'] : ['简约'],
    negative: false,
  };
}

describe('V3 姓名候选检索', () => {
  it('V2 保底之外为每个桶预留增量配额，后置典籍与探索桶不被挤占', () => {
    const characters = Array.from({ length: 80 }, (_, index) => ({
      ...character(index), element: index < 60 ? '木' as const : '水' as const,
      rarity: index < 60 ? 0.2 : 0.1,
      styleTags: ['清雅'],
    }));
    const classicCharacters = new Set(characters.slice(70).map(({ char }) => char));
    const result = selectRetrievalCandidates({ characters, tendencies, preference,
      classicCharacters, targetCount: 40, legacyFloorCount: 20 });
    expect(result.candidates).toHaveLength(40);
    expect(Object.values(result.assignments).filter((tags) => tags.includes('legacy-floor'))).toHaveLength(20);
    expect(result.quotaUsage).toEqual({
      element: { target: 8, selected: 8 }, style: { target: 5, selected: 5 },
      gender: { target: 2, selected: 2 }, classic: { target: 2, selected: 2 },
      exploration: { target: 3, selected: 3 },
    });
    expect(result.candidates.filter(({ char }) => classicCharacters.has(char)).length).toBeGreaterThanOrEqual(2);
    expect(result.candidates.filter(({ char }) => result.assignments[char].includes('exploration'))
      .every(({ rarity }) => rarity === 0.1)).toBe(true);
  });

  it('全名谐音硬拒绝在 Beam 截断前执行，风险组合不挤掉安全候选', () => {
    const chars = [
      { ...character(0), char: '梅', pinyin: 'méi', tone: 2 as const },
      { ...character(1), char: '雍', pinyin: 'yōng', tone: 1 as const },
      { ...character(2), char: '宁', pinyin: 'níng', tone: 2 as const },
    ].map((item) => ({ ...item, element: '木' as const, rarity: 0, styleTags: ['清雅'], meaning: `${item.char}的正向含义` }));
    // 梅雍命中 given 范围的 meiyong，梅宁不命中；风险组合的异调
    // 粗排奖励高于安全组合，旧实现会让它先占据唯一 Beam 名额。
    const result = searchNamePairs({ surname: '陈', characters: chars,
      pronunciations,
      beamWidthPerFirst: 1, limit: 20, traceGivenNames: ['梅雍', '梅宁'] });
    expect(result.retrievedGivenNames).not.toContain('梅雍');
    expect(result.traces['梅雍']).toMatchObject({ stoppedAt: 'homophone-filter', beamSelected: false });
    expect(result.traces['梅宁']).toMatchObject({ pairEligible: true, beamSelected: true, scored: true });
    expect(result.names.some(({ givenName }) => givenName === '梅宁')).toBe(true);
  });

  it('诊断区分字池丢失且不改变生成结果', () => {
    const chars = Array.from({ length: 12 }, (_, index) => character(index));
    const options = { surname: '陈', characters: chars, pronunciations, limit: 10 };
    const config = { targetCharacterCount: 10, legacyFloorCount: 5, beamWidthPerFirst: 3 };
    const normal = generateNamesV3WithDiagnostics(options, config);
    const traced = generateNamesV3WithDiagnostics(options, { ...config, traceGivenNames: ['不存在', normal.names[0].givenName] });
    expect(traced.names).toEqual(normal.names);
    expect(traced.traces?.['不存在']).toEqual({ stoppedAt: 'character-pool' });
    expect(traced.traces?.[normal.names[0].givenName]).toMatchObject({ stoppedAt: 'returned', finalRank: 1 });
  });

  it('先执行强约束，并在多标签配额中确定性去重和补位', () => {
    const characters = Array.from({ length: 40 }, (_, index) => character(index));
    const required = characters[35].char;
    const excluded = characters[2].char;
    const first = selectRetrievalCandidates({
      characters,
      tendencies,
      preference: {
        ...preference,
        includeCharacters: [required],
        excludeCharacters: [excluded],
      },
      classicCharacters: new Set([characters[31].char, characters[32].char]),
      targetCount: 24,
      legacyFloorCount: 12,
    });
    const reversed = selectRetrievalCandidates({
      characters: [...characters].reverse(),
      tendencies,
      preference: {
        ...preference,
        includeCharacters: [required],
        excludeCharacters: [excluded],
      },
      classicCharacters: new Set([characters[31].char, characters[32].char]),
      targetCount: 24,
      legacyFloorCount: 12,
    });

    expect(first.constraintSatisfied).toBe(true);
    expect(first.candidates).toHaveLength(24);
    expect(first.candidates.map(({ char }) => char)).toEqual(
      reversed.candidates.map(({ char }) => char),
    );
    expect(first.candidates.some(({ char }) => char === required)).toBe(true);
    expect(first.candidates.some(({ char }) => char === excluded)).toBe(false);
    expect(new Set(first.candidates.map(({ char }) => char)).size).toBe(24);
    expect(first.assignments[required]).toContain('included');
    expect(first.quotaUsage.exploration.selected).toBeGreaterThan(0);
    expect(
      Object.keys(first.assignments).every((character) =>
        first.candidates.some(({ char }) => char === character),
      ),
    ).toBe(true);
    expect(
      first.candidates.every(({ char }) =>
        first.assignments[char].some((tag) =>
          ['common', 'distinctive'].includes(tag),
        ),
      ),
    ).toBe(true);
  });

  it('包含字在 hard filter 后不可用时拒绝建立候选池', () => {
    const unsafe = { ...character(0), negative: true };
    const result = selectRetrievalCandidates({
      characters: [unsafe, ...Array.from({ length: 8 }, (_, index) => character(index + 1))],
      tendencies,
      preference: { ...preference, includeCharacters: [unsafe.char] },
      classicCharacters: new Set(),
      targetCount: 8,
      legacyFloorCount: 4,
    });

    expect(result.constraintSatisfied).toBe(false);
    expect(result.missingIncludedCharacters).toEqual([unsafe.char]);
    expect(result.candidates).toEqual([]);
  });

  it('Beam 检索限制完整评分规模并保持输出确定', () => {
    const characters = Array.from({ length: 36 }, (_, index) => character(index));
    const options = {
      surname: '陈',
      characters,
      tendencies,
      pronunciations,
      preference,
      limit: 20,
    };
    const first = generateNamesV3WithDiagnostics(options, {
      targetCharacterCount: 30,
      legacyFloorCount: 12,
      beamWidthPerFirst: 5,
    });
    const second = generateNamesV3WithDiagnostics(options, {
      targetCharacterCount: 30,
      legacyFloorCount: 12,
      beamWidthPerFirst: 5,
    });

    expect(first).toEqual(second);
    expect(first.names.length).toBeGreaterThan(0);
    expect(first.diagnostics.selectedCharacterCount).toBe(30);
    expect(first.diagnostics.fullScoreCandidateCount).toBeLessThanOrEqual(30 * 5);
    expect(first.diagnostics.consideredPairCount).toBeGreaterThan(
      first.diagnostics.fullScoreCandidateCount,
    );
    expect(first.diagnostics.resultSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it('V3 排名模型在放宽单一元素对上限后稳定补足二十个多样候选', () => {
    const characters = Array.from({ length: 40 }, (_, index) => character(index));
    const options = {
      surname: '陈',
      characters,
      tendencies,
      pronunciations,
      preference,
      limit: 20,
    };
    const first = generateNamesV3WithDiagnostics(options, {
      targetCharacterCount: 36,
      legacyFloorCount: 20,
      beamWidthPerFirst: 10,
      rankingModel: 'v3',
    });
    const second = generateNamesV3WithDiagnostics(options, {
      targetCharacterCount: 36,
      legacyFloorCount: 20,
      beamWidthPerFirst: 10,
      rankingModel: 'v3',
    });

    expect(first.names).toHaveLength(20);
    expect(first).toEqual(second);
    expect(new Set(first.names.map(({ givenName }) => [...givenName][0])).size)
      .toBeGreaterThanOrEqual(6);
    expect(new Set(first.names.map(({ givenName }) => [...givenName][1])).size)
      .toBeGreaterThanOrEqual(6);
  });

  it('repair 影子路径仅在字义维度计入角色信号，并稳定返回二十项', () => {
    const characters = Array.from({ length: 40 }, (_, index) => character(index));
    const options = { surname: '陈', characters, tendencies, pronunciations, preference, limit: 20 };
    const config = { targetCharacterCount: 36, legacyFloorCount: 20, beamWidthPerFirst: 10, rankingModel: 'repair' as const };
    const result = generateNamesV3WithDiagnostics(options, config);
    expect(result.names).toHaveLength(20);
    expect(result).toEqual(generateNamesV3WithDiagnostics(options, config));
    expect(result.names.every(({ semanticAssessment }) => semanticAssessment?.semanticRoles)).toBe(true);
  });
});

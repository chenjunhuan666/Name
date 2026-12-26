/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { CharacterPronunciation, ClassicWork, GeneratedName, NamingCharacter, NamingPreference } from '../../types';
import { BAZI_GOLDEN_CASES } from '../bazi/goldenCases';
import { analyzeBazi } from '../bazi/strengthAnalysis';
import { filterCharacters, loadCharacterLibrary } from '../characters/characterRepository';
import { generateNames } from '../naming/nameGenerator';
import { normalizePinyin } from '../naming/phonetic';
import { defaultWeights, weightedScore, weightsFor, type ScoreWeights } from '../scoreWeights';
import { createNameExplanationBundle } from '../explanation';
import { createFavoriteNameRecord } from '../storage/namingPersistence';
import { prepareEverydayPairs } from './everydayPairs';
import { eraPenalty } from './eraContext';
import { callingContext, echoesSurname } from './callingContext';
import { assessConversation, conversationExamples, surnameEnding } from './conversation';
import { compareCandidates } from './compareCandidates';
import { masculineBalance } from './everydayStyle';
import { hasRecordedPair, pairContext, pairUsage, soundKey } from './pairCatalog';
import { surnameFit, surnamePreference } from './surnameUsage';
import { assessNaturalness } from './naturalness';
import { dailyPriority, improvesDailyUse, wordReading } from './dailyOrder';
import { createPairFit } from './pairFit';
import { createPairPool, type PairPool } from './pairPool';
import { assessNameContext, sharedImage } from './nameContext';
import { createStyleWindow, stylePenalty } from './nameSimilarity';
import { alternativeAffinity, collectFavoritePreference, collectStyleExamples, favoriteAffinity, parseStyleExamples } from './favoritePreference';
import { createRecommendationEngine, inspectRecommendations, recommendNames, replayRecommendations,
  type RecommendationRequest } from './index';
import { initialNameFilters, prepareRecommendation, visibleRecommendations } from './presentation';
import { evaluateJudgments, evaluateRecommendations } from './quality';
import { fullNameWarning, nameUsagePriority } from './nameUsage';
import { selectNames } from './selectNames';
import { rankEveryday } from './finalRanking';

let characters: NamingCharacter[];
const pronunciations: CharacterPronunciation[] = [
  { char: '陈', pinyin: 'chén', tone: 2, strokes: 7 },
  { char: '史', pinyin: 'shǐ', tone: 3, strokes: 5 },
  { char: '欧', pinyin: 'ōu', tone: 1 },
  { char: '阳', pinyin: 'yáng', tone: 2 },
];
const preference: NamingPreference = {
  styles: [], rarityPreference: 'balanced', genderExpression: 'masculine',
};
const classical: ClassicWork = {
  id: 'test-poem', source: 'shijing', book: '诗经', title: '野有蔓草',
  lines: ['有美一人，清扬婉兮。'], display: '《诗经·野有蔓草》',
};

beforeAll(async () => {
  const raw = readFileSync(new URL('../../../public/data/characters/recommended-v2.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => JSON.parse(raw) }));
  try {
    characters = await loadCharacterLibrary();
  } finally {
    vi.unstubAllGlobals();
  }
});

function request(gender: 'male' | 'female' = 'male') {
  return {
    surname: '陈',
    characters: filterCharacters(characters, { gender, maxRarity: 0.5 }),
    tendencies: analyzeBazi(BAZI_GOLDEN_CASES[0].bazi).namingTendencies,
    pronunciations,
    preference: {
      ...preference,
      genderExpression: gender === 'male' ? 'masculine' as const : 'feminine' as const,
    },
  };
}

// Only modern, its explanation and the derived total may differ from V2.
function checkRescored(actual: GeneratedName, original: GeneratedName) {
  const modern = actual.scoreBreakdown.modern!;
  expect(modern).toBeGreaterThanOrEqual(30);
  expect(modern).toBeLessThanOrEqual(100);
  expect(actual.scoreExplanations.modern).toContain('全名');
  const scores = { ...original.scoreBreakdown, modern };
  const expected = {
    ...original, scoreBreakdown: scores, score: weightedScore(scores),
    scoreExplanations: { ...original.scoreExplanations, modern: actual.scoreExplanations.modern },
  };
  const evidence = assessNaturalness(original);
  expect(evidence.score).toBe(modern);
  expect(actual).toEqual({ ...expected, explanations: createNameExplanationBundle(expected, evidence) });
}

// Reference path for checking lazy selection against scoring every eligible pair.
function scoreAll(pool: PairPool) {
  return pool.candidates.flatMap((pair) => {
    const score = pool.evaluate(pair);
    if (score === undefined) return [];
    if (score > pair.upperBound) throw new Error('搭配得分超过预估上限');
    return [{ ...pair, upperBound: score }];
  }).sort((a, b) => b.upperBound - a.upperBound || a.order - b.order);
}

describe('推荐结果的整名解读', () => {
  it('复姓末字缺音时初筛和评分都不跨字连读，末字已知时仍计算连读', () => {
    const readings: CharacterPronunciation[] = [{ char: '李', pinyin: 'lǐ', tone: 3 }];
    const pair = ['美', '雨'].map((value) => characters.find(({ char }) => value === char)!);
    const upper = (pronunciations: CharacterPronunciation[]) => {
      const pool = createPairPool({ surname: '李𠮷', characters: pair, pronunciations, synergyOrder: true }, 'combined');
      pool.add(pair[0], pair[1]);
      return pool.finish().candidates[0].upperBound;
    };
    expect(upper(readings)).toBe(upper([]));
    const read = (surname: string) =>
      replayRecommendations({ surname, characters: pair, pronunciations: readings }, ['美雨']).names[0];
    expect(read('李𠮷')).toMatchObject({ tones: [3, 3], scoreBreakdown: { phonetic: 96 } });
    expect(read('𠮷李')).toMatchObject({ tones: [3, 3, 3], scoreBreakdown: { phonetic: 88 } });
  });

  it.each(['司馬', '馬司'])('质量页和推荐引擎对缺失读音的复姓 %s 使用同一末字', (surname) => {
    const filters = { ...initialNameFilters, gender: 'male' as const, style: '儒雅' as const };
    const readings: CharacterPronunciation[] = [{ char: '司', pinyin: 'sī', tone: 1 }];
    const input = prepareRecommendation({ characters, pronunciations: readings, classicWorks: [] }, surname, undefined, filters);
    const result = inspectRecommendations(input);
    expect(result.names).toHaveLength(60);
    expect(evaluateRecommendations(input, result, filters).violations).toEqual([]);
  });

  it.each([['诸葛', '美雨'], ['宰父', '秉奇']])('%s%s 的三个连续上声按一段解释并保留音律分', (surname, given) => {
    const [name] = replayRecommendations({ surname, characters, pronunciations }, [given]).names;
    expect(name.scoreBreakdown.phonetic).toBe(92);
    expect(name.scoreExplanations.phonetic).toContain('连续 3 个上声');
    expect(name.scoreExplanations.phonetic).not.toContain('阳平接上声');
  });

  it('按炔姓第四声展示并计算连姓音律', () => {
    const result = replayRecommendations({
      surname: '炔', characters, pronunciations: [{ char: '炔', pinyin: 'guì', tone: 4, strokes: 8 }],
    }, ['清和']);
    expect(result.names[0]).toMatchObject({
      fullName: '炔清和', pinyin: 'guì qīng hé', tones: [4, 1, 2], scoreBreakdown: { phonetic: 100 },
    });
  });

  it('宰父美雨按四个上声音节解释变调，保留原音律分', () => {
    const [name] = replayRecommendations({ surname: '宰父', characters, pronunciations }, ['美雨']).names;
    expect(name).toMatchObject({
      pinyin: 'zǎi fǔ měi yǔ', tones: [3, 3, 3, 3], scoreBreakdown: { phonetic: 88 },
    });
    expect(name.scoreExplanations.phonetic).toContain('连续 4 个音节均为上声');
    expect(name.explanations?.ordinary.find(({ id }) => id === 'name-phonetic')?.detail)
      .toBe(name.scoreExplanations.phonetic);
  });

  it.each(['AB', '陈1', '李 张', '甲乙丙', '  ', '䷀', '林䷿', '𠮷欧阳'])('拒绝绕过表单的无效姓氏 %s', (surname) => {
    const options = { ...request(), surname };
    expect(recommendNames(options).names).toEqual([]);
    expect(recommendNames(options, 'combined').names).toEqual([]);
    expect(generateNames(options)).toEqual([]);
  });

  function preview(given: string, surname = '陈') {
    const { names } = recommendNames({
      surname, pronunciations, characters: characters.filter((c) => given.includes(c.char)),
      preference: { ...preference, genderExpression: 'neutral', includeCharacters: [...given] },
    }, 'combined');
    const name = names.find((n) => n.givenName === given)!;
    expect(name?.explanations).toBeDefined();
    return name;
  }

  it.each(['𠮷', '𠮷田', '欧阳'])('按汉字个数校验扩展字和复姓 %s', (surname) => {
    expect(preview('思远', surname).fullName).toBe(surname + '思远');
  });

  it('两种模式共用五个结论，专业依据来自推荐时的自然度，八项评分保持独立', () => {
    const name = preview('思远');
    const { ordinary, professional } = name.explanations!;
    const primary = ordinary.filter((i) => i.section === 'wholeName');
    expect(primary.map((i) => i.id)).toEqual([
      'name-naturalness', 'name-surname', 'name-popularity', 'name-distinctiveness', 'name-everyday',
    ]);
    expect(professional.filter((i) => i.section === 'wholeName').map((i) => i.summary))
      .toEqual(primary.map((i) => i.summary));
    expect(professional[0].detail).toContain(`整名自然度 ${name.scoreBreakdown.modern} 分`);
    expect(professional[0].detail).toContain('语义与连读扣');
    expect(professional.filter((i) => i.id.startsWith('name-score-'))).toHaveLength(8);
    expect(professional.find((i) => i.id === 'name-score-meaning')?.detail).toContain('单字平均分');
    expect(JSON.stringify(name.explanations)).not.toMatch(/启发式|正向准入|Phase \d|V\d/);
    expect(primary[2].summary).toContain(`${pairUsage().describe('思远').surnames} 个不同的姓氏`);
    expect(primary[2].summary).toContain('使用很广');
    expect(primary[2].detail).toContain('不能换算成全国重名率');
  });

  it('区分日常用语、寓意用力和同音异字，不拿释义中的近义词教人写字', () => {
    const phrase = preview('清洁');
    expect(phrase.explanations!.ordinary[0]).toMatchObject({ level: 'warning', summary: fullNameWarning(phrase) });
    expect(preview('冠雄').explanations!.ordinary[0].summary).toContain('略显用力');
    expect(preview('甘霖').explanations!.ordinary[0].summary).toContain('释义');
    expect(preview('思言').explanations!.ordinary[3].summary).toContain('思妍');
    const { ordinary } = preview('仲晖').explanations!;
    expect(ordinary[2].summary).toContain('补充样本');
    expect(ordinary[3].detail).not.toContain('阳光的晖');
  });

  it('复姓从最后一个字接到名首，缺少姓氏读音时不猜读法', () => {
    expect(preview('辰安').explanations!.ordinary[1].summary).toContain('姓尾和名首的音节相同');
    expect(preview('思远', '欧阳').explanations!.ordinary[1].detail).toContain('“阳”读第 2 声');
    expect(preview('思远', '未').explanations!.ordinary[1].summary).toContain('读音未收录');
  });
});

describe('日常推荐的最终比较', () => {
  it('字义例词、语料和独立搭配共同判断固定词，单字补全和自动回退都不能重新推荐', () => {
    const input = request();
    const pair = [...'甘霖'].map((c) => characters.find(({ char }) => char === c)!) as GeneratedName['characters'];
    expect(wordReading(...pair)).toMatchObject({ fixed: true });
    expect(wordReading(pair[0], { ...pair[1], meaning: '久下的雨' })).toBeUndefined();
    const options = { ...input, characters: [...pair, ...input.characters.filter((c) => !'甘霖'.includes(c.char))] };
    for (const mode of ['everyday', 'combined'] as const) {
      for (const givenName of ['甘霖', '思远']) {
        for (const includeCharacters of [[], [givenName[0]], [givenName[1]]]) {
          const result = recommendNames({ ...options, preference: { ...preference, includeCharacters } }, mode);
          expect(result.names.map((n) => n.givenName)).not.toContain(givenName);
        }
        const explicit = recommendNames({ ...options, preference: { ...preference, includeCharacters: [...givenName] } }, mode);
        const found = explicit.names.find((n) => n.givenName === givenName);
        expect(found).toBeDefined();
        if (givenName === '甘霖') expect(found!.explanations!.ordinary[0].summary).toContain('自动推荐时会避开');
      }
    }
    const only = recommendNames({ ...options, preference: { ...preference, includeCharacters: ['甘'] } });
    expect(only.source).toBe('everyday');
    expect(only.names).toHaveLength(0);
  });

  it('自然度接近时优先降低明显的用语、混听和流行压力，小差异不能抵消搭配不足', () => {
    const good = { order: 90, familiarity: 0, wording: 0, calling: 0, spelling: 0, support: 1, usageCost: 0 };
    const weaker = { ...good, order: 88 };
    expect(improvesDailyUse({ ...weaker, familiarity: 3 }, good, -1)).toBe(true);
    expect(improvesDailyUse({ ...weaker, familiarity: 3 }, good, -2)).toBe(false);
    expect(improvesDailyUse({ ...weaker, usageCost: 4 }, good, -2)).toBe(true);
    expect(improvesDailyUse({ ...weaker, usageCost: 0.5 }, good, 0)).toBe(false);
    expect(improvesDailyUse(weaker, good, 2)).toBe(true);
    expect(improvesDailyUse({ ...weaker, familiarity: 3 }, { ...good, support: 0 }, 0)).toBe(false);
    expect(improvesDailyUse({ ...weaker, familiarity: 3 }, { ...good, spelling: 1 }, 0)).toBe(false);
    const reliable = { ...weaker, familiarity: 3, contemporary: 0.5, backing: 1, mismatch: 0, rare: 0.2 };
    const alternative = { ...reliable, familiarity: 0, order: 91 };
    expect(improvesDailyUse(reliable, alternative, 0)).toBe(true);
    expect(improvesDailyUse(reliable, { ...alternative, backing: 0.6 }, 0)).toBe(false);
    expect(improvesDailyUse(reliable, { ...alternative, contemporary: 0 }, 1)).toBe(false);
    expect(improvesDailyUse(reliable, { ...alternative, mismatch: 1 }, 1)).toBe(false);
    expect(improvesDailyUse(reliable, { ...alternative, rare: 0.6 }, 1)).toBe(false);
    expect(improvesDailyUse(reliable, alternative, -1)).toBe(false);
  });

  it('实际推荐使用相同的入选分和读音间隔，试读与同音成本可以逐项复算', () => {
    const input = request();
    const result = inspectRecommendations(input);
    const control = createRecommendationEngine({ ...result.diagnostics.config, dailyOrder: false }).recommend(input);
    const byGiven = new Map(result.diagnostics.rows.map((r) => [r.givenName, r.final!]));
    for (const name of result.names) {
      const prior = byGiven.get(name.givenName)!;
      const { from, ...signals } = prior.daily!;
      expect(control.names[from - 1].scoreBreakdown).toEqual(name.scoreBreakdown);
      expect(control.names[from - 1].givenName).toBe(name.givenName);
      expect(signals).toEqual(dailyPriority(name, prior, false, 'supported', 'masculine'));
      expect(signals.usageCost).toBe(Math.max(signals.wording, signals.spelling, signals.calling));
    }
    expect(evaluateRecommendations(input, result, initialNameFilters).violations).toEqual([]);
    result.diagnostics.rows[0].final!.daily!.order++;
    expect(evaluateRecommendations(input, result, initialNameFilters).violations.join()).toContain('日常使用');
    result.diagnostics.rows[0].final = undefined;
    expect(evaluateRecommendations(input, result, initialNameFilters).violations.join()).toContain('缺少日常使用比较记录');
  });
});

describe('日常搭配', () => {
  it('日常搭配在五至十个姓氏间逐步增加正向加分，不重复调整自由组合或负向证据', () => {
    const automatic = createPairFit('neutral', [], true);
    const classic = createPairFit('neutral', [], false);
    const examples = [...pairContext.entries()];
    for (const [count, weight] of [[5, 0.5], [8, 0.8], [10, 1]]) {
      const [[a, b]] = examples.find(([[first, last], n]) =>
        n === count && pairContext.evidence(first, last)?.strength === 1)!;
      expect(automatic(a, b, 1)).toBeCloseTo(2 + weight - eraPenalty(a, b, [], 1));
      expect(automatic(a, b, -1)).toBeCloseTo(1 - eraPenalty(a, b, []));
      expect(automatic(a, b)).toBeCloseTo(2.4 - eraPenalty(a, b, []));
      expect(classic(a, b, 1)).toBe(3);
      expect(createPairFit('neutral', [a], true)(a, b, 1)).toBeCloseTo(3 - eraPenalty(a, b, [a]));
    }
  });

  it('年代只微调自动选名，不影响古典风格、指定典籍和两个字的预览', () => {
    const base = request();
    const options = {
      ...base, characters: base.characters.filter(({ char }) => '清扬'.includes(char)),
      classicWorks: [classical],
    };
    function priority(extra: Partial<NamingPreference>) {
      const pool = prepareEverydayPairs({ ...options, preference: { ...base.preference, ...extra } });
      const pair = pool.candidates.find(({ first }) => first.char === '清')!;
      const detail = pool.details!(pair)!;
      if (extra.classicPreference || extra.styles || extra.includeCharacters?.length === 2) {
        expect(detail.naturalnessCost).toBe(0);
      }
      // Isolate the age term already paid in the initial upper bound.
      return detail.priority + detail.naturalnessCost + detail.distinctCost;
    }
    const original = priority({ styles: ['古典'] });
    expect(priority({ classicPreference: 'shijing' })).toBeCloseTo(original);
    expect(priority({ includeCharacters: ['清', '扬'] })).toBeCloseTo(original);
    const strength = pairContext.evidence('清', '扬')!.strength;
    expect(priority({})).toBeCloseTo(original - eraPenalty('清', '扬', [], strength));
    expect(priority({ includeCharacters: ['清'] })).toBeCloseTo(original - eraPenalty('清', '扬', ['清']));
  });

  it('按需评估与全量计算结果一致，每个搭配至多评估一次', () => {
    const options = request();
    const pool = prepareEverydayPairs(options);
    const evaluate = vi.fn(pool.evaluate);
    const selected = selectNames({ ...pool, evaluate }, options, 60);
    const evaluated = evaluate.mock.calls.map(([pair]) => pair.order);
    expect(evaluated.length).toBeLessThan(pool.candidates.length);
    expect(new Set(evaluated).size).toBe(evaluated.length);
    const exhaustive: PairPool = {
      candidates: scoreAll(pool), evaluate: (pair) => pair.upperBound,
    };
    expect(selected).toEqual(selectNames(exhaustive, options, 60));
  });

  it('实际优先级相同时按原顺序决胜，硬过滤失败不占用名额', () => {
    const options = request();
    const byChar = new Map(characters.map((item) => [item.char, item]));
    const pool: PairPool = {
      candidates: ['珍香', '安宁', '书恒'].map(([first, last], i) => ({
        first: byChar.get(first)!, last: byChar.get(last)!, upperBound: 12 - i, order: 2 - i,
      })),
      evaluate: (pair) => pair.order === 2 ? 12 : 10,
    };
    const selected = selectNames(pool, { ...options, surname: '史' }, 1);
    expect(selected.map((item) => item.givenName)).toEqual(['书恒']);
  });

  it('同一四柱能跨五行搭配，前十个名字的读音错开，输入逆序不改变推荐顺序', () => {
    const options = request();
    const { names, source } = recommendNames(options);
    expect(source).toBe('everyday');
    expect(names).toHaveLength(60);
    expect(names.some(({ elements }) => new Set(elements).size > 1)).toBe(true);
    expect(names.every(({ homophoneAssessment }) => homophoneAssessment.safe)).toBe(true);
    const sounds = names.map((name) => name.characters.map(({ pinyin }) => normalizePinyin(pinyin)));
    expect(new Set(sounds.slice(0, 10).flat()).size).toBe(20);
    const positions = new Map<string, number[]>();
    sounds.forEach((pair, index) => {
      for (const sound of new Set(pair)) {
        const previous = positions.get(sound) ?? [];
        if (previous.length) expect(index - previous.at(-1)!).toBeGreaterThanOrEqual(10);
        expect(previous.length).toBeLessThan(3);
        positions.set(sound, [...previous, index]);
      }
    });
    expect(new Set(sounds.map((pair) => [...pair].sort().join('-'))).size).toBe(names.length);
    expect(recommendNames({ ...options, characters: [...options.characters].reverse() }).names)
      .toEqual(names);
    const female = recommendNames(request('female')).names;
    expect(female).toHaveLength(60);
    expect(female.slice(0, 10).map((name) => name.givenName))
      .not.toEqual(names.slice(0, 10).map((name) => name.givenName));
  });

  it('日常搭配和自由组合均按名首字整批去重，复姓、重排和指定字都遵循同一规则', () => {
    const base = request();
    for (const mode of ['everyday', 'combined'] as const) {
      for (const surname of ['陈', '欧阳']) {
        const { names } = recommendNames({ ...base, surname }, mode);
        expect(names).toHaveLength(60);
        expect(new Set(names.map(({ characters: [first] }) => first.char)).size).toBe(60);
      }
      const fixed = recommendNames({ ...base, preference: { ...preference, includeCharacters: ['冠'] } }, mode);
      expect(fixed.names.filter(({ givenName }) => givenName.startsWith('冠')).length).toBeGreaterThan(1);
    }
  });

  it('已入选的名首字整批只用一次，名尾字仍可在相隔十个位置后复用', () => {
    const options = request();
    const chars = new Map(options.characters.map((item) => [item.char, item]));
    const pairs = '书恒 书明 永恒 安宁 景然 知远 晓航 焕新 雨轩 尚清 翰林 天悦'.split(' ');
    const ranked: PairPool = {
      candidates: pairs.map(([first, last], i) => ({
        first: chars.get(first)!, last: chars.get(last)!, upperBound: 100 - i, order: i,
      })),
      evaluate: (pair) => pair.upperBound,
    };
    const selected = selectNames(ranked, options, 11).map(({ givenName }) => givenName);
    expect(selected).toEqual(['书恒', ...pairs.slice(3), '永恒']);
    // An equally viable new ending gets a chance after the ten-slot gap.
    // The former winner stays eligible in the following slot.
    const candidates = ranked.candidates.map((pair) => pair.first.char === '永' ? { ...pair, upperBound: 88 } : pair);
    candidates.push({ first: chars.get('秉')!, last: chars.get('谦')!, upperBound: 85.5, order: pairs.length });
    const competing = { ...ranked, candidates: candidates.sort((a, b) => b.upperBound - a.upperBound) };
    const tail = selectNames(competing, options, 12).slice(10).map((name) => name.givenName);
    expect(tail).toEqual(['秉谦', '永恒']);
    const original = selectNames(competing, options, 12, { maxVerified: 12, accept: () => true });
    expect(original.slice(10).map((name) => name.givenName)).toEqual(['永恒', '秉谦']);
    expect(selectNames(ranked, options, 5).map(({ givenName }) => givenName)).toEqual(selected.slice(0, 5));
    const filtered = selectNames(ranked, options, 1, {
      maxVerified: 2, accept: (_, name) => name.givenName !== '书恒',
    });
    expect(filtered[0]?.givenName).toBe('书明');
  });

  it('仅在接近的候选间错开相似意象，未通过核验的名字不占用风格位置', () => {
    const options = request('female');
    const chars = new Map(options.characters.map((item) => [item.char, item]));
    function pool(gap: number): PairPool {
      return {
        candidates: ['思瑶', '奕璇', '晓晴'].map(([first, last], order) => ({
          first: chars.get(first)!, last: chars.get(last)!, upperBound: 12 - gap * order, order,
        })),
        evaluate: (pair) => pair.upperBound,
      };
    }
    const names = selectNames(pool(0.1), options, 3);
    expect(names.map((name) => name.givenName)).toEqual(['思瑶', '晓晴', '奕璇']);
    expect(selectNames(pool(0.1), options, 2)).toEqual(names.slice(0, 2));
    expect(selectNames(pool(2), options, 3)).toEqual([names[0], names[2], names[1]]);
    expect(selectNames(pool(0.1), options, 3, {
      maxVerified: 3, sortAfterSelection: true, accept: () => true,
    })).toEqual([names[0], names[2], names[1]]);
    const filtered = selectNames(pool(0.1), options, 1, {
      maxVerified: 2, accept: (_, name) => name.givenName !== '思瑶',
    });
    expect(filtered).toEqual([names[2]]);

    const window = createStyleWindow(new Set(), 2);
    const candidate = pool(0.1).candidates[1];
    window.accept(names[0]);
    const initial = window.penalty(candidate);
    expect(initial).toBeGreaterThan(0);
    expect(initial).toBeLessThanOrEqual(1);
    window.accept(names[0]);
    expect(window.penalty(candidate)).toBe(initial);
    window.accept(names[1]);
    window.accept(names[1]);
    expect(window.penalty(candidate)).toBe(0);
  });

  it('按不同的已选名字统计完整释义，跨字位计数，滚出窗口后恢复', () => {
    const options = request('female');
    const chars = new Map(options.characters.map((item) => [item.char, item]));
    const [a, b, c] = ['思瑶', '奕璇', '晓晴'].map(([first, last]) =>
      generateNames({ ...options, characters: [chars.get(first)!, chars.get(last)!] })
        .find(({ givenName }) => givenName === first + last)!);
    const candidate = {
      first: { ...chars.get('琳')!, meaning: '美玉、首饰、美玉' }, last: chars.get('雅')!, order: 0, upperBound: 10,
    };
    const window = createStyleWindow(new Set(), 2);
    expect(window.penalty(candidate)).toBe(0);
    window.accept(a);
    expect(window.penalty(candidate)).toBe(1);
    window.accept(b);
    expect(window.penalty(candidate)).toBe(2);
    window.accept(c);
    expect(window.penalty(candidate)).toBe(1);
    window.accept(c);
    expect(window.penalty(candidate)).toBeLessThan(1);

    const fixed = createStyleWindow(new Set(['琳']), 2);
    fixed.accept(a);
    fixed.accept(b);
    expect(fixed.penalty(candidate)).toBeLessThanOrEqual(0.5);
    const classic = createStyleWindow(new Set(), 2, false);
    classic.accept(a);
    classic.accept(b);
    expect(classic.penalty(candidate)).toBeLessThanOrEqual(1);
  });

  it('整名比较区分惯用搭配与标签巧合，指定的字不参与比较', () => {
    const chars = new Map(characters.map((item) => [item.char, item]));
    function compare([a, b]: string, [c, d]: string, fixed = '') {
      return stylePenalty({ first: chars.get(a)!, last: chars.get(b)! },
        [chars.get(c)!, chars.get(d)!], new Set(fixed));
    }
    expect(compare('尚斌', '承亮')).toBeGreaterThan(0);
    expect(compare('思瑶', '奕璇')).toBeGreaterThan(compare('思瑶', '晓晴'));
    expect(compare('思瑶', '佩琳')).toBeCloseTo(compare('佩琳', '思瑶'));
    expect(compare('思瑶', '思远', '思')).toBe(0);
    expect(compare('思瑶', '思璇', '思')).toBeGreaterThan(0);
    expect(compare('思瑶', '璇思', '思')).toBe(compare('思瑶', '思璇', '思'));
    expect(compare('思瑶', '瑶思', '思瑶')).toBe(0);
    const left = chars.get('瑶')!;
    const right = { ...chars.get('晴')!, radical: left.radical, styleTags: left.styleTags };
    expect(sharedImage(left, right)).toBe(0);
  });

  it('排除首选中的字不改变其余搭配之间的基础顺序', () => {
    const options = request();
    const ranked = scoreAll(prepareEverydayPairs(options));
    const excluded = ranked[0].first.char;
    const filtered = scoreAll(prepareEverydayPairs({
      ...options, preference: { ...preference, excludeCharacters: [excluded] },
    }));
    const remaining = ranked.filter(({ first, last }) => first.char !== excluded && last.char !== excluded);
    expect(filtered.map(({ first, last }) => first.char + last.char))
      .toEqual(remaining.map(({ first, last }) => first.char + last.char));
  });

  it('有双重含义的搭配和相同释义降低优先级，仍可指定包含两个字', () => {
    const chars = new Map(characters.map((item) => [item.char, item]));
    expect(nameUsagePriority('陈', '可达', [])).toBe('lower');
    expect(assessNameContext('陈', chars.get('宝')!, chars.get('珠')!).redundancy).toBeGreaterThan(0);
    const result = recommendNames({
      ...request(), preference: { ...preference, includeCharacters: ['可', '达'] },
    });
    expect(result.source).toBe('everyday');
    expect(result.names.map(({ givenName }) => givenName)).toContain('可达');
  });

  it('指定典籍时只在对应作品内比较出处等级，不被其他书的连续匹配遮住', () => {
    const works: ClassicWork[] = [
      { ...classical, id: 'other', source: 'tang', lines: ['清扬'] },
      { ...classical, lines: ['清风扬'] },
    ];
    const options = {
      ...request(), characters: characters.filter(({ char }) => '清扬'.includes(char)),
      classicWorks: works, preference: { ...preference, classicPreference: 'shijing' as const },
    };
    for (const mode of ['everyday', 'combined'] as const) {
      const { names, source } = recommendNames(options, mode);
      expect(source).toBe(mode);
      expect(names[0]).toMatchObject({ givenName: '清扬', classic: { source: 'shijing', level: 'B' } });
    }
    expect(recommendNames({ ...options, classicWorks: [works[0]] }).names).toEqual([]);
  });

  it('不限典籍时，增加引文只改变相关候选的评分与解释，不改变推荐顺序', () => {
    const options = { ...request(), limit: 12 };
    const before = recommendNames(options).names;
    const givenName = before[8].givenName;
    const after = recommendNames({ ...options, classicWorks: [{ ...classical, lines: [givenName] }] }).names;
    expect(after.map((name) => name.id)).toEqual(before.map((name) => name.id));
    expect(after[8].scoreBreakdown.classic).toBe(100);
    expect(after[8].score).toBeGreaterThan(before[8].score);
    expect(after[8].explanations?.ordinary.some(({ id }) => id === 'name-classic')).toBe(true);
  });

  it('自定义权重在入选之前生效，恢复默认后保留原排序、分数和解释', () => {
    const options = { ...request(), limit: 5 };
    const before = recommendNames(options).names;
    const given = before[1].givenName;
    const cited = { ...options, classicWorks: [{ ...classical, lines: [given] }], limit: 1 };
    const scoreWeights = { ...defaultWeights, classic: 65, element: 0, meaning: 0, rarity: 0, shape: 0 };
    const [winner] = recommendNames({ ...cited, scoreWeights }).names;
    expect(winner.givenName).toBe(given);
    expect(winner.scoreBreakdown.classic).toBe(100);
    expect(weightsFor(winner)).toEqual(scoreWeights);
    expect(winner.explanations?.professional.find(({ id }) => id === 'name-score-classic')?.summary).toContain('65%');
    expect(recommendNames({ ...options, scoreWeights: defaultWeights }).names).toEqual(before);
    expect(recommendNames(cited).names[0].id).toBe(before[0].id);
  });

  it('音律设为 100% 时两种模式、双字预览和自动回退用同一口径，仍执行硬性过滤', () => {
    const scoreWeights = Object.fromEntries(Object.keys(defaultWeights)
      .map((key) => [key, key === 'phonetic' ? 100 : 0])) as ScoreWeights;
    const base = { ...request(), scoreWeights };
    for (const mode of ['everyday', 'combined'] as const) {
      for (const includeCharacters of [[], ['大', '火']]) {
        const { names, source } = recommendNames({ ...base, preference: { ...preference, includeCharacters } }, mode);
        expect(names.length).toBeGreaterThan(0);
        if (includeCharacters.length) expect(source).toBe('combined');
        expect(names.every((name) => name.score === name.scoreBreakdown.phonetic)).toBe(true);
        expect(names.every((name) => weightsFor(name).phonetic === 100)).toBe(true);
        const items = names[0].explanations!.professional;
        expect(items.find((i) => i.id === 'name-score-phonetic')?.summary).toContain('权重 100%');
        expect(items.find((i) => i.id === 'name-score-modern')?.summary).toContain('权重 0%');
        if (source === 'combined') expect(names.every((name, i) => !i || names[i - 1].score >= name.score)).toBe(true);
      }
      const blocked = recommendNames({ ...base, surname: '史',
        characters: characters.filter(({ char }) => '珍香'.includes(char)) }, mode);
      expect(blocked.names.map((name) => name.fullName)).not.toContain('史珍香');
    }
  });

  it('指定用字可反复出现，服从排除、复姓读音和显式典籍限制', () => {
    const options = {
      ...request(), surname: ' 欧阳 ', limit: 12,
      preference: { ...preference, includeCharacters: ['清'], excludeCharacters: ['宁'] },
    };
    const { names } = recommendNames(options);
    expect(names).toHaveLength(12);
    expect(names.every(({ fullName, pinyin }) =>
      fullName.includes('清') && !fullName.includes('宁') && pinyin.startsWith('ōu yáng '),
    )).toBe(true);
    const constrained = recommendNames({
      ...options, classicWorks: [classical],
      preference: { ...options.preference, classicPreference: 'shijing' },
    });
    expect(constrained.source).toBe('everyday');
    expect(constrained.names.map(({ givenName }) => givenName)).toEqual(['清扬']);
    expect(constrained.names[0].classic?.source).toBe('shijing');
  });

  it('姓名使用证据不能绕过谐音过滤，也不能放宽相互矛盾的必选条件', () => {
    const options = {
      surname: '史', pronunciations, characters: characters.filter(({ char }) => '珍香'.includes(char)),
    };
    const { names } = recommendNames(options);
    expect(names.length).toBeGreaterThan(0);
    expect(names.some(({ fullName }) => fullName === '史珍香')).toBe(false);
    expect(recommendNames({
      ...options, preference: { ...preference, includeCharacters: ['珍'], excludeCharacters: ['珍'] },
    }).names).toEqual([]);
  });

  it('没有搭配记录时标明回退来源，两条入口使用相同的整名评分、过滤及解释', () => {
    const options = {
      surname: '陈', pronunciations, characters: characters.filter(({ char }) => '大火'.includes(char)),
      preference: { ...preference, includeCharacters: ['大', '火'] },
    };
    const expected = generateNames(options);
    expect(expected.length).toBeGreaterThan(0);
    const result = recommendNames(options);
    expect(result.source).toBe('combined');
    expect(recommendNames(options, 'combined')).toEqual(result);
    expect(result.names.map((name) => name.id).sort()).toEqual(expected.map((name) => name.id).sort());
    for (const name of result.names) checkRescored(name, expected.find((old) => old.id === name.id)!);
    expect(recommendNames({ ...options, surname: ' ' }).names).toEqual([]);
    expect(recommendNames({ ...options, limit: 0 }).names).toEqual([]);
  });
});

describe('少见搭配优先', () => {
  it('参考名按当前姓氏拆分去重，拒绝格式错误和无法识别的用字', () => {
    expect(parseStyleExamples('欧阳思远、书恒  思远，欧阳书恒', '欧阳')).toEqual(['思远', '书恒']);
    expect(parseStyleExamples('陈思远、王书恒', '陈')).toBeUndefined();
    expect(parseStyleExamples('思远、A1', '陈')).toBeUndefined();
    expect(parseStyleExamples('  ', '陈')).toEqual([]);
    expect(collectStyleExamples('陈', ['思远', '书恒'], characters.filter((c) => c.char !== '恒'))).toBeUndefined();
    const profile = collectStyleExamples('陈', ['思远'], characters)!;
    const first = characters.find((c) => c.char === '思')!;
    const similar = { ...first, char: '甲' };
    const match = alternativeAffinity(profile, 'first', similar);
    expect(match).toBeGreaterThan(alternativeAffinity(profile, 'first', first));
    expect(match).toBeGreaterThan(alternativeAffinity(profile, 'first', { ...similar, styleTags: [] }));
    expect(match).toBeGreaterThan(alternativeAffinity(profile, 'first', { ...similar, rarity: 0.5 }));
    expect(match).toBe(alternativeAffinity(profile, 'first', { ...similar, rarity: 0.5 }, true));
  });

  it.each(['everyday', 'combined'] as const)('%s 区分风格参考与指定双字，结果可复算', (mode) => {
    const filters = { ...initialNameFilters, gender: 'male' as const, preferDistinct: true, styleExamples: ['思远', '书恒'] };
    const input = prepareRecommendation({ characters, pronunciations, classicWorks: [] }, '陈', request().tendencies, filters);
    const result = inspectRecommendations(input, mode);
    expect(input.styleExamples?.names).toEqual(new Set(filters.styleExamples));
    expect(result.names).toHaveLength(60);
    expect(result.names.some(({ givenName }) => input.styleExamples!.sounds.has(soundKey(givenName)))).toBe(false);
    expect(result.diagnostics.rows.some((row) => row.styleDiscount > 0)).toBe(true);
    for (const { styleMatch, styleDiscount, distinctCost } of result.diagnostics.rows) {
      expect(styleMatch - styleDiscount).toBeCloseTo(styleMatch > 0 ? styleMatch / (1 + distinctCost) : styleMatch);
    }
    expect(evaluateRecommendations(input, result, filters).violations).toEqual([]);
    const fixed = { ...input, preference: { ...input.preference!, includeCharacters: ['书', '恒'] } };
    const preview = recommendNames(fixed, mode);
    expect(preview.names.map((n) => n.givenName)).toContain('书恒');
    expect(preview).toEqual(recommendNames({ ...fixed, preferDistinct: false, styleExamples: undefined }, mode));
  });

  it('参考整名避开同音同调的写法，不屏蔽共享的单字，关闭后恢复', () => {
    const styleExamples = collectStyleExamples('陈', ['书宁'], characters);
    const input = { surname: '陈', characters, pronunciations, styleExamples, preferDistinct: true };
    const replay = (given: string, preferDistinct = true) =>
      replayRecommendations({ ...input, preferDistinct }, [given]).names.map((name) => name.givenName);
    expect(replay('舒宁', false)).toEqual(['舒宁']);
    expect(replay('舒宁')).toEqual([]);
    expect(replay('书瑶')).toEqual(['书瑶']);
  });

  it.each(['everyday', 'combined'] as const)('%s 仅调整入选优先级，保留分数和用字约束', (mode) => {
    const options = request('female');
    const usage = pairUsage();
    const ordinary = recommendNames(options, mode).names;
    const distinct = recommendNames({ ...options, preferDistinct: true }, mode).names;
    expect(ordinary.length).toBeGreaterThan(0);
    expect(distinct).toHaveLength(ordinary.length);
    const scores = new Map(ordinary.map((name) => [name.fullName, name.score]));
    const shared = distinct.filter((name) => scores.has(name.fullName));
    expect(shared.length).toBeGreaterThan(0);
    for (const name of shared) expect(name.score).toBe(scores.get(name.fullName));
    const total = (names: typeof ordinary) =>
      names.reduce((sum, name) => sum + usage.penalty(name.givenName), 0);
    expect(total(distinct)).toBeLessThan(total(ordinary));
    const constrained = recommendNames({
      ...options, preferDistinct: true,
      preference: { ...options.preference, includeCharacters: ['思'], excludeCharacters: ['妍'] },
    }, mode).names;
    expect(constrained.length).toBeGreaterThan(0);
    for (const { givenName } of constrained) {
      expect(givenName).toContain('思');
      expect(givenName).not.toContain('妍');
    }
  });

  it.each(['everyday', 'combined'] as const)('%s 手动调权或回退时依然避开高频搭配', (mode) => {
    const input = { ...request(), scoreWeights: { ...defaultWeights, meaning: 50 } };
    const { names } = recommendNames(input, mode);
    expect(names).toHaveLength(60);
    expect(names.every((name) => !pairUsage().popularity(name.givenName).reason)).toBe(true);
    const restricted = { ...input, characters: characters.filter((c) => '思远'.includes(c.char)),
      preference: { ...input.preference, includeCharacters: ['思'] } };
    const result = inspectRecommendations(restricted, mode);
    expect(result.names.map((name) => name.givenName)).not.toContain('思远');
    expect(evaluateRecommendations(restricted, result, initialNameFilters).violations).toEqual([]);
  });

  it('明确指定两个字时不因使用范围调整预览', () => {
    const options = {
      surname: '陈', pronunciations, characters,
      preference: { ...preference, includeCharacters: ['思', '远'] },
    };
    for (const mode of ['everyday', 'combined'] as const) {
      const preview = recommendNames(options, mode);
      expect(preview.names.map(({ givenName }) => givenName)).toContain('思远');
      expect(recommendNames({ ...options, preferDistinct: true }, mode)).toEqual(preview);
    }
  });

  it('默认整批及少见模式都避开大众用字组合，同样的名字依然允许指定双字预览', () => {
    const base = request();
    for (const preferDistinct of [false, true]) {
      const input = { ...base, preferDistinct };
      const skipped = ['思远', '书恒', '逸轩', '梓铭', '皓然'];
      expect(replayRecommendations(input, skipped).names).toEqual([]);
      const result = recommendNames(input);
      expect(result.names).toHaveLength(60);
      expect(result.names.some(({ givenName }) => skipped.includes(givenName))).toBe(false);
      const fixed = { ...input, preference: { ...input.preference, includeCharacters: ['书', '恒'] } };
      expect(recommendNames(fixed).names.map((n) => n.givenName)).toContain('书恒');
    }
  });
});

describe('整名语义筛选', () => {
  it('试读分开看姓和名的分界、点名收音、家人短称及听写，不把同一联想重复相加', () => {
    const chars = new Map(characters.map((item) => [item.char, item]));
    function read([a, b]: string, ending?: string) {
      return assessConversation('陈', chars.get(a)!, chars.get(b)!, ending, pairContext.affinity(a, b));
    }
    expect(read('圣哲', 'chén').cues.introduction?.detail).toContain('翘舌音');
    expect(read('圣哲', 'chén').ambiguity).toBe(false);
    expect(read('晓彤', 'chén').ambiguity).toBe(false);
    expect(read('家礼', 'chén').ambiguity).toBe(true);
    expect(read('可意', 'chén').ambiguity).toBe(false);
    expect(read('晓钟', 'chén').ambiguity).toBe(true);
    expect(read('晓舟', 'chén').ambiguity).toBe(false);
    expect(read('俊祺', 'chén').ambiguity).toBe(false);
    expect(read('圣哲', 'lǐ').cues.introduction).toBeUndefined();
    expect(read('晨曦', 'chén').cues.introduction?.detail).toContain('稍停');
    expect(read('晓钟', 'chén').cues.family?.detail).toContain('小钟');
    const call = read('晓彤', 'chén');
    expect(call.cues.rollCall?.strength).toBeLessThan(call.cues.family!.strength);
    expect(call.strongest).toEqual(call.cues.family);
    expect(read('泰源', 'chén').cues.family?.detail).toContain('太原');
    expect(read('慕蓉', 'chén').cues.family?.detail).toContain('慕容');
    expect(read('俊祺', 'chén').cues.work?.detail).toContain('同音写法');
    expect(read('家礼').cues.introduction).toBeUndefined();
    const changed: NamingCharacter = { ...chars.get('源')!, tone: 4 };
    expect(assessConversation('陈', chars.get('泰')!, changed, 'chén', 0).cues.family).toBeUndefined();
  });

  it('复姓在整句里完整保留，家人只叫双字名，试读不改写评分', () => {
    const base = request();
    const input = { ...base, surname: '欧阳', limit: 1 };
    const result = inspectRecommendations(input);
    const name = result.names[0];
    const snapshot = JSON.stringify(name);
    expect(surnameEnding(name)).toBe('yáng');
    expect(surnameEnding({ ...name, pinyin: 'bǎi yuán' })).toBeUndefined();
    const examples = conversationExamples(name);
    expect(examples.map((item) => item.id)).toEqual(['introduction', 'rollCall', 'family', 'work']);
    for (const { id, text } of examples) {
      if (id === 'family') {
        expect(text).toContain(name.givenName);
        expect(text).not.toContain('欧阳');
      } else expect(text).toContain(name.fullName);
    }
    expect(JSON.stringify(name)).toBe(snapshot);
    expect(result.diagnostics.rows[0].naturalness.score).toBe(name.scoreBreakdown.modern);
  });

  it('根据聊天读音和称呼结构识别竞争读法，保留声调、字序和当前字库读音', () => {
    const chars = new Map(characters.map((item) => [item.char, item]));
    const read = ([a, b]: string) => callingContext('陈', chars.get(a)!, chars.get(b)!, 0);
    expect(read('家礼')?.detail).toContain('“家里”同音');
    expect(read('可意')?.detail).toContain('“可以”读音相近');
    expect(read('昊翔')).toBeUndefined();
    expect(read('晓钟')?.detail).toContain('小钟');
    expect(read('晓舟')?.detail).toContain('小周');
    expect(read('晓心')?.detail).toContain('“小心”同音');
    expect(read('晓睿')).toBeUndefined();
    const notice = (givenName: string) => fullNameWarning({
      surname: '陈', givenName, characters: [chars.get(givenName[0])!, chars.get(givenName[1])!],
    });
    expect(notice('晓钟')).toContain('小钟');
    expect(notice('家礼')).toContain('家里');
    expect(notice('晓舟')).toBeUndefined();
    expect(notice('清洁')).toContain('打扫卫生');
    expect(read('启程')?.strength).toBeGreaterThan(0);
    expect(callingContext('陈', chars.get('启')!, chars.get('程')!, 0.5)).toBeUndefined();
    expect(callingContext('陈', chars.get('家')!, { ...chars.get('礼')!, tone: 4 }, 0)).toBeUndefined();
    expect(echoesSurname('yáng', chars.get('亮')!)).toBe(true);
    expect(echoesSurname('chén', chars.get('亮')!)).toBe(false);
    expect(echoesSurname(undefined, chars.get('亮')!)).toBe(false);
  });

  it('男宝补位保留有独立搭配支持的字序，指定用字仍可预览和解释称呼', () => {
    const chars = new Map(characters.map((item) => [item.char, item]));
    const [first, last] = [chars.get('光')!, chars.get('锐')!];
    const cost = masculineBalance(first, last, 0);
    expect(cost).toBeGreaterThan(0);
    expect(masculineBalance(first, last, 0.8)).toBeLessThan(cost);
    expect(masculineBalance(first, { ...last, char: '龘' }, 0)).toBe(0);
    const base = request();
    const top = recommendNames({ ...base, limit: 20 }).names;
    expect(top).toHaveLength(20);
    expect(top.slice(10).some(({ givenName }) => ['昭雄', '泰龙', '光锐'].includes(givenName))).toBe(false);
    const fixed = { ...base, preference: { ...base.preference, includeCharacters: ['晓', '钟'] } };
    const preview = inspectRecommendations(fixed);
    expect(preview.names.find((name) => name.givenName === '晓钟')?.scoreExplanations.modern).toContain('小钟');
    expect(preview.diagnostics.rows.every((row) => row.naturalnessCost === 0)).toBe(true);
  });

  it('偏好少见搭配时仍考虑整体词义，指定两字则保留预览', () => {
    const options = { ...request('female'), preferDistinct: true };
    for (const mode of ['everyday', 'combined'] as const) {
      const generated = recommendNames(options, mode).names.map(({ givenName }) => givenName);
      expect(generated).toHaveLength(60);
      expect(generated).not.toContain('礼花');
      const fixed = recommendNames({
        ...options, preference: { ...options.preference, includeCharacters: ['礼', '花'] },
      }, mode);
      expect(fixed.names.map(({ givenName }) => givenName)).toContain('礼花');
    }
  });

  it('对照姓名停顿和语义关系，姓氏与首尾位置分别生效', () => {
    const chars = new Map(characters.map((item) => [item.char, item]));
    const context = (surname: string, [a, b]: string) =>
      assessNameContext(surname, chars.get(a)!, chars.get(b)!, chars.get(surname));
    expect(surnamePreference('高', '兴')).toBe(-1);
    expect(surnamePreference('高', '兴', 'last')).toBe(0);
    // After matching by the number of surnames per given name, 明 no
    // longer clears the preference threshold (101 observed, 88.65 expected).
    expect(surnamePreference('夏', '明', 'last')).toBe(0);
    expect(surnamePreference('夏', '阳', 'last')).toBe(1);
    expect(surnamePreference('夏', '阳')).toBe(0);
    expect(context('高', '兴华').wholeName).toBeGreaterThan(context('陈', '兴华').wholeName);
    expect(context('林', '若溪').harmony).toBeGreaterThan(context('张', '若溪').harmony);
    expect(context('林', '若溪').penalty).toBeLessThan(context('张', '若溪').penalty);
    for (const [surname, given] of [['夏', '天佑'], ['杨', '柳青'], ['刘', '海宁'], ['方', '程远']]) {
      expect(context(surname, given).wholeName, surname + given).toBe(0);
    }
  });

  it.each(['工资', '晚安', '祝福'])('两种模式都避开“%s”，明确指定两字允许预览', (given) => {
    const options = {
      surname: '陈', pronunciations,
      characters: characters.filter(({ char }) => given.includes(char)),
      preference: { ...preference, includeCharacters: [given[0]] },
    };
    expect(generateNames(options).map(({ givenName }) => givenName)).toContain(given);
    for (const mode of ['everyday', 'combined'] as const) {
      const automatic = recommendNames(options, mode).names;
      expect(automatic.map(({ givenName }) => givenName)).not.toContain(given);
      if (given === '工资') expect(automatic).toEqual([]);
      const both = { ...options.preference, includeCharacters: [...given] };
      const { names } = recommendNames({ ...options, preference: both }, mode);
      expect(names.map(({ givenName }) => givenName)).toContain(given);
    }
  });

  it('“生日”常用于对话，日常搭配仍保留有姓名记录的倒序“日生”', () => {
    const options = {
      surname: '陈', pronunciations,
      characters: characters.filter(({ char }) => '生日'.includes(char)),
      preference: { ...preference, includeCharacters: ['生'] },
    };
    for (const mode of ['everyday', 'combined'] as const) {
      expect(recommendNames(options, mode).names.map(({ givenName }) => givenName)).toEqual(['日生']);
    }
    const both = { ...options.preference, includeCharacters: ['生', '日'] };
    const preview = recommendNames({ ...options, preference: both }, 'combined');
    expect(preview.names.map(({ givenName }) => givenName)).toContain('生日');
  });

  it('候选稀少时仍避开杜杜鹃，保留正常的杜丽鹃', () => {
    const base = request('female');
    const options = {
      ...base, surname: '杜', preference: { ...base.preference, includeCharacters: ['鹃'] },
    };
    const result = recommendNames(options);
    expect(result.names.map(({ fullName }) => fullName)).toContain('杜丽鹃');
    for (const mode of ['everyday', 'combined'] as const) {
      const { names } = recommendNames(options, mode);
      expect(names.some(({ fullName }) => ['杜杜鹃', '杜鹃花'].includes(fullName))).toBe(false);
    }
  });

  it('简短释义用词不同时也能识别刻意叠加强调，单字或共同风格不单独降权', () => {
    const chars = new Map(characters.map((item) => [item.char, item]));
    function context([a, b]: string, enabled = true) {
      return assessNameContext('陈', chars.get(a)!, chars.get(b)!, chars.get('陈'), { checkEmphasis: enabled });
    }
    for (const given of ['冠雄', '冠杰', '冠豪', '伟超', '瑞福']) {
      expect(context(given).emphasis, given).toBeGreaterThan(0);
      expect(context(given).penalty, given).toBeGreaterThanOrEqual(context(given, false).penalty);
    }
    const extra = context('冠雄').penalty - context('冠雄', false).penalty;
    expect(extra).toBeGreaterThan(surnameFit('陈', '冠', '雄').bonus);
    for (const given of ['冠宇', '冠华', '冠霖', '启雄', '俊杰', '思远', '景初', '书恒', '思言', '安宁', '晨曦', '婉清']) {
      expect(context(given), given).toEqual(context(given, false));
    }
    const otherStyle: NamingCharacter = { ...chars.get('雄')!, styleTags: ['书卷'] };
    expect(assessNameContext('陈', chars.get('冠')!, otherStyle).emphasis).toBe(0);
  });

  it('陈姓自动推荐降低刻意搭配的顺序，指定两个字时两种模式都可预览', () => {
    const base = request();
    const auto = recommendNames({ ...base, limit: 10 });
    expect(auto.names).toHaveLength(10);
    expect(auto.names.map((name) => name.fullName)).not.toContain('陈冠雄');
    const fixed = { ...base, preference: { ...base.preference, includeCharacters: ['冠', '雄'] } };
    for (const mode of ['everyday', 'combined'] as const) {
      expect(recommendNames(fixed, mode).names.map((name) => name.fullName)).toContain('陈冠雄');
    }
  });

  it('只调整自动推荐和单字补全，候选少时仍能选到原搭配', () => {
    const base = request();
    const options = { ...base, characters: base.characters.filter(({ char }) => '冠雄'.includes(char)) };
    expect(recommendNames(options).names.map((name) => name.fullName)).toContain('陈冠雄');
    // Isolate emphasis from both the initial order and the usage preference.
    function cost(extra: Partial<NamingPreference>) {
      const pool = prepareEverydayPairs({ ...options, preference: { ...base.preference, ...extra } });
      const pair = pool.candidates.find(({ first }) => first.char === '冠')!;
      const detail = pool.details!(pair)!;
      return pair.upperBound - detail.priority - detail.distinctCost - detail.naturalnessCost;
    }
    const automatic = cost({});
    const preview = cost({ includeCharacters: ['冠', '雄'] });
    expect(automatic).toBeGreaterThan(preview);
    expect(cost({ includeCharacters: ['冠'] })).toBeCloseTo(automatic);
    expect(cost({ styles: ['古典'] })).toBeCloseTo(preview);
  });

  it('词表外也能从释义发现重复，风格相近不代表同义', () => {
    const chars = new Map(characters.map((item) => [item.char, item]));
    const context = ([a, b]: string) => assessNameContext('陈', chars.get(a)!, chars.get(b)!);
    for (const name of ['繁荣', '聪明', '正直']) {
      expect(nameUsagePriority('陈', name, [])).toBe('normal');
      expect(context(name).redundancy).toBeGreaterThan(0);
    }
    expect(context('清洁').redundancy).toBeGreaterThan(0);
    for (const name of ['婉清', '雨洁', '清扬', '雅洁']) {
      expect(context(name).redundancy).toBe(0);
    }
    const sharedStyle = (ch: string) => ({ ...chars.get(ch)!, styleTags: ['自然'] });
    expect(assessNameContext('陈', sharedStyle('婉'), sharedStyle('清'))).toEqual(context('婉清'));
  });

  it('连姓后意象堆叠或释义相连才降权，换姓后不沿用原判断', () => {
    const chars = new Map(characters.map((item) => [item.char, item]));
    const cost = (surname: string, [a, b]: string) =>
      assessNameContext(surname, chars.get(a)!, chars.get(b)!, chars.get(surname)).wholeName;
    for (const [surname, given] of [['林', '森木'], ['江', '河海'], ['高', '山峰']]) {
      expect(nameUsagePriority(surname, given, [])).toBe('normal');
      expect(cost(surname, given)).toBeGreaterThan(cost('陈', given));
    }
    expect(cost('林', '晨阳')).toBe(0);
  });

  it('同姓偏好不能抵消整名意象重复，换姓后不沿用，也不把相同偏旁直接当成同义', () => {
    const chars = new Map(characters.map((item) => [item.char, item]));
    const context = (surname: string, [a, b]: string) =>
      assessNameContext(surname, chars.get(a)!, chars.get(b)!, chars.get(surname));
    const { bonus } = surnameFit('江', '泽', '源');
    expect(bonus).toBeGreaterThan(0);
    const river = context('江', '泽源');
    expect(river.penalty - bonus).toBeGreaterThan(context('张', '泽源').penalty);
    expect(context('林', '梓桐').wholeName).toBeLessThan(context('林', '森柏').wholeName);
    expect(context('陈', '梓桐').wholeName).toBe(0);
    expect(context('林', '若溪').harmony).toBeGreaterThan(0);
    expect(context('林', '月花').harmony).toBe(0);
    expect(context('江', '海宁').wholeName).toBe(0);
  });

  it('区分字义反复、争用同一字位和习惯搭配，弱证据只调顺序', () => {
    const chars = new Map(characters.map((item) => [item.char, item]));
    const context = ([a, b]: string) => assessNameContext('陈', chars.get(a)!, chars.get(b)!);
    expect(context('婷慧').substitutes).toBeGreaterThan(context('舒婷').substitutes);
    expect(context('婷慧').redundancy).toBeGreaterThan(context('舒婷').redundancy);
    expect(context('静宁').redundancy).toBeGreaterThan(context('安宁').redundancy);
    expect(context('瑶琪').redundancy).toBeGreaterThan(context('瑾瑜').redundancy);
    expect(context('日香').routine).toBeGreaterThan(context('晓晴').routine);
    expect(context('雨洁').routine).toBe(0);
    for (const name of ['瑶琪', '婷慧', '涵萱']) {
      expect(nameUsagePriority('陈', name, []), name).toBe('normal');
    }
  });

  it('未收录的搭配也能根据相似字序入选，并保留符合筛选要求的出处', () => {
    expect(hasRecordedPair('冰', '妍')).toBe(false);
    expect(pairContext.affinity('冰', '妍')).toBeGreaterThan(0);
    const base = request('female');
    const result = recommendNames({
      ...base, characters: characters.filter(({ char }) => '冰妍'.includes(char)),
      classicWorks: [{ ...classical, lines: ['冰妍'] }],
      preference: { ...base.preference, classicPreference: 'shijing' },
    });
    expect(result.source).toBe('combined');
    expect(result.names.map((name) => name.givenName)).toEqual(['冰妍']);
    expect(result.names[0].classic?.source).toBe('shijing');
  });

  it('自由组合先按自然度选名，再按原评分排序，换字库顺序不影响结果', () => {
    const base = request('female');
    const { names } = recommendNames(base, 'combined');
    expect(names).toHaveLength(60);
    expect(names.some(({ givenName: [a, b] }) => !hasRecordedPair(a, b))).toBe(true);
    expect(names.slice(0, 10).some(({ givenName }) => ['百化', '报平'].includes(givenName))).toBe(false);
    expect(names.every((name, i) => !i || names[i - 1].score >= name.score)).toBe(true);
    const reversed = recommendNames({ ...base, characters: [...base.characters].reverse() }, 'combined');
    expect(reversed.names).toEqual(names);
  });

  it('自由组合按整名取五行倾向，另一字仍可跨五行搭配', () => {
    for (const surname of ['陈', '林']) {
      const { names } = recommendNames({ ...request('male'), surname }, 'combined');
      expect(names).toHaveLength(60);
      expect(new Set(names.flatMap(({ elements }) => elements)).size).toBeGreaterThan(3);
    }
  });

  it('指定一个字时按双字名的使用记录补全，保留中性搭配，避免用反向样本补足数量', () => {
    const base = request('female');
    for (const char of ['礼', '仁', '存']) {
      const options = { ...base, preference: { ...base.preference, includeCharacters: [char] } };
      for (const preferDistinct of [false, true]) {
        const { names, source } = recommendNames({ ...options, preferDistinct });
        expect(source).toBe('everyday');
        expect(names.length).toBeGreaterThan(0);
        expect(names.length).toBeLessThan(60);
        const given = names.map((name) => name.givenName);
        expect(given.every(([a, b]) => pairContext.expression(a, b) !== 'masculine')).toBe(true);
        if (char === '礼') {
          expect(given).toContain('礼君');
          expect(given.indexOf('礼君')).toBeLessThan(given.indexOf('礼香'));
        }
        if (char === '仁') {
          expect(given).toContain('仁美');
          expect(given).not.toContain('美仁');
          expect(given.slice(0, 5)).not.toContain('仁花');
        }
      }
    }
  });

  it('有独立搭配依据时允许小样本入选，也保留符合条件的同音替代', () => {
    const base = request('female');
    for (const char of ['书', '瑶']) {
      const preference = { ...base.preference, includeCharacters: [char], excludeCharacters: ['舒'] };
      const { names } = recommendNames({ ...base, preference });
      expect(names.map(({ givenName }) => givenName)).toContain('书瑶');
    }
  });

  it('自由组合和回退也遵守补全条件，选择全部或明确指定两字仍可查看', () => {
    const base = request('female');
    const options = { ...base, characters: base.characters.filter(({ char }) => '礼文'.includes(char)) };
    const single = { ...base.preference, includeCharacters: ['礼'] };
    for (const mode of ['everyday', 'combined'] as const) {
      expect(recommendNames({ ...options, preference: single }, mode).names).toEqual([]);
      const all = { ...single, genderExpression: 'neutral' as const };
      const both = { ...single, includeCharacters: ['礼', '文'] };
      for (const requested of [all, both]) {
        const { names } = recommendNames({ ...options, preference: requested }, mode);
        expect(names.some(({ givenName }) => givenName === '礼文')).toBe(true);
      }
    }
  });

  it('只指定清或洁时，仍能从真实姓名搭配中选满 60 个，换排序不会带回日常用语', () => {
    const base = request('female');
    for (const char of ['清', '洁']) {
      const options = {
        ...base,
        preference: { ...base.preference, includeCharacters: [char], excludeCharacters: ['宁'] },
      };
      const { names, source } = recommendNames(options);
      expect(source).toBe('everyday');
      expect(names).toHaveLength(60);
      expect(names.every(({ givenName }) => givenName.includes(char) && !givenName.includes('宁'))).toBe(true);
      expect(names.map(({ givenName }) => givenName)).toContain(char === '清' ? '婉清' : '雨洁');
      expect(names.some(({ givenName }) => ['清洁', '洁清', '清爽', '光洁'].includes(givenName))).toBe(false);
    }
  });

  it('只剩日常用语时，典籍、收藏、自由组合和自动回退都不会把它重新推荐出来', () => {
    const options = {
      surname: '陈', pronunciations, characters: characters.filter(({ char }) => '清洁'.includes(char)),
      classicWorks: [{ ...classical, lines: ['清洁'] }],
      preference: { ...preference, includeCharacters: ['清'], classicPreference: 'shijing' as const },
    };
    const raw = generateNames(options);
    expect(raw.map(({ givenName }) => givenName)).toEqual(['清洁']);
    const favoritePreference = collectFavoritePreference('陈', [createFavoriteNameRecord(raw[0])]);
    for (const mode of ['everyday', 'combined'] as const) {
      expect(recommendNames({ ...options, favoritePreference }, mode).names).toEqual([]);
      const explicit = { ...options.preference, includeCharacters: ['清', '洁'] };
      const preview = recommendNames({ ...options, preference: explicit }, mode).names;
      expect(preview).toHaveLength(1);
      checkRescored(preview[0], raw[0]);
      expect(preview[0].scoreBreakdown.modern).toBeLessThan(raw[0].scoreBreakdown.modern!);
      expect(preview[0].scoreExplanations.modern).toContain('日常表达');
      expect(recommendNames({
        ...options, preference: { ...explicit, excludeCharacters: ['洁'] },
      }, mode).names).toEqual([]);
    }
  });

  it('用语检查区分不同姓氏，典籍匹配也不能让跨姓高频姓名重新入选', () => {
    for (const [surname, given] of [['金', '银花'], ['杜', '鹃花']]) {
      const options = {
        characters: characters.filter(({ char }) => given.includes(char)),
        classicWorks: [{ ...classical, lines: [given] }],
        preference: { ...preference, classicPreference: 'shijing' as const },
      };
      for (const mode of ['everyday', 'combined'] as const) {
        expect(recommendNames({ ...options, surname }, mode).names).toEqual([]);
        expect(nameUsagePriority(surname, given, [])).toBe('skip');
        expect(nameUsagePriority('陈', given, [])).not.toBe('skip');
        const selected = recommendNames({ ...options, surname: '陈' }, mode).names;
        if (given === '银花') {
          expect(pairUsage().popularity(given).reason).toBe('widespread');
          expect(selected).toEqual([]);
        } else expect(selected[0]?.fullName).toBe('陈' + given);
      }
    }
  });

  it('自由组合跳过靠前的常用词后继续选名，倒序也要有独立的姓名使用证据', () => {
    const options = {
      surname: '陈', pronunciations, limit: 1,
      characters: characters.filter(({ char }) => '清洁思'.includes(char)),
      preference: { ...preference, includeCharacters: ['清'] },
    };
    expect(generateNames(options)[0]?.givenName).toBe('清洁');
    // 清思 and 思清 tie on score. Only 思清 has support in the ordered name index.
    expect(recommendNames(options, 'combined').names.map(({ givenName }) => givenName)).toEqual(['思清']);
    const pair = (text: string) => ({
      surname: '陈', pronunciations, characters: characters.filter(({ char }) => text.includes(char)),
    });
    const short = pair('清洁宁');
    expect(generateNames({ ...short, limit: 2 }).map(({ givenName }) => givenName)).toEqual(['清洁', '洁清']);
    expect(recommendNames({ ...short, limit: 1 }, 'combined').names.map(({ givenName }) => givenName))
      .toEqual(['清宁']);
    for (const mode of ['everyday', 'combined'] as const) {
      expect(recommendNames(pair('卫生'), mode).names).toEqual([]);
      expect(nameUsagePriority('陈', '天明', [])).not.toBe('skip');
      expect(pairContext.evidence('天', '明')).toBeDefined();
      expect(recommendNames(pair('明天'), mode).names).toEqual([]);
      const fixed = { ...pair('明天'), preference: { ...preference, includeCharacters: ['天', '明'] } };
      expect(recommendNames(fixed, mode).names.map((n) => n.givenName)).toContain('天明');
    }
  });

  it('自由组合按语义筛选后再分配指定字名额，保留其余七项分数、出处和解释', () => {
    const base = request('female');
    const options = {
      ...base, preference: { ...base.preference, includeCharacters: ['洁'], excludeCharacters: ['宁'] },
    };
    const { names } = recommendNames(options, 'combined');
    expect(names).toHaveLength(8);
    expect(new Set(names.map(({ givenName }) => givenName.replace('洁', ''))).size).toBe(8);
    for (const [i, name] of names.entries()) {
      expect(name.givenName).toContain('洁');
      expect(name.givenName).not.toMatch(/[清宁]/);
      if (i) expect(names[i - 1].score).toBeGreaterThanOrEqual(name.score);
      const original = generateNames({ ...options, characters: name.characters });
      checkRescored(name, original.find(({ id }) => id === name.id)!);
    }
    expect(recommendNames({ ...options, characters: [...options.characters].reverse() }, 'combined').names)
      .toEqual(names);
  });
});

describe('主动参考同姓收藏', () => {
  it('旧收藏按当前字库匹配风格，和重新收藏同名的推荐顺序一致', () => {
    const [name] = replayRecommendations({ surname: '陈', characters, pronunciations }, ['奕帆']).names;
    const current = createFavoriteNameRecord(name);
    const legacy = structuredClone(current);
    legacy.name.characters[0].styleTags = ['明朗'];
    legacy.name.characters[1].styleTags = ['明朗', '灵动'];
    const snapshot = structuredClone(legacy);
    const restored = collectFavoritePreference('陈', [legacy], characters)!;
    const fresh = collectFavoritePreference('陈', [current], characters)!;
    expect(restored).toEqual(fresh);
    expect(legacy).toEqual(snapshot);
    const order = (favoritePreference: typeof restored) =>
      recommendNames({ ...request(), favoritePreference }).names.map(({ id }) => id);
    expect(order(restored)).toEqual(order(fresh));
  });

  it('旧收藏补全空标签，字库缺字时沿用保存的风格并保留原声调', () => {
    const [name] = replayRecommendations({ surname: '陈', characters, pronunciations }, ['奕帆']).names;
    const record = createFavoriteNameRecord(structuredClone(name));
    record.name.characters[0].styleTags = [];
    record.name.characters[0].tone = 2;
    record.name.characters[1].styleTags = ['书卷'];
    const restored = collectFavoritePreference('陈', [record], [name.characters[0]])!;
    expect([...restored.first.styles.keys()]).toEqual(name.characters[0].styleTags);
    expect(restored.first.tones).toEqual(new Map([[2, 1]]));
    expect(restored.last.styles).toEqual(new Map([['书卷', 1]]));
  });

  it('按原字位统计用字、声调和风格，忽略其他姓氏和重复样本', () => {
    const saved = recommendNames({ ...request(), limit: 1 }).names[0];
    const record = createFavoriteNameRecord(saved);
    const other = createFavoriteNameRecord({ ...saved, surname: '刘', fullName: '刘' + saved.givenName });
    expect(collectFavoritePreference('陈', [other])).toBeUndefined();
    const preference = collectFavoritePreference(' 陈 ', [record, record, other])!;
    expect(preference).toEqual(collectFavoritePreference('陈', [record]));
    const [first] = saved.characters;
    expect(favoriteAffinity(preference, 'first', first)).toBeCloseTo(2);
    expect(favoriteAffinity(preference, 'last', first)).toBeLessThan(2);
    expect(favoriteAffinity(preference, 'first', { ...first, char: '新', styleTags: [] }))
      .toBeCloseTo(0.6);
  });

  it('只影响日常候选选择，同一姓名沿用完整评分和解释，不污染下次推荐', () => {
    const options = request();
    const baseline = recommendNames(options);
    const records = baseline.names.slice(0, 3).map((name) => createFavoriteNameRecord(name));
    const favoritePreference = collectFavoritePreference('陈', records)!;
    const adjusted = recommendNames({ ...options, favoritePreference });
    expect(adjusted.source).toBe('everyday');
    expect(adjusted.names).toHaveLength(60);
    expect(adjusted.names[0].id).not.toBe(baseline.names[0].id);
    const byId = new Map(baseline.names.map((name) => [name.id, name]));
    const shared = adjusted.names.filter((name) => byId.has(name.id));
    expect(shared.length).toBeGreaterThan(0);
    for (const name of shared) expect(name).toEqual(byId.get(name.id));
    expect(adjusted.names.every((name) => name.homophoneAssessment.safe)).toBe(true);
    const reordered = collectFavoritePreference('陈', [...records].reverse());
    expect(recommendNames({ ...options, favoritePreference: reordered })).toEqual(adjusted);
    expect(recommendNames({ ...options, favoritePreference: { ...favoritePreference, surname: '林' } }))
      .toEqual(baseline);
    expect(recommendNames(options)).toEqual(baseline);
  });

  it('不绕过包含、排除和典籍限制，收藏原名仍可被明确指定，自由组合不受偏好影响', () => {
    const options = {
      ...request(), characters: characters.filter(({ char }) => '清扬'.includes(char)),
      classicWorks: [classical],
      preference: { ...preference, includeCharacters: ['清', '扬'], classicPreference: 'shijing' as const },
    };
    const baseline = recommendNames(options);
    const favoritePreference = collectFavoritePreference('陈', [createFavoriteNameRecord(baseline.names[0])]);
    expect(recommendNames({ ...options, favoritePreference })).toEqual(baseline);
    expect(recommendNames({ ...options, favoritePreference }, 'combined')).toEqual(recommendNames(options, 'combined'));
    expect(recommendNames({
      ...options, favoritePreference, preference: { ...options.preference, excludeCharacters: ['扬'] },
    }).names).toEqual([]);
  });
});

describe('男宝整名风格', () => {
  const filters = { ...initialNameFilters, gender: 'male' as const, style: '温润' as const, visibleLimit: 60 as const };
  const config = {
    dynamicRetrieval: false, rankingModel: 'v2' as const, pairedRanking: true, refineOrder: true, masculineFit: true,
    candidateSubset: new Set(['家善', '家润', '思扬', '心如', '心愿', '悦婷', '可宁', '安源', '奕帆']),
  };
  const before = createRecommendationEngine(config);
  const trial = createRecommendationEngine({ ...config, gentleStyle: true });
  const input = (options: Partial<typeof initialNameFilters> = {}) =>
    prepareRecommendation({ characters, pronunciations, classicWorks: [] }, '陈', undefined, {
      ...filters, ...options, gender: options.gender ?? filters.gender,
    });

  it('保留风格用字，允许有搭配依据的另一字，检查首字、性别、顺序和风格扣分', () => {
    const request = input();
    const result = trial.inspect(request);
    const order = result.names.map((name) => name.givenName);
    expect(result.matchedStyle).toBe('温润');
    expect(order.length).toBeGreaterThan(before.recommend(request).names.length);
    expect(order).not.toContain('心如');
    expect(order).not.toContain('悦婷');
    expect(order[0]).not.toBe('心愿');
    const anchors = result.names.map((n) => n.characters.filter((c) => c.styleTags.includes('温润')).length);
    expect(anchors).toContain(1);
    expect(anchors).not.toContain(0);
    expect(trial.recommend({ ...request, limit: 2 }).names).toEqual(result.names.slice(0, 2));
    expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
    result.diagnostics.rows[0].gentle!.cost++;
    expect(evaluateRecommendations(request, result, filters).violations.join()).toContain('整名风格校验失败');
  });

  it('补充搭配仍受排除字和排除风格约束', () => {
    const request = input({ excludeCharacters: '家', excludedStyles: ['大气'], preferDistinct: true });
    const result = trial.inspect(request);
    expect(result.names.length).toBeGreaterThan(0);
    expect(result.names.every((n) => !n.givenName.includes('家') && !n.styleTags.includes('大气'))).toBe(true);
    expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
  });

  it('温润专项与普通风格使用独立上下文，并复算排序', () => {
    const warm = createRecommendationEngine({ ...config, gentleStyle: true, warmBalance: true });
    const original = trial.inspect(input());
    const result = warm.inspect(input());
    expect(result.names.length).toBeGreaterThan(0);
    expect(evaluateRecommendations(input(), result, filters).violations).toEqual([]);
    expect(result.diagnostics.rows.map((r) => r.gentle)).not.toEqual(original.diagnostics.rows.map((r) => r.gentle));
    expect(trial.inspect(input())).toEqual(original);
    const other = input({ style: '清雅' });
    expect(warm.recommend(other)).toEqual(trial.recommend(other));
  });

  it('整名风格推断可以在没有单字标签时召回真实男名，避开有双重用语信号的推断', () => {
    const infer = createRecommendationEngine({ ...config, gentleStyle: true, warmInference: true,
      candidateSubset: new Set(['明谦', '君泽', '天意', '心如', '悦婷']) });
    const original = input();
    const request = { ...original, characters: [], styleSource: { ...original.styleSource!,
      eligible: original.styleSource!.eligible.filter((c) => !c.styleTags.includes('温润')) } };
    const result = infer.inspect(request);
    const order = result.names.map((n) => n.givenName);
    expect(order).toContain('明谦');
    expect(order).not.toContain('天意');
    expect(result.names.every((n) => pairContext.expression(n.givenName[0], n.givenName[1]) === 'masculine')).toBe(true);
    expect(result.diagnostics.rows.every((r) => r.gentle?.inferred)).toBe(true);
    expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
    expect(trial.inspect(request).names).toEqual([]);
    expect(infer.recommend({ ...request, scoreWeights: { ...defaultWeights, meaning: 50 } }).names).toEqual([]);
    expect(infer.recommend(request, 'combined').names).toEqual([]);
    expect(infer.recommend({ ...request, preference: { ...request.preference!, includeCharacters: ['明'] } }).names).toEqual([]);
  });

  it('不同风格的相对匹配度不依赖切换顺序，也不修改分项得分', () => {
    const options = { ...config, gentleStyle: true,
      candidateSubset: new Set(['思恒', '智轩', '秉谦', '晓睿', '柏源', '钰博', '靖轩', '梓恒']) };
    const contrast = createRecommendationEngine({ ...options, styleContrast: true });
    const request = input({ style: '书卷' });
    const first = contrast.inspect(request);
    const other = contrast.inspect(input({ style: '儒雅' }));
    const again = contrast.inspect(request);
    expect(again).toEqual(first);
    expect(other.names.length).toBeGreaterThan(0);
    const row = first.diagnostics.rows.find((r) => r.gentle!.separationCost > 0)!;
    expect(row).toBeDefined();
    const previous = createRecommendationEngine(options).inspect(request);
    for (const name of first.names) {
      const prior = previous.names.find((n) => n.givenName === name.givenName);
      if (prior) expect(name.scoreBreakdown).toEqual(prior.scoreBreakdown);
    }
    expect(evaluateRecommendations(request, first, filters).violations).toEqual([]);
    row.gentle!.separationCost++;
    expect(evaluateRecommendations(request, first, filters).violations.join()).toContain('整名风格校验失败');
  });

  it('清雅、书卷、儒雅的整名匹配仍遵循五行及排除字', () => {
    expect(recommendNames(input()).matchedStyle).toBe('温润');
    for (const style of ['清雅', '书卷', '儒雅'] as const) {
      const request = input({ style, element: '水', excludeCharacters: '涵' });
      const result = inspectRecommendations(request);
      expect(result.matchedStyle).toBe(style);
      expect(result.names.length).toBeGreaterThan(0);
      const allowed = new Set(filterCharacters(characters, { elements: ['水'], gender: 'male' }));
      for (const name of result.names) {
        const trace = result.diagnostics.rows.find((row) => row.givenName === name.givenName);
        expect(name.characters.some((c) => c.styleTags.includes(style)) ||
          (style === '儒雅' && trace?.gentle?.inferred)).toBe(true);
        expect(name.characters.every((c) => allowed.has(c) && c.char !== '涵')).toBe(true);
      }
      expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
    }
  });

  it('主动放宽温润仍走独立分支，普通和诊断路径一致', () => {
    const request = input({ warmPreview: true });
    const result = inspectRecommendations(request);
    expect(result.matchedStyle).toBe('温润');
    expect(result.names).toHaveLength(60);
    expect(result.diagnostics.rows.some((r) => r.gentle?.inferred)).toBe(true);
    expect(recommendNames(request).names).toEqual(result.names);
    expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
    expect(recommendNames(input({ warmPreview: true, includeCharacters: '心如' })).matchedStyle).toBeUndefined();
    expect(result.diagnostics.config.warmInference).toBe(true);
    expect(inspectRecommendations(input()).diagnostics.config.warmInference).toBeUndefined();
  });

  it('默认温润男名允许有实际搭配依据的整名，不能用无标签候选绕过日常使用与性别检查', () => {
    const request = input();
    const result = inspectRecommendations(request);
    const untagged = result.names.filter((n) => n.characters.every((c) => !c.styleTags.includes('温润')));
    expect(untagged.length).toBeGreaterThan(0);
    for (const name of untagged) {
      const [a, b] = name.givenName;
      const row = result.diagnostics.rows.find((r) => r.givenName === name.givenName)!;
      expect(row.gentle?.inferred).toBe(true);
      expect(['shared', 'joint']).toContain('basis' in row.gentle! && row.gentle.basis);
      expect(row.naturalness.score).toBeGreaterThanOrEqual(84);
      expect(row.gentle?.additional || pairContext.expression(a, b) === 'masculine').toBe(true);
      expect(row.gentle?.conflict).toBe(false);
    }
    expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
    const row = result.diagnostics.rows.find((r) => r.gentle?.inferred)!;
    if (!('basis' in row.gentle!)) throw new Error('缺少整名搭配依据');
    const original = row.gentle.basis;
    row.gentle.basis = 'tag';
    expect(evaluateRecommendations(request, result, filters).violations.join()).toContain('整名风格校验失败');
    row.gentle.basis = original;
    row.gentle!.inferred = false;
    expect(evaluateRecommendations(request, result, filters).violations.join()).toContain('整名风格校验失败');
  });

  it('儒雅男名用其他当代搭配验证字序，保留自然度、性别、常见度和用语限制', () => {
    const request = input({ style: '儒雅' });
    const candidateSubset = new Set(['文谦', '靖哲', '昭宇', '思远', '书恒', '心如', '清洁', '甘霖', '冠雄']);
    const settings = { ...inspectRecommendations({ ...request, surname: '' }).diagnostics.config, candidateSubset };
    const old = createRecommendationEngine({ ...settings, literary: undefined });
    const engine = createRecommendationEngine(settings);
    const before = old.inspect(request);
    const result = engine.inspect(request);
    expect(result.names.map((n) => n.givenName).sort()).toEqual(['文谦', '靖哲', '昭宇'].sort());
    expect(result.names.length).toBeGreaterThan(before.names.length);
    expect(result.diagnostics.rows.some((r) => r.gentle?.inferred)).toBe(true);
    for (const { gentle, naturalness } of result.diagnostics.rows) {
      if (!gentle || !('breadth' in gentle) || !gentle.breadth) throw new Error('缺少搭配依据');
      expect(gentle.basis).toBe('network');
      expect(gentle.breadth).toBeGreaterThanOrEqual(4);
      expect(naturalness.score).toBeGreaterThanOrEqual(84);
    }
    expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
    const trace = result.diagnostics.rows[0].gentle!;
    if ('breadth' in trace) trace.breadth = 0;
    expect(evaluateRecommendations(request, result, filters).violations.join()).toContain('整名风格校验失败');
    expect(old.inspect(request)).toEqual(before);
    for (const custom of [input({ style: '儒雅', preferDistinct: true }), input({ style: '儒雅', gender: 'female' }),
      input({ style: '温润' }), input({ style: '儒雅', includeCharacters: '文' })]) {
      expect(engine.recommend(custom)).toEqual(old.recommend(custom));
    }
  });

  it('男女分开统计同位置搭配，风格用字不能代替整名性别依据', () => {
    const candidateSubset = new Set(['家润', '思翰', '安源', '秋颖', '舒然', '心如', '悦婷', '宗诚', '秉毅', '泰峰']);
    const live = createRecommendationEngine({ ...inspectRecommendations({ ...input(), surname: '' }).diagnostics.config,
      candidateSubset });
    for (const style of ['温润', '儒雅'] as const) {
      const girl = input({ gender: 'female', style, warmPreview: true });
      const first = live.inspect(girl);
      const boy = input({ gender: 'male', style });
      const second = live.inspect(boy);
      expect(live.inspect(girl)).toEqual(first);
      for (const [request, result] of [[girl, first], [boy, second]] as const) {
        expect(result.matchedStyle).toBe(style);
        expect(result.names.length).toBeGreaterThan(0);
        expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
        for (const name of result.names) {
          expect(name.characters.some((c) => c.styleTags.includes(style))).toBe(true);
          expect(pairContext.expression(name.givenName[0], name.givenName[1])).toBe(request.preference!.genderExpression);
        }
      }
      if (style === '儒雅') expect(first.names.map((n) => n.givenName)).toContain('舒然');
      first.diagnostics.rows[0].gentle!.uncertain++;
      expect(evaluateRecommendations(girl, first, filters).violations.join()).toContain('整名风格校验失败');
    }
  });

  it('儒雅女名仍受排除、指定用字、典籍、自定义权重和组合模式限制', () => {
    const base = { gender: 'female', style: '儒雅' } as const;
    const selected = input({ ...base, excludeCharacters: '静', excludedStyles: ['大气'], preferDistinct: true });
    const result = inspectRecommendations(selected);
    expect(result.names.length).toBeGreaterThan(0);
    expect(result.names.every((n) => !n.givenName.includes('静') && !n.styleTags.includes('大气'))).toBe(true);
    expect(evaluateRecommendations(selected, result, filters).violations).toEqual([]);
    for (const request of [input({ ...base, includeCharacters: '秋' }), input({ ...base, classicPreference: 'shijing' }),
      input({ ...base, scoreWeights: { ...defaultWeights, meaning: 50 } })]) {
      expect(recommendNames(request).matchedStyle).toBeUndefined();
    }
    expect(recommendNames(input(base), 'combined').matchedStyle).toBeUndefined();
  });

  it('小样本搭配只能在对应性别和风格下补位，不修改主库频率', () => {
    const candidateSubset = new Set(['天润', '恩恒', '靖恒', '若静', '秋桐', '怡瑾', '曼洁']);
    const { config } = inspectRecommendations({ ...input(), surname: '' }).diagnostics;
    const supported = createRecommendationEngine({ ...config, candidateSubset });
    const prior = createRecommendationEngine({ ...config, candidateSubset, styleGeneration: true });
    for (const gender of ['male', 'female'] as const) {
      const request = input({ gender });
      const result = supported.inspect(request);
      expect(result.names.length).toBeGreaterThan(0);
      expect(prior.recommend(request).names).toEqual([]);
      expect(result.diagnostics.rows.every((row) => row.gentle?.additional)).toBe(true);
      expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
      for (const { givenName } of result.names) {
        expect(gender === 'male' ? ['天润', '恩恒', '靖恒'] : ['若静', '秋桐', '怡瑾', '曼洁']).toContain(givenName);
        expect(pairUsage().describe(givenName).surnames).toBeUndefined();
      }
      expect(supported.recommend(input({ gender, style: '全部' })).names).toEqual([]);
    }
  });

  it('温润男名用其他同位置搭配补足年代证据，只接纳有男名记录的字序', () => {
    const request = input();
    const config = inspectRecommendations({ ...request, surname: '' }).diagnostics.config;
    const candidateSubset = new Set(['昭南', '泽恩', '希和', '心如', '清洁', '如愿', '忠心', '欢喜', '约翰']);
    const old = createRecommendationEngine({ ...config, candidateSubset, warmPeers: false, familyFit: undefined });
    const current = createRecommendationEngine({ ...config, candidateSubset });
    const prior = old.inspect(request);
    const result = current.inspect(request);
    expect(prior.names.map((n) => n.givenName)).toContain('欢喜');
    expect(result.names.map((n) => n.givenName).sort()).toEqual(['昭南', '希和', '泽恩'].sort());
    expect(result.diagnostics.rows.every((row) => row.gentle && 'indirect' in row.gentle &&
      row.gentle.indirect !== undefined && row.naturalness.score >= 84)).toBe(true);
    expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
    expect(current.recommend(request).names).toEqual(result.names);
    expect(old.inspect(request)).toEqual(prior);
    const row = result.diagnostics.rows[0].gentle!;
    if ('indirect' in row) row.indirect = -1;
    expect(evaluateRecommendations(request, result, filters).violations.join()).toContain('整名风格校验失败');
  });

  it('同一风格按当前姓氏复算连读，限制匹配影响，保持首屏截断与少见搭配偏好', () => {
    const request = input();
    const first = inspectRecommendations(request);
    const other = inspectRecommendations({ ...request, surname: '王', limit: 5 });
    const rows = first.diagnostics.rows;
    expect(rows.length).toBeGreaterThan(5);
    expect(first.names.slice(0, 5).map((n) => n.givenName)).not.toEqual(other.names.map((n) => n.givenName));
    expect(rows.every(({ gentle }) => gentle && gentle.family >= 0 && gentle.family <= 2.5)).toBe(true);
    expect(inspectRecommendations({ ...request, limit: 5 }).names).toEqual(first.names.slice(0, 5));
    expect(evaluateRecommendations(request, first, filters).violations).toEqual([]);
    const trace = rows[0].gentle!;
    if (!('transition' in trace) || trace.transition === undefined) throw new Error('缺少连读依据');
    trace.transition++;
    expect(evaluateRecommendations(request, first, filters).violations.join()).toContain('整名风格校验失败');
    const custom = input({ preferDistinct: true });
    const old = createRecommendationEngine({ ...first.diagnostics.config, familyFit: undefined });
    expect(old.recommend(custom).names).toEqual(inspectRecommendations(custom).names);
  });

  it('自动回退不带回日常词语，主动自由组合仍按原有规则判断', () => {
    const base = input();
    for (const given of ['忠心', '欢喜', '如愿']) {
      const eligible = characters.filter((c) => given.includes(c.char));
      const request = { ...base, characters: eligible, styleSource: { ...base.styleSource!, eligible } };
      const result = inspectRecommendations(request);
      expect(result.source).toBe('combined');
      expect(result.names).toEqual([]);
      expect(recommendNames(request, 'combined').names.map((n) => n.givenName)).toContain(given);
    }
  });

  it('温润男宝首屏只比较同组候选，保留每个名字的分数及读音间隔', () => {
    const request = input();
    // Keep an actual inversion in the fixture independent of future retrieval changes.
    const candidateSubset = new Set(['家润', '思锐', '明善', '仲晖', '安源', '锦添', '尚霖', '冠南', '志纯', '孝慈', '泽恩', '希和']);
    const settings = { ...inspectRecommendations({ ...request, surname: '' }).diagnostics.config, candidateSubset };
    const engine = createRecommendationEngine(settings);
    const result = engine.inspect(request);
    const old = createRecommendationEngine({ ...settings, fineOrder: false }).inspect(request);
    expect(result.names.length).toBe(old.names.length);
    expect(result.names.slice(0, 10)).not.toEqual(old.names.slice(0, 10));
    for (let i = 0; i < old.names.length; i += 10) {
      const group = (names: typeof result.names) => names.slice(i, i + 10)
        .map((n) => [n.givenName, n.score, n.scoreBreakdown]).sort();
      expect(group(result.names)).toEqual(group(old.names));
    }
    expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
    const short = engine.inspect({ ...request, limit: 3 });
    expect(short.names).toEqual(result.names.slice(0, 3));
    expect(evaluateRecommendations({ ...request, limit: 3 }, short, filters).violations).toEqual([]);
    const first = result.diagnostics.rows.find((r) => r.final?.rank === 1)!;
    first.final!.fine!.genderFit++;
    expect(evaluateRecommendations(request, result, filters).violations.join()).toContain('首屏细排依据无法复算');
  });

  it('偏好细排覆盖女宝温润且不覆盖用户指定的方向和旧版放宽条件', () => {
    for (const options of [{ preferDistinct: true }, { warmPreview: true },
      { style: '书卷' as const }, { includeCharacters: '安' }, { scoreWeights: { ...defaultWeights, meaning: 50 } }]) {
      const request = input(options);
      const result = inspectRecommendations(request);
      expect(result.diagnostics.rows.every((r) => !r.final?.fine && !r.final?.spacingFrom)).toBe(true);
      expect(createRecommendationEngine({ ...result.diagnostics.config, fineOrder: false }).recommend(request).names).toEqual(result.names);
    }
    const femaleWarm = input({ gender: 'female' as const });
    const femaleResult = inspectRecommendations(femaleWarm);
    expect(femaleResult.diagnostics.rows.some((r) => Boolean(r.final?.fine))).toBe(true);
    expect(evaluateRecommendations(femaleWarm, femaleResult, filters).violations).toEqual([]);
  });

  it('温润实验按当前复姓尾音独立复算，不能把上次姓氏或实验参数带回试用结果', () => {
    const request = { ...input({ warmPreview: true }), surname: '欧阳', surnameChar: undefined };
    const original = inspectRecommendations(request).diagnostics.config;
    const test = createRecommendationEngine({ ...original, warmModel: 'support', candidateSubset: config.candidateSubset });
    const first = test.inspect(request);
    expect(first.names.length).toBeGreaterThan(0);
    expect(evaluateRecommendations(request, first, filters).violations).toEqual([]);
    const other = { ...request, pronunciations: pronunciations.map((c) =>
      c.char === '阳' ? { ...c, pinyin: 'chén', tone: 2 as const } : c) };
    const second = test.inspect(other);
    expect(second.diagnostics.rows.map((r) => r.gentle?.cadence))
      .not.toEqual(first.diagnostics.rows.map((r) => r.gentle?.cadence));
    expect(test.inspect(request)).toEqual(first);
    expect(original.warmModel).toBeUndefined();
    first.diagnostics.rows[0].gentle!.family++;
    expect(evaluateRecommendations(request, first, filters).violations.join()).toContain('整名风格校验失败');
  });

  it('长列表比较保留原首屏、分数和首字约束，诊断能发现尾部扣分错误', () => {
    const request = input({ style: '清雅' });
    const result = inspectRecommendations(request);
    const old = createRecommendationEngine({ ...result.diagnostics.config, styleTail: undefined }).recommend(request);
    expect(result.names).toHaveLength(60);
    expect(result.names.slice(0, 20)).toEqual(old.names.slice(0, 20));
    expect(new Set(result.names.map((n) => n.givenName[0])).size).toBe(60);
    expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
    expect(result.diagnostics.rows.slice(0, 50).every((r) => r.tailCost === undefined)).toBe(true);
    result.diagnostics.rows[59].tailCost = 10;
    expect(evaluateRecommendations(request, result, filters).violations.join()).toContain('长列表风格比较无法复算');
  });

  it('小样本补充仅在启用新版风格时使用，不能改变主库频率或绕过禁用字', () => {
    const candidateSubset = new Set(['仲晖', '昊宁']);
    const options = { ...config, candidateSubset, gentleStyle: true, warmInference: true };
    const extended = createRecommendationEngine({ ...options, styleSupply: true });
    const request = input();
    const result = extended.inspect(request);
    expect(result.names.length).toBeGreaterThan(0);
    expect(result.diagnostics.rows.every((r) => r.gentle?.additional)).toBe(true);
    expect(result.names.every((n) => !hasRecordedPair(n.givenName[0], n.givenName[1]))).toBe(true);
    expect(evaluateRecommendations(request, result, filters).violations).toEqual([]);
    expect(createRecommendationEngine(options).recommend(request).names).toEqual([]);
    expect(extended.recommend(input({ excludeCharacters: '仲昊' })).names).toEqual([]);
    expect(extended.recommend(input({ style: '全部' })).names).toEqual([]);
    expect(extended.recommend(input({ gender: 'female' })).names).toEqual([]);
  });

  it('指定字、调权、女宝、典籍、其他风格及自由组合沿用原有边界', () => {
    for (const request of [input({ gender: 'female' }), input({ includeCharacters: '思' }),
      input({ classicPreference: 'shijing' }), input({ style: '自然' }),
      input({ scoreWeights: { ...defaultWeights, meaning: 50 } })]) {
      expect(trial.recommend(request)).toEqual(before.recommend(request));
    }
    expect(trial.recommend(input(), 'combined')).toEqual(before.recommend(input(), 'combined'));
    expect(createRecommendationEngine({ ...config, gentleStyle: ['清雅'] }).recommend(input()))
      .toEqual(before.recommend(input()));
  });
});

describe('页面与质量评测共用推荐流程', () => {
  it('场景评分只在显式实验引擎启用，预览、诊断和页面用同一实现，试读不改变默认分数', () => {
    const base = request();
    const input = { ...base, preference: { ...base.preference, includeCharacters: ['圣', '哲'] } };
    const before = recommendNames(input);
    const experimental = createRecommendationEngine({
      dynamicRetrieval: false, rankingModel: 'v2', conversationScoring: true,
    });
    const trial = experimental.inspect(input);
    expect(trial.names).toEqual(experimental.recommend(input).names);
    const score = (rows: GeneratedName[]) => rows.find((n) => n.givenName === '圣哲')!.scoreBreakdown.modern!;
    expect(score(trial.names)).toBeLessThan(score(before.names));
    expect(conversationExamples(before.names[0])[0].hint).toContain('翘舌音');
    expect(recommendNames(input)).toEqual(before);
  });

  it('比较两名候选要有整体优势，明确的听觉歧义也不能让更差的替补胜出', () => {
    const name = { naturalness: 91, established: true, support: 1, fit: 0, phonetic: 100,
      trend: 0, spelling: 0, ambiguity: false };
    const prior = { priority: 89, preferenceCost: 0, familiarityCost: 0 };
    const marginal = { ...name, naturalness: 92 };
    const next = { ...prior, priority: 90 };
    const conflict = { ...name, ambiguity: true };
    expect(compareCandidates(name, marginal, prior, next)).toBeUndefined();
    expect(compareCandidates(conflict, marginal, prior, next)?.resolvedAmbiguity).toBe(true);
    expect(compareCandidates(conflict, name, prior, next)).toBeUndefined();
    expect(compareCandidates(conflict, marginal, prior, prior)).toBeUndefined();
    const better = { ...name, naturalness: 94, support: 1.5 };
    expect(compareCandidates(name, better, prior, next)?.strongerPair).toBe(true);
    for (const loss of [{ ambiguity: true }, { trend: 2 }, { spelling: 0.75 }, { fit: -2 }, { phonetic: 80 }]) {
      expect(compareCandidates(conflict, { ...better, ...loss }, prior, next)).toBeUndefined();
    }
    expect(compareCandidates(name, better, prior, { ...next, familiarityCost: 1 })).toBeUndefined();
  });

  it('成对比较只互换相邻组的姓名，保留每个原分数和短列表前缀，可追溯也可复算', () => {
    const config = { dynamicRetrieval: false, rankingModel: 'v2' as const };
    const base = createRecommendationEngine(config);
    const paired = createRecommendationEngine({ ...config, pairedRanking: true });
    let swaps = 0;
    for (const gender of ['male', 'female'] as const) {
      const input = request(gender);
      const before = base.recommend(input).names;
      const after = paired.inspect(input);
      const { names, diagnostics } = after;
      expect(evaluateRecommendations(input, after, initialNameFilters).violations).toEqual([]);
      expect(names).toHaveLength(before.length);
      names.forEach((name, i) => {
        const j = before.findIndex((n) => n.fullName === name.fullName);
        expect(name).toEqual(before[j]);
        if (j === i) return;
        expect(names[j]).toEqual(before[i]);
        expect(Math.abs(Math.floor(j / 10) - Math.floor(i / 10))).toBe(1);
        expect(Math.max(i, j)).toBeLessThan(30);
        if (j > i) {
          swaps++;
          const trace = diagnostics.rows.find((row) => row.givenName === name.givenName)!;
          expect(trace.final?.comparison).toMatchObject({ from: j + 1, against: before[i].givenName });
        }
      });
      const short = paired.inspect({ ...input, limit: 10 });
      expect(short.names).toEqual(names.slice(0, 10));
      expect(evaluateRecommendations(input, short, initialNameFilters).violations).toEqual([]);
    }
    expect(swaps).toBeGreaterThan(0);
    const distinct = { ...request(), preferDistinct: true };
    expect(paired.recommend(distinct)).toEqual(base.recommend(distinct));
  });

  it('受控候选在筛选前隔离，空集不回退到完整字库', () => {
    const config = { dynamicRetrieval: false, rankingModel: 'v2' as const, pairedRanking: true };
    const baseline = createRecommendationEngine(config);
    const input = request();
    const candidateSubset = new Set(baseline.recommend(input).names.slice(0, 10).map((n) => n.givenName));
    const limited = createRecommendationEngine({ ...config, candidateSubset }).recommend(input);
    expect(new Set(limited.names.map((n) => n.givenName))).toEqual(candidateSubset);
    expect(createRecommendationEngine({ ...config, candidateSubset: new Set() }).recommend(input).names).toEqual([]);
    expect(baseline.recommend(input).names).toHaveLength(60);
  });

  it('男宝补位只在首批之后补扣，同组细排不跨组、不改分，短列表仍有相同前缀', () => {
    const config = { dynamicRetrieval: false, rankingModel: 'v2' as const, pairedRanking: true };
    const input = request();
    const before = createRecommendationEngine(config).inspect(input);
    const admitted = createRecommendationEngine({ ...config, masculineAdmission: true }).inspect(input);
    const engine = createRecommendationEngine({ ...config, masculineAdmission: true, refineOrder: true });
    const result = engine.inspect(input);
    const first = (rows: typeof result.diagnostics.rows) => rows.slice(0, 10).map((row) => row.givenName);
    expect(first(before.diagnostics.rows)).toEqual(first(admitted.diagnostics.rows));
    expect(admitted.diagnostics.rows.slice(0, 10).every((row) => row.partnerCost === 0)).toBe(true);
    expect(admitted.diagnostics.rows.some((row) => row.partnerCost > 0)).toBe(true);
    expect(admitted.diagnostics.rows.every((row) => row.partnerCost >= 0)).toBe(true);
    expect(result.names.slice(20)).toEqual(admitted.names.slice(20));
    expect(result.names.slice(0, 20)).not.toEqual(admitted.names.slice(0, 20));
    for (const offset of [0, 10]) {
      expect(new Set(result.names.slice(offset, offset + 10))).toEqual(new Set(admitted.names.slice(offset, offset + 10)));
    }
    expect(evaluateRecommendations(input, result, initialNameFilters).violations).toEqual([]);
    const short = engine.inspect({ ...input, limit: 13 });
    expect(short.names).toEqual(result.names.slice(0, 13));
    expect(evaluateRecommendations(input, short, initialNameFilters).violations).toEqual([]);
    const row = result.diagnostics.rows.find((item) => item.final?.refinement)!;
    row.final!.refinement!.order += 1;
    expect(evaluateRecommendations(input, result, initialNameFilters).violations).toContainEqual(expect.stringContaining('组内细排'));
    const base = createRecommendationEngine(config);
    for (const other of [request('female'), { ...input, preferDistinct: true },
      { ...input, preference: { ...input.preference, includeCharacters: ['冠'] } },
      { ...input, scoreWeights: { ...defaultWeights, modern: 30, meaning: 0 } }]) {
      expect(engine.recommend(other)).toEqual(base.recommend(other));
    }
  });

  it('男宝协调在占用首字前生效，保留中性搭配和用户明确选择', () => {
    const config = { dynamicRetrieval: false, rankingModel: 'v2' as const, pairedRanking: true, refineOrder: true };
    const input = { ...request(), tendencies: undefined };
    const prior = createRecommendationEngine(config);
    const fit = createRecommendationEngine({ ...config, masculineFit: true });
    const spellings = (result: ReturnType<typeof fit.recommend>) => result.names.slice(0, 20).map((n) => n.givenName);
    expect(spellings(prior.recommend(input))).toContain('心如');
    const result = fit.inspect(input);
    expect(result.names).toHaveLength(60);
    expect(spellings(result)).not.toContain('心如');
    expect(spellings(result)).toContain('奕帆');
    expect(evaluateRecommendations(input, result, initialNameFilters).violations).toEqual([]);
    const limited = createRecommendationEngine({ ...config, masculineFit: true, candidateSubset: new Set(['心如']) });
    const only = limited.inspect(input);
    expect(spellings(only)).toEqual(['心如']);
    expect(only.diagnostics.rows[0].fitCost).toBeGreaterThan(0);
    expect(evaluateRecommendations(input, only, initialNameFilters).violations).toEqual([]);
    const trial = createRecommendationEngine({ ...config, masculineFit: true, masculineSupply: true, protectHead: true });
    for (const other of [request('female'), { ...input, preferDistinct: true },
      { ...input, preference: { ...input.preference, includeCharacters: ['心', '如'] } },
      { ...input, scoreWeights: { ...defaultWeights, modern: 30, meaning: 0 } }]) {
      expect(trial.recommend(other)).toEqual(prior.recommend(other));
    }
  });

  it('温润和少见搭配不绕开整名性别，明确指定两字仍可预览', () => {
    const library = { characters, pronunciations, classicWorks: [] };
    const filters = { ...initialNameFilters, gender: 'male' as const, style: '温润' as const };
    const input = prepareRecommendation(library, '陈', undefined, filters);
    const prior = createRecommendationEngine({ dynamicRetrieval: false, rankingModel: 'v2', pairedRanking: true, refineOrder: true });
    expect(prior.inspect(input).names.slice(0, 10).map((n) => n.givenName)).toContain('悦婷');
    for (const preferDistinct of [true, false]) {
      const options = { ...input, preferDistinct };
      const result = inspectRecommendations(options);
      const names = result.names.map((n) => n.givenName);
      expect(names.length).toBeGreaterThanOrEqual(5);
      expect(names).not.toContain('心如');
      expect(names.every(([a, b]) => pairContext.expression(a, b) !== 'feminine')).toBe(true);
      expect(recommendNames({ ...options, limit: 5 }).names).toEqual(result.names.slice(0, 5));
      expect(evaluateRecommendations(options, result, filters).violations).toEqual([]);
    }
    const explicit = prepareRecommendation(library, '陈', undefined, { ...filters, includeCharacters: '心如' });
    expect(recommendNames(explicit).names.map((n) => n.givenName)).toContain('心如');
    const subset = createRecommendationEngine({ dynamicRetrieval: false, rankingModel: 'v2',
      masculineFit: true, candidateSubset: new Set(['心如', '悦婷', '家善']) });
    expect(subset.recommend(input).names.map((n) => n.givenName)).toEqual(['家善']);
  });

  it('首屏比较只调前十次序，不改打分、候选或后续组别', () => {
    const config = { dynamicRetrieval: false, rankingModel: 'v2' as const, pairedRanking: true,
      refineOrder: true, masculineFit: true, masculineSupply: true };
    const input = request();
    const before = createRecommendationEngine(config).inspect(input);
    const engine = createRecommendationEngine({ ...config, protectHead: true });
    const result = engine.inspect(input);
    const initial = createRecommendationEngine({ ...config, masculineSupply: false }).inspect(input);
    expect(before.names.slice(0, 10)).toEqual(initial.names.slice(0, 10));
    expect(new Set(before.names)).toEqual(new Set(initial.names));
    const moved = before.diagnostics.rows.filter((row) => row.final?.refill);
    expect(moved.length).toBeGreaterThan(0);
    expect(moved.length).toBeLessThanOrEqual(4);
    expect(evaluateRecommendations(input, before, initialNameFilters).violations).toEqual([]);
    moved[0].final!.refill!.margin += 1;
    expect(evaluateRecommendations(input, before, initialNameFilters).violations).toContainEqual(expect.stringContaining('补位比较'));
    expect(new Set(result.names.slice(0, 10))).toEqual(new Set(before.names.slice(0, 10)));
    expect(result.names.slice(10)).toEqual(before.names.slice(10));
    expect(engine.recommend({ ...input, limit: 5 }).names).toEqual(result.names.slice(0, 5));
    expect(evaluateRecommendations(input, result, initialNameFilters).violations).toEqual([]);
    const row = result.diagnostics.rows.find((item) => item.final?.refinement?.protection !== undefined)!;
    row.final!.refinement!.protection! += 1;
    expect(evaluateRecommendations(input, result, initialNameFilters).violations).toContainEqual(expect.stringContaining('组内细排'));
  });

  it('默认重排保留整批入选姓名和分数，截取前十与完整结果一致', () => {
    const input = request();
    const result = inspectRecommendations(input);
    const admitted = selectNames(prepareEverydayPairs(input), input, 60, undefined, undefined, result.diagnostics.config);
    expect(new Set(result.names.map((name) => name.fullName))).toEqual(new Set(admitted.map((name) => name.fullName)));
    for (const [index, name] of result.names.entries()) {
      const trace = result.diagnostics.rows.find((row) => row.givenName === name.givenName)!;
      expect(trace.final?.rank).toBe(index + 1);
      expect(admitted[trace.selectionRank - 1].scoreBreakdown).toEqual(name.scoreBreakdown);
    }
    expect(result.diagnostics.rows.some((row) => row.final?.rank !== row.selectionRank)).toBe(true);
    const short = inspectRecommendations({ ...input, limit: 10 });
    expect(short.names).toEqual(result.names.slice(0, 10));
    expect(evaluateRecommendations(input, short, initialNameFilters).violations).toEqual([]);
  });

  it('可以前移自然度更高的名字，但不能挤占后续同音间隔或丢失候选', () => {
    const options = request();
    const chars = new Map(options.characters.map((item) => [item.char, item]));
    const pairs = '书恒 安宁 景然 知远 晓航 焕新 雨轩 尚清 翰林 天悦 永恒'.split(' ');
    const pool: PairPool = {
      candidates: pairs.map(([first, last], i) => ({
        first: chars.get(first)!, last: chars.get(last)!, upperBound: 100 - 4 * i, order: i,
      })),
      evaluate: (pair) => pair.upperBound,
    };
    const selected = selectNames(pool, options, pairs.length).map((name, i) => ({
      ...name, scoreBreakdown: { ...name.scoreBreakdown, modern: i === 1 ? 100 : i === 10 ? 30 : 80 },
    }));
    expect(selected.map((name) => name.givenName)).toEqual(pairs);
    expect(rankEveryday(selected.slice(0, 10))[0]).toBe(selected[1]);
    const safe = rankEveryday(selected);
    expect(safe[0]).toBe(selected[0]);
    expect(safe[10]).toBe(selected[10]);
    expect(new Set(safe)).toEqual(new Set(selected));
  });

  it('组间改善保留已自然的搭配，不能只为声调或韵母换出高分姓名', () => {
    for (const gender of ['male', 'female'] as const) {
      const input = request(gender);
      const result = inspectRecommendations(input);
      const rows = result.diagnostics.rows;
      const admitted = rows.map((row) => result.names.find((n) => n.givenName === row.givenName)!);
      const protectedNames = admitted.map((name) => ({
        ...name, scoreBreakdown: { ...name.scoreBreakdown, modern: 90 },
      }));
      const prioritized = protectedNames.map((name, i) => ({
        ...name,
        characters: name.characters.map((c) => ({ ...c, meaning: c.char })) as GeneratedName['characters'],
        scoreBreakdown: { ...name.scoreBreakdown, modern: i < 10 ? 90 : 100 },
      }));
      const ranked = rankEveryday(prioritized, input.preference);
      expect(new Set(ranked.slice(0, 10))).toEqual(new Set(prioritized.slice(0, 10)));
      for (const row of rows) {
        const final = row.final!;
        const from = Math.floor((row.selectionRank - 1) / 10);
        const to = Math.floor((final.rank - 1) / 10);
        expect(Math.abs(from - to)).toBeLessThanOrEqual(1);
        expect(Boolean(final.promoted || final.comparison)).toBe(from > to);
        if (final.promoted) {
          expect(final.promoted.gain).toBeGreaterThan(0);
          const fewer = Object.values(final.promoted.fewer);
          expect(Math.min(...fewer)).toBeGreaterThanOrEqual(0);
          expect(Math.max(...fewer)).toBeGreaterThan(0);
        }
      }
    }
  });

  it('指定用字、典籍、古典风格、手动权重和自由组合继续使用各自的排序', () => {
    const input = request();
    for (const extra of [{ includeCharacters: ['冠'] }, { includeCharacters: ['冠', '雄'] },
      { styles: ['古典'] }, { classicPreference: 'shijing' }] as Partial<NamingPreference>[]) {
      const result = inspectRecommendations({ ...input, classicWorks: [classical],
        preference: { ...input.preference, ...extra } });
      expect(result.diagnostics.rows.every((row) => !row.final)).toBe(true);
    }
    const weighted = inspectRecommendations({ ...input, scoreWeights: { ...defaultWeights, modern: 30, meaning: 0 } });
    expect(weighted.diagnostics.rows.every((row) => !row.final)).toBe(true);
    expect(inspectRecommendations(input, 'combined').diagnostics.rows.every((row) => !row.final)).toBe(true);
  });

  it('按自然度排序只重排已有候选，同分再看综合分，不修改原推荐', () => {
    const input = request();
    const result = inspectRecommendations(input);
    const original = [...result.names];
    const display = { ...initialNameFilters, sortBy: 'modern' as const, visibleLimit: 60 as const };
    const visible = visibleRecommendations(result.names, display);
    expect(result.names).toEqual(original);
    expect(new Set(visible)).toEqual(new Set(original));
    expect(visible).toEqual(evaluateRecommendations(input, result, display).visible);
    for (const [i, name] of visible.entries()) {
      if (!i) continue;
      const previous = visible[i - 1];
      expect(previous.scoreBreakdown.modern).toBeGreaterThanOrEqual(name.scoreBreakdown.modern!);
      if (name.scoreBreakdown.modern === previous.scoreBreakdown.modern) {
        expect(previous.score).toBeGreaterThanOrEqual(name.score);
      }
    }
  });

  it('自然度连姓考察意象重复和语义堆叠，同一单字可以有不同结果', () => {
    function preview(surname: string, givenName: string) {
      const input = { surname, characters, pronunciations,
        preference: { ...preference, includeCharacters: [...givenName] } };
      const result = inspectRecommendations(input, 'combined');
      return result.diagnostics.rows.find((row) => row.givenName === givenName)!.naturalness;
    }
    for (const [surname, given] of [['林', '森木'], ['江', '河海'], ['金', '银花']]) {
      expect(preview(surname, given).score).toBeLessThan(preview('陈', given).score);
    }
    const marked = preview('陈', '冠雄');
    expect(marked.detail).toContain('相近的寓意');
    expect(marked.score).toBeLessThan(preview('陈', '冠宇').score);
    expect(marked.score).toBeLessThan(preview('陈', '冠华').score);
    expect(preview('陈', '清洁').score).toBeLessThan(preview('陈', '清宁').score);
  });

  it('指定双字时放宽选名偏好，评测仍显示整名分中识别的寓意堆叠', () => {
    const input = { ...request(), preference: { ...preference, includeCharacters: ['冠', '雄'] } };
    const result = inspectRecommendations(input, 'everyday');
    const report = evaluateRecommendations(input, result, initialNameFilters);
    expect(report.top10.emphasis).toBe(1);
    const trace = report.rows.find(({ name }) => name.fullName === '陈冠雄')?.trace;
    expect(trace?.naturalnessCost).toBe(0);
    expect(trace?.naturalness.detail).toContain('相近的寓意');
    const name = result.names.find((item) => item.givenName === '冠雄')!;
    const { ordinary, professional } = name.explanations!;
    expect(ordinary[0].detail).toContain('只保留');
    expect(professional[0].detail).toContain(`语义与连读扣 ${trace!.naturalness.semantic.toFixed(2)}`);
    expect(professional.find((item) => item.id === 'name-semantic-combination')?.detail).toContain('基本关系');
  });

  it('整名自然度在不同入口、展示顺序和手动权重下保持相同，只占现代审美一项', () => {
    const base = { ...request(), characters: characters.filter(({ char }) => '冠雄'.includes(char)) };
    const preview = { ...base, preference: { ...preference, includeCharacters: ['冠', '雄'] } };
    const weights = (dimension: 'modern' | 'phonetic') => Object.fromEntries(
      Object.keys(defaultWeights).map((key) => [key, Number(key === dimension) * 100]),
    ) as ScoreWeights;
    const pick = (options: RecommendationRequest, mode: 'combined' | 'everyday') =>
      recommendNames(options, mode).names.find((name) => name.givenName === '冠雄')!;
    const automatic = pick(base, 'everyday');
    const modern = pick({ ...preview, scoreWeights: weights('modern') }, 'combined');
    const sound = pick({ ...preview, scoreWeights: weights('phonetic') }, 'everyday');
    expect(automatic.scoreBreakdown).toEqual(modern.scoreBreakdown);
    expect(sound.scoreBreakdown).toEqual(modern.scoreBreakdown);
    expect(modern.score).toBe(automatic.scoreBreakdown.modern);
    expect(sound.score).toBe(sound.scoreBreakdown.phonetic);
    expect(modern.explanations?.professional.find(({ id }) => id === 'name-score-modern')?.detail)
      .toBe(modern.scoreExplanations.modern);
  });

  it('整名信号只补足未计入的风险，首字去重和原有安全过滤保持有效', () => {
    const input = request();
    const result = inspectRecommendations(input);
    const rows = result.diagnostics.rows;
    expect(rows.some(({ naturalnessCost }) => naturalnessCost > 0)).toBe(true);
    for (const { naturalnessCost, naturalness: n } of rows) {
      expect(naturalnessCost).toBeGreaterThanOrEqual(0);
      expect(naturalnessCost).toBeLessThanOrEqual(5);
      expect(n.score).toBe(Math.round(Math.min(100, Math.max(30, n.prior + n.pairing - n.semantic - n.periodCost))));
    }
    expect(evaluateRecommendations(input, result, initialNameFilters).violations).toEqual([]);
  });

  it('页面筛选保留姓氏信息，权重、显示顺序和入选顺序可分别复算', () => {
    const filters = {
      ...initialNameFilters, gender: 'male' as const, includeCharacters: '冠，冠', excludeCharacters: '豪',
      scoreWeights: { ...defaultWeights, meaning: 5, classic: 30 }, sortBy: 'score' as const,
    };
    const input = prepareRecommendation({ characters, pronunciations, classicWorks: [classical] },
      ' 陈 ', request().tendencies, filters);
    expect(input.preference?.includeCharacters).toEqual(['冠']);
    expect(input.surnameChar).toEqual(characters.find(({ char }) => char === '陈'));
    const result = inspectRecommendations(input, filters.mode);
    expect(result.names).toEqual(recommendNames(input, filters.mode).names);
    const report = evaluateRecommendations(input, result, filters);
    expect(report.violations).toEqual([]);
    expect(report.visible).toHaveLength(30);
    expect(report.rows.some((row) => row.rank !== row.trace?.selectionRank)).toBe(true);
    for (const { name, trace, rank } of report.rows) {
      expect(name.givenName).toContain('冠');
      expect(name.givenName).not.toContain('豪');
      expect(name.score).toBeLessThanOrEqual(report.visible[rank - 2]?.score ?? Infinity);
      expect(trace?.givenName).toBe(name.givenName);
      expect(trace?.citationCost).toBeGreaterThanOrEqual(0);
    }
  });

  it('默认和显式默认权重均在八项合计后舍入，评测会识别展示范围以外的错误', () => {
    const input = request('female');
    const result = inspectRecommendations(input);
    expect(result.names).toEqual(recommendNames({ ...input, scoreWeights: defaultWeights }).names);
    for (const name of result.names) {
      const units = (Object.keys(defaultWeights) as (keyof ScoreWeights)[]).reduce(
        (sum, key) => sum + (name.scoreBreakdown[key] ?? 0) * (defaultWeights[key] * 2), 0,
      );
      expect(name.score).toBe(Math.round(units / 20) / 10);
    }
    expect(visibleRecommendations(result.names, initialNameFilters)).toHaveLength(30);
    result.names[35].score += 1;
    const trace = (index: number) =>
      result.diagnostics.rows.find((row) => row.givenName === result.names[index].givenName)!;
    trace(38).priority += 1;
    trace(41).final!.priority += 1;
    const { violations } = evaluateRecommendations(input, result, initialNameFilters);
    expect(violations).toEqual([
      expect.stringContaining('综合分无法复算'), expect.stringContaining('入选优先级无法复算'),
      expect.stringContaining('最终推荐顺序或优先级无法复算'),
    ]);
  });

  it('回退路径先比较指定字的两种顺序，再截取并附上最终入选轨迹', () => {
    const input = { ...request(), characters, preference: { ...preference, includeCharacters: ['大', '火'] } };
    const full = inspectRecommendations(input);
    expect(full.names).toHaveLength(2);
    const result = inspectRecommendations({ ...input, limit: 1 });
    expect(result.names).toEqual(full.names.slice(0, 1));
    expect(result.diagnostics.stages.map((stage) => [stage.source, stage.selected]))
      .toEqual([['everyday', 0], ['combined', 1]]);
    expect(result.diagnostics.rows.map((row) => row.givenName)).toEqual([result.names[0].givenName]);
  });

  it('固定候选回放禁止标签顺序影响结果，仍执行用语和谐音过滤', () => {
    const input = { ...request(), characters };
    const names = ['清洁', '思远', '清宁', '景初', '清宁', '思远清'];
    const first = replayRecommendations(input, names);
    expect(first).toEqual(replayRecommendations(input, [...names].reverse()));
    expect(first.names.map(({ givenName }) => givenName).sort()).toEqual(['景初', '清宁']);
    expect(replayRecommendations({ ...input, surname: '史' }, ['珍香']).names).toEqual([]);
    expect(replayRecommendations(input, []).names).toEqual([]);
  });

  it('未标注项和同档组合不参与两两比较，无交集时不给精度', () => {
    const labels = [
      { givenName: '甲乙', expectedClass: 'good' as const, shouldPassHardFilter: true },
      { givenName: '甲丙', expectedClass: 'good' as const, shouldPassHardFilter: true },
      { givenName: '乙丙', expectedClass: 'poor' as const, shouldPassHardFilter: true },
    ];
    const unknown = { givenName: '丙丁' };
    expect(evaluateJudgments([...Array(20).fill(unknown), labels[0]], labels))
      .toMatchObject({ judged: 0, judgedPrecision: null, judgedNdcg: null, agreement: null });
    expect(evaluateJudgments([unknown, ...labels], labels).judgedNdcg).toBe(1);
    expect(evaluateJudgments([labels[2], ...labels.slice(0, 2)], labels).judgedNdcg).toBeLessThan(1);
    expect(evaluateJudgments([unknown, labels[0], labels[2], labels[1]], labels))
      .toMatchObject({ judged: 3, hits: 2, judgedPrecision: 2 / 3, recall: 1, pairs: 2, agreement: 0.5 });
  });

  it('动态召回不足时从原字库重选，实验配置与正式推荐隔离', () => {
    const input = { ...request(), preference: { ...preference, includeCharacters: ['冠'] } };
    const baseline = recommendNames(input);
    const engine = createRecommendationEngine({ dynamicRetrieval: true, rankingModel: 'v2' });
    const result = engine.inspect(input);
    expect(result.diagnostics.retrieval?.expanded).toBe(true);
    expect(result.names).toEqual(baseline.names);
    expect(evaluateRecommendations(input, result, initialNameFilters).violations).toEqual([]);
    expect(inspectRecommendations(input).diagnostics.retrieval).toBeUndefined();
  });

  it.each(['v3', 'repair'] as const)('关闭动态召回时也能独立比较 %s 且不改变生产分数', (rankingModel) => {
    const input = request();
    const before = recommendNames(input);
    const engine = createRecommendationEngine({ dynamicRetrieval: false, rankingModel });
    const result = engine.inspect(input);
    expect(result.diagnostics.config.rankingModel).toBe(rankingModel);
    expect(result.names).not.toEqual(before.names);
    expect(evaluateRecommendations(input, result, initialNameFilters).violations).toEqual([]);
    expect(recommendNames(input)).toEqual(before);
  });
});

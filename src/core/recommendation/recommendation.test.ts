/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { CharacterPronunciation, ClassicWork, NamingCharacter, NamingPreference } from '../../types';
import { BAZI_GOLDEN_CASES } from '../bazi/goldenCases';
import { analyzeBazi } from '../bazi/strengthAnalysis';
import { filterCharacters, loadCharacterLibrary } from '../characters/characterRepository';
import { generateNames } from '../naming/nameGenerator';
import { normalizePinyin } from '../naming/phonetic';
import { defaultWeights, weightsFor, type ScoreWeights } from '../scoreWeights';
import { createFavoriteNameRecord } from '../storage/namingPersistence';
import { prepareEverydayPairs } from './everydayPairs';
import { eraPenalty } from './eraContext';
import { hasRecordedPair, pairContext, pairUsage } from './pairCatalog';
import { surnameFit, surnamePreference } from './surnameUsage';
import { createPairFit } from './pairFit';
import type { PairPool } from './pairPool';
import { assessNameContext, sharedImage } from './nameContext';
import { createStyleWindow, stylePenalty } from './nameSimilarity';
import { collectFavoritePreference, favoriteAffinity } from './favoritePreference';
import { recommendNames } from './index';
import { nameUsagePriority } from './nameUsage';
import { selectNames } from './selectNames';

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

// Reference path for checking lazy selection against scoring every eligible pair.
function scoreAll(pool: PairPool) {
  return pool.candidates.flatMap((pair) => {
    const score = pool.evaluate(pair);
    if (score === undefined) return [];
    if (score > pair.upperBound) throw new Error('搭配得分超过预估上限');
    return [{ ...pair, upperBound: score }];
  }).sort((a, b) => b.upperBound - a.upperBound || a.order - b.order);
}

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
      return pool.evaluate(pair)!;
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

  it('没有搭配记录时标明回退来源，自由组合沿用原评分、过滤及解释', () => {
    const options = {
      surname: '陈', pronunciations, characters: characters.filter(({ char }) => '大火'.includes(char)),
      preference: { ...preference, includeCharacters: ['大', '火'] },
    };
    const expected = generateNames(options);
    expect(expected.length).toBeGreaterThan(0);
    expect(recommendNames(options)).toEqual({ source: 'combined', names: expected });
    expect(recommendNames(options, 'combined').names).toEqual(expected);
    expect(recommendNames({ ...options, surname: ' ' }).names).toEqual([]);
    expect(recommendNames({ ...options, limit: 0 }).names).toEqual([]);
  });
});

describe('少见搭配优先', () => {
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
});

describe('整名语义筛选', () => {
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
      return assessNameContext('陈', chars.get(a)!, chars.get(b)!, chars.get('陈'), undefined, enabled);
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
    // Compare costs after the upper bound so era and style preferences cancel out.
    function cost(extra: Partial<NamingPreference>) {
      const pool = prepareEverydayPairs({ ...options, preference: { ...base.preference, ...extra } });
      const pair = pool.candidates.find(({ first }) => first.char === '冠')!;
      return pair.upperBound - pool.evaluate(pair)!;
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
      expect(recommendNames({ ...options, preference: explicit }, mode).names).toEqual(raw);
      expect(recommendNames({
        ...options, preference: { ...explicit, excludeCharacters: ['洁'] },
      }, mode).names).toEqual([]);
    }
  });

  it('检查姓与名组成的完整词，并保留别的姓氏下同样的双字名', () => {
    for (const [surname, given] of [['金', '银花'], ['杜', '鹃花']]) {
      const options = {
        characters: characters.filter(({ char }) => given.includes(char)),
        classicWorks: [{ ...classical, lines: [given] }],
        preference: { ...preference, classicPreference: 'shijing' as const },
      };
      for (const mode of ['everyday', 'combined'] as const) {
        expect(recommendNames({ ...options, surname }, mode).names).toEqual([]);
        expect(recommendNames({ ...options, surname: '陈' }, mode).names[0]?.fullName).toBe('陈' + given);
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
      expect(recommendNames(pair('明天'), mode).names.map(({ givenName }) => givenName)).toEqual(['天明']);
    }
  });

  it('自由组合按语义筛选后再分配指定字名额，保留原分数、出处和解释', () => {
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
      expect(original.find(({ id }) => id === name.id)).toEqual(name);
    }
    expect(recommendNames({ ...options, characters: [...options.characters].reverse() }, 'combined').names)
      .toEqual(names);
  });
});

describe('主动参考同姓收藏', () => {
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

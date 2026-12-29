import { describe, expect, it } from 'vitest';
import { calibrate, mergeResponses, profileSchema, readProfile, recordChoices, replaceResponses } from './preferenceCalibration';
import type { NamingCharacter } from '../../types';

const scope = { surname: '江', gender: 'all', style: '中性' } as const;
const entries = '一凡 明月 知秋 文安 昭明 星辰 泽宁 千帆 沐川 书言 以宁 春晓'.split(' ');
const list = entries.map((givenName, i) => ({ givenName, score: 100 - i }));
const profile = (selected: string, names = entries.slice(0, 2)) => ({ ...scope, names, selected });

describe('V36 新名字学习与高分复核', () => {
  const glyphs = [...'明月安宁秋水春风一凡知夏'].map((char, i) => ({
    char, tone: [1, 2, 3, 4][i % 4], pinyin: ['ming', 'yue', 'an', 'ning'][i % 4],
    styleTags: [], strokes: 9, rarity: 0, element: '木', elementBasis: [], elementConfidence: 1,
    gender: 'neutral', meaning: '测试',
  } as NamingCharacter));
  const pool = ['春风', '秋水', '一凡', '知夏', '明月', '安宁'].map((givenName, i) =>
    ({ givenName, scoreBreakdown: { modern: i === 5 ? 98 : 95 } }));
  const answers = [profile('明月', ['明月', '安宁']), profile('neither', ['知夏', '一凡'])];

  it('学习未评价的双字搭配，只交换相邻名字，优先尊重直接选择且不修改原分数', () => {
    const result = calibrate(pool, scope, answers, glyphs);
    expect(result.direct.slice(0, 3)).toEqual([pool[4], pool[0], pool[1]]);
    expect(result.ordered.slice(0, 3)).toEqual([pool[4], pool[1], pool[0]]);
    expect(result.promoted).toEqual(['秋水']);
    expect(result.conflicts).toHaveLength(1);
    expect(result.highDeclined).toEqual([pool[2], pool[3]]);
    expect(pool[5].scoreBreakdown.modern).toBe(98);
    expect(new Set(result.ordered)).toEqual(new Set(pool));
  });

  it('一题、没有字典、跨姓、仅有正例或只有相当时不外推', () => {
    expect(calibrate(pool, scope, answers).estimates.size).toBe(0);
    expect(calibrate(pool, { ...scope, surname: '徐' }, answers, glyphs).ordered).toEqual(pool);
    for (const rows of [answers.slice(0, 1), [profile('tie')], [profile('明月', ['明月', '安宁', '一凡']),
      profile('安宁', ['安宁', '知夏', '春风'])]]) {
      expect(calibrate(pool, scope, rows, glyphs).estimates.size).toBe(0);
    }
  });

  it('相当锁定两项原顺序，四选一的未选项不视为负样本', () => {
    const tied = calibrate(pool, scope, [...answers, profile('tie', ['秋水', '春风'])], glyphs);
    expect(tied.ordered).toEqual(tied.direct);
    expect(tied.estimates.size).toBe(0);
    const picked = calibrate(pool, scope, [profile('明月', ['安宁', '明月', '秋水', '春风']), answers[1]], glyphs);
    expect(picked.declined).toEqual([pool[2], pool[3]]);
    expect(picked.conflicts).toEqual([]);
  });

  it('多轮保留历史，左右交换的同题覆盖，选择更新后可以恢复之前都不选的名字', () => {
    const update = mergeResponses(answers, [profile('一凡', ['一凡', '知夏'])]);
    expect(update).toHaveLength(2);
    expect(readProfile({ schema: profileSchema, responses: update })).toEqual(update);
    const latest = mergeResponses(answers, [profile('一凡', ['一凡', '安宁'])]);
    expect(calibrate(pool, scope, latest, glyphs).declined).toEqual([pool[3]]);
    expect(replaceResponses(latest, scope, [])).toEqual([]);
  });
});

describe('V35 个人审美校准', () => {
  it('都不选移到末尾，明确选边可超过高分，分数与原列表不变', () => {
    const votes = recordChoices(scope, list, [{ left: 0, right: 1, choice: 'neither' },
      { left: 2, right: 5, choice: 'right' }, { left: 3, right: 4, choice: 'skip' }]);
    expect(votes).toHaveLength(2);
    const result = calibrate(list, scope, votes);
    expect(result.ordered.at(0)).toBe(list[5]);
    expect(result.ordered.slice(-2)).toEqual(list.slice(0, 2));
    expect(result.ordered.slice(0, 10)).toContain(list[10]);
    expect(list.map((n) => n.score)).toEqual(entries.map((_, i) => 100 - i));
    expect(new Set(result.ordered)).toEqual(new Set(list));
  });

  it('按名字匹配重新生成的候选，四选一只优先选中的名字，不影响其他字形', () => {
    const responses = [profile('春晓', ['一凡', '明月', '以宁', '春晓'])];
    expect(calibrate(list, scope, responses).ordered.slice(0, 3)).toEqual([list[11], list[0], list[1]]);
    expect(calibrate(list.slice(0, 9), scope, responses).ordered).toEqual(list.slice(0, 9));
    expect(calibrate(list, scope, [profile('tie')]).ordered).toEqual(list);
  });

  it('隔离姓氏、性别和风格，可独立恢复，导出再导入一致', () => {
    const votes = readProfile(JSON.parse(JSON.stringify({ schema: profileSchema, responses: [profile('明月')] })));
    for (const other of [{ ...scope, surname: '欧阳' }, { ...scope, gender: 'male' as const },
      { ...scope, style: '温润' as const }]) {
      expect(calibrate(list, other, votes).ordered).toEqual(list);
      expect(replaceResponses(votes, other, [])).toEqual(votes);
    }
    expect(replaceResponses(votes, scope, [])).toEqual([]);
  });

  it('拒绝假造选项、重复题目、未知版本、非姓名数据', () => {
    for (const responses of [[profile('甲乙')], [profile('明月'), profile('明月', ['明月', '一凡'])],
      [profile('tie', ['一凡', '<b>'])], [profile('neither', ['一凡', '一凡'])], []]) {
      expect(() => readProfile({ schema: profileSchema, responses })).toThrow();
    }
    expect(() => readProfile({ schema: 'unknown', responses: [profile('明月')] })).toThrow();
  });
});

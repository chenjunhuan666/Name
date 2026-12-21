import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareModernScores } from './lib/recommendation-review.mjs';
import { acceptanceProtocol, acceptanceReport, reviewQueue } from './lib/recommendation-acceptance.mjs';
import { digest } from './lib/recommendation-scenarios.mjs';
import { measureVariety } from './lib/recommendation-variety.mjs';

const read = (file) => JSON.parse(readFileSync(new URL('../docs/naming-benchmark/' + file, import.meta.url), 'utf8'));

describe('整名评测样本', () => {
  it('每个原始展示姓名都有独立于排序的等级，补评与原集隔离', () => {
    const snapshot = read('recommendation-sample-v1.json');
    const original = read('reports/recommendation-quality.json');
    const visible = [];
    for (const [id, row] of Object.entries(snapshot.cases)) {
      expect(row.sha256).toBe(original.cases[id].sha256);
      expect(row.order.length).toBe(original.cases[id].visible);
      expect(row.modern.length).toBe(row.order.length);
      if (!row.preview) visible.push(...row.order);
    }
    const names = (file) => read(file).groups.flatMap((group) => group.names);
    const fixed = names('recommendation-review-v1.json');
    const extra = [...names('recommendation-review-extra-v1.json'), ...names('recommendation-review-ranking-v1.json'),
      ...names('recommendation-review-distinct-v1.json'), ...names('recommendation-review-popularity-v1.json'),
      ...names('recommendation-review-refill-v1.json'), ...names('recommendation-review-conversation-v1.json')];
    expect(visible).toHaveLength(530);
    expect(fixed).toHaveLength(452);
    expect(new Set(fixed)).toEqual(new Set(visible));
    expect(new Set([...fixed, ...extra]).size).toBe(fixed.length + extra.length);
  });

  it('补位基线单独锁定男女两组各四姓的前二十，前十和后十均有旧评阅', () => {
    const sample = read('recommendation-refill-sample-v1.json');
    const previous = read('reports/recommendation-quality-v5.json');
    const { refill } = read('reports/recommendation-quality-v6.json');
    expect(refill.sampleSha256).toBe(digest(sample));
    const rated = new Set(['', '-extra', '-ranking', '-distinct', '-popularity'].flatMap((suffix) =>
      read('recommendation-review' + suffix + '-v1.json').groups.flatMap(({ names }) => names)));
    expect(Object.keys(sample.cases)).toHaveLength(8);
    for (const surname of ['陈', '王', '李', '欧阳']) {
      for (const gender of ['male', 'female']) {
        const id = surname + '-' + gender;
        const { sha256, order } = sample.cases[id];
        expect(sha256).toBe(previous.cases[id].sha256);
        expect(order).toHaveLength(20);
        expect(new Set(order).size).toBe(20);
        expect(order.every((name) => name.startsWith(surname) && rated.has(name))).toBe(true);
      }
    }
    for (const gender of ['male', 'female']) {
      for (const stage of ['before', 'after']) {
        for (const band of ['top10', 'next10']) {
          const group = refill[gender][stage][band];
          expect(group.judged).toBe(40);
          const rows = Object.values(group.bySurname);
          expect(rows).toHaveLength(4);
          expect(rows.every((row) => row.judged === 10 && row.returned === 10)).toBe(true);
          expect(rows.reduce((total, row) => total + row.good, 0)).toBe(group.good);
        }
      }
    }
  });

  it('跨面板去重，同档不比，分数相同时计半分，换姓后独立评估', () => {
    const a = { name: '江河海', before: 90, after: 70 };
    const b = { name: '陈河海', before: 90, after: 80 };
    const c = { name: '陈清宁', before: 80, after: 85 };
    const grades = new Map([[a.name, 1], [b.name, 3], [c.name, 3]]);
    expect(compareModernScores([[a, b, c], [b, a]], grades)).toEqual({
      pairs: 2, before: { correct: 0, tied: 1, agreement: 0.25 }, after: { correct: 2, tied: 0, agreement: 1 },
    });
    expect(compareModernScores([[a], [b, c]], grades).after.agreement).toBeNull();
  });
});

describe('独立验收协议', () => {
  it('成对评阅隐藏来源与分数，左右平衡，重复决策只投一票且平局不能算赢', () => {
    const protocol = acceptanceProtocol('paired-v1');
    const historical = new Set(['everyday-v1', 'everyday-v2', 'everyday-v3', 'conversation-v1']
      .flatMap((version) => acceptanceProtocol(version).lists.map(({ surname }) => surname)));
    for (const entry of Object.values(read('recommendation-sample-v1.json').cases)) historical.add(entry.surname);
    expect(protocol.lists.every(({ surname }) => !historical.has(surname))).toBe(true);
    const cases = Object.fromEntries(protocol.lists.map(({ id, surname }) => [id, {
      order: Array.from({ length: 30 }, (_, i) => surname + '山' + String.fromCodePoint(0x4e00 + i)),
      input: id, pool: 'same', variety: { tonePairs10: 1 }, violations: 0,
    }]));
    const before = { protocol: digest(protocol), cases };
    const after = { ...structuredClone(before), baseline: digest(before) };
    for (const { order } of Object.values(after.cases)) [order[9], order[10]] = [order[10], order[9]];
    const queue = reviewQueue(before, after, protocol);
    expect(queue).toHaveLength(protocol.lists.length / 2);
    expect(queue.every((pair) => pair.length === 2 && pair.every((n) => typeof n === 'string'))).toBe(true);
    const votes = queue.map(([a]) => a.endsWith(String.fromCodePoint(0x4e00 + 10)) ? 'L====' : 'R====');
    expect(votes.filter((v) => v.startsWith('L'))).toHaveLength(queue.length / 2);
    function evaluate(choices, dev = new Set()) {
      return acceptanceReport(before, after, { queue: digest(queue), frozen: digest(after), votes: choices }, dev, protocol);
    }
    const result = evaluate(votes);
    expect(result.passed).toBe(true);
    expect(result.paired.overall).toEqual({ wins: 20, ties: 0, losses: 0 });
    expect(result.paired.contexts.work.ties).toBe(20);
    expect(evaluate(votes.map(() => '=====')).passed).toBe(false);
    expect(evaluate(votes.map((v) => v[0] + (v[0] === 'L' ? 'R' : 'L') + '===')).criteria.noContextLoss).toBe(false);
    expect(() => evaluate(votes.slice(1))).toThrow(/数量/);
    expect(() => evaluate(votes.map(() => 'XXXXX'))).toThrow(/无效/);
    expect(() => evaluate(votes, new Set([protocol.lists[0].surname + '晴川']))).toThrow(/姓氏重叠/);
    const row = after.cases[protocol.lists[0].id];
    row.pool = 'changed';
    // Rebinding the review to a new snapshot would change the anonymous queue.
    const changed = reviewQueue(before, after, protocol);
    expect(acceptanceReport(before, after, { queue: digest(changed), frozen: digest(after), votes },
      new Set(), protocol).criteria.sameCandidates).toBe(false);
    [row.order[0], row.order[9]] = [row.order[9], row.order[0]];
    expect(() => reviewQueue(before, after, protocol)).toThrow(/直接互换/);
  });

  it('四场景使用新姓氏和真实展示顺序，评阅漏项、换输入和短称不一致都不能通过', () => {
    const protocol = acceptanceProtocol('conversation-v1');
    const historical = new Set(['everyday-v1', 'everyday-v2', 'everyday-v3']
      .flatMap((key) => acceptanceProtocol(key).lists.map(({ surname }) => surname)));
    for (const entry of Object.values(read('recommendation-sample-v1.json').cases)) historical.add(entry.surname);
    expect(protocol.lists).toHaveLength(20);
    expect(protocol.lists.every(({ surname }) => !historical.has(surname))).toBe(true);
    const cases = Object.fromEntries(protocol.lists.map(({ id, surname }) => [id, {
      order: Array.from('甲乙丙丁戊己庚辛壬癸一二三四五六七八九十', (char) => surname + '山' + char),
      input: id, violations: 0, variety: { tonePairs10: 0, rhymePairs10: 0, meaningPairs10: 0, reusedLetters20: 0 },
    }]));
    const before = { protocol: digest(protocol), cases };
    const after = { ...structuredClone(before), baseline: digest(before) };
    const first = protocol.lists[0];
    const better = first.surname + '海月';
    after.cases[first.id].order[0] = better;
    const names = reviewQueue(before, after, protocol);
    const ratings = names.map((name) => [name, name === better ? '3333' : '2222']);
    const evaluate = (rows, dev = new Set()) => acceptanceReport(before, after, {
      queue: digest(names), frozen: digest(after), ratings: rows,
    }, dev, protocol);
    expect(evaluate(ratings).passed).toBe(true);
    expect(evaluate(ratings).current.changed.count).toBe(1);
    expect(evaluate(ratings.map(([n, g]) => [n, n === better ? '3331' : g])).passed).toBe(false);
    expect(() => evaluate(ratings.slice(1))).toThrow(/漏评/);
    expect(() => evaluate(ratings, new Set([first.surname + '清风']))).toThrow(/姓氏重叠/);
    expect(() => evaluate(ratings.map(([n, g]) => [n, n === first.surname + '山乙' ? '2232' : g]))).toThrow(/家人称呼/);
    after.cases[first.id].input = 'changed';
    expect(evaluate(ratings).criteria.sameInputs).toBe(false);
  });

  it('以整个姓氏隔离两组性别，检查名单缺失、重复和评阅泄漏', () => {
    const dev = new Set(Object.values(read('recommendation-sample-v1.json').cases).map((row) => row.surname));
    const protocol = acceptanceProtocol('everyday-v1');
    const acceptanceCases = protocol.lists;
    const next = acceptanceProtocol('everyday-v2');
    const last = acceptanceProtocol('everyday-v3');
    expect([...acceptanceCases, ...next.lists, ...last.lists].every(({ surname }) => !dev.has(surname))).toBe(true);
    expect(last.criteria).toEqual(protocol.criteria);
    expect(next.criteria).toEqual(protocol.criteria);
    const cases = Object.fromEntries(acceptanceCases.map(({ id, surname, gender }) => [id, {
      order: Array.from({ length: 10 }, (_, i) => surname + (gender === 'male' ? '甲' : '乙') + i),
      variety: { tonePairs10: 1, rhymePairs10: 1, meaningPairs10: 0, reusedLetters20: 0 },
      violations: 0, pool: id,
    }]));
    const before = { protocol: digest(protocol), cases };
    const after = { ...before, baseline: digest(before) };
    const queue = reviewQueue(before, after, protocol);
    expect(queue).toHaveLength(200);
    const review = { queue: digest(queue), frozen: digest(after), groups: { good: queue } };
    const report = (groups, development = new Set()) =>
      acceptanceReport(before, after, { ...review, groups }, development, protocol);
    expect(report(review.groups).passed).toBe(false);
    expect(() => report({ good: queue.slice(1) })).toThrow(/漏评/);
    expect(() => report({ good: queue, poor: [queue[0]] })).toThrow(/重复评阅/);
    expect(() => report(review.groups, new Set([queue[0]]))).toThrow(/重叠/);
    expect(() => acceptanceReport(before, after, { ...review, queue: 'changed' }, new Set(), protocol)).toThrow(/不一致/);
  });

  it('多样性按姓名对统计，释义重合多次仍然只计一对', () => {
    const a = { char: '甲', pinyin: 'a', tone: 1, meaning: '一二、三四' };
    const b = { char: '乙', pinyin: 'b', tone: 2, meaning: '五六' };
    const names = [{ characters: [a, b] }, { characters: [{ ...a, char: '丙' }, b] }];
    expect(measureVariety(names, (final) => ({ final }))).toEqual({
      tonePairs10: 1, rhymePairs10: 1, meaningPairs10: 1, reusedLetters20: 1, repeatedEnds20: 1,
    });
  });
});

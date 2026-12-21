import { describe, expect, it } from 'vitest';
import { acceptanceProtocol } from './lib/recommendation-acceptance.mjs';
import { digest } from './lib/recommendation-scenarios.mjs';
import { masculineQueue, masculineReport, preferenceQueue, reserveSpellings } from './lib/masculine-review.mjs';

function sample() {
  const protocol = acceptanceProtocol('masculine-v1');
  const held = Array.from({ length: protocol.count }, (_, i) => '甲' + String.fromCharCode(0x4e00 + i));
  const split = { protocol: digest(protocol), surnames: ['陈'], held };
  const batch = (order) => ({ cases: Object.fromEntries(protocol.lists.map(({ surname }) =>
    [surname, { input: surname, pool: 'same', order: [...order], violations: 0 }])) });
  const baseline = { split: digest(split), ...batch(held) };
  const changed = [...held];
  [changed[4], changed[5]] = [changed[5], changed[4]];
  const frozen = { baseline: digest(baseline), regression: true, fit: batch(held), admission: batch(held),
    orderOnly: batch(changed), ordering: batch(changed) };
  const args = [protocol, split, baseline, frozen];
  const queue = masculineQueue(...args);
  const review = { frozen: digest(frozen), queue: digest(queue), mismatch: [],
    grades: queue.map((s) => s.endsWith(held[5]) ? 3 : 2).join('').match(/.{1,10}/gu) };
  return { args, review, frozen, split };
}

describe('新姓氏和双字名独立验收', () => {
  it('排除开发样本、额外用例和旧列表末尾，不依赖历史好坏标签', () => {
    const previous = { development: ['甲乙'], excluded: ['乙丙'], held: ['甲乙', '乙丙', '丙丁', '丁戊', '戊己'] };
    const snapshot = { cases: { 陈: { order: [...Array(59).fill('甲乙'), '丁戊'] } } };
    expect(reserveSpellings(previous, [snapshot], ['丙丁'])).toEqual(['戊己']);
  });

  it('拒绝调优名字混入、漏评及无效投票', () => {
    const { args, review, frozen } = sample();
    expect(() => preferenceQueue(...args, { ...review, grades: [] })).toThrow('漏评');
    expect(() => preferenceQueue(...args, { ...review, mismatch: ['其他姓名'] })).toThrow('性别评阅');
    const queue = digest(preferenceQueue(...args, review));
    expect(() => masculineReport(...args, review, { review: digest(review), queue, votes: ['X'] })).toThrow('偏好票');
    Object.values(frozen.fit.cases)[0].order[59] = '混入';
    expect(() => masculineQueue(...args)).toThrow('混入');
  });

  it('只比较两边都合格的同姓人名，逐对计票，平票不算胜', () => {
    const { args, review, split } = sample();
    const pairs = preferenceQueue(...args, review);
    expect(pairs).toHaveLength(56);
    expect(pairs.every(([a, b]) => a.slice(0, -2) === b.slice(0, -2) && a !== b)).toBe(true);
    const preference = { review: digest(review), queue: digest(pairs), votes: pairs.map(() => '=') };
    const tied = masculineReport(...args, review, preference);
    expect(tied.pairs).toMatchObject({ changed: 14, ties: 56, beforeWins: 0, afterWins: 0 });
    expect(tied.admissionPassed).toBe(false);
    const votes = pairs.map(([a, b]) => a.endsWith(split.held[5]) ? 'L' : b.endsWith(split.held[5]) ? 'R' : '=');
    const report = masculineReport(...args, review, { ...preference, votes });
    expect(report.pairs).toMatchObject({ corrected: 14, reversed: 0 });
    expect(report.orderingPassed).toBe(true);
    const reversed = votes.map((v) => v === '=' ? v : v === 'L' ? 'R' : 'L');
    expect(masculineReport(...args, review, { ...preference, votes: reversed }).orderingPassed).toBe(false);
  });
});

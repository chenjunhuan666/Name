import { describe, expect, it } from 'vitest';
import { acceptanceProtocol } from './lib/recommendation-acceptance.mjs';
import { digest } from './lib/recommendation-scenarios.mjs';
import { splitCatalogue, unseenQueue, unseenReport } from './lib/unseen-review.mjs';

function fixture() {
  const protocol = acceptanceProtocol('unseen-v1');
  const held = Array.from({ length: 80 }, (_, i) => '甲' + String.fromCodePoint(0x4e00 + i));
  const split = { protocol: digest(protocol), development: ['天明'], excluded: ['天明'], surnames: ['陈'], held };
  const make = (start, reverse = false) => ({
    cases: Object.fromEntries(protocol.lists.map(({ surname }) => {
      const order = held.slice(start, start + 60);
      if (reverse) [order[0], order[1]] = [order[1], order[0]];
      return [surname, { input: surname, order, violations: 0, pool: digest(start) }];
    })),
  });
  const baseline = { split: digest(split), ...make(0) };
  const frozen = { baseline: digest(baseline), admission: make(20), ordering: make(20, true), orderOnly: make(0, true) };
  function evaluate({ rising = true, swap = false } = {}) {
    const queue = unseenQueue(protocol, split, baseline, frozen);
    const labels = queue.map((n) => {
      const index = held.indexOf(n.slice(-2));
      if (index % 20 === Number(!swap)) return '3';
      if (index < 20 && rising && index > 1) return '1';
      return '2';
    });
    return unseenReport(protocol, split, baseline, frozen, {
      frozen: digest(frozen), queue: digest(queue), grades: labels.join('').match(/.{1,10}/gu),
    });
  }
  return { protocol, split, baseline, frozen, evaluate };
}

describe('按姓氏与双字名双重留出', () => {
  it('字序独立分区，排除任何已用双字名，不随输入顺序变动', () => {
    const samples = ['山海', '天一', '明远', '听雨', '水清', '月明'];
    const initial = splitCatalogue(samples, new Set(), 'unseen-v1');
    expect(initial.held.length).toBeGreaterThan(0);
    const excluded = initial.held[0];
    const next = splitCatalogue(samples, new Set([excluded]), 'unseen-v1');
    expect(next.held).not.toContain(excluded);
    expect(next.development).toContain(excluded);
    expect(splitCatalogue(samples.reverse(), new Set([excluded]), 'unseen-v1')).toEqual(next);
  });

  it('单独验生成和排序，生成无提升时排序只能用原候选验证', () => {
    const { evaluate } = fixture();
    const result = evaluate();
    expect(result.admissionPassed).toBe(true);
    expect(result.orderingPassed).toBe(true);
    expect(result.pairs.wins).toBe(12);
    expect(evaluate({ swap: true }).orderingPassed).toBe(false);
    expect(evaluate({ rising: false })).toMatchObject({
      admissionPassed: false, orderingSource: 'baseline', orderingPassed: true,
    });
  });

  it('拒绝跨姓复用、历史姓氏、候选池泄漏、漏评和改动分数', () => {
    const { split, baseline, frozen, protocol, evaluate } = fixture();
    const surname = protocol.lists[0].surname;
    const row = frozen.ordering.cases[surname];
    row.pool = 'changed';
    expect(evaluate().orderingPassed).toBe(false);
    row.order[59] = split.development[0];
    expect(() => evaluate()).toThrow(/开发双字名/);
    split.surnames.push(surname);
    expect(() => evaluate()).toThrow(/隔离|摘要/);
    const next = fixture();
    next.split.surnames.push(surname);
    next.baseline.split = digest(next.split);
    next.frozen.baseline = digest(next.baseline);
    expect(() => next.evaluate()).toThrow(/姓氏重复/);
    const clean = fixture();
    const queue = unseenQueue(protocol, clean.split, clean.baseline, clean.frozen);
    expect(() => unseenReport(protocol, clean.split, clean.baseline, clean.frozen,
      { frozen: digest(clean.frozen), queue: digest(queue), grades: [] })).toThrow(/队列/);
    expect(digest(baseline)).toBe(frozen.baseline);
  });
});

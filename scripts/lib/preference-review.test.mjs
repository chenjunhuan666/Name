import { describe, expect, it } from 'vitest';
import { makeDeck, preferenceReview } from './preference-review.mjs';

const named = (s) => s.split(' ').map((given) => ({ given }));
const rows = ['清雅', '中性'].flatMap((style) => ['male', 'female', 'all'].map((gender) => ({
  surname: '陈', gender, style, before: named('晓桐 奕帆 诗言 楚宁 晓畅'), after: named('奕帆 诗言 思宁 楚宁 晓畅'),
})));
const deck = makeDeck(rows);
const review = preferenceReview(deck);

it('V36 高分复核分开记录两侧选边、相当和都不选，不重复统计同一答卷', () => {
  const entry = rows[0];
  const engine = preferenceReview(makeDeck([{ ...entry,
    before: entry.before.map((n) => ({ ...n, modern: 96 })),
    after: entry.after.map((n) => ({ ...n, modern: 95 })),
  }], 36));
  const answers = new Map();
  for (const [i, choice] of engine.choices.entries()) {
    const sheet = engine.start();
    sheet.cards[0].choice = choice;
    sheet.cards[0].flip = i === 0;
    expect(engine.collect(answers, sheet)).toBe(true);
    expect(engine.collect(answers, sheet)).toBe(false);
  }
  const { highScores } = engine.tally(answers);
  expect(highScores).toHaveLength(2);
  expect(highScores.find((n) => n.score === 96)).toMatchObject({ picked: 0, alternative: 2, tied: 1, neither: 1 });
  expect(highScores.find((n) => n.score === 95)).toMatchObject({ picked: 2, alternative: 0, tied: 1, neither: 1 });
});

it('V35 前五未动时对照前十，导出仅含本人的实际选择，左右顺序可逆', () => {
  const input = rows.slice(0, 3).map((r) => ({
    ...r, before: [...r.before, ...named('江月')], after: [...r.before, ...named('书宁')],
  }));
  const v35 = makeDeck(input, 35);
  expect(v35.pairs).toHaveLength(3);
  expect(v35.pairs[0].ranks).toEqual([6, 6]);
  const engine = preferenceReview(v35), ballot = engine.start();
  expect(() => engine.profile(ballot)).toThrow();
  Object.assign(ballot.cards[0], { flip: true, choice: '左' });
  ballot.cards[1].choice = '都不选';
  const exported = engine.profile(ballot);
  expect(exported.responses.map((r) => r.selected)).toEqual(['书宁', 'neither']);
  expect(exported.schema).toBe('name-preferences-v1');
  expect(() => preferenceReview(makeDeck(input, 34)).validate(ballot)).toThrow();
});

it('V34 还原盲选左右位置，按实际分差统计一致性，同分、缺分、非偏好分别处理', () => {
  const current = makeDeck(rows.map((r, i) => ({
    ...r, before: r.before.map((n) => ({ ...n, modern: 92 })),
    after: r.after.map((n) => ({ ...n, modern: [94, 94, 92, undefined, 91, 90][i] })),
  })), 34);
  const engine = preferenceReview(current);
  expect(() => engine.validate(review.start())).toThrow();
  const ballot = engine.start(), records = new Map();
  for (const card of ballot.cards) {
    card.flip = card.index % 2 === 0;
    card.choice = card.index < 4 ? '左' : card.index === 4 ? '相当' : '都不选';
  }
  engine.collect(records, ballot);
  const result = engine.tally(records);
  expect(result.groups['合计']).toEqual([2, 2, 1, 1]);
  expect(result.agreement['合计']).toEqual([1, 1, 1]);
  expect(result.agreement['中性']).toEqual([0, 0, 0]);
});

describe('V33 离线盲选', () => {
  it('排除纯换序，每个改变的列表只比较一个退出与新入围的名字', () => {
    const reversed = { ...rows[0], after: rows[0].before.slice().reverse() };
    expect(makeDeck([reversed]).pairs).toHaveLength(0);
    expect(deck.pairs[0].names).toEqual(['晓桐', '思宁']);
    expect(deck.pairs[0].ranks).toEqual([1, 3]);
    const cards = review.start().cards;
    expect(new Set(cards.map((c) => c.index)).size).toBe(rows.length);
    for (const style of ['清雅', '中性']) {
      const subset = cards.filter((c) => rows[c.index].style === style);
      expect(subset[0].flip).not.toBe(subset[1].flip);
      expect(subset[0].flip).toBe(subset[2].flip);
    }
  });

  it('按展示位置还原版本，相当、都不选、未作答分别处理，理由不重复计票', () => {
    const ballot = review.start();
    const records = new Map();
    expect(review.tally(records).sessions).toBe(0);
    const [one, two, tie, neither] = ballot.cards;
    one.choice = one.flip ? '右' : '左';
    one.reason = '寓意';
    two.choice = two.flip ? '左' : '右';
    tie.choice = '相当';
    neither.choice = '都不选';
    review.collect(records, JSON.parse(JSON.stringify(ballot)));
    const stats = review.tally(records);
    expect(stats.groups['合计']).toEqual([1, 1, 1, 1]);
    expect(stats.groups['原因 · 寓意']).toEqual([1, 0, 0, 0]);
    expect(stats.covered).toBe(4);
    expect(stats.sessions).toBe(1);
  });

  it('同答卷仅接受增量，拒绝过期、冲突、异版和伪造选择', () => {
    const records = new Map(), ballot = review.start();
    expect(() => review.collect(records, ballot)).toThrow();
    ballot.cards[0].choice = '左';
    expect(review.collect(records, ballot)).toBe(true);
    expect(review.collect(records, ballot)).toBe(false);
    const initial = structuredClone(ballot);
    ballot.cards[1].choice = '右';
    expect(review.collect(records, ballot)).toBe(true);
    expect(() => review.collect(records, initial)).toThrow();
    ballot.cards[0].choice = '右';
    expect(() => review.collect(records, ballot)).toThrow();
    expect(() => review.validate({ ...ballot, deck: 'V32' })).toThrow();
    for (const patch of [{ choice: 'V33' }, { reason: '其他' }, { flip: 1 }, { index: ballot.cards[1].index }]) {
      const forged = structuredClone(ballot);
      Object.assign(forged.cards[0], patch);
      expect(() => review.validate(forged)).toThrow();
    }
    expect(review.tally(records).covered).toBe(2);
  });
});

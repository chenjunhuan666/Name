import { expect, it } from 'vitest';
import { digest } from './lib/recommendation-scenarios.mjs';
import { exposure, queueFor, reviewStyles, supportProtocol } from './lib/style-review.mjs';

it('跨风格重复按同姓多出的位置计数，换姓影响双字名覆盖，不算同一家庭看过的名字', () => {
  const rows = [
    { surname: '陈', order: ['家润', '明谦'] },
    { surname: '陈', order: ['家润', '柏源'] },
    { surname: '陈', order: ['家润'] },
    { surname: '欧阳', order: ['家润'] },
  ];
  expect(exposure(rows, 1)).toEqual({ positions: 4, repeated: 2, uniqueGiven: 1, uniqueFull: 2 });
  expect(exposure(rows, 2)).toEqual({ positions: 6, repeated: 2, uniqueGiven: 3, uniqueFull: 4 });
});

it('盲评按完整姓名去重，不能靠空对照或缺项通过', () => {
  const row = { surname: '陈', style: '温润', order: ['家润'] };
  const before = { split: 'split', data: 'data', cases: [row], shadow: [row] };
  const after = { before: digest(before), split: before.split, data: before.data, cases: [row] };
  const queue = queueFor(before, after);
  expect(queue).toEqual(['陈家润']);
  const review = { frozen: digest(after), queue: digest(queue), grades: ['3'], mismatch: [] };
  expect(reviewStyles(before, after, review).pass).toEqual({ literary: false, warm: false });
  expect(() => reviewStyles(before, after, { ...review, grades: [] })).toThrow();
  expect(() => queueFor(before, { ...after, data: 'changed' })).toThrow();
});

it('变更抽样只看进入和退出名单的姓名，换位和已保留的前二十不能计入', () => {
  const head = Array.from({ length: 20 }, (_, i) => String(i));
  const row = { surname: '陈', style: '清雅', order: [...head, '甲乙', '丙丁', '戊己'] };
  const before = { split: 'split', data: 'data', cases: [row] };
  const after = { ...before, before: digest(before), cases: [{ ...row, order: [...head, '戊己', '庚辛', '甲乙'] }] };
  const queue = queueFor(before, after, supportProtocol);
  expect(queue.sort()).toEqual(['陈丙丁', '陈庚辛']);
  const review = { frozen: digest(after), queue: digest(queueFor(before, after, supportProtocol)), grades: ['33'], mismatch: [] };
  expect(() => reviewStyles(before, after, review, supportProtocol)).toThrow(/缺失/);
});

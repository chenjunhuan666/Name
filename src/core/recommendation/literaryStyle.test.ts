import { expect, it } from 'vitest';
import { contemporaryNetwork } from './literaryStyle';

it('当代搭配网络排除当前字序，两个语料中出现的同名只计一次', () => {
  const others = { 甲: '丙丁戊己', 庚: '乙丙', 辛: '乙丁', 壬: '乙戊', 癸: '乙己' };
  const anchors = new Set('甲乙丙庚');
  const reference = contemporaryNetwork([others]);
  const repeated = contemporaryNetwork([others, { ...others, 甲: '乙丙丁戊己' }]);
  expect(reference.coherence('甲', '乙')?.breadth).toBe(4);
  expect(repeated.coherence('甲', '乙')).toEqual(reference.coherence('甲', '乙'));
  expect(repeated.preference(anchors)('甲', '乙')).toEqual(reference.preference(anchors)('甲', '乙'));
});

it('两边都曾搭配多个字仍需交叉印证，单个高频尾字不能撑起整名', () => {
  const one = { 甲: '乙丙丁戊己', 庚: '乙丙', 辛: '乙丙', 壬: '乙丙', 癸: '乙丙' };
  expect(contemporaryNetwork([one]).coherence('甲', '乙')).toBeUndefined();
  expect(contemporaryNetwork([one]).coherence('乙', '甲')).toBeUndefined();
});

import { expect, it } from 'vitest';
import { partnerLift } from './styleEvidence';
import { cadenceCost } from './gentleStyle';

it('姓氏单次同调只是轻微信号，明显同音更重，缺失读音不推断', () => {
  const surname = { pinyin: 'chén', tone: 2 };
  const first = { pinyin: 'sī', tone: 1 };
  const last = { pinyin: 'yuǎn', tone: 3 };
  const light = cadenceCost(surname, { pinyin: 'míng', tone: 2 }, last);
  expect(cadenceCost(surname, first, last)).toBeLessThan(light);
  expect(cadenceCost(surname, first, surname)).toBeGreaterThan(light);
  expect(cadenceCost(surname, surname, surname)).toBeLessThanOrEqual(4);
  expect(cadenceCost({ pinyin: '', tone: 0 }, first, last)).toBe(0);
});

it('评估风格搭配时，单字和总体同时剔除当前组合，孤立证据回到中性', () => {
  const population = { total: 100, matches: 20 };
  const lift = partnerLift({ total: 10, matches: 4 }, population, 0);
  expect(lift).toBeGreaterThan(0);
  expect(partnerLift({ total: 10.5, matches: 4.5 }, { total: 100.5, matches: 20.5 }, 0.5)).toBeCloseTo(lift);
  expect(partnerLift({ total: 1, matches: 1 }, population, 1)).toBe(0);
  expect(partnerLift({ total: 10, matches: 2 }, population, 0)).toBeCloseTo(0);
  expect(partnerLift({ total: 10, matches: 0 }, population, 0)).toBeLessThan(0);
});

it('当前组合没有命中目标风格时只扣样本权重，不能从匹配量中重复扣除', () => {
  const lift = partnerLift({ total: 10, matches: 4 }, { total: 100, matches: 20 }, 0);
  expect(partnerLift({ total: 10.5, matches: 4 }, { total: 100.5, matches: 20 }, 0.5, false)).toBeCloseTo(lift);
  expect(partnerLift({ total: 0.5, matches: 0 }, { total: 100, matches: 20 }, 0.5, false)).toBe(0);
});

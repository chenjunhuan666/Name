import { expect, it } from 'vitest';
import { supplementalPairs } from './build-style-pairs.mjs';

it('低频补充与既有男名索引分离，不保留孤例、重复姓氏、标签分歧和主库搭配', () => {
  const corpus = [
    '赵甲乙,男', '钱甲乙,男', '赵乙甲,女', '钱乙甲,女', '孙乙甲,女', '李乙甲,女',
    '赵甲丙,男', '钱甲丙,男', '孙甲丙,男', '赵甲丁,女', '赵甲丁,女', '赵甲戊,女',
    '赵乙丙,女', '钱乙丙,男', '赵丙丁,女', '钱丙丁,未知', '赵丙戊,未知', '钱丙戊,未知',
    ...Array.from('赵钱孙李周', (s) => s + '丁乙,女'),
  ];
  expect(supplementalPairs(corpus.join('\n'), new Set('甲乙丙丁戊'), true))
    .toEqual({ masculine: { 甲: '乙' }, feminine: { 乙: '甲' } });
});

it('只保留三或四个不同姓氏且方向一致的有序组合，与主库和混合记录互斥', () => {
  const rows = (pair, surnames) => Array.from(surnames, (s) => s + pair + ',男');
  const corpus = [
    ...rows('甲乙', '赵钱孙'), ...rows('乙甲', '赵钱孙李'), ...rows('甲丙', '赵钱孙李周'),
    ...rows('甲丁', '赵钱'), ...rows('甲戊', '赵赵钱'), ...rows('甲己', '赵钱孙'), '李甲己,未知',
    ...rows('丁甲', '赵钱孙'), '李丁甲,女', ...rows('甲甲', '赵钱孙'), ...rows('甲庚', '赵钱孙'),
  ];
  expect(supplementalPairs(corpus.join('\n'), new Set('甲乙丙丁戊己'))).toEqual({ 甲: '乙', 乙: '甲' });
});

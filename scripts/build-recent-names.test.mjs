import { expect, it } from 'vitest';
import { aggregate, recentRows } from './build-recent-names.mjs';

const allowed = new Set('甲乙丙丁');
const tsv = [
  'name\tgender\twca_id\tsub_id\tcountry_id',
  'A (欧阳甲乙)\tm\t2015AAA01\t1\tChina',
  'B (余甲乙)\tm\t2015AAA01\t1\tChina',
  'C (陈甲乙)\tm\t2018AAA02\t2\tChina',
  'D (刘丙丁)\tf\t2026AAA03\t1\tChina',
  'E (周乙丙)\tf\t2019AAA04\t1\tChina',
  'F (胡丁丁)\tf\t2024AAA05\t1\tChina',
  'G (郑甲丁)\tm\t2014AAA06\t1\tChina',
  'H (孙甲丁)\tm\t2025AAA07\t1\tUSA',
  'I (张甲丙)\tu\t2025AAA08\t1\tChina',
  'J (赵甲戊)\tm\t2025AAA09\t1\tChina',
].join('\r\n');

it('仅按编号保留一条当代记录，正确识别复姓、年份和受支持字位', () => {
  const rows = [];
  recentRows(tsv, allowed, (...parts) => rows.push(parts));
  expect(rows).toEqual([['甲乙', 'm', '欧阳'], ['丙丁', 'f', '刘'], ['乙丙', 'f', '周']]);
  const earlier = [];
  recentRows(tsv, allowed, (...parts) => earlier.push(parts), true);
  expect(earlier).toEqual([['甲丁', 'm', '郑']]);
  expect(() => recentRows('name', allowed, () => {})).toThrow('字段');
});

it('同姓重复、性别冲突均不能补充搭配，不保存参赛编号或全名', () => {
  const result = aggregate(tsv, allowed, (visit) => {
    visit('甲乙', '男', '欧阳');
    visit('丙丁', '女', '李');
    visit('乙丙', '男', '王');
    visit('乙丙', '女', '冯');
  }, new Map());
  expect(result.pairs).toEqual({ masculine: {}, feminine: { 丙: '丁' } });
  expect(result.slots).toEqual([{}, {}]);
  expect(JSON.stringify(result)).not.toMatch(/AAA|欧阳|刘丙丁/u);
});

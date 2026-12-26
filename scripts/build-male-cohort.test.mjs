import { expect, it } from 'vitest';
import { maleCohort } from './build-male-cohort.mjs';

const allowed = new Set('甲乙丙丁戊己庚');
const row = (id, label, lang = 'zh', male = true) => ({
  p: { value: 'item/' + id },
  name: { value: label, 'xml:lang': lang },
  sex: { value: male ? 'sex/Q6581097' : 'sex/Q6581072' },
});

it('合并同一实体的多种中文标签，优先简体，过滤性别冲突及不符合字库的姓名', () => {
  const sample = [row(1, '黄丙丁'), row(1, '欧阳甲乙', 'zh-hans'), row(2, '王甲乙'),
    row(3, '何甲丙'), row(3, '何甲丙', 'zh-cn', false), row(4, '许甲甲'), row(5, '张辛甲')];
  const build = (rows) => maleCohort(rows, allowed, () => {}, () => {});
  expect(build(sample)).toEqual(build([...sample].reverse()));
  expect(build(sample)).toEqual({ people: 5, count: 2, spellings: 1, pairs: { 甲: '乙' }, slots: [{}, {}] });
  expect(JSON.stringify(build(sample))).not.toMatch(/item|欧阳|王甲乙/u);
});

it('按不同搭配累计字位，跨来源同姓重复不能自证，异性或未知记录不能佐证', () => {
  const sample = [...'乙丙丁戊己'].map((c, i) => row(i, '刘甲' + c));
  const result = maleCohort([...sample, row(6, '张甲乙')], allowed, (visit) => {
    visit('甲丙', '男', '刘');
    visit('甲丁', '女', '钱');
    visit('甲戊', '', '周');
  }, (visit) => {
    visit('甲己', 'm', '吴');
    visit('甲丁', 'm', '何');
  });
  expect(result.slots).toEqual([{ 甲: 5 }, {}]);
  expect(result.pairs).toEqual({ 甲: '乙己' });
});

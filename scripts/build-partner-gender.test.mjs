import { describe, expect, it } from 'vitest';
import { collectGenderSlots } from './build-partner-gender.mjs';

describe('按位置汇总低频搭配', () => {
  it('同序只算一次，倒序分开，未知标签参与比例分母，复姓不计入名', () => {
    const corpus = [
      '陈甲乙,男', '王甲乙,男', '李甲乙,男', '刘甲乙,未知',
      '欧阳乙甲,女', '陈乙丙,男', '李乙丙,未知', '王甲甲,女', '张甲,男',
    ].join('\n');
    const slots = collectGenderSlots(corpus, new Set('甲乙丙'));
    expect(slots.total).toEqual([1, 1]);
    expect(slots.start).toEqual({ letters: '乙甲', counts: '0,1,1,0' });
    expect(slots.end).toEqual({ letters: '乙甲', counts: '1,0,0,1' });
  });

  it('与主索引的五条门槛互斥，字库外的字只提供搭配背景', () => {
    const corpus = [...'陈王李刘张'].map((surname) => surname + '甲乙,男').concat('陈乙丙,女');
    expect(collectGenderSlots(corpus.join('\n'), new Set('甲乙'))).toEqual({
      total: [0, 1], start: { letters: '乙', counts: '0,1' }, end: { letters: '', counts: '' },
    });
  });
});

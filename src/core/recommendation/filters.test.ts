import { describe, expect, it } from 'vitest';
import { buildKeepFilters } from './filters';

describe('指定双字预览的保留和排除操作', () => {
  const full = '钰安宁悦欣雅婷芳华静思彤雪佳文雨';

  it('超过输入框上限时不生成会挤掉旧排除字的更新', () => {
    expect(buildKeepFilters(full, '清', '洁')).toBeUndefined();
    expect(buildKeepFilters('𠮷' + full.slice(2), '清', '洁')).toBeUndefined();
  });

  it('剩一个位置时追加排除字，保留原有顺序', () => {
    expect(buildKeepFilters(full.slice(0, -1), '清', '洁')).toEqual({
      includeCharacters: '清', excludeCharacters: full.slice(0, -1) + '洁',
    });
  });

  it('先去重、去除保留字和分隔符，再判断容量', () => {
    expect(buildKeepFilters(full, '清', '钰')).toEqual({ includeCharacters: '清', excludeCharacters: full });
    expect(buildKeepFilters('钰、清钰雨', '清', '洁')).toEqual({ includeCharacters: '清', excludeCharacters: '钰雨洁' });
  });
});

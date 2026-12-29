import { describe, expect, it } from 'vitest';
import { analyzeBazi } from '../core/bazi/strengthAnalysis';
import { collectFavoritePreference } from '../core/recommendation/favoritePreference';
import {
  MAX_NAMING_HISTORY,
  MAX_RECENT_VIEWS,
  createFavoriteNameRecord,
  createNamingHistoryRecord,
  createRecentNameViewRecord,
} from '../core/storage/namingPersistence';
import type { Bazi, GeneratedName } from '../types';
import { initialNamingState, namingReducer } from './namingStore';

const bazi: Bazi = {
  year: { stem: '丙', branch: '午' },
  month: { stem: '丙', branch: '申' },
  day: { stem: '癸', branch: '亥' },
  hour: { stem: '庚', branch: '申' },
};
const analysis = analyzeBazi(bazi);
const name = {
  id: 'name-1',
  fullName: '陈高林',
  givenName: '高林',
  surname: '陈',
  pinyin: 'chén gāo lín',
  score: 100,
} as GeneratedName;

describe('Phase 9 命名状态', () => {
  it('温润试用按本次选择生效，切换条件后恢复默认', () => {
    const preview = namingReducer(initialNamingState, { type: 'UPDATE_NAME_FILTERS',
      payload: { style: '温润', warmPreview: true } });
    expect(preview.nameFilters.warmPreview).toBe(true);
    for (const payload of [{ style: '书卷' }, { gender: 'female' }, { mode: 'combined' }, { includeCharacters: '宁' }] as const) {
      const next = namingReducer(preview, { type: 'UPDATE_NAME_FILTERS', payload });
      expect(next.nameFilters.warmPreview).toBeUndefined();
    }
  });
  it('风格参考跨取名方式保留，关闭少见偏好或更换起名对象时清空', () => {
    const styleExamples = ['思远', '书恒'];
    const active = namingReducer({ ...initialNamingState, surname: '陈' }, {
      type: 'UPDATE_NAME_FILTERS', payload: { preferDistinct: true, styleExamples },
    });
    expect(namingReducer(active, { type: 'UPDATE_NAME_FILTERS', payload: { mode: 'combined' } })
      .nameFilters.styleExamples).toEqual(styleExamples);
    for (const payload of [{ preferDistinct: false }, { gender: 'female' }] as const) {
      expect(namingReducer(active, { type: 'UPDATE_NAME_FILTERS', payload }).nameFilters.styleExamples).toBeUndefined();
    }
    expect(namingReducer(active, { type: 'SET_SURNAME', payload: '林' }).nameFilters.styleExamples).toBeUndefined();
  });

  it('参考名单仅在主动应用时更新，更改性别、模式或录入信息后结束本轮参考', () => {
    const item = createFavoriteNameRecord({
      ...name,
      characters: [
        { char: '高', tone: 1, styleTags: ['大气'] },
        { char: '林', tone: 2, styleTags: ['自然'] },
      ],
    } as GeneratedName);
    const favoritePreference = collectFavoritePreference('陈', [item]);
    expect(favoritePreference).toBeDefined();
    const saved = namingReducer({ ...initialNamingState, surname: '陈' }, {
      type: 'SET_FAVORITE', payload: { record: item, saved: true },
    });
    expect(saved.nameFilters.favoritePreference).toBeUndefined();
    const applied = namingReducer(saved, {
      type: 'UPDATE_NAME_FILTERS', payload: { favoritePreference },
    });
    const changed = namingReducer(applied, { type: 'SET_FAVORITE', payload: { record: item, saved: false } });
    expect(changed.nameFilters.favoritePreference).toBe(favoritePreference);
    expect(changed.favorites).toEqual([]);
    for (const payload of [{ gender: 'female' }, { mode: 'combined' }, { favoritePreference: undefined }] as const) {
      expect(namingReducer(changed, { type: 'UPDATE_NAME_FILTERS', payload }).nameFilters.favoritePreference)
        .toBeUndefined();
    }
    expect(namingReducer(changed, { type: 'SET_BAZI', payload: bazi }).nameFilters.favoritePreference)
      .toBeUndefined();
  });

  it('查看详情时沿用本轮筛选条件，更换起名对象或重新录入时清空', () => {
    const filtered = namingReducer(initialNamingState, {
      type: 'UPDATE_NAME_FILTERS',
      payload: {
        mode: 'combined', sortBy: 'score', gender: 'female', includeCharacters: '清',
        excludeCharacters: '宁', excludedStyles: ['古典'], classicPreference: 'tang', preferDistinct: true,
      },
    });
    const expanded = namingReducer(filtered, {
      type: 'UPDATE_NAME_FILTERS', payload: { visibleLimit: 60 },
    });
    const viewed = namingReducer(expanded, {
      type: 'RECORD_NAME_VIEW', payload: createRecentNameViewRecord(name),
    });
    expect(initialNamingState.nameFilters.preferDistinct).toBe(false);
    expect(viewed.nameFilters).toEqual({ ...filtered.nameFilters, visibleLimit: 60, preferDistinct: true });
    expect(namingReducer(viewed, { type: 'SET_BAZI', payload: bazi }).nameFilters)
      .toEqual(initialNamingState.nameFilters);
    expect(namingReducer(viewed, { type: 'SET_SURNAME', payload: '李' }).nameFilters)
      .toEqual(initialNamingState.nameFilters);
    expect(namingReducer(viewed, { type: 'SET_GENDER', payload: 'female' }).nameFilters)
      .toEqual(initialNamingState.nameFilters);
  });

  it('按明确的收藏意图更新完整姓名快照', () => {
    const record = createFavoriteNameRecord(name, '2026-08-20T00:00:00.000Z');
    const saved = namingReducer(initialNamingState, {
      type: 'SET_FAVORITE',
      payload: { record, saved: true },
    });

    expect(saved.favorites).toEqual([record]);
    expect(
      namingReducer(saved, {
        type: 'SET_FAVORITE',
        payload: { record, saved: false },
      }).favorites,
    ).toEqual([]);
  });

  it('最近浏览去重置顶并限制为固定条数', () => {
    const names = Array.from({ length: MAX_RECENT_VIEWS + 2 }, (_, index) => ({
      ...name,
      id: `name-${index}`,
      fullName: `陈姓名${index}`,
    }));
    const state = names.reduce(
      (current, currentName, index) =>
        namingReducer(current, {
          type: 'RECORD_NAME_VIEW',
          payload: createRecentNameViewRecord(
            currentName,
            `2026-08-20T00:${String(index).padStart(2, '0')}:00.000Z`,
          ),
        }),
      initialNamingState,
    );

    expect(state.recentViews).toHaveLength(MAX_RECENT_VIEWS);
    expect(state.recentViews[0]?.name.id).toBe(
      `name-${MAX_RECENT_VIEWS + 1}`,
    );

    const revisited = namingReducer(state, {
      type: 'RECORD_NAME_VIEW',
      payload: createRecentNameViewRecord(
        names[3]!,
        '2026-08-20T01:00:00.000Z',
      ),
    });
    expect(revisited.recentViews[0]?.name.id).toBe('name-3');
    expect(
      revisited.recentViews.filter(({ name: item }) => item.id === 'name-3'),
    ).toHaveLength(1);
  });

  it('限制起名历史数量，并可恢复历史会话而不清除收藏', () => {
    const records = Array.from(
      { length: MAX_NAMING_HISTORY + 2 },
      (_, index) =>
        createNamingHistoryRecord(
          {
            inputMode: 'bazi',
            surname: index === 0 ? '陈' : '林',
            gender: 'male',
            bazi,
            analysis,
          },
          `2026-08-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`,
        ),
    );
    const withHistory = records.reduce(
      (current, record) =>
        namingReducer(current, {
          type: 'ADD_NAMING_HISTORY',
          payload: record,
        }),
      {
        ...initialNamingState,
        favorites: [
          createFavoriteNameRecord(name, '2026-08-20T00:00:00.000Z'),
        ],
      },
    );

    expect(withHistory.namingHistory).toHaveLength(MAX_NAMING_HISTORY);

    const filtered = namingReducer(withHistory, {
      type: 'UPDATE_NAME_FILTERS', payload: { includeCharacters: '清' },
    });
    const restored = namingReducer(filtered, {
      type: 'RESTORE_NAMING_HISTORY',
      payload: records[0]!,
    });
    expect(restored.surname).toBe('陈');
    expect(restored.bazi).toEqual(bazi);
    expect(restored.generatedNames).toEqual([]);
    expect(restored.nameFilters).toEqual(initialNamingState.nameFilters);
    expect(restored.favorites).toHaveLength(1);
  });

  it('未提供八字倾向时禁止落入禁用的 element 排序，有八字分析时允许按五行排序', () => {
    const withoutBazi = namingReducer(initialNamingState, {
      type: 'UPDATE_NAME_FILTERS',
      payload: { sortBy: 'element' },
    });
    expect(withoutBazi.nameFilters.sortBy).toBe('recommended');

    const withBazi = namingReducer(
      { ...initialNamingState, bazi, analysis },
      { type: 'UPDATE_NAME_FILTERS', payload: { sortBy: 'element' } },
    );
    expect(withBazi.nameFilters.sortBy).toBe('element');
  });
});

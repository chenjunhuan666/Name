import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeBazi } from '../bazi/strengthAnalysis';
import { canApplyRecordAction, updateNamingRecords } from '../../store/namingStore';
import {
  createFavoriteNameRecord,
  createNamingHistoryRecord,
  createRecentNameViewRecord,
  LEGACY_NAMING_STORAGE_KEY,
  LEGACY_UNVERSIONED,
  loadNamingData,
  loadStoredNamingData,
  loadStoredNamingDataIfChanged,
  migrateV2ToV3,
  NAMING_STORAGE_KEY,
  restoreNamingDataFromV1,
  saveNamingData,
  updateNamingData,
  updateNamingDataWithSnapshot,
} from './namingPersistence';
import type {
  Bazi,
  CalendarResult,
  GeneratedName,
  NamingRecordVersions,
} from '../../types';

const bazi: Bazi = {
  year: { stem: '丙', branch: '午' },
  month: { stem: '丙', branch: '申' },
  day: { stem: '癸', branch: '亥' },
  hour: { stem: '庚', branch: '申' },
};
const analysis = analyzeBazi(bazi);
const name: GeneratedName = {
  id: '9648-9ad8-6797',
  surname: '陈',
  givenName: '高林',
  fullName: '陈高林',
  pinyin: 'chén gāo lín',
  tones: [2, 1, 2],
  elements: ['木', '木'],
  characters: [
    {
      char: '高',
      pinyin: 'gāo',
      tone: 1,
      element: '木',
      elementConfidence: 0.8,
      elementBasis: ['测试数据'],
      meaning: '高远',
      gender: 'neutral',
      rarity: 1,
      styleTags: ['儒雅'],
    },
    {
      char: '林',
      pinyin: 'lín',
      tone: 2,
      element: '木',
      elementConfidence: 0.9,
      elementBasis: ['测试数据'],
      meaning: '生机',
      gender: 'neutral',
      rarity: 1,
      styleTags: ['自然'],
    },
  ],
  meaning: '志向高远，生机蓬勃',
  styleTags: ['儒雅', '自然'],
  score: 100,
  scoreBreakdown: {
    element: 100,
    meaning: 100,
    phonetic: 100,
    classic: 100,
    homophone: 100,
    shape: 100,
    rarity: 100,
  },
  scoreExplanations: {
    element: '测试说明',
    meaning: '测试说明',
    phonetic: '测试说明',
    classic: '测试说明',
    homophone: '测试说明',
    shape: '测试说明',
    rarity: '测试说明',
  },
  phoneticAssessment: {
    score: 100,
    initials: ['g', 'l'],
    finals: ['ao', 'in'],
    notes: ['音律顺畅'],
  },
  homophoneAssessment: {
    safe: true,
    score: 100,
    normalizedFullName: 'chengao lin',
    matches: [],
  },
  recommendation: '测试推荐语',
};
const calendarResult = {
  lunarDate: { year: 2026, month: 7, day: 5, isLeapMonth: false },
  solarDate: new Date('2026-08-17T07:28:00.000Z'),
  solarDateText: '2026-08-17 15:28',
  hourBranch: '申',
  hourLabel: '申时（15:00–16:59）',
  bazi,
  calculationNotes: [],
} satisfies CalendarResult;

function createMemoryStorage() {
  const values = new Map<string, string>();

  return {
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
  };
}

function withoutVersions<T extends NamingRecordVersions>(record: T) {
  const {
    storageSchemaVersion: _storageSchemaVersion,
    dataVersion: _dataVersion,
    ruleVersion: _ruleVersion,
    namingModelVersion: _namingModelVersion,
    ...legacy
  } = record;
  void _storageSchemaVersion;
  void _dataVersion;
  void _ruleVersion;
  void _namingModelVersion;
  return legacy;
}

describe('Phase 9 本地数据持久化', () => {
  it('保存并恢复收藏、最近浏览和自动排盘会话', () => {
    const storage = createMemoryStorage();
    const favorite = createFavoriteNameRecord(
      name,
      '2026-08-20T00:00:00.000Z',
    );
    const recentView = createRecentNameViewRecord(
      name,
      '2026-08-20T00:01:00.000Z',
    );
    const history = createNamingHistoryRecord(
      {
        inputMode: 'birth',
        surname: '陈',
        gender: 'male',
        birthInfo: {
          calendar: 'lunar',
          lunarDate: calendarResult.lunarDate,
          hour: 15,
          minute: 28,
          location: '深圳市',
        },
        calendarResult,
        bazi,
        analysis,
      },
      '2026-08-20T00:02:00.000Z',
    );

    expect(
      saveNamingData(
        {
          favorites: [favorite],
          namingHistory: [history],
          recentViews: [recentView],
        },
        storage,
      ),
    ).toBe(true);

    const restored = loadNamingData(storage);
    expect(restored.favorites[0]?.name.fullName).toBe('陈高林');
    expect(restored.recentViews[0]?.viewedAt).toBe(
      '2026-08-20T00:01:00.000Z',
    );
    expect(restored.namingHistory[0]?.calendarResult?.solarDate).toBeInstanceOf(
      Date,
    );
    expect(
      restored.namingHistory[0]?.calendarResult?.solarDate.toISOString(),
    ).toBe('2026-08-17T07:28:00.000Z');
    expect(restored.favorites[0]).toMatchObject({
      storageSchemaVersion: 2,
      dataVersion: '3.0.0',
      ruleVersion: '3.0.0',
      namingModelVersion: '3.0.0',
    });
  });

  it('遇到损坏或未知版本数据时返回安全空数据', () => {
    const storage = createMemoryStorage();
    storage.setItem(LEGACY_NAMING_STORAGE_KEY, '{broken');

    expect(loadNamingData(storage)).toEqual({
      favorites: [],
      namingHistory: [],
      recentViews: [],
    });

    storage.setItem(
      LEGACY_NAMING_STORAGE_KEY,
      JSON.stringify({ version: 99, favorites: [{ name }] }),
    );
    expect(loadNamingData(storage).favorites).toEqual([]);
  });

  it('过滤同版本中结构残缺的姓名和四柱记录', () => {
    const storage = createMemoryStorage();
    const incompleteName = { id: 'broken-name', fullName: '残缺姓名' };

    storage.setItem(
      NAMING_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        favorites: [
          { name: incompleteName, savedAt: '2026-08-20T00:00:00.000Z' },
        ],
        recentViews: [
          { name: incompleteName, viewedAt: '2026-08-20T00:01:00.000Z' },
        ],
        namingHistory: [
          {
            id: 'broken-history',
            createdAt: '2026-08-20T00:02:00.000Z',
            inputMode: 'bazi',
            surname: '陈',
            gender: 'male',
            bazi: { year: { stem: '甲', branch: '子' } },
            analysis: {},
          },
        ],
      }),
    );

    expect(loadNamingData(storage)).toEqual({
      favorites: [],
      namingHistory: [],
      recentViews: [],
    });
  });

  it('把 V1 三类有效记录迁移到 V2，保留原始值与姓名快照并稳定重复执行', () => {
    const storage = createMemoryStorage();
    const favorite = createFavoriteNameRecord(
      name,
      '2026-08-20T00:00:00.000Z',
    );
    const recentView = createRecentNameViewRecord(
      name,
      '2026-08-20T00:01:00.000Z',
    );
    const history = createNamingHistoryRecord(
      {
        inputMode: 'bazi',
        surname: '陈',
        gender: 'male',
        bazi,
        analysis,
      },
      '2026-08-20T00:02:00.000Z',
    );
    const legacyPayload = JSON.stringify({
      version: 1,
      favorites: [withoutVersions(favorite)],
      namingHistory: [withoutVersions(history)],
      recentViews: [withoutVersions(recentView)],
    });
    storage.setItem(LEGACY_NAMING_STORAGE_KEY, legacyPayload);

    const first = migrateV2ToV3(storage, '2026-09-15T00:00:00.000Z');
    const writtenV2 = storage.getItem(NAMING_STORAGE_KEY);
    const second = migrateV2ToV3(storage, '2026-09-16T00:00:00.000Z');

    expect(first.status).toBe('migrated');
    expect(first.counts).toEqual({
      favorites: { source: 1, migrated: 1, skipped: 0 },
      namingHistory: { source: 1, migrated: 1, skipped: 0 },
      recentViews: { source: 1, migrated: 1, skipped: 0 },
    });
    expect(first.legacyPreserved).toBe(true);
    expect(storage.getItem(LEGACY_NAMING_STORAGE_KEY)).toBe(legacyPayload);
    expect(first.data.favorites[0]?.name).toEqual(name);
    expect(first.data.favorites[0]).toMatchObject({
      storageSchemaVersion: 1,
      dataVersion: LEGACY_UNVERSIONED,
      ruleVersion: LEGACY_UNVERSIONED,
      namingModelVersion: LEGACY_UNVERSIONED,
    });
    expect(second.status).toBe('already-migrated');
    expect(storage.getItem(NAMING_STORAGE_KEY)).toBe(writtenV2);
  });

  it('隔离单条损坏记录并在诊断和数量中明确记录', () => {
    const storage = createMemoryStorage();
    const favorite = withoutVersions(
      createFavoriteNameRecord(name, '2026-08-20T00:00:00.000Z'),
    );
    const history = withoutVersions(
      createNamingHistoryRecord(
        {
          inputMode: 'bazi',
          surname: '陈',
          gender: 'male',
          bazi,
          analysis,
        },
        '2026-08-20T00:02:00.000Z',
      ),
    );
    const recentView = withoutVersions(
      createRecentNameViewRecord(name, '2026-08-20T00:01:00.000Z'),
    );
    storage.setItem(
      LEGACY_NAMING_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        favorites: [favorite, { name: { id: 'broken' } }],
        namingHistory: [history, { id: 'broken' }],
        recentViews: [recentView, null],
      }),
    );

    const result = migrateV2ToV3(storage, '2026-09-15T00:00:00.000Z');

    expect(result.status).toBe('migrated');
    expect(result.counts).toEqual({
      favorites: { source: 2, migrated: 1, skipped: 1 },
      namingHistory: { source: 2, migrated: 1, skipped: 1 },
      recentViews: { source: 2, migrated: 1, skipped: 1 },
    });
    expect(result.diagnostics).toHaveLength(3);
    expect(result.diagnostics.map(({ code }) => code)).toEqual([
      'invalid-record',
      'invalid-record',
      'invalid-record',
    ]);
  });

  it('迁移写入失败时不覆盖 V1，也不让空状态写入 V2', () => {
    const base = createMemoryStorage();
    const legacyPayload = JSON.stringify({
      version: 1,
      favorites: [],
      namingHistory: [],
      recentViews: [],
    });
    base.setItem(LEGACY_NAMING_STORAGE_KEY, legacyPayload);
    const storage = {
      ...base,
      setItem(key: string, value: string) {
        if (key === NAMING_STORAGE_KEY) {
          throw new Error(`拒绝写入 ${value.length}`);
        }
        base.setItem(key, value);
      },
    };

    const result = migrateV2ToV3(storage, '2026-09-15T00:00:00.000Z');

    expect(result.status).toBe('failed');
    expect(result.diagnostics.at(-1)?.code).toBe('write-failed');
    expect(storage.getItem(LEGACY_NAMING_STORAGE_KEY)).toBe(legacyPayload);
    expect(storage.getItem(NAMING_STORAGE_KEY)).toBeNull();
    expect(saveNamingData({ favorites: [], namingHistory: [], recentViews: [] }, storage)).toBe(false);
    expect(storage.getItem(NAMING_STORAGE_KEY)).toBeNull();
  });

  it('可从保留的 V1 原始值显式恢复，并在失败时保留原 V2', () => {
    const storage = createMemoryStorage();
    const legacyFavorite = withoutVersions(
      createFavoriteNameRecord(name, '2026-08-20T00:00:00.000Z'),
    );
    storage.setItem(
      LEGACY_NAMING_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        favorites: [legacyFavorite],
        namingHistory: [],
        recentViews: [],
      }),
    );
    expect(migrateV2ToV3(storage).status).toBe('migrated');
    expect(saveNamingData({ favorites: [], namingHistory: [], recentViews: [] }, storage)).toBe(true);

    const restored = restoreNamingDataFromV1(
      storage,
      '2026-09-15T00:00:00.000Z',
    );

    expect(restored.status).toBe('migrated');
    expect(restored.data.favorites[0]?.name).toEqual(name);
    expect(loadNamingData(storage).favorites).toHaveLength(1);

    const validV2 = storage.getItem(NAMING_STORAGE_KEY);
    storage.setItem(LEGACY_NAMING_STORAGE_KEY, '{broken');
    expect(restoreNamingDataFromV1(storage).status).toBe('failed');
    expect(storage.getItem(NAMING_STORAGE_KEY)).toBe(validV2);
  });
});

describe('多标签页本地记录', () => {
  beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()));
  afterEach(() => vi.unstubAllGlobals());

  function applyRecordAction(
    action: Parameters<typeof updateNamingRecords>[1],
    legacyStorage?: ReturnType<typeof createMemoryStorage>,
  ) {
    return updateNamingData((data) => updateNamingRecords(data, action), legacyStorage);
  }

  const firstFavorite = createFavoriteNameRecord(name, '2026-08-20T00:00:00.000Z');
  const otherName = { ...name, id: '674e-9ad8-6797', surname: '李', fullName: '李高林' };
  const secondFavorite = createFavoriteNameRecord(otherName, '2026-08-20T00:01:00.000Z');
  const firstHistory = createNamingHistoryRecord({
    inputMode: 'bazi', surname: '陈', gender: 'male', bazi, analysis,
  }, '2026-08-20T00:00:00.000Z');
  const secondHistory = createNamingHistoryRecord({
    inputMode: 'bazi', surname: '李', gender: 'male', bazi, analysis,
  }, '2026-08-20T00:01:00.000Z');

  // Exercise the same on-disk format used by existing tabs, including invalid data
  // which the normal writer intentionally refuses to create.
  async function storedEnvelope(raw?: string) {
    await loadStoredNamingData();
    return new Promise<string>((resolve, reject) => {
      const open = indexedDB.open('traditional-chinese-naming', 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const transaction = db.transaction('records', 'readwrite');
        const store = transaction.objectStore('records');
        if (raw !== undefined) store.put(raw, NAMING_STORAGE_KEY);
        const get = store.get(NAMING_STORAGE_KEY);
        transaction.oncomplete = () => resolve(get.result);
        transaction.onabort = () => reject(transaction.error);
        db.close();
      };
    });
  }

  it('逐条隔离三个集合的损坏项，读取不改原文，并发写入和清空后仍保留异常原值', async () => {
    const view = createRecentNameViewRecord(name);
    const valid = { favorites: [firstFavorite], namingHistory: [firstHistory], recentViews: [view] };
    const storage = createMemoryStorage();
    saveNamingData(valid, storage);
    const raw = JSON.stringify({
      ...JSON.parse(storage.getItem(NAMING_STORAGE_KEY)!),
      favorites: [null, firstFavorite],
      namingHistory: [firstHistory, { id: 'broken' }],
      recentViews: [{ viewedAt: 'bad' }, view],
    });
    await storedEnvelope(raw);
    expect(await loadStoredNamingData()).toEqual({ ...valid, quarantinedCount: 3 });
    expect(await storedEnvelope()).toBe(raw);
    await Promise.all([
      applyRecordAction({ type: 'SET_FAVORITE', payload: { record: secondFavorite, saved: true } }),
      applyRecordAction({ type: 'ADD_NAMING_HISTORY', payload: secondHistory }),
    ]);
    expect(await loadStoredNamingData()).toEqual({
      favorites: [secondFavorite, firstFavorite], namingHistory: [secondHistory, firstHistory],
      recentViews: [view], quarantinedCount: 3,
    });
    await applyRecordAction({ type: 'CLEAR_RECENT_VIEWS' });
    const saved = JSON.parse(await storedEnvelope());
    expect(saved.recentViews).toEqual([]);
    expect(saved.quarantine).toEqual([
      { category: 'favorites', index: 0, value: null },
      { category: 'namingHistory', index: 1, value: { id: 'broken' } },
      { category: 'recentViews', index: 0, value: { viewedAt: 'bad' } },
    ]);
    expect((await loadStoredNamingData())?.quarantinedCount).toBe(3);
  });

  it.each([
    { characters: [{ ...name.characters[0], radical: { bad: true } }, name.characters[1]] },
    { characters: [name.characters[0], { ...name.characters[1], strokes: '十' }] },
    { characters: [{ ...name.characters[0], traditionalStrokes: [] }, name.characters[1]] },
    { scoreBreakdown: { ...name.scoreBreakdown, modern: {} } },
    { scoreExplanations: { ...name.scoreExplanations, modern: {} } },
    { elementEvaluated: 'false' },
    { semanticAssessment: { ...name.semanticAssessment, wholeMeaning: { bad: true } } },
    { classic: { display: '《诗经》', text: { bad: true } } },
    { classic: { display: {}, text: '清扬' } },
  ])('隔离详情字段异常的收藏和浏览记录，兼容缺少可选字段的旧快照 %#', async (fields) => {
    const storage = createMemoryStorage();
    const view = createRecentNameViewRecord(name);
    const valid = { favorites: [firstFavorite], namingHistory: [], recentViews: [view] };
    saveNamingData(valid, storage);
    const broken = { ...otherName, ...fields } as GeneratedName;
    const favorite = { ...secondFavorite, name: broken };
    const recent = { ...view, name: broken };
    const raw = JSON.stringify({ ...JSON.parse(storage.getItem(NAMING_STORAGE_KEY)!),
      favorites: [favorite, firstFavorite], recentViews: [view, recent] });
    await storedEnvelope(raw);
    expect(await loadStoredNamingData()).toEqual({ ...valid, quarantinedCount: 2 });
    expect(await storedEnvelope()).toBe(raw);
    await applyRecordAction({ type: 'ADD_NAMING_HISTORY', payload: firstHistory });
    const saved = await storedEnvelope();
    expect(JSON.parse(saved).quarantine).toEqual([
      { category: 'favorites', index: 0, value: favorite },
      { category: 'recentViews', index: 1, value: recent },
    ]);
    expect(await updateNamingData((data) => ({ ...data, favorites: [favorite] }))).toBeUndefined();
    expect(await storedEnvelope()).toBe(saved);
  });

  it('导入含坏记录的 V2 时保留备份，新增损坏数据仍严格拒写', async () => {
    const storage = createMemoryStorage();
    saveNamingData({ favorites: [firstFavorite], namingHistory: [], recentViews: [] }, storage);
    const raw = JSON.stringify({ ...JSON.parse(storage.getItem(NAMING_STORAGE_KEY)!), recentViews: [{}] });
    storage.setItem(NAMING_STORAGE_KEY, raw);
    const snapshot = await loadStoredNamingData(storage);
    expect(snapshot).toEqual({ favorites: [firstFavorite], namingHistory: [], recentViews: [], quarantinedCount: 1 });
    expect(storage.getItem(NAMING_STORAGE_KEY)).toBe(raw);
    const original = await storedEnvelope();
    expect(await updateNamingData((data) => ({ ...data, favorites: [{ ...firstFavorite, name: {} as GeneratedName }] })))
      .toBeUndefined();
    expect(await storedEnvelope()).toBe(original);
  });

  it.each(['{broken', '{"storageSchemaVersion":99}', '{"favorites":{}}'])(
    '整体结构不可信时禁止回退、清空或覆盖 %s', async (raw) => {
      const storage = createMemoryStorage();
      saveNamingData({ favorites: [firstFavorite], namingHistory: [], recentViews: [] }, storage);
      await storedEnvelope(raw);
      expect(await loadStoredNamingData(storage)).toBeUndefined();
      expect(await applyRecordAction({ type: 'CLEAR_NAMING_HISTORY' }, storage)).toBeUndefined();
      expect(await storedEnvelope()).toBe(raw);
    },
  );

  it('浏览器拒绝打开存储时报告失败，不伪造成功快照', async () => {
    vi.stubGlobal('indexedDB', { open() { throw new DOMException('denied', 'SecurityError'); } });
    await expect(loadStoredNamingData()).resolves.toBeUndefined();
    await expect(applyRecordAction({ type: 'SET_FAVORITE', payload: { record: firstFavorite, saved: true } }))
      .resolves.toBeUndefined();
  });

  it('打开超时后关闭迟到的连接，不执行已经报告失败的写入', async () => {
    vi.useFakeTimers();
    try {
      const close = vi.fn();
      const transaction = vi.fn();
      const open = { result: { close, transaction }, onsuccess: () => {} };
      vi.stubGlobal('indexedDB', { open: () => open });
      const pending = applyRecordAction({ type: 'CLEAR_NAMING_HISTORY' });
      vi.advanceTimersByTime(5000);
      await expect(pending).resolves.toBeUndefined();
      open.onsuccess();
      expect(transaction).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('多个连接从空快照开始，并发新增历史和最近浏览时保留所有写入', async () => {
    const snapshots = await Promise.all([loadStoredNamingData(), loadStoredNamingData()]);
    expect(snapshots.map((snapshot) => snapshot?.namingHistory)).toEqual([[], []]);

    const writes = await Promise.all([
      applyRecordAction({ type: 'ADD_NAMING_HISTORY', payload: firstHistory }),
      applyRecordAction({ type: 'ADD_NAMING_HISTORY', payload: secondHistory }),
      applyRecordAction({ type: 'RECORD_NAME_VIEW', payload: createRecentNameViewRecord(name) }),
    ]);
    expect(writes.every(Boolean)).toBe(true);

    const persisted = await loadStoredNamingData();
    expect(persisted?.namingHistory.map(({ id }) => id)).toEqual([secondHistory.id, firstHistory.id]);
    expect(persisted?.recentViews.map(({ name: viewed }) => viewed.id)).toEqual([name.id]);
  });

  it('并发收藏同一个名字只保留一条，取消收藏与新增互不覆盖', async () => {
    const setFavorite = (record: typeof firstFavorite, saved: boolean) =>
      applyRecordAction({ type: 'SET_FAVORITE', payload: { record, saved } });

    const additions = await Promise.all([
      setFavorite(firstFavorite, true),
      setFavorite(firstFavorite, true),
    ]);
    expect(additions.every(Boolean)).toBe(true);
    expect((await loadStoredNamingData())?.favorites).toEqual([firstFavorite]);

    const changes = await Promise.all([
      setFavorite(firstFavorite, false),
      setFavorite(secondFavorite, true),
      setFavorite(firstFavorite, false),
    ]);
    expect(changes.every(Boolean)).toBe(true);
    expect((await loadStoredNamingData())?.favorites).toEqual([secondFavorite]);
  });

  it('清空历史和新增记录按顺序生效，清空后的历史不会从旧快照恢复', async () => {
    const storage = createMemoryStorage();
    expect(saveNamingData({ favorites: [firstFavorite], namingHistory: [firstHistory], recentViews: [] }, storage)).toBe(true);
    const source = storage.getItem(NAMING_STORAGE_KEY);

    const writes = await Promise.all([
      applyRecordAction({ type: 'CLEAR_NAMING_HISTORY' }, storage),
      applyRecordAction({ type: 'ADD_NAMING_HISTORY', payload: secondHistory }, storage),
    ]);
    expect(writes.every(Boolean)).toBe(true);

    const persisted = await loadStoredNamingData(storage);
    expect(persisted?.namingHistory.map(({ id }) => id)).toEqual([secondHistory.id]);
    expect(persisted?.favorites).toEqual([firstFavorite]);
    expect(storage.getItem(NAMING_STORAGE_KEY)).toBe(source);
  });

  it('清空前在事务内核对页面快照，保留尚未同步到本页的新记录', async () => {
    const storage = createMemoryStorage();
    saveNamingData({ favorites: [], namingHistory: [firstHistory], recentViews: [] }, storage);
    const displayed = await loadStoredNamingData(storage);
    await applyRecordAction({ type: 'ADD_NAMING_HISTORY', payload: secondHistory }, storage);
    const clear = { type: 'CLEAR_NAMING_HISTORY' } as const;
    const result = await updateNamingData((latest) =>
      canApplyRecordAction(latest, displayed, clear) ? updateNamingRecords(latest, clear) : latest, storage);
    expect(result?.namingHistory).toEqual([secondHistory, firstHistory]);
    expect((await loadStoredNamingData(storage))?.namingHistory).toEqual(result?.namingHistory);
    expect(canApplyRecordAction(result!, undefined, clear)).toBe(false);
    expect(canApplyRecordAction(result!, await loadStoredNamingData(storage), clear)).toBe(true);
  });

  it('读取失败时禁止删除，重新收藏、浏览同名记录也不能用旧快照移除', () => {
    const before = { favorites: [firstFavorite], namingHistory: [], recentViews: [createRecentNameViewRecord(name)] };
    const latest = { ...before, favorites: [{ ...firstFavorite, savedAt: '2026-09-01T00:00:00.000Z' }],
      recentViews: [{ ...before.recentViews[0], viewedAt: '2026-09-01T00:00:00.000Z' }] };
    for (const action of [{ type: 'RESET' }, { type: 'CLEAR_RECENT_VIEWS' },
      { type: 'SET_FAVORITE', payload: { record: firstFavorite, saved: false } }] as const) {
      expect(canApplyRecordAction(latest, undefined, action)).toBe(false);
      expect(canApplyRecordAction(latest, before, action)).toBe(false);
      expect(canApplyRecordAction(latest, latest, action)).toBe(true);
    }
    expect(canApplyRecordAction(latest, before, { type: 'CLEAR_NAMING_HISTORY' })).toBe(true);
    expect(canApplyRecordAction(latest, undefined, { type: 'ADD_NAMING_HISTORY', payload: firstHistory })).toBe(true);
  });

  it('多个连接首次打开时只导入一次 V1 记录，并保留并发新增与旧原始值', async () => {
    const storage = createMemoryStorage();
    const legacy = JSON.stringify({
      version: 1, favorites: [withoutVersions(firstFavorite)], namingHistory: [], recentViews: [],
    });
    storage.setItem(LEGACY_NAMING_STORAGE_KEY, legacy);

    const writes = await Promise.all([
      loadStoredNamingData(storage),
      applyRecordAction({ type: 'ADD_NAMING_HISTORY', payload: firstHistory }, storage),
      applyRecordAction({ type: 'ADD_NAMING_HISTORY', payload: secondHistory }, storage),
    ]);
    expect(writes.every(Boolean)).toBe(true);

    const persisted = await loadStoredNamingData(storage);
    expect(persisted?.favorites[0]?.namingModelVersion).toBe(LEGACY_UNVERSIONED);
    expect(persisted?.namingHistory.map(({ id }) => id)).toEqual([secondHistory.id, firstHistory.id]);
    expect(storage.getItem(LEGACY_NAMING_STORAGE_KEY)).toBe(legacy);
    expect(storage.getItem(NAMING_STORAGE_KEY)).toBeNull();
  });

  it('某个连接的事务失败时，后续连接仍能提交且保留已有记录', async () => {
    await applyRecordAction({ type: 'ADD_NAMING_HISTORY', payload: firstHistory });

    const [failed, saved] = await Promise.all([
      updateNamingData(() => { throw new Error('写入操作失败'); }),
      applyRecordAction({ type: 'RECORD_NAME_VIEW', payload: createRecentNameViewRecord(name) }),
    ]);
    expect(failed).toBeUndefined();
    expect(saved?.namingHistory.map(({ id }) => id)).toEqual([firstHistory.id]);
    expect(saved?.recentViews.map(({ name: viewed }) => viewed.id)).toEqual([name.id]);
  });

  it('无 IndexedDB 环境时自动降级到 localStorage 读写并保留损坏校验', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const storage = createMemoryStorage();
    expect(await loadStoredNamingData(storage)).toEqual({
      favorites: [],
      namingHistory: [],
      recentViews: [],
    });

    const saved = await applyRecordAction(
      { type: 'SET_FAVORITE', payload: { record: firstFavorite, saved: true } },
      storage,
    );
    expect(saved?.favorites).toEqual([firstFavorite]);
    expect((await loadStoredNamingData(storage))?.favorites).toEqual([firstFavorite]);

    expect(
      await updateNamingData(
        (data) => ({ ...data, favorites: [{ ...firstFavorite, name: {} as GeneratedName }] }),
        storage,
      ),
    ).toBeUndefined();
    expect((await loadStoredNamingData(storage))?.favorites).toEqual([firstFavorite]);

    storage.setItem(NAMING_STORAGE_KEY, '{broken');
    expect(await loadStoredNamingData(storage)).toBeUndefined();
  });

  it('IndexedDB 打开被阻塞时立即返回失败，且迟到的连接会被关闭而不写入', async () => {
    const close = vi.fn();
    const transaction = vi.fn();
    const open = {
      result: { close, transaction },
      onblocked: () => {},
      onsuccess: () => {},
    };
    vi.stubGlobal('indexedDB', { open: () => open });
    const pending = applyRecordAction({ type: 'CLEAR_NAMING_HISTORY' });
    open.onblocked();
    await expect(pending).resolves.toBeUndefined();
    open.onsuccess();
    expect(transaction).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it('复用的 IndexedDB 连接在数据未变更时快速跳过解析，外部写入后能感知更新', async () => {
    const openSpy = vi.spyOn(indexedDB, 'open');
    const first = await updateNamingDataWithSnapshot((data) =>
      updateNamingRecords(data, { type: 'SET_FAVORITE', payload: { record: firstFavorite, saved: true } }),
    );
    expect(first?.raw).toBeTypeOf('string');
    expect(first?.data.favorites).toEqual([firstFavorite]);

    const same = await loadStoredNamingDataIfChanged(first?.raw);
    expect(same).toEqual({ status: 'unchanged' });

    await applyRecordAction({ type: 'SET_FAVORITE', payload: { record: secondFavorite, saved: true } });
    const changed = await loadStoredNamingDataIfChanged(first?.raw);
    expect(changed.status).toBe('updated');
    if (changed.status === 'updated') {
      expect(changed.data.favorites).toEqual([secondFavorite, firstFavorite]);
      expect(changed.raw).not.toBe(first?.raw);
    }
    expect(openSpy).toHaveBeenCalledTimes(1);
  });
});

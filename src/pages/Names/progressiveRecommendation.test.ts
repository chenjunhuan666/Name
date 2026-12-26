import { describe, expect, it, vi } from 'vitest';
import { initialNameFilters } from '../../core/recommendation/filters';
import type { RecommendationJob, RecommendationOutcome } from '../../core/recommendation/workerProtocol';
import { displayedRecommendation, requestProgressiveRecommendation } from './progressiveRecommendation';
import { getCompletedLibrary, getPartialLibrary, loadCompleteLibrary, type CompleteRecommendationLibrary } from './recommendationLibraries';
import { createRecommendationQueue } from './recommendationWorkerClient';

const job: RecommendationJob = {
  library: { characters: [], pronunciations: [], classicWorks: [] },
  input: {
    surname: '陈', tendencies: undefined, mode: 'everyday',
    filters: { ...initialNameFilters, gender: 'male' },
  },
  sortBy: 'recommended',
  visibleLimit: 30,
};
const enriched: CompleteRecommendationLibrary = {
  library: {
    ...job.library,
    classicWorks: [{ id: 'work', title: '野有蔓草', book: '诗经', display: '诗经·郑风·野有蔓草', source: 'shijing', lines: ['清扬'] }],
  },
  warnings: [],
};
const ordinary: RecommendationOutcome = {
  result: { source: 'everyday', names: [], notices: {}, filteredCharacterCount: 0, visibleCharacters: [], visibleNames: [] },
};

function harness() {
  let resolve!: (snapshot: CompleteRecommendationLibrary) => void;
  const completion = new Promise<CompleteRecommendationLibrary>((done) => { resolve = done; });
  const cancel = vi.fn();
  const request = vi.fn<(job: RecommendationJob, receive: (outcome: RecommendationOutcome) => void) => () => void>(
    () => cancel,
  );
  const receive = vi.fn();
  return { completion, resolve, cancel, request, receive };
}

describe('普通推荐与典籍补充', () => {
  it('切换视图时沿用已返回的排序与数量，筛选或语料改变后不再展示旧批次', () => {
    const current = { job, update: { outcome: ordinary, library: enriched.library, provisional: false } };
    const pending = { ...job, sortBy: 'modern' as const, visibleLimit: 60 as const };
    const previous = displayedRecommendation(pending, enriched.library, current);
    expect(previous?.job).toBe(job);
    expect(previous?.job.sortBy).toBe('recommended');
    expect(previous?.job.visibleLimit).toBe(30);
    expect(displayedRecommendation(pending, job.library, current)).toBeUndefined();
    expect(displayedRecommendation({ ...pending, input: { ...job.input, surname: '李' } }, enriched.library, current))
      .toBeUndefined();
    expect(displayedRecommendation(pending, enriched.library, { ...current, job: pending })?.job).toBe(pending);
  });

  it('从详情返回时保留降级批次，重试结果相同不重新生成，补齐语料后更新', async () => {
    const sources = ['lunyu', 'mengzi', 'zhouyi'];
    let restored = false;
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith('index.json')) return { ok: true, json: async () => ({
        packages: sources.map((source) => ({ source, available: true, path: source + '.json', workCount: 1 })),
      }) };
      const source = sources.find((item) => url.endsWith(item + '.json'));
      if (source === 'zhouyi' && !restored) return { ok: false, status: 503 };
      return { ok: true, json: async () => source ? [{ ...enriched.library.classicWorks[0], source, id: source }] : [] };
    });
    vi.stubGlobal('fetch', fetch);
    try {
      const first = await loadCompleteLibrary('confucian');
      expect(first.library.classicWorks).toHaveLength(2);
      expect(getPartialLibrary('confucian')).toBe(first);
      expect(getPartialLibrary('shijing')).toBeUndefined();
      await loadCompleteLibrary('shijing');
      expect(getPartialLibrary('confucian')).toBe(first);
      expect(getCompletedLibrary('confucian')).toBeUndefined();
      const send = vi.fn();
      const queue = createRecommendationQueue(send);
      const previous = { ...job, library: first.library };
      queue.enqueue(previous, vi.fn());
      queue.complete({ ...ordinary, id: 1 });
      const retried = await loadCompleteLibrary('confucian');
      expect(queue.cached({ ...job, library: retried.library })).toBe(ordinary.result);
      restored = true;
      const full = await loadCompleteLibrary('confucian');
      expect(full.library.classicWorks).toHaveLength(3);
      expect(queue.cached({ ...job, library: full.library })).toBeUndefined();
      expect(getPartialLibrary('confucian')).toBeUndefined();
      expect(getCompletedLibrary('confucian')).toBe(full);
      expect(fetch.mock.calls.filter(([url]) => url.endsWith('lunyu.json'))).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([false, true])('更新索引后只失效受影响的分组，旧请求迟到 %s', async (slow) => {
    vi.resetModules();
    const libraries = await import('./recommendationLibraries');
    let fresh = false;
    let release!: () => void;
    let started!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const reading = new Promise<void>((resolve) => { started = resolve; });
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith('index.json')) {
        const packages = ['chuci', 'songci', ...(fresh ? ['shijing'] : [])].map((source) => ({
          source, available: true, path: source + '.json', workCount: fresh && source === 'chuci' ? 2 : 1,
        }));
        return { ok: true, json: async () => ({ packages }) };
      }
      const source = ['chuci', 'songci', 'shijing'].find((item) => url.endsWith(item + '.json'));
      const size = source === 'chuci' && fresh ? 2 : 1;
      if (source === 'chuci' && !fresh) {
        started();
        if (slow) await blocked;
      }
      return { ok: true, json: async () => source ? Array.from({ length: size }, (_, i) =>
        ({ ...enriched.library.classicWorks[0], source, id: source + i })) : [] };
    });
    vi.stubGlobal('fetch', fetch);
    try {
      const stable = await libraries.loadCompleteLibrary('song');
      const old = libraries.loadCompleteLibrary('chuci');
      await reading;
      if (!slow) expect((await old).library.classicWorks).toHaveLength(1);
      expect((await libraries.loadCompleteLibrary('shijing')).warnings).toHaveLength(1);
      fresh = true;
      await libraries.loadCompleteLibrary('shijing');
      expect(libraries.getCompletedLibrary('song')).toBe(stable);
      expect(libraries.getCompletedLibrary('chuci')).toBeUndefined();
      const next = libraries.loadCompleteLibrary('chuci');
      release();
      const current = await next;
      expect(current.library.classicWorks).toHaveLength(2);
      await old;
      expect(libraries.getCompletedLibrary('chuci')).toBe(current);
      expect(fetch.mock.calls.filter(([url]) => url.endsWith('chuci.json'))).toHaveLength(2);
    } finally {
      release();
      vi.unstubAllGlobals();
    }
  });

  it('已有部分作品时重取索引失败，保留同一份语料和新警告，恢复后再更新', async () => {
    vi.resetModules();
    const libraries = await import('./recommendationLibraries');
    let indexes = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('index.json')) {
        if (++indexes === 2) return { ok: false, status: 503 };
        const sources = indexes === 1 ? ['lunyu'] : ['lunyu', 'mengzi', 'zhouyi'];
        return { ok: true, json: async () => ({ packages: sources.map((source) =>
          ({ source, path: source + '.json', available: true, workCount: 1 })) }) };
      }
      const source = ['lunyu', 'mengzi', 'zhouyi'].find((item) => url.endsWith(item + '.json'));
      return { ok: true, json: async () => source ? [{ ...enriched.library.classicWorks[0], source, id: source }] : [] };
    });
    try {
      const first = await libraries.loadCompleteLibrary('confucian');
      expect(first.library.classicWorks).toHaveLength(1);
      const failed = await libraries.loadCompleteLibrary('confucian');
      expect(failed.warnings[0]).toContain('503');
      expect(failed.library).toBe(first.library);
      expect(libraries.getPartialLibrary('confucian')).toBe(failed);
      const full = await libraries.loadCompleteLibrary('confucian');
      expect(full.library.classicWorks).toHaveLength(3);
      expect(full.warnings).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('部分典籍失败后切换数量和排序只更新视图，复用同一批候选和语料', async () => {
    const partial = { ...enriched, warnings: ['songci 典籍分包加载失败'] };
    const send = vi.fn();
    const queue = createRecommendationQueue(send);
    const receive = vi.fn();
    const completion = Promise.resolve(partial);
    requestProgressiveRecommendation(job, undefined, completion, receive, queue.enqueue);
    queue.complete({ id: 1, ...ordinary });
    await completion;
    queue.complete({ id: 2, ...ordinary });
    receive.mockClear();
    requestProgressiveRecommendation({ ...job, visibleLimit: 60 }, partial, completion, receive, queue.enqueue);
    queue.complete({ id: 3, ...ordinary });
    requestProgressiveRecommendation({ ...job, sortBy: 'score' }, partial, completion, receive, queue.enqueue);
    queue.complete({ id: 4, ...ordinary });
    expect(send.mock.calls.map(([{ library, generationId }]) => [!!library, generationId]))
      .toEqual([[true, 1], [true, 2], [false, 2], [false, 2]]);
    expect(receive.mock.calls.map(([update]) => update.provisional)).toEqual([false, false]);
  });

  it('补充计算报错时保持上一批普通候选并允许重试', async () => {
    const { completion, resolve, receive, request } = harness();
    requestProgressiveRecommendation(job, undefined, completion, receive, request);
    request.mock.calls[0][1](ordinary);
    resolve(enriched);
    await completion;
    request.mock.calls[1][1]({ error: 'bad lines' });
    expect(receive).toHaveBeenLastCalledWith({
      outcome: ordinary, library: job.library, provisional: false, warning: expect.stringContaining('保留普通推荐'),
    });
  });

  it('热缓存计算失败时不限典籍会重试基础库，指定典籍保持严格筛选', () => {
    const { completion, receive, request } = harness();
    requestProgressiveRecommendation(job, enriched, completion, receive, request);
    request.mock.calls[0][1]({ error: 'bad lines' });
    expect(request.mock.calls[1][0].library).toBe(job.library);
    request.mock.calls[1][1](ordinary);
    expect(receive.mock.calls[0][0].outcome).toBe(ordinary);

    const strict = { ...job, input: { ...job.input, filters: { ...job.input.filters, classicPreference: 'shijing' as const } } };
    requestProgressiveRecommendation(strict, enriched, completion, receive, request);
    request.mock.calls[2][1]({ error: 'bad lines' });
    expect(request).toHaveBeenCalledTimes(3);
    expect(receive.mock.calls[1][0].outcome.error).toContain('所选典籍');
  });

  it.each([true, false])('保留普通候选，典籍有数据时更新（典籍先完成=%s）', async (classicsFirst) => {
    const { completion, resolve, receive, request } = harness();
    requestProgressiveRecommendation(job, undefined, completion, receive, request);
    expect(request).toHaveBeenCalledTimes(1);

    if (classicsFirst) {
      resolve(enriched);
      await completion;
      expect(request).toHaveBeenCalledTimes(1);
    }

    request.mock.calls[0][1](ordinary);
    expect(receive).toHaveBeenCalledExactlyOnceWith({ outcome: ordinary, library: job.library, provisional: true });

    if (!classicsFirst) {
      resolve(enriched);
      await completion;
    }

    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1][0]).toEqual({ ...job, library: enriched.library });
    request.mock.calls[1][1](ordinary);
    expect(receive).toHaveBeenLastCalledWith({ outcome: ordinary, library: enriched.library, provisional: false });
  });

  it('典籍失败时复用普通批次，已经就绪时直接使用完整数据', async () => {
    const { completion, resolve, receive, request } = harness();
    requestProgressiveRecommendation(job, undefined, completion, receive, request);
    request.mock.calls[0][1](ordinary);
    resolve({ library: job.library, warnings: ['典籍索引加载失败'] });
    await completion;
    expect(request).toHaveBeenCalledTimes(1);
    expect(receive).toHaveBeenLastCalledWith({ outcome: ordinary, library: job.library, provisional: false });

    requestProgressiveRecommendation(job, enriched, completion, receive, request);
    expect(request.mock.calls[1][0]).toEqual({ ...job, library: enriched.library });
  });

  it('指定典籍时等待数据并保留筛选，即使典籍加载失败', async () => {
    const { completion, resolve, receive, request } = harness();
    const specified = { ...job, input: { ...job.input, filters: { ...job.input.filters, classicPreference: 'shijing' as const } } };
    requestProgressiveRecommendation(specified, undefined, completion, receive, request);
    expect(request).not.toHaveBeenCalled();
    expect(receive).not.toHaveBeenCalled();
    resolve({ library: job.library, warnings: ['诗经加载失败'] });
    await completion;
    expect(request.mock.calls[0][0]).toEqual(specified);
  });

  it('筛选切换或离开后，忽略旧计算和迟到的典籍', async () => {
    const { completion, resolve, receive, request, cancel } = harness();
    const stop = requestProgressiveRecommendation(job, undefined, completion, receive, request);
    stop();
    expect(cancel).toHaveBeenCalledOnce();
    request.mock.calls[0][1](ordinary);
    resolve(enriched);
    await completion;
    expect(request).toHaveBeenCalledTimes(1);
    expect(receive).not.toHaveBeenCalled();
  });
});

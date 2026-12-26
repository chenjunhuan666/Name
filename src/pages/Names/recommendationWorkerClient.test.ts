import { describe, expect, it, vi } from 'vitest';
import { initialNameFilters } from '../../core/recommendation/filters';
import type { RecommendationJob, RecommendationWorkerResponse } from '../../core/recommendation/workerProtocol';
import { createRecommendationQueue } from './recommendationWorkerClient';

const job: RecommendationJob = {
  library: { characters: [], pronunciations: [], classicWorks: [] },
  input: {
    surname: '陈',
    tendencies: undefined,
    mode: 'everyday',
    filters: { ...initialNameFilters, gender: 'male' },
  },
  sortBy: 'recommended',
  visibleLimit: 30,
};

function result(id: number): RecommendationWorkerResponse {
  return {
    id,
    result: { source: 'everyday', names: [], notices: {}, filteredCharacterCount: 0, visibleCharacters: [], visibleNames: [] },
  };
}

describe('姓名推荐 Worker 请求队列', () => {
  it('详情返回直接命中同条件结果，改变数据版本或偏好时重新计算', () => {
    const send = vi.fn();
    const queue = createRecommendationQueue(send);
    const listener = vi.fn();
    const preferences = { characters: new Map([['宁', 1]]), tones: new Map(), styles: new Map() };
    const favoritePreference = { surname: '陈', names: new Set(['安宁']), first: preferences, last: preferences };
    const input = { ...job.input, filters: { ...job.input.filters, favoritePreference } };
    queue.enqueue({ ...job, input }, listener);
    const original = result(1);
    queue.complete(original);
    const back = { ...job, input: structuredClone(input) };
    queue.enqueue(back, listener);
    expect(send).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(queue.cached(back)).toBe(original.result);
    expect(queue.cached({ ...back, library: { ...job.library } })).toBeUndefined();
    expect(queue.cached({ ...back, visibleLimit: 60 })).toBeUndefined();
    back.input.filters.favoritePreference.names.add('思远');
    expect(queue.cached(back)).toBeUndefined();
    back.input.filters.favoritePreference.names.delete('思远');
    back.input.filters.favoritePreference.first.characters.set('宁', 2);
    queue.enqueue(back, listener);
    expect(send.mock.calls[1][0].generationId).toBe(2);
  });

  it('只发送最新待处理的筛选，不展示正在计算的旧结果', () => {
    const send = vi.fn();
    const queue = createRecommendationQueue(send);
    const first = vi.fn();
    const intermediate = vi.fn();
    const latest = vi.fn();

    queue.enqueue(job, first);
    queue.enqueue({ ...job, input: { ...job.input, surname: '王' } }, intermediate);
    queue.enqueue({ ...job, input: { ...job.input, surname: '李' } }, latest);
    expect(send).toHaveBeenCalledTimes(1);

    queue.complete(result(1));
    expect(first).not.toHaveBeenCalled();
    expect(intermediate).not.toHaveBeenCalled();
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({
      id: 3, generationId: 3, input: expect.objectContaining({ surname: '李' }),
    }));
    queue.complete(result(3));
    expect(latest).toHaveBeenCalledExactlyOnceWith(result(3));
  });

  it('切换展示顺序或数量复用生成批次，筛选变化才重新生成', () => {
    const send = vi.fn();
    const queue = createRecommendationQueue(send);
    const listener = vi.fn();

    queue.enqueue(job, listener);
    queue.complete(result(1));
    queue.enqueue({ ...job, sortBy: 'score', visibleLimit: 60 }, listener);
    queue.complete(result(2));
    queue.enqueue({ ...job, input: { ...job.input, mode: 'combined' } }, listener);

    expect(send.mock.calls.map(([{ library, generationId }]) => [!!library, generationId]))
      .toEqual([[true, 1], [false, 1], [false, 3]]);
  });

  it('渐进补全典籍时只增量传输变化的 classicWorks，避免重复克隆字库与读音', () => {
    const send = vi.fn();
    const queue = createRecommendationQueue(send);
    const listener = vi.fn();

    queue.enqueue(job, listener);
    queue.complete(result(1));
    const enrichedLibrary = { ...job.library, classicWorks: [{ id: 'w1', source: 'shijing', book: '诗经', title: '关雎', display: '《诗经·关雎》', lines: ['关关雎鸠'] }] as typeof job.library.classicWorks };
    queue.enqueue({ ...job, library: enrichedLibrary }, listener);

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].library).toEqual({ classicWorks: enrichedLibrary.classicWorks });
    expect(send.mock.calls[1][0].library?.characters).toBeUndefined();
    expect(send.mock.calls[1][0].library?.pronunciations).toBeUndefined();

    queue.complete(result(2));
    queue.enqueue(job, listener);
    expect(send.mock.calls[2][0].library).toStrictEqual({ classicWorks: [] });
  });

  it('仅更新字库或读音时省略典籍字段', () => {
    const send = vi.fn();
    const queue = createRecommendationQueue(send);
    const listener = vi.fn();
    const characters = [{ char: '清' }] as typeof job.library.characters;
    const pronunciations = [{ char: '陈', pinyin: 'chén', tone: 2 }] as const;
    queue.enqueue(job, listener);
    queue.complete(result(1));
    queue.enqueue({ ...job, library: { ...job.library, characters } }, listener);
    expect(send.mock.calls[1][0].library).toStrictEqual({ characters });
    queue.complete(result(2));
    queue.enqueue({ ...job, library: { ...job.library, characters, pronunciations: [...pronunciations] } }, listener);
    expect(send.mock.calls[2][0].library).toStrictEqual({ pronunciations });
  });

  it('卸载时忽略未返回的结果，后台失效时仅通知最新请求', () => {
    const send = vi.fn();
    const queue = createRecommendationQueue(send);
    const unmounted = vi.fn();
    const current = vi.fn();

    const cancel = queue.enqueue(job, unmounted);
    cancel();
    queue.complete(result(1));
    expect(unmounted).not.toHaveBeenCalled();

    queue.enqueue(job, unmounted);
    queue.enqueue({ ...job, visibleLimit: 60 }, current);
    queue.fail('后台失败');
    queue.complete(result(2));
    expect(unmounted).not.toHaveBeenCalled();
    expect(current).toHaveBeenCalledExactlyOnceWith({ error: '后台失败' });
  });
});

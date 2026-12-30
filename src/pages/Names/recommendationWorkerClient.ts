import type {
  NameDetailRequest,
  NameDetailResponse,
  RecommendationJob,
  RecommendationLibraryPatch,
  RecommendationViewResult,
  RecommendationOutcome,
  RecommendationWorkerRequest,
  RecommendationWorkerResponse,
} from '../../core/recommendation/workerProtocol';
import type { GeneratedName } from '../../types';

function inputKey({ input }: RecommendationJob) {
  // Favorite snapshots contain maps and sets. Plain JSON would treat different preferences as {}.
  return JSON.stringify(input, (_, value) => value instanceof Map || value instanceof Set ? [...value] : value);
}

type Listener = (outcome: RecommendationOutcome) => void;
type PendingJob = { id: number; job: RecommendationJob; listener?: Listener };

export function createRecommendationQueue(send: (request: RecommendationWorkerRequest) => void) {
  let nextId = 0;
  let running: PendingJob | undefined;
  let waiting: PendingJob | undefined;
  let previous: { job: RecommendationJob; key: string; generationId: number } | undefined;
  let lastView: { job: RecommendationJob; key: string; result: RecommendationViewResult } | undefined;

  function cached(job: RecommendationJob) {
    return lastView && lastView.job.library === job.library && lastView.job.sortBy === job.sortBy &&
      lastView.job.visibleLimit === job.visibleLimit && lastView.key === inputKey(job) ? lastView.result : undefined;
  }

  function startNext() {
    if (running || !waiting) return;

    const pending = waiting;
    const { id, job: { library, input, sortBy, visibleLimit } } = pending;
    waiting = undefined;
    running = pending;
    const prevLibrary = previous?.job.library;
    const sameLibrary = prevLibrary === library || (
      prevLibrary?.characters === library.characters &&
      prevLibrary?.pronunciations === library.pronunciations &&
      prevLibrary?.classicWorks === library.classicWorks
    );
    let libraryPatch: RecommendationLibraryPatch | undefined;
    if (!sameLibrary) {
      const patch: RecommendationLibraryPatch = {};
      if (prevLibrary?.characters !== library.characters) patch.characters = library.characters;
      if (prevLibrary?.pronunciations !== library.pronunciations) patch.pronunciations = library.pronunciations;
      if (prevLibrary?.classicWorks !== library.classicWorks) {
        patch.classicWorks = library.classicWorks;
      }
      libraryPatch = patch;
    }
    const key = inputKey(pending.job);
    const generationId = sameLibrary && previous?.key === key ? previous.generationId : id;
    try {
      send({ id, generationId, input, sortBy, visibleLimit, library: libraryPatch });
      previous = { job: pending.job, key, generationId };
    } catch {
      running = undefined;
      pending.listener?.({ error: '无法向姓名推荐后台发送数据。' });
    }
  }

  return {
    cached,
    enqueue(job: RecommendationJob, listener: Listener) {
      const result = cached(job);
      if (result) {
        waiting = undefined;
        if (running) running.listener = undefined;
        listener({ result });
        return () => {};
      }
      const pending = { id: ++nextId, job, listener };
      waiting = pending;
      startNext();
      return () => {
        if (waiting === pending) waiting = undefined;
        if (running === pending) running.listener = undefined;
      };
    },
    complete(response: RecommendationWorkerResponse) {
      if (running?.id !== response.id) return;
      const finished = running;
      running = undefined;
      if (!waiting && finished.listener) {
        if (response.result && previous) lastView = { job: finished.job, key: previous.key, result: response.result };
        finished.listener(response);
      }
      startNext();
    },
    fail(error: string) {
      const current = waiting ?? running;
      waiting = undefined;
      running = undefined;
      current?.listener?.({ error });
    },
  };
}

type DetailListener = (response: NameDetailResponse) => void;
const unavailable = '姓名推荐后台无法运行，请刷新页面后重试。';
let client: ReturnType<typeof createClient> | undefined;

function createClient() {
  const worker = new Worker(new URL('../../core/recommendation/recommendation.worker.ts', import.meta.url), { type: 'module' });
  const queue = createRecommendationQueue((request) => worker.postMessage(request));
  const details = new Map<number, DetailListener>();
  let nextDetailId = 0;
  const fail = () => {
    worker.terminate();
    if (client?.queue === queue) client = undefined;
    queue.fail(unavailable);
    details.forEach((listener, id) => listener({ kind: 'detail', id, error: unavailable }));
    details.clear();
  };
  worker.onmessage = ({ data }: MessageEvent<RecommendationWorkerResponse | NameDetailResponse>) => {
    if ('kind' in data) {
      details.get(data.id)?.(data);
      details.delete(data.id);
    } else queue.complete(data);
  };
  worker.onerror = fail;
  worker.onmessageerror = fail;
  return {
    queue,
    describe(name: GeneratedName, listener: DetailListener) {
      const id = ++nextDetailId;
      worker.postMessage({ kind: 'detail', id, name } satisfies NameDetailRequest);
      details.set(id, listener);
      return () => { details.delete(id); };
    },
  };
}

export function getCachedRecommendations(job: RecommendationJob) {
  return client?.queue.cached(job);
}

export function prewarmRecommendationWorker(): void {
  if (client || typeof Worker === 'undefined') return;
  try {
    client = createClient();
  } catch {
    // Fallback error reporting stays on requestRecommendations/requestNameDetails.
  }
}

export function requestRecommendations(job: RecommendationJob, listener: Listener): () => void {
  try {
    client ??= createClient();
    return client.queue.enqueue(job, listener);
  } catch {
    listener({ error: '当前浏览器无法启动姓名推荐后台。' });
    return () => {};
  }
}

export function requestNameDetails(name: GeneratedName, listener: DetailListener) {
  try {
    client ??= createClient();
    return client.describe(name, listener);
  } catch {
    listener({ kind: 'detail', id: 0, error: unavailable });
    return () => {};
  }
}

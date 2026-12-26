import type { RecommendationLibrary } from '../../core/recommendation/presentation';
import type { RecommendationJob, RecommendationOutcome } from '../../core/recommendation/workerProtocol';
import type { CompleteRecommendationLibrary } from './recommendationLibraries';
import { requestRecommendations } from './recommendationWorkerClient';

export interface ProgressiveRecommendation {
  outcome: RecommendationOutcome;
  library: RecommendationLibrary;
  provisional: boolean;
  warning?: string;
}

export interface RecommendationCompletion {
  job: RecommendationJob;
  update: ProgressiveRecommendation;
}

export function displayedRecommendation(
  job: RecommendationJob | undefined,
  library: RecommendationLibrary,
  completion?: RecommendationCompletion,
) {
  if (!job || !completion) return;
  if (completion.job === job) return completion;
  // Keep only a previous view of the same batch. Its labels must still
  // describe the displayed order until the worker confirms the next view.
  if (completion.job.input === job.input && completion.update.library === library &&
      completion.update.outcome.result) return completion;
}

export function requestProgressiveRecommendation(
  job: RecommendationJob,
  completed: CompleteRecommendationLibrary | undefined,
  completion: Promise<CompleteRecommendationLibrary>,
  receive: (update: ProgressiveRecommendation) => void,
  request = requestRecommendations,
): () => void {
  let active = true;
  let cancel: (() => void) | undefined;
  let ordinary: RecommendationOutcome | undefined;
  const needsClassics = job.input.filters.classicPreference !== 'none';

  function publish(outcome: RecommendationOutcome, library: RecommendationLibrary, provisional = false) {
    if (active) receive({ outcome, library, provisional });
  }

  function fallback() {
    if (!active) return;
    const warning = '典籍补充失败，已保留普通推荐。';
    if (ordinary?.result) {
      receive({ outcome: ordinary, library: job.library, provisional: false, warning });
    } else if (!needsClassics) {
      cancel = request(job, (outcome) => {
        if (active) receive({ outcome, library: job.library, provisional: false, warning });
      });
    } else {
      publish({ error: '所选典籍暂不可用，请重试或选择其他典籍。' }, job.library);
    }
  }

  function finish({ library }: CompleteRecommendationLibrary) {
    if (!active) return;
    if (library === job.library && ordinary?.result) {
      publish(ordinary, library);
    } else {
      cancel = request({ ...job, library }, (outcome) => {
        if (!outcome.result && library !== job.library) fallback();
        else publish(outcome, library);
      });
    }
  }

  if (completed) {
    finish(completed);
  } else {
    if (!needsClassics) {
      cancel = request(job, (outcome) => {
        ordinary = outcome;
        publish(outcome, job.library, true);
        if (completed) finish(completed);
      });
    }
    function onComplete(snapshot: CompleteRecommendationLibrary) {
      completed = snapshot;
      // Let the ordinary pass appear even if classics finish during its computation.
      if (needsClassics || ordinary) finish(snapshot);
    }
    void completion.then(onComplete, () => onComplete({ library: job.library, warnings: ['典籍加载失败'] }));
  }

  return () => {
    active = false;
    cancel?.();
  };
}

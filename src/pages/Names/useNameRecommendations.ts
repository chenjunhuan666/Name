import { startTransition, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { matchesClassicSource } from '../../core/classics/classicRepository';
import { defaultSort, parseCharacterInput } from '../../core/recommendation/filters';
import type { RecommendationLibrary } from '../../core/recommendation/presentation';
import type { RecommendationInput, RecommendationJob } from '../../core/recommendation/workerProtocol';
import { useNaming } from '../../store/useNaming';
import type { GeneratedName, NamingCharacter } from '../../types';
import { displayedRecommendation, requestProgressiveRecommendation, type RecommendationCompletion } from './progressiveRecommendation';
import { getCompletedLibrary, getCoreLibrary, getPartialLibrary, libraryRevision, loadCompleteLibrary, loadCoreLibrary, subscribeLibraryChanges,
  type CompleteRecommendationLibrary } from './recommendationLibraries';
import { getCachedRecommendations, prewarmRecommendationWorker } from './recommendationWorkerClient';

const emptyLibrary: RecommendationLibrary = { characters: [], pronunciations: [], classicWorks: [] };
const emptyNames: GeneratedName[] = [];
const emptyCharacters: NamingCharacter[] = [];

export function useRecommendationOptions(exampleSurname = '') {
  const { state } = useNaming();
  const tendencies = state.analysis?.namingTendencies;
  const surname = state.surname || exampleSurname;
  const [attempt, setAttempt] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const {
    mode, element, gender = state.gender, style, excludedStyles, query, warmPreview,
    rarityPreference, classicPreference, includeCharacters, excludeCharacters,
    sortBy: rawSortBy, visibleLimit, favoritePreference, preferDistinct, styleExamples, scoreWeights,
  } = state.nameFilters;
  const sortBy = !tendencies?.length && rawSortBy === 'element'
    ? defaultSort(mode, scoreWeights)
    : rawSortBy;

  const input = useMemo<RecommendationInput>(() => ({
    surname, tendencies, mode,
    filters: { element, gender, style, excludedStyles, query, rarityPreference, classicPreference, warmPreview,
      includeCharacters, excludeCharacters, favoritePreference, preferDistinct, styleExamples, scoreWeights },
  }), [
    surname, tendencies, mode,
    element, gender, style, excludedStyles, query, rarityPreference, classicPreference, warmPreview,
    includeCharacters, excludeCharacters, favoritePreference, preferDistinct, styleExamples, scoreWeights,
  ]);

  // Bind both phases to one scope. A late completion from another filter cannot replace this one.
  const revision = useSyncExternalStore(subscribeLibraryChanges, () => libraryRevision(classicPreference));
  const scope = useMemo(() => ({ classicPreference, attempt, revision }), [classicPreference, attempt, revision]);
  const cached = useMemo(() => {
    const complete = getCompletedLibrary(scope.classicPreference);
    return complete && { scope, core: getCoreLibrary(), completion: Promise.resolve(complete), complete };
  }, [scope]);
  const [loaded, setLoaded] = useState<{
    scope: typeof scope;
    core?: RecommendationLibrary;
    completion?: Promise<CompleteRecommendationLibrary>;
    complete?: CompleteRecommendationLibrary;
    refreshing?: boolean;
    error?: string;
  } | undefined>(() => {
    // Restore only the exact view on remount and still retry the missing files.
    const complete = getPartialLibrary(classicPreference);
    if (exampleSurname || !complete || !getCachedRecommendations({ input, library: complete.library, sortBy, visibleLimit })) return;
    return { scope, core: getCoreLibrary(), completion: Promise.resolve(complete), complete, refreshing: true };
  });
  const current: typeof loaded = cached ?? (loaded?.scope === scope ? loaded : undefined);
  const { core, completion, complete, refreshing, error: loadError = '' } = current ?? {};

  useEffect(() => {
    if (cached) return;
    let active = true;
    // Start downloading and initializing the recommendation Worker in parallel
    // with the character & pronunciation JSON fetches instead of serially after.
    prewarmRecommendationWorker();
    const completion = loadCompleteLibrary(scope.classicPreference);
    void loadCoreLibrary().then((core) => {
      if (active) setLoaded((previous) => previous?.scope === scope && previous.complete
        ? { ...previous, refreshing: true } : { scope, core, completion });
    }, (error: unknown) => {
      if (active) setLoaded({ scope, error: error instanceof Error ? error.message : '本地起名数据加载失败' });
    });
    void completion.then((complete) => {
      if (active) setLoaded((previous) => previous?.scope === scope && previous.complete?.library === complete.library
        ? { ...previous, complete, refreshing: false } : { scope, core: getCoreLibrary(), completion, complete });
    }, () => {
      // The independent core request reports a core-library failure.
    });
    return () => { active = false; };
  }, [scope, cached, refresh]);

  const hasClassics = !!complete?.library.classicWorks.length;
  const classicLoadWarning = complete?.warnings.length
    ? `${hasClassics ? '部分典籍数据未加载，已使用成功加载的作品' : '典籍数据未加载，普通推荐仍可使用'}：${complete.warnings.join('；')}`
    : '';
  const classicUnavailable = !!complete && classicPreference !== 'none' &&
    !complete.library.classicWorks.some(({ source }) => matchesClassicSource(source, classicPreference));
  return {
    // A retry of missing files keeps the active job and its completion promise
    // until the library actually changes. A failed worker still needs a new job.
    refreshClassics: () => setRefresh((value) => value + 1), refreshing,
    input, core, completion, complete, retry: () => setAttempt((value) => value + 1), library: complete?.library ?? core ?? emptyLibrary, loadError, classicLoadWarning, classicUnavailable,
    isLoadingClassics: !complete && !loadError, sortBy, visibleLimit,
  };
}

export function useNameRecommendations() {
  const { dispatch } = useNaming();
  const { input, core, library, completion: libraries, complete, retry, loadError: coreError, classicLoadWarning, classicUnavailable,
    isLoadingClassics, refreshClassics, refreshing, sortBy, visibleLimit } = useRecommendationOptions();
  const published = useRef<{ input: RecommendationInput; library: RecommendationLibrary } | undefined>(undefined);
  const job = useMemo<RecommendationJob | undefined>(
    () => core ? { input, library: core, sortBy, visibleLimit } : undefined,
    [input, core, sortBy, visibleLimit],
  );

  const [completion, setCompletion] = useState<RecommendationCompletion | undefined>(() => {
    if (!job) return;
    const result = getCachedRecommendations({ ...job, library });
    return result && { job, update: { outcome: { result }, library, provisional: false } };
  });

  // The running job already subscribes to completion. Only read the latest snapshot
  // when starting another job, including a partial result for this visit.
  const currentSnapshot = useEffectEvent(() => complete);
  useEffect(() => {
    if (!job || !libraries) return;
    const snapshot = currentSnapshot();
    return requestProgressiveRecommendation(job, snapshot, libraries, (update) => {
      startTransition(() => setCompletion({ job, update }));
    });
  }, [job, libraries]);

  const displayed = displayedRecommendation(job, library, completion);
  const update = displayed?.update;
  const displayedSort = displayed?.job.sortBy ?? sortBy;
  const isUpdatingView = !!displayed && displayed.job !== job;
  const outcome = update?.outcome;
  const result = outcome?.result;
  const loadError = coreError || outcome?.error || '';
  const isLoading = !loadError && !outcome;
  const generatedNames = result?.names ?? emptyNames;
  const source = result?.source ?? input.mode;
  const required = parseCharacterInput(input.filters.includeCharacters).length;
  const { gender } = input.filters;

  useEffect(() => {
    if (!result && !loadError) return;
    if (result && published.current?.input === input && published.current.library === update?.library) return;
    published.current = result && update ? { input, library: update.library } : undefined;
    dispatch({ type: 'SET_GENERATED_NAMES', payload: result?.alternatives
      ? [...generatedNames, ...result.alternatives] : generatedNames });
  }, [dispatch, generatedNames, input, update, result, loadError]);

  const waitingForSelectedClassic = !!core && isLoadingClassics && input.filters.classicPreference !== 'none';
  const classicProgress = update?.provisional && result
    ? isLoadingClassics ? '典籍正在加载，当前先展示普通推荐。'
      : library.classicWorks.length ? '正在补充典籍出处并更新推荐，当前仍显示普通推荐。' : ''
    : '';

  return {
    isLoading, isUpdatingView, displayedSort, provisional: !!update?.provisional,
    retryClassics: result && !update?.warning && !classicUnavailable ? refreshClassics : retry, refreshing,
    loadError, retry, classicLoadWarning: update?.warning || classicLoadWarning, classicUnavailable, classicProgress,
    waitingForSelectedClassic,
    libraryCharacters: library.characters,
    filteredCharacterCount: result?.filteredCharacterCount ?? 0,
    visibleCharacters: result?.visibleCharacters ?? emptyCharacters,
    source, matchedStyle: result?.matchedStyle, wholeStyleNote: result?.wholeStyleNote, generatedNames,
    notices: result?.notices, alternatives: result?.alternatives ?? emptyNames,
    visibleNames: result?.visibleNames ?? emptyNames,
    everydayOrder: source === 'everyday' && displayedSort === 'recommended',
    bothSpecified: required === 2,
    showGenderHint: required === 1 && (gender === 'male' || gender === 'female')
      && generatedNames.length < (displayed?.job.visibleLimit ?? visibleLimit),
  };
}

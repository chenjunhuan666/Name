import { useEffect, useMemo, useState } from 'react';
import {
  loadCharacterLibrary,
  loadPronunciationLibrary,
} from '../../core/characters/characterRepository';
import { loadClassicLibraryWithDiagnostics } from '../../core/classics/classicRepository';
import { recommendNames } from '../../core/recommendation';
import { prepareRecommendation, visibleRecommendations } from '../../core/recommendation/presentation';
import { useNaming } from '../../store/useNaming';
import type { CharacterPronunciation, ClassicWork, NamingCharacter } from '../../types';

let coreLibrariesPromise:
  | Promise<[NamingCharacter[], CharacterPronunciation[]]>
  | undefined;
let classicLibraryPromise:
  | ReturnType<typeof loadClassicLibraryWithDiagnostics>
  | undefined;

function loadCoreLibraries() {
  coreLibrariesPromise ??= Promise.all([
    loadCharacterLibrary(),
    loadPronunciationLibrary(),
  ]).catch((error: unknown) => {
    coreLibrariesPromise = undefined;
    throw error;
  });

  return coreLibrariesPromise;
}

function loadClassicLibrary() {
  classicLibraryPromise ??= loadClassicLibraryWithDiagnostics().catch(
    (error: unknown) => {
      classicLibraryPromise = undefined;
      throw error;
    },
  );

  return classicLibraryPromise;
}

interface LibrarySnapshot {
  characters: NamingCharacter[];
  pronunciations: CharacterPronunciation[];
  classicWorks: ClassicWork[];
  classicLoadWarning: string;
  loadError: string;
}

const emptyLibrary: LibrarySnapshot = {
  characters: [], pronunciations: [], classicWorks: [], classicLoadWarning: '', loadError: '',
};

async function loadLibraries(): Promise<LibrarySnapshot> {
  const [core, classics] = await Promise.allSettled([loadCoreLibraries(), loadClassicLibrary()]);
  if (core.status === 'rejected') {
    return {
      ...emptyLibrary,
      loadError: core.reason instanceof Error ? core.reason.message : '本地起名数据加载失败',
    };
  }
  const [characters, pronunciations] = core.value;
  if (classics.status === 'rejected') {
    return {
      ...emptyLibrary, characters, pronunciations,
      classicLoadWarning: '典籍数据未加载，仍可生成姓名。本次不提供典籍关联。',
    };
  }
  const { works, warnings } = classics.value;
  return {
    characters, pronunciations, classicWorks: works, loadError: '',
    classicLoadWarning: warnings.length ? `部分典籍数据未加载，核心姓名生成不受影响：${warnings.join('；')}` : '',
  };
}

export function useRecommendationInput(exampleSurname = '') {
  const { state } = useNaming();
  const surname = state.surname || exampleSurname;
  const [library, setLibrary] = useState<LibrarySnapshot>();
  const { characters, pronunciations, classicWorks, loadError, classicLoadWarning } = library ?? emptyLibrary;
  const isLoading = !library;
  const {
    mode, element, gender = state.gender, style, excludedStyles, query, warmPreview,
    rarityPreference, classicPreference, includeCharacters, excludeCharacters,
    sortBy, visibleLimit, favoritePreference, preferDistinct, styleExamples, scoreWeights,
  } = state.nameFilters;

  useEffect(() => {
    let active = true;
    // Publish a single snapshot; partial results would trigger a second generation.
    loadLibraries().then((snapshot) => {
      if (active) setLibrary(snapshot);
    });
    return () => { active = false; };
  }, []);

  const request = useMemo(() => prepareRecommendation(
    { characters, pronunciations, classicWorks }, surname, state.analysis?.namingTendencies,
    { element, gender, style, excludedStyles, query, rarityPreference, classicPreference, warmPreview,
      includeCharacters, excludeCharacters, favoritePreference, preferDistinct, styleExamples, scoreWeights },
  ), [
    characters, pronunciations, classicWorks, surname, state.analysis?.namingTendencies,
    element, gender, style, excludedStyles, query, rarityPreference, classicPreference, warmPreview,
    includeCharacters, excludeCharacters, favoritePreference, preferDistinct, styleExamples, scoreWeights,
  ]);
  return { request, mode, sortBy, visibleLimit, gender, isLoading, loadError, classicLoadWarning,
    libraryCharacters: characters };
}

export function useNameRecommendations() {
  const { dispatch } = useNaming();
  const { request, mode, sortBy, visibleLimit, gender, isLoading, loadError, classicLoadWarning,
    libraryCharacters } = useRecommendationInput();
  const required = request.preference?.includeCharacters ?? [];
  const filteredCharacters = request.characters;
  const visibleCharacters = filteredCharacters.slice(0, 30);
  const { names: generatedNames, source, matchedStyle } = useMemo(() => recommendNames(request, mode), [request, mode]);
  const visibleNames = useMemo(
    () => visibleRecommendations(generatedNames, { sortBy, visibleLimit }),
    [generatedNames, sortBy, visibleLimit],
  );
  const everydayOrder = source === 'everyday' && sortBy === 'recommended';

  useEffect(() => {
    if (!isLoading) dispatch({ type: 'SET_GENERATED_NAMES', payload: generatedNames });
  }, [dispatch, generatedNames, isLoading]);

  return {
    isLoading, loadError, classicLoadWarning,
    libraryCharacters, filteredCharacters, visibleCharacters,
    source, matchedStyle, generatedNames, visibleNames, everydayOrder, bothSpecified: required.length === 2,
    showGenderHint: required.length === 1 && (gender === 'male' || gender === 'female')
      && generatedNames.length < visibleLimit,
  };
}

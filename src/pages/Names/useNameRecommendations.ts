import { useEffect, useMemo, useState } from 'react';
import { RARITY_LIMITS } from '../../config/namingScore';
import {
  filterCharacters,
  loadCharacterLibrary,
  loadPronunciationLibrary,
} from '../../core/characters/characterRepository';
import { loadClassicLibraryWithDiagnostics } from '../../core/classics/classicRepository';
import { recommendNames } from '../../core/recommendation';
import type { NameFilters } from '../../store/nameFilters';
import { useNaming } from '../../store/useNaming';
import type { CharacterPronunciation, ClassicWork, GeneratedName, NamingCharacter } from '../../types';

function parseCharacterInput(value: string): string[] {
  return [...new Set(Array.from(value).filter((char) => /\p{Script=Han}/u.test(char)))];
}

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

function sortNames(names: GeneratedName[], sortBy: NameFilters['sortBy']): GeneratedName[] {
  if (sortBy === 'recommended') return names;
  return [...names].sort((left, right) => {
    const scoreDifference =
      sortBy === 'score'
        ? right.score - left.score
        : right.scoreBreakdown[sortBy] - left.scoreBreakdown[sortBy];

    return (
      scoreDifference ||
      right.score - left.score ||
      left.givenName.localeCompare(right.givenName, 'zh-CN')
    );
  });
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

export function useNameRecommendations() {
  const { state, dispatch } = useNaming();
  const [library, setLibrary] = useState<LibrarySnapshot>();
  const { characters, pronunciations, classicWorks, loadError, classicLoadWarning } = library ?? emptyLibrary;
  const isLoading = !library;
  const {
    mode, element, gender = state.gender, style, excludedStyles, query,
    rarityPreference, classicPreference, includeCharacters, excludeCharacters,
    sortBy, visibleLimit, favoritePreference, preferDistinct, scoreWeights,
  } = state.nameFilters;
  const maxRarity = RARITY_LIMITS[rarityPreference];
  const required = useMemo(() => parseCharacterInput(includeCharacters), [includeCharacters]);

  useEffect(() => {
    let active = true;
    // Publish a single snapshot; partial results would trigger a second generation.
    loadLibraries().then((snapshot) => {
      if (active) setLibrary(snapshot);
    });
    return () => { active = false; };
  }, []);

  const filteredCharacters = useMemo(
    () =>
      filterCharacters(characters, {
        elements: element === 'all' ? undefined : [element],
        gender: gender === 'all' ? undefined : gender,
        styleTags: style === '全部' ? undefined : [style],
        excludedStyleTags: excludedStyles,
        maxRarity,
        query,
      }),
    [characters, element, excludedStyles, gender, maxRarity, query, style],
  );
  const visibleCharacters = filteredCharacters.slice(0, 30);
  const { names: generatedNames, source } = useMemo(
    () =>
      recommendNames({
        surname: state.surname,
        surnameChar: characters.find(({ char }) => char === state.surname.trim()),
        characters: filteredCharacters,
        favoritePreference,
        preferDistinct,
        scoreWeights,
        tendencies: state.analysis?.namingTendencies,
        pronunciations,
        classicWorks,
        preference: {
          styles: style === '全部' ? [] : [style],
          excludeStyles: excludedStyles,
          includeCharacters: required,
          excludeCharacters: parseCharacterInput(excludeCharacters),
          rarityPreference,
          genderExpression:
            gender === 'male'
              ? 'masculine'
              : gender === 'female'
                ? 'feminine'
                : 'neutral',
          classicPreference,
        },
      }, mode),
    [
      classicWorks,
      characters,
      filteredCharacters,
      favoritePreference,
      preferDistinct,
      scoreWeights,
      gender,
      required,
      mode,
      pronunciations,
      rarityPreference,
      classicPreference,
      excludeCharacters,
      excludedStyles,
      state.analysis?.namingTendencies,
      state.surname,
      style,
    ],
  );
  const visibleNames = useMemo(
    () => sortNames(generatedNames, sortBy).slice(0, visibleLimit),
    [generatedNames, sortBy, visibleLimit],
  );
  const everydayOrder = source === 'everyday' && sortBy === 'recommended';

  useEffect(() => {
    if (!isLoading) dispatch({ type: 'SET_GENERATED_NAMES', payload: generatedNames });
  }, [dispatch, generatedNames, isLoading]);

  return {
    isLoading, loadError, classicLoadWarning,
    characterCount: characters.length, filteredCharacters, visibleCharacters,
    source, generatedNames, visibleNames, everydayOrder, bothSpecified: required.length === 2,
    showGenderHint: required.length === 1 && (gender === 'male' || gender === 'female')
      && generatedNames.length < visibleLimit,
  };
}

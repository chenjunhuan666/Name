import { loadCharacterLibrary, loadPronunciationLibrary } from '../../core/characters/characterRepository';
import { createClassicLibraryLoader, sourcesForPreference, type ClassicLibraryIndex, type ClassicPreference } from '../../core/classics/classicRepository';
import type { RecommendationLibrary } from '../../core/recommendation/presentation';

export interface CompleteRecommendationLibrary {
  library: RecommendationLibrary;
  warnings: string[];
}

let corePromise: Promise<RecommendationLibrary> | undefined;
let loadedCore: RecommendationLibrary | undefined;
type Scope = ClassicPreference | 'none';
const loadClassics = createClassicLibraryLoader();
interface LibraryEntry {
  snapshot?: CompleteRecommendationLibrary;
  pending?: Promise<CompleteRecommendationLibrary>;
  readingPackages?: boolean;
}
const cache = new Map<Scope, LibraryEntry>();
let currentIndex: ClassicLibraryIndex | undefined;
const revisions = new Map<Scope, number>();
const listeners = new Set<() => void>();

export function subscribeLibraryChanges(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function libraryRevision(scope: Scope) {
  return revisions.get(scope) ?? 0;
}

function dependencyKey(index: ClassicLibraryIndex, scope: Scope) {
  const sources = sourcesForPreference(scope);
  return JSON.stringify([index.schemaVersion, index.imageryRegistry,
    index.packages.filter((item) => sources.includes(item?.source))]);
}

function acceptIndex(index: ClassicLibraryIndex) {
  if (currentIndex === index) return;
  let invalidated = false;
  if (currentIndex) {
    for (const [scope, entry] of cache) {
      if (dependencyKey(currentIndex, scope) === dependencyKey(index, scope)) continue;
      // Calls awaiting this very index will refresh themselves. A different
      // group may already be on screen while this index was in flight.
      if (entry.pending && !entry.readingPackages) {
        entry.snapshot = undefined;
        continue;
      }
      cache.delete(scope);
      revisions.set(scope, libraryRevision(scope) + 1);
      invalidated = true;
    }
  }
  currentIndex = index;
  if (invalidated) listeners.forEach((notify) => notify());
}

export function getPartialLibrary(scope: Scope) {
  const snapshot = cache.get(scope)?.snapshot;
  return snapshot?.warnings.length ? snapshot : undefined;
}

export function loadCoreLibrary() {
  corePromise ??= Promise.all([loadCharacterLibrary(), loadPronunciationLibrary()])
    .then(([characters, pronunciations]): RecommendationLibrary => {
      loadedCore = { characters, pronunciations, classicWorks: [] };
      return loadedCore;
    })
    .catch((error: unknown) => {
      corePromise = undefined;
      throw error;
    });
  return corePromise;
}

export function loadCompleteLibrary(scope: Scope): Promise<CompleteRecommendationLibrary> {
  const cached = getCompletedLibrary(scope);
  if (cached) return Promise.resolve(cached);
  const entry: LibraryEntry = cache.get(scope) ?? {};
  if (entry.pending) return entry.pending;
  const previous = entry.snapshot?.library;
  cache.set(scope, entry);
  entry.pending = Promise.all([
    loadCoreLibrary(),
    loadClassics(sourcesForPreference(scope), (index) => {
      acceptIndex(index);
      entry.readingPackages = true;
    }),
  ]).then(([core, { works, warnings }]) => {
    if (cache.get(scope) !== entry) return loadCompleteLibrary(scope);
    // Successful packages keep their object identity. Only works with merged
    // imagery may be recreated when the missing package still fails.
    const unchanged = previous && previous.classicWorks.length === works.length &&
      works.every((work, index) => {
        const old = previous.classicWorks[index];
        return old === work || (old.id === work.id && JSON.stringify(old) === JSON.stringify(work));
      });
    // A failed index fetch provides no new information about the last valid works.
    const keepPrevious = previous && !entry.readingPackages && warnings.length > 0;
    const library = unchanged || keepPrevious ? previous : works.length ? { ...core, classicWorks: works } : core;
    entry.snapshot = { library, warnings };
    return entry.snapshot;
  }).finally(() => {
    entry.pending = undefined;
    entry.readingPackages = false;
  });
  return entry.pending;
}

export function getCompletedLibrary(scope: Scope) {
  const snapshot = cache.get(scope)?.snapshot;
  return snapshot?.warnings.length === 0 ? snapshot : undefined;
}

export function getCoreLibrary() {
  return loadedCore;
}

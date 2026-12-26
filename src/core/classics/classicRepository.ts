import type {
  ClassicCharacterSource,
  ClassicReference,
  ClassicSource,
  ClassicWork,
  NamingPreference,
} from '../../types';

const HAN_CHARACTER_PAIR = /^\p{Script=Han}{2}$/u;
const HAN_SEGMENT = /[\p{Script=Han}]+/gu;
const REFERENCE_PRIORITY = { A: 3, B: 2, C: 1 } as const;
const phraseIndexCache = new WeakMap<
  readonly ClassicWork[],
  Map<string, ClassicReference>
>();

export type ClassicPreference = Exclude<NamingPreference['classicPreference'], 'none' | undefined>;
const classicGroups: Record<ClassicSource, ClassicPreference> = {
  shijing: 'shijing', chuci: 'chuci', tang: 'tang', songci: 'song',
  lunyu: 'confucian', mengzi: 'confucian', zhouyi: 'confucian', zhuangzi: 'taoist',
};

export function matchesClassicSource(source: ClassicSource, preference: ClassicPreference) {
  return classicGroups[source] === preference;
}

interface ClassicPackage {
  source: ClassicSource;
  path: string;
  workCount: number;
  available: boolean;
  load: 'on-demand';
  note?: string;
}

export interface ClassicLibraryIndex {
  schemaVersion: 2 | 3;
  imageryRegistry?: {
    path: string;
    entryCount: number;
    reviewedAt: string;
  };
  characterSourceRegistry?: {
    path: string;
    entryCount: number;
    level: 'D';
    use: 'character-only';
  };
  packages: ClassicPackage[];
}

interface ClassicCharacterSourceRegistry {
  schemaVersion: 1;
  policy: string;
  level: 'D';
  use: 'character-only';
  entries: ClassicCharacterSource[];
}

interface ClassicImageryRegistry {
  schemaVersion: 1;
  policy: string;
  reviewedAt: string;
  entries: Array<{
    workId: string;
    givenName: string;
    explanation: string;
    evidenceText: string;
  }>;
}

export interface ClassicLibraryLoadResult {
  works: ClassicWork[];
  warnings: string[];
}

export function mergeClassicImageryRegistry(
  works: ClassicWork[],
  registry: ClassicImageryRegistry,
): ClassicWork[] {
  const entriesByWork = new Map<string, ClassicWork['imageryNames']>();
  registry.entries.forEach(
    ({ workId, givenName, explanation, evidenceText }) => {
      const entries = entriesByWork.get(workId) ?? [];
      entries.push({ givenName, explanation, evidenceText });
      entriesByWork.set(workId, entries);
    },
  );

  return works.map((work) => {
    const registered = entriesByWork.get(work.id);
    return registered?.length
      ? { ...work, imageryNames: [...(work.imageryNames ?? []), ...registered] }
      : work;
  });
}

function toClassicReference(
  work: ClassicWork,
  text: string,
  level: ClassicReference['level'],
  matchType: ClassicReference['matchType'],
  explanation: string,
): ClassicReference {
  return {
    workId: work.id,
    source: work.source,
    book: work.book,
    title: work.title,
    chapter: work.chapter,
    author: work.author,
    text,
    display: work.display,
    level,
    matchType,
    explanation,
  };
}

function putReference(
  index: Map<string, ClassicReference>,
  givenName: string,
  reference: ClassicReference,
) {
  const current = index.get(givenName);
  const currentPriority = current?.level
    ? REFERENCE_PRIORITY[current.level]
    : 0;
  const nextPriority = reference.level
    ? REFERENCE_PRIORITY[reference.level]
    : 0;

  if (!current || nextPriority > currentPriority) {
    index.set(givenName, reference);
  }
}

export function createClassicPhraseIndex(
  works: readonly ClassicWork[],
): Map<string, ClassicReference> {
  const cached = phraseIndexCache.get(works);
  if (cached) {
    return cached;
  }
  const index = new Map<string, ClassicReference>();

  works.forEach((work) => {
    work.lines.forEach((line) => {
      const segments = line.match(HAN_SEGMENT) ?? [];

      segments.forEach((segment) => {
        const characters = Array.from(segment);

        for (let first = 0; first < characters.length - 1; first += 1) {
          for (let second = first + 1; second < characters.length; second += 1) {
            const givenName = characters[first] + characters[second];
            const isAdjacent = second === first + 1;
            const nextPriority = isAdjacent ? REFERENCE_PRIORITY.A : REFERENCE_PRIORITY.B;
            const current = index.get(givenName);
            const currentPriority = current?.level
              ? REFERENCE_PRIORITY[current.level]
              : 0;
            if (current && currentPriority >= nextPriority) {
              continue;
            }
            index.set(
              givenName,
              toClassicReference(
                work,
                line,
                isAdjacent ? 'A' : 'B',
                isAdjacent ? 'exact-phrase' : 'same-sentence',
                isAdjacent
                  ? '名字两字在原文中按原顺序连续出现。'
                  : '名字两字在同一分句中按原顺序分别出现。',
              ),
            );
          }
        }
      });
    });

    work.imageryNames?.forEach(({ givenName, explanation, evidenceText }) => {
      if (!HAN_CHARACTER_PAIR.test(givenName) || !explanation.trim()) {
        return;
      }
      putReference(
        index,
        givenName,
        toClassicReference(
          work,
          evidenceText?.trim() || work.lines[0] || work.display,
          'C',
          'same-work-imagery',
          explanation,
        ),
      );
    });
  });

  phraseIndexCache.set(works, index);
  return index;
}

export function findClassicReference(
  givenName: string,
  works: ClassicWork[],
): ClassicReference | undefined {
  if (!HAN_CHARACTER_PAIR.test(givenName)) {
    return undefined;
  }

  return createClassicPhraseIndex(works).get(givenName);
}

class IndexMismatch extends Error {}

async function fetchJson<T>(path: string, label: string, revalidate = false): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    // Use standard browser cache on initial load; force revalidation after a mismatch or failure.
    const response = await fetch(`${import.meta.env.BASE_URL}data/classics/${path}`, {
      signal: controller.signal,
      ...(revalidate ? { cache: 'no-cache' as const } : {}),
    });
    if (!response.ok) {
      const message = `${label}加载失败（HTTP ${response.status}）`;
      if (response.status === 404 || response.status === 410) throw new IndexMismatch(message);
      throw new Error(message);
    }
    return await response.json() as T;
  } catch (error) {
    if (controller.signal.aborted) throw new Error(label + '加载超时', { cause: error });
    if (error instanceof SyntaxError) throw new Error(label + '格式错误', { cause: error });
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function validImagery(entry: NonNullable<ClassicWork['imageryNames']>[number]) {
  return isText(entry?.givenName) && isText(entry.explanation) &&
    (entry.evidenceText === undefined || isText(entry.evidenceText));
}

function validWork(work: ClassicWork, source: ClassicSource) {
  return work?.source === source && [work.id, work.book, work.title, work.display].every(isText)
    && [work.author, work.chapter].every((value) => value === undefined || typeof value === 'string')
    && Array.isArray(work.lines) && work.lines.length > 0 && work.lines.every(isText)
    && (work.imageryNames === undefined || (Array.isArray(work.imageryNames) && work.imageryNames.every(validImagery)));
}

// Share in-flight and validated files across source groups. A failed file can be retried independently.
function cachedFile<Key, Value>(read: (key: Key) => Promise<Value>) {
  const requests = new Map<string, Promise<Value>>();
  return (item: Key) => {
    // An index retry creates new objects even for unchanged package descriptors.
    const key = JSON.stringify(item);
    let pending = requests.get(key);
    if (!pending) {
      pending = read(item).catch((error: unknown) => {
        requests.delete(key);
        throw error;
      });
      requests.set(key, pending);
    }
    return pending;
  };
}

function validPackage(item: ClassicPackage) {
  return typeof item?.source === 'string' && Object.hasOwn(classicGroups, item.source) &&
    item.available === true && isText(item.path) && Number.isInteger(item.workCount) && item.workCount >= 0;
}

export function sourcesForPreference(preference: ClassicPreference | 'none') {
  const sources = Object.keys(classicGroups) as ClassicSource[];
  return preference === 'none' ? sources : sources.filter((source) => matchesClassicSource(source, preference));
}

export function createClassicLibraryLoader() {
  let indexRequest: Promise<ClassicLibraryIndex> | undefined;
  let revalidateNext = false;
  async function readIndex(revalidate: boolean) {
    const index = await fetchJson<ClassicLibraryIndex>('index.json', '典籍索引', revalidate);
    if (!Array.isArray(index?.packages) || !index.packages.length) {
      throw new Error('典籍索引格式错误');
    }
    return index;
  }
  const readPackage = cachedFile(async (item: ClassicPackage) => {
    const works = await fetchJson<ClassicWork[]>(item.path, `${item.source} 典籍分包`, revalidateNext);
    if (Array.isArray(works) && works.length !== item.workCount) {
      throw new IndexMismatch(`${item.source} 典籍分包数量与索引不符`);
    }
    if (!Array.isArray(works) || !works.every((work) => validWork(work, item.source))) {
      throw new Error(`${item.source} 典籍分包格式或数量异常`);
    }
    return works;
  });
  const readImagery = cachedFile(async (item: NonNullable<ClassicLibraryIndex['imageryRegistry']>) => {
    const registry = await fetchJson<ClassicImageryRegistry>(item.path, 'C 级典籍意象登记表', revalidateNext);
    if (Array.isArray(registry?.entries) && registry.entries.length !== item.entryCount) {
      throw new IndexMismatch('C 级典籍意象登记表数量与索引不符');
    }
    if (!Array.isArray(registry?.entries) ||
        !registry.entries.every((entry) => isText(entry?.workId) && validImagery(entry))) {
      throw new Error('C 级典籍意象登记表格式或数量异常');
    }
    return registry;
  });

  return async (
    sources?: ClassicSource[],
    onIndex?: (index: ClassicLibraryIndex) => void,
  ): Promise<ClassicLibraryLoadResult> => {
    const request = indexRequest ??= readIndex(revalidateNext);
    // A slow failure from another scope must never evict a newer index.
    const invalidateIndex = () => {
      if (indexRequest === request) indexRequest = undefined;
      revalidateNext = true;
    };
    let index: ClassicLibraryIndex;
    try {
      index = await request;
    } catch (error) {
      invalidateIndex();
      return { works: [], warnings: [errorMessage(error)] };
    }
    onIndex?.(index);
    const warnings: string[] = [];
    const packages = index.packages.filter((item) => {
      if (item?.available === false || (sources && !sources.includes(item?.source))) return false;
      if (validPackage(item)) return true;
      const label = isText(item?.source) ? item.source + ' ' : '';
      warnings.push(label + '典籍索引条目格式错误');
      return false;
    });
    for (const source of sources ?? []) {
      if (!index.packages.some((item) => item?.source === source && item.available !== false)) {
        warnings.push(source + ' 缺少可用索引条目');
      }
    }
    if (warnings.length) invalidateIndex();
    // Keep index order for equal-priority references regardless of network completion order.
    const [results, imagery] = await Promise.all([
      Promise.allSettled(packages.map(readPackage)),
      Promise.allSettled(index.imageryRegistry ? [readImagery(index.imageryRegistry)] : []),
    ]);
    const reportFailure = (reason: unknown) => {
      if (reason instanceof IndexMismatch) invalidateIndex();
      warnings.push(errorMessage(reason));
    };
    const works = results.flatMap((result) => {
      if (result.status === 'fulfilled') return result.value;
      reportFailure(result.reason);
      return [];
    });
    const registry = imagery[0];
    if (registry?.status === 'rejected') reportFailure(registry.reason);
    if (!warnings.length) revalidateNext = false;
    return {
      works: registry?.status === 'fulfilled' ? mergeClassicImageryRegistry(works, registry.value) : works,
      warnings,
    };
  };
}

export function loadClassicLibraryWithDiagnostics(sources?: ClassicSource[]) {
  return createClassicLibraryLoader()(sources);
}

export async function loadClassicLibrary(
  sources?: ClassicSource[],
): Promise<ClassicWork[]> {
  return (await loadClassicLibraryWithDiagnostics(sources)).works;
}

export async function loadClassicCharacterSources(): Promise<
  ClassicCharacterSource[]
> {
  const index = await fetchJson<ClassicLibraryIndex>('index.json', '典籍索引');
  if (!index.characterSourceRegistry) {
    return [];
  }
  const registry = await fetchJson<ClassicCharacterSourceRegistry>(
    index.characterSourceRegistry.path,
    'D 级单字文化来源登记表',
  );
  if (
    !Array.isArray(registry.entries) ||
    registry.entries.length !== index.characterSourceRegistry.entryCount ||
    registry.level !== 'D' ||
    registry.use !== 'character-only' ||
    registry.entries.some(
      ({ char, text, level, use }) =>
        Array.from(char).length !== 1 ||
        !/^\p{Script=Han}$/u.test(char) ||
        !text.includes(char) ||
        level !== 'D' ||
        use !== 'character-only',
    )
  ) {
    throw new Error('D 级单字文化来源登记表格式或数量异常');
  }
  return registry.entries;
}

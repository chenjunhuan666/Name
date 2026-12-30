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

export interface ClassicPhraseLookup {
  get(givenName: string): ClassicReference | undefined;
  has(givenName: string): boolean;
  keys(): IterableIterator<string>;
}

const phraseLookupCache = new WeakMap<
  readonly ClassicWork[],
  ClassicPhraseLookup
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

const EXACT_PHRASE_EXPLANATION = '名字两字在原文中按原顺序连续出现。';
const SAME_SENTENCE_EXPLANATION = '名字两字在同一分句中按原顺序分别出现。';

function isBmpCoreHan(code: number): boolean {
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0xf900 && code <= 0xfaff)
  );
}

function needsRegexHanScan(line: string): boolean {
  for (let i = 0; i < line.length; i += 1) {
    const code = line.charCodeAt(i);
    // Surrogate pairs (supplementary planes) or rare BMP Han symbols/radicals
    // (0x2E80..0x33FF, e.g. Kangxi radicals and ideographic zero 〇).
    if ((code >= 0xd800 && code <= 0xdfff) || (code >= 0x2e80 && code <= 0x33ff)) {
      return true;
    }
  }
  return false;
}

export function createClassicPhraseIndex(
  works: readonly ClassicWork[],
): Map<string, ClassicReference> {
  const cached = phraseIndexCache.get(works);
  if (cached) {
    return cached;
  }
  const index = new Map<string, ClassicReference>();

  for (let w = 0; w < works.length; w += 1) {
    const work = works[w];
    const lines = work.lines;
    for (let l = 0; l < lines.length; l += 1) {
      const line = lines[l];
      if (needsRegexHanScan(line)) {
        const segments = line.match(HAN_SEGMENT);
        if (segments) {
          for (let s = 0; s < segments.length; s += 1) {
            const characters = Array.from(segments[s]);
            const len = characters.length;
            for (let first = 0; first < len - 1; first += 1) {
              const firstChar = characters[first];
              for (let second = first + 1; second < len; second += 1) {
                const givenName = firstChar + characters[second];
                const isAdjacent = second === first + 1;
                const current = index.get(givenName);
                if (current && (current.level === 'A' || (!isAdjacent && current.level === 'B'))) {
                  continue;
                }
                index.set(
                  givenName,
                  toClassicReference(
                    work,
                    line,
                    isAdjacent ? 'A' : 'B',
                    isAdjacent ? 'exact-phrase' : 'same-sentence',
                    isAdjacent ? EXACT_PHRASE_EXPLANATION : SAME_SENTENCE_EXPLANATION,
                  ),
                );
              }
            }
          }
        }
      } else {
        const len = line.length;
        let i = 0;
        while (i < len) {
          while (i < len && !isBmpCoreHan(line.charCodeAt(i))) i += 1;
          const start = i;
          while (i < len && isBmpCoreHan(line.charCodeAt(i))) i += 1;
          const segEnd = i;
          if (segEnd - start < 2) continue;
          for (let first = start; first < segEnd - 1; first += 1) {
            const firstChar = line[first];
            // Adjacent pair (level A)
            const adj = line.slice(first, first + 2);
            const adjCur = index.get(adj);
            if (!adjCur || adjCur.level !== 'A') {
              index.set(
                adj,
                toClassicReference(work, line, 'A', 'exact-phrase', EXACT_PHRASE_EXPLANATION),
              );
            }
            // Non-adjacent same-sentence pairs (level B)
            for (let second = first + 2; second < segEnd; second += 1) {
              const givenName = firstChar + line[second];
              const current = index.get(givenName);
              if (current && current.level !== 'C') continue;
              index.set(
                givenName,
                toClassicReference(work, line, 'B', 'same-sentence', SAME_SENTENCE_EXPLANATION),
              );
            }
          }
        }
      }
    }

    const imagery = work.imageryNames;
    if (imagery) {
      for (let m = 0; m < imagery.length; m += 1) {
        const { givenName, explanation, evidenceText } = imagery[m];
        if (!HAN_CHARACTER_PAIR.test(givenName) || !explanation.trim()) {
          continue;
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
      }
    }
  }

  phraseIndexCache.set(works, index);
  return index;
}

const BMP_HAN_START = 0x3400;
const BMP_HAN_END = 0x9fff;
const BMP_HAN_SIZE = BMP_HAN_END - BMP_HAN_START + 1;
const PAIR_STRIDE = 65536;

export function createClassicPhraseLookup(
  works: readonly ClassicWork[],
): ClassicPhraseLookup {
  const cached = phraseLookupCache.get(works);
  if (cached) {
    return cached;
  }

  // Pack (charId1, charId2) -> (entryIdx * 4 + priority) as SMIs so we avoid
  // allocating ~500k intermediate pair strings and ~217k 11-field objects.
  // ClassicReference objects are materialized lazily only when matched via get().
  const bmpIds = new Uint16Array(BMP_HAN_SIZE);
  let extraCharToId: Map<string, number> | undefined;
  const idToChar: string[] = [''];
  let nextId = 0;

  function idOfBmpCode(code: number, source: string, pos: number): number {
    if (code >= BMP_HAN_START && code <= BMP_HAN_END) {
      const offset = code - BMP_HAN_START;
      let id = bmpIds[offset];
      if (id === 0) {
        id = ++nextId;
        bmpIds[offset] = id;
        idToChar[id] = source[pos];
      }
      return id;
    }
    const ch = source[pos];
    extraCharToId ??= new Map();
    let id = extraCharToId.get(ch);
    if (id === undefined) {
      id = ++nextId;
      extraCharToId.set(ch, id);
      idToChar[id] = ch;
    }
    return id;
  }

  function idOfChar(ch: string): number {
    if (ch.length === 1) {
      const code = ch.charCodeAt(0);
      if (code >= BMP_HAN_START && code <= BMP_HAN_END) {
        const offset = code - BMP_HAN_START;
        let id = bmpIds[offset];
        if (id === 0) {
          id = ++nextId;
          bmpIds[offset] = id;
          idToChar[id] = ch;
        }
        return id;
      }
    }
    extraCharToId ??= new Map();
    let id = extraCharToId.get(ch);
    if (id === undefined) {
      id = ++nextId;
      extraCharToId.set(ch, id);
      idToChar[id] = ch;
    }
    return id;
  }

  function lookupCharId(ch: string): number {
    if (ch.length === 1) {
      const code = ch.charCodeAt(0);
      if (code >= BMP_HAN_START && code <= BMP_HAN_END) {
        return bmpIds[code - BMP_HAN_START];
      }
    }
    return extraCharToId?.get(ch) ?? 0;
  }

  const pairToSlot = new Map<number, number>();
  const lineWorks: ClassicWork[] = [];
  const lineTexts: string[] = [];
  const cRefs: ClassicReference[] = [];
  const segIds: number[] = [];

  for (let w = 0; w < works.length; w += 1) {
    const work = works[w];
    const lines = work.lines;
    for (let l = 0; l < lines.length; l += 1) {
      const line = lines[l];
      const flatIdx = lineWorks.length;
      lineWorks.push(work);
      lineTexts.push(line);
      const flatA = flatIdx * 4 + 3;
      const flatB = flatIdx * 4 + 2;

      if (needsRegexHanScan(line)) {
        const segments = line.match(HAN_SEGMENT);
        if (segments) {
          for (let s = 0; s < segments.length; s += 1) {
            const characters = Array.from(segments[s]);
            const segLen = characters.length;
            if (segLen < 2) continue;
            for (let k = 0; k < segLen; k += 1) {
              segIds[k] = idOfChar(characters[k]);
            }
            for (let first = 0; first < segLen - 1; first += 1) {
              const base = segIds[first] * PAIR_STRIDE;
              const adjKey = base + segIds[first + 1];
              const adjCur = pairToSlot.get(adjKey);
              if (adjCur === undefined || (adjCur & 3) < 3) {
                pairToSlot.set(adjKey, flatA);
              }
              for (let second = first + 2; second < segLen; second += 1) {
                const key = base + segIds[second];
                const cur = pairToSlot.get(key);
                if (cur === undefined || (cur & 3) < 2) {
                  pairToSlot.set(key, flatB);
                }
              }
            }
          }
        }
      } else {
        const len = line.length;
        let i = 0;
        while (i < len) {
          while (i < len && !isBmpCoreHan(line.charCodeAt(i))) i += 1;
          const start = i;
          while (i < len && isBmpCoreHan(line.charCodeAt(i))) i += 1;
          const segLen = i - start;
          if (segLen < 2) continue;
          for (let k = 0; k < segLen; k += 1) {
            const pos = start + k;
            segIds[k] = idOfBmpCode(line.charCodeAt(pos), line, pos);
          }
          for (let first = 0; first < segLen - 1; first += 1) {
            const base = segIds[first] * PAIR_STRIDE;
            const adjKey = base + segIds[first + 1];
            const adjCur = pairToSlot.get(adjKey);
            if (adjCur === undefined || (adjCur & 3) < 3) {
              pairToSlot.set(adjKey, flatA);
            }
            for (let second = first + 2; second < segLen; second += 1) {
              const key = base + segIds[second];
              const cur = pairToSlot.get(key);
              if (cur === undefined || (cur & 3) < 2) {
                pairToSlot.set(key, flatB);
              }
            }
          }
        }
      }
    }

    const imagery = work.imageryNames;
    if (imagery) {
      for (let m = 0; m < imagery.length; m += 1) {
        const { givenName, explanation, evidenceText } = imagery[m];
        if (!HAN_CHARACTER_PAIR.test(givenName) || !explanation.trim()) {
          continue;
        }
        const chars = givenName.length === 2 ? [givenName[0], givenName[1]] : Array.from(givenName);
        const key = idOfChar(chars[0]) * PAIR_STRIDE + idOfChar(chars[1]);
        if (!pairToSlot.has(key)) {
          const cIdx = cRefs.length;
          cRefs.push(
            toClassicReference(
              work,
              evidenceText?.trim() || work.lines[0] || work.display,
              'C',
              'same-work-imagery',
              explanation,
            ),
          );
          pairToSlot.set(key, cIdx * 4 + 1);
        }
      }
    }
  }

  const materialized = new Map<number, ClassicReference>();

  function keyOf(givenName: string): number {
    if (givenName.length === 2) {
      const c0 = givenName.charCodeAt(0);
      const c1 = givenName.charCodeAt(1);
      const id0 =
        c0 >= BMP_HAN_START && c0 <= BMP_HAN_END
          ? bmpIds[c0 - BMP_HAN_START]
          : extraCharToId?.get(givenName[0]) ?? 0;
      if (id0 === 0) return -1;
      const id1 =
        c1 >= BMP_HAN_START && c1 <= BMP_HAN_END
          ? bmpIds[c1 - BMP_HAN_START]
          : extraCharToId?.get(givenName[1]) ?? 0;
      if (id1 === 0) return -1;
      return id0 * PAIR_STRIDE + id1;
    }
    const chars = Array.from(givenName);
    if (chars.length !== 2) return -1;
    const id0 = lookupCharId(chars[0]);
    if (id0 === 0) return -1;
    const id1 = lookupCharId(chars[1]);
    if (id1 === 0) return -1;
    return id0 * PAIR_STRIDE + id1;
  }

  const lookup: ClassicPhraseLookup = {
    has(givenName: string): boolean {
      const key = keyOf(givenName);
      return key >= 0 && pairToSlot.has(key);
    },
    get(givenName: string): ClassicReference | undefined {
      const key = keyOf(givenName);
      if (key < 0) return undefined;
      const cachedRef = materialized.get(key);
      if (cachedRef !== undefined) return cachedRef;
      const packed = pairToSlot.get(key);
      if (packed === undefined) return undefined;
      const priority = packed & 3;
      let ref: ClassicReference;
      if (priority === 1) {
        ref = cRefs[(packed - 1) / 4];
      } else {
        const flatIdx = (packed - priority) / 4;
        const isAdjacent = priority === 3;
        ref = toClassicReference(
          lineWorks[flatIdx],
          lineTexts[flatIdx],
          isAdjacent ? 'A' : 'B',
          isAdjacent ? 'exact-phrase' : 'same-sentence',
          isAdjacent ? EXACT_PHRASE_EXPLANATION : SAME_SENTENCE_EXPLANATION,
        );
      }
      materialized.set(key, ref);
      return ref;
    },
    *keys(): IterableIterator<string> {
      for (const key of pairToSlot.keys()) {
        const id1 = key % PAIR_STRIDE;
        const id0 = (key - id1) / PAIR_STRIDE;
        yield idToChar[id0] + idToChar[id1];
      }
    },
  };

  phraseLookupCache.set(works, lookup);
  return lookup;
}

export function findClassicReference(
  givenName: string,
  works: ClassicWork[],
): ClassicReference | undefined {
  if (!HAN_CHARACTER_PAIR.test(givenName)) {
    return undefined;
  }

  return createClassicPhraseLookup(works).get(givenName);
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

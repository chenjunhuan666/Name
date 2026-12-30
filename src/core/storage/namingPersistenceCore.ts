import {
  DATA_VERSION,
  NAMING_MODEL_VERSION,
  RULE_VERSION,
  STORAGE_SCHEMA_VERSION,
} from '../../config/version';
import type {
  Bazi,
  BaziAnalysis,
  BirthInfo,
  CalendarResult,
  FavoriteNameRecord,
  GeneratedName,
  Gender,
  InputMode,
  NamingCharacter,
  NamingHistoryRecord,
  NamingRecordVersions,
  RecentNameViewRecord,
} from '../../types';
let baziAnalyzer: ((bazi: Bazi) => BaziAnalysis) | undefined;

class MissingBaziAnalyzerError extends Error {
  constructor() {
    super('Bazi analyzer not loaded yet');
  }
}

export function registerBaziAnalyzer(fn: (bazi: Bazi) => BaziAnalysis): void {
  baziAnalyzer = fn;
}

async function ensureBaziAnalyzer(): Promise<void> {
  if (baziAnalyzer) return;
  const { analyzeBazi } = await import('../bazi/strengthAnalysis');
  baziAnalyzer = analyzeBazi;
}

export const LEGACY_NAMING_STORAGE_KEY = 'traditional-chinese-naming:v1';
export const NAMING_STORAGE_KEY = 'traditional-chinese-naming:v2';
export const LEGACY_UNVERSIONED = 'legacy-unversioned';
export const MAX_NAMING_HISTORY = 10;
export const MAX_RECENT_VIEWS = 12;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface NamingPersistenceData {
  favorites: FavoriteNameRecord[];
  namingHistory: NamingHistoryRecord[];
  recentViews: RecentNameViewRecord[];
  quarantinedCount?: number;
}

interface CreateNamingHistoryInput {
  inputMode: InputMode;
  surname: string;
  gender: Gender;
  birthInfo?: BirthInfo;
  calendarResult?: CalendarResult;
  bazi: Bazi;
  analysis: BaziAnalysis;
}

export type NamingMigrationCategory =
  | 'storage'
  | 'favorites'
  | 'namingHistory'
  | 'recentViews';

export interface NamingMigrationDiagnostic {
  category: NamingMigrationCategory;
  code:
    | 'invalid-json'
    | 'unsupported-schema'
    | 'invalid-collection'
    | 'invalid-record'
    | 'destination-invalid'
    | 'write-failed'
    | 'readback-failed';
  message: string;
  index?: number;
}

export interface NamingMigrationCounts {
  favorites: { source: number; migrated: number; skipped: number };
  namingHistory: { source: number; migrated: number; skipped: number };
  recentViews: { source: number; migrated: number; skipped: number };
}

export interface NamingMigrationResult {
  status: 'migrated' | 'already-migrated' | 'no-legacy-data' | 'failed';
  data: NamingPersistenceData;
  counts: NamingMigrationCounts;
  diagnostics: NamingMigrationDiagnostic[];
  legacyPreserved: boolean;
}

interface NamingStorageEnvelope extends NamingPersistenceData {
  quarantine?: { category: RecordCategory; index: number; value: unknown }[];
  storageSchemaVersion: number;
  dataVersion: string;
  ruleVersion: string;
  namingModelVersion: string;
  migration?: {
    sourceKey: string;
    migratedAt: string;
    counts: NamingMigrationCounts;
    diagnostics: NamingMigrationDiagnostic[];
  };
}

const EMPTY_NAMING_DATA: NamingPersistenceData = {
  favorites: [],
  namingHistory: [],
  recentViews: [],
};

const CURRENT_RECORD_VERSIONS: NamingRecordVersions = {
  storageSchemaVersion: STORAGE_SCHEMA_VERSION,
  dataVersion: DATA_VERSION,
  ruleVersion: RULE_VERSION,
  namingModelVersion: NAMING_MODEL_VERSION,
};

const LEGACY_RECORD_VERSIONS: NamingRecordVersions = {
  storageSchemaVersion: 1,
  dataVersion: LEGACY_UNVERSIONED,
  ruleVersion: LEGACY_UNVERSIONED,
  namingModelVersion: LEGACY_UNVERSIONED,
};

function emptyCounts(): NamingMigrationCounts {
  return {
    favorites: { source: 0, migrated: 0, skipped: 0 },
    namingHistory: { source: 0, migrated: 0, skipped: 0 },
    recentViews: { source: 0, migrated: 0, skipped: 0 },
  };
}

function resolveStorage(storage?: StorageLike): StorageLike | undefined {
  if (storage) {
    return storage;
  }

  if (typeof window === 'undefined') {
    return undefined;
  }

  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

const heavenlyStems = new Set([
  '甲',
  '乙',
  '丙',
  '丁',
  '戊',
  '己',
  '庚',
  '辛',
  '壬',
  '癸',
]);
const earthlyBranches = new Set([
  '子',
  '丑',
  '寅',
  '卯',
  '辰',
  '巳',
  '午',
  '未',
  '申',
  '酉',
  '戌',
  '亥',
]);
const fiveElements = new Set(['木', '火', '土', '金', '水']);
const scoreDimensions = [
  'element',
  'meaning',
  'phonetic',
  'classic',
  'homophone',
  'shape',
  'rarity',
] as const;

function isPillar(value: unknown): boolean {
  return (
    isObject(value) &&
    typeof value.stem === 'string' &&
    heavenlyStems.has(value.stem) &&
    typeof value.branch === 'string' &&
    earthlyBranches.has(value.branch)
  );
}

function isBazi(value: unknown): value is Bazi {
  return (
    isObject(value) &&
    isPillar(value.year) &&
    isPillar(value.month) &&
    isPillar(value.day) &&
    isPillar(value.hour)
  );
}

function isNamingCharacter(value: unknown): value is NamingCharacter {
  if (!isObject(value)) {
    return false;
  }

  const elementIsValid =
    (typeof value.element === 'string' && fiveElements.has(value.element)) ||
    (Array.isArray(value.element) &&
      value.element.length > 0 &&
      value.element.every(
        (element) => typeof element === 'string' && fiveElements.has(element),
      ));

  return (
    typeof value.char === 'string' &&
    typeof value.pinyin === 'string' &&
    isFiniteNumber(value.tone) &&
    value.tone >= 1 &&
    value.tone <= 4 &&
    elementIsValid &&
    isFiniteNumber(value.elementConfidence) &&
    isStringArray(value.elementBasis) &&
    (value.radical === undefined || typeof value.radical === 'string') &&
    (value.strokes === undefined || isFiniteNumber(value.strokes)) &&
    (value.traditionalStrokes === undefined || isFiniteNumber(value.traditionalStrokes)) &&
    typeof value.meaning === 'string' &&
    (value.gender === 'male' ||
      value.gender === 'female' ||
      value.gender === 'neutral') &&
    isFiniteNumber(value.rarity) &&
    isStringArray(value.styleTags)
  );
}

function hasNumericScoreDimensions(value: unknown): boolean {
  return (
    isObject(value) &&
    (value.modern === undefined || isFiniteNumber(value.modern)) &&
    scoreDimensions.every((dimension) => isFiniteNumber(value[dimension]))
  );
}

function hasStringScoreDimensions(value: unknown): boolean {
  return (
    isObject(value) &&
    (value.modern === undefined || typeof value.modern === 'string') &&
    scoreDimensions.every(
      (dimension) => typeof value[dimension] === 'string',
    )
  );
}

// Older snapshots can omit the reference or its optional metadata. The
// detail page renders the saved display and text directly, even offline.
function hasValidClassicText(value: unknown): boolean {
  return isObject(value) &&
    typeof value.display === 'string' && typeof value.text === 'string' &&
    (value.author === undefined || typeof value.author === 'string') &&
    (value.level === undefined || value.level === 'A' || value.level === 'B' || value.level === 'C');
}

function isGeneratedNameRecord(value: unknown): value is GeneratedName {
  return (
    isObject(value) &&
    typeof value.id === 'string' &&
    typeof value.surname === 'string' &&
    typeof value.givenName === 'string' &&
    typeof value.fullName === 'string' &&
    typeof value.pinyin === 'string' &&
    Array.isArray(value.tones) &&
    value.tones.every(isFiniteNumber) &&
    Array.isArray(value.elements) &&
    value.elements.every(
      (element) => typeof element === 'string' && fiveElements.has(element),
    ) &&
    Array.isArray(value.characters) &&
    value.characters.length === 2 &&
    value.characters.every(isNamingCharacter) &&
    typeof value.meaning === 'string' &&
    isStringArray(value.styleTags) &&
    isFiniteNumber(value.score) &&
    (value.elementEvaluated === undefined || typeof value.elementEvaluated === 'boolean') &&
    (value.semanticAssessment === undefined || (isObject(value.semanticAssessment) &&
      (value.semanticAssessment.wholeMeaning === undefined || typeof value.semanticAssessment.wholeMeaning === 'string'))) &&
    hasNumericScoreDimensions(value.scoreBreakdown) &&
    hasStringScoreDimensions(value.scoreExplanations) &&
    isObject(value.phoneticAssessment) &&
    isFiniteNumber(value.phoneticAssessment.score) &&
    isStringArray(value.phoneticAssessment.initials) &&
    isStringArray(value.phoneticAssessment.finals) &&
    isStringArray(value.phoneticAssessment.notes) &&
    isObject(value.homophoneAssessment) &&
    typeof value.homophoneAssessment.safe === 'boolean' &&
    isFiniteNumber(value.homophoneAssessment.score) &&
    typeof value.homophoneAssessment.normalizedFullName === 'string' &&
    isStringArray(value.homophoneAssessment.matches) &&
    (value.classic === undefined || hasValidClassicText(value.classic)) &&
    typeof value.recommendation === 'string'
  );
}

function isRecordVersions(value: unknown): value is NamingRecordVersions {
  return (
    isObject(value) &&
    Number.isInteger(value.storageSchemaVersion) &&
    Number(value.storageSchemaVersion) > 0 &&
    isNonEmptyString(value.dataVersion) &&
    isNonEmptyString(value.ruleVersion) &&
    isNonEmptyString(value.namingModelVersion)
  );
}

function reviveFavoriteRecord(
  value: unknown,
  fallbackVersions?: NamingRecordVersions,
): FavoriteNameRecord | undefined {
  if (
    !isObject(value) ||
    typeof value.savedAt !== 'string' ||
    !isGeneratedNameRecord(value.name) ||
    (!fallbackVersions && !isRecordVersions(value))
  ) {
    return undefined;
  }

  return {
    ...(value as unknown as FavoriteNameRecord),
    ...(fallbackVersions ?? {}),
  };
}

function reviveRecentViewRecord(
  value: unknown,
  fallbackVersions?: NamingRecordVersions,
): RecentNameViewRecord | undefined {
  if (
    !isObject(value) ||
    typeof value.viewedAt !== 'string' ||
    !isGeneratedNameRecord(value.name) ||
    (!fallbackVersions && !isRecordVersions(value))
  ) {
    return undefined;
  }

  return {
    ...(value as unknown as RecentNameViewRecord),
    ...(fallbackVersions ?? {}),
  };
}

function isLunarDate(value: unknown): boolean {
  return (
    isObject(value) &&
    Number.isInteger(value.year) &&
    Number.isInteger(value.month) &&
    Number.isInteger(value.day) &&
    typeof value.isLeapMonth === 'boolean'
  );
}

function reviveBirthInfo(value: unknown): BirthInfo | undefined {
  if (
    !isObject(value) ||
    value.calendar !== 'lunar' ||
    !isLunarDate(value.lunarDate) ||
    !Number.isInteger(value.hour) ||
    !Number.isInteger(value.minute) ||
    (value.location !== undefined && typeof value.location !== 'string') ||
    (value.useTrueSolarTime !== undefined && typeof value.useTrueSolarTime !== 'boolean') ||
    (value.longitude !== undefined && !isFiniteNumber(value.longitude)) ||
    (value.lateRatDayBoundary !== undefined &&
      value.lateRatDayBoundary !== 'midnight' &&
      value.lateRatDayBoundary !== '23h')
  ) {
    return undefined;
  }

  return value as unknown as BirthInfo;
}

function isSolarTerm(value: unknown): boolean {
  return (
    isObject(value) &&
    typeof value.name === 'string' &&
    typeof value.occurredAt === 'string'
  );
}

function isTrueSolarTimeSummary(value: unknown): boolean {
  return (
    isObject(value) &&
    typeof value.enabled === 'boolean' &&
    isFiniteNumber(value.longitude) &&
    (value.locationLabel === undefined || typeof value.locationLabel === 'string') &&
    isFiniteNumber(value.longitudeCorrectionMinutes) &&
    isFiniteNumber(value.equationOfTimeMinutes) &&
    isFiniteNumber(value.totalCorrectionMinutes) &&
    typeof value.clockTimeText === 'string' &&
    typeof value.trueSolarDateText === 'string' &&
    Number.isInteger(value.dayOffset)
  );
}

function reviveCalendarResult(value: unknown): CalendarResult | undefined {
  if (
    !isObject(value) ||
    !isLunarDate(value.lunarDate) ||
    typeof value.solarDateText !== 'string' ||
    typeof value.hourBranch !== 'string' ||
    !earthlyBranches.has(value.hourBranch) ||
    typeof value.hourLabel !== 'string' ||
    !isBazi(value.bazi) ||
    !isStringArray(value.calculationNotes) ||
    (value.solarTerm !== undefined && !isSolarTerm(value.solarTerm)) ||
    (value.nextSolarTerm !== undefined && !isSolarTerm(value.nextSolarTerm)) ||
    (value.trueSolarTime !== undefined && !isTrueSolarTimeSummary(value.trueSolarTime)) ||
    (value.dstWarning !== undefined && typeof value.dstWarning !== 'string') ||
    (value.lateRatDayBoundary !== undefined &&
      value.lateRatDayBoundary !== 'midnight' &&
      value.lateRatDayBoundary !== '23h') ||
    (value.isLateRatHour !== undefined && typeof value.isLateRatHour !== 'boolean') ||
    (value.lateRatNotice !== undefined && typeof value.lateRatNotice !== 'string')
  ) {
    return undefined;
  }

  const solarDate = new Date(String(value.solarDate));
  if (Number.isNaN(solarDate.getTime())) {
    return undefined;
  }

  return {
    ...(value as unknown as CalendarResult),
    solarDate,
  };
}

function reviveHistoryRecord(
  value: unknown,
  fallbackVersions?: NamingRecordVersions,
  recomputeAnalysis = true,
): NamingHistoryRecord | undefined {
  if (
    !isObject(value) ||
    typeof value.id !== 'string' ||
    typeof value.createdAt !== 'string' ||
    (value.inputMode !== 'birth' && value.inputMode !== 'bazi') ||
    typeof value.surname !== 'string' ||
    (value.gender !== 'male' && value.gender !== 'female') ||
    !isBazi(value.bazi) ||
    (!fallbackVersions && !isRecordVersions(value))
  ) {
    return undefined;
  }

  const birthInfo = reviveBirthInfo(value.birthInfo);
  const calendarResult = reviveCalendarResult(value.calendarResult);
  if (
    (value.birthInfo !== undefined && !birthInfo) ||
    (value.calendarResult !== undefined && !calendarResult)
  ) {
    return undefined;
  }

  if (!recomputeAnalysis) {
    return {
      ...(value as unknown as NamingHistoryRecord),
      ...(fallbackVersions ?? {}),
      birthInfo,
      calendarResult,
    };
  }

  if (!baziAnalyzer) {
    throw new MissingBaziAnalyzerError();
  }

  return {
    ...(value as unknown as NamingHistoryRecord),
    ...(fallbackVersions ?? {}),
    birthInfo,
    calendarResult,
    analysis: baziAnalyzer(value.bazi),
  };
}

type RecordCategory = Exclude<NamingMigrationCategory, 'storage'>;

function migrateCollection<T>(
  parsed: Record<string, unknown>,
  category: RecordCategory,
  revive: (value: unknown, versions: NamingRecordVersions) => T | undefined,
  diagnostics: NamingMigrationDiagnostic[],
  counts: NamingMigrationCounts,
): T[] {
  const source = parsed[category];
  if (!Array.isArray(source)) {
    if (source !== undefined) {
      diagnostics.push({
        category,
        code: 'invalid-collection',
        message: `${category} 不是数组，已隔离该集合。`,
      });
    }
    return [];
  }

  counts[category].source = source.length;
  const migrated: T[] = [];
  source.forEach((value, index) => {
    const record = revive(value, LEGACY_RECORD_VERSIONS);
    if (record) {
      migrated.push(record);
      return;
    }
    diagnostics.push({
      category,
      code: 'invalid-record',
      index,
      message: `${category}[${index}] 结构损坏，已隔离且未阻断其他记录。`,
    });
  });
  counts[category].migrated = migrated.length;
  counts[category].skipped = source.length - migrated.length;
  return migrated;
}

function parseLegacyEnvelope(raw: string):
  | {
      data: NamingPersistenceData;
      counts: NamingMigrationCounts;
      diagnostics: NamingMigrationDiagnostic[];
    }
  | { error: NamingMigrationDiagnostic } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      error: {
        category: 'storage',
        code: 'invalid-json',
        message: 'V1 原始值不是有效 JSON，未写入 V2。',
      },
    };
  }

  if (!isObject(parsed) || parsed.version !== 1) {
    return {
      error: {
        category: 'storage',
        code: 'unsupported-schema',
        message: 'V1 原始值的 schema 版本不受支持，未写入 V2。',
      },
    };
  }

  const diagnostics: NamingMigrationDiagnostic[] = [];
  const counts = emptyCounts();
  const favorites = migrateCollection(
    parsed,
    'favorites',
    reviveFavoriteRecord,
    diagnostics,
    counts,
  );
  const namingHistory = migrateCollection(
    parsed,
    'namingHistory',
    reviveHistoryRecord,
    diagnostics,
    counts,
  );
  const recentViews = migrateCollection(
    parsed,
    'recentViews',
    reviveRecentViewRecord,
    diagnostics,
    counts,
  );

  return {
    data: { favorites, namingHistory, recentViews },
    counts,
    diagnostics,
  };
}

function parseCurrentEnvelope(
  raw: string,
  mode: 'strict' | 'recover' = 'strict',
  recomputeAnalysis = true,
): NamingStorageEnvelope | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }

  if (
    !isObject(parsed) ||
    parsed.storageSchemaVersion !== STORAGE_SCHEMA_VERSION ||
    !isNonEmptyString(parsed.dataVersion) ||
    !isNonEmptyString(parsed.ruleVersion) ||
    !isNonEmptyString(parsed.namingModelVersion) ||
    (parsed.quarantine !== undefined && !Array.isArray(parsed.quarantine)) ||
    !Array.isArray(parsed.favorites) ||
    !Array.isArray(parsed.namingHistory) ||
    !Array.isArray(parsed.recentViews)
  ) {
    return undefined;
  }

  // Only recover existing records. Newly written data must pass strict validation.
  const envelope = parsed as unknown as NamingStorageEnvelope;
  const quarantine = envelope.quarantine ?? [];
  const previousCount = quarantine.length;
  function readCollection<T>(category: RecordCategory, revive: (value: unknown) => T | undefined) {
    const valid: T[] = [];
    envelope[category].forEach((value, index) => {
      let record: T | undefined;
      try {
        record = revive(value);
      } catch (error) {
        if (error instanceof MissingBaziAnalyzerError) throw error;
        // A malformed calendar or snapshot must not block the other records.
      }
      if (record) valid.push(record);
      else quarantine.push({ category, index, value });
    });
    return valid;
  }
  const favorites = readCollection('favorites', reviveFavoriteRecord);
  const namingHistory = readCollection('namingHistory', (value) =>
    reviveHistoryRecord(value, undefined, recomputeAnalysis),
  );
  const recentViews = readCollection('recentViews', reviveRecentViewRecord);
  if (mode === 'strict' && quarantine.length !== previousCount) return undefined;

  return {
    ...envelope, favorites, namingHistory, recentViews,
    ...(quarantine.length ? { quarantine } : {}),
  };
}

function createEnvelope(
  data: NamingPersistenceData,
  migration?: NamingStorageEnvelope['migration'],
  quarantine?: NamingStorageEnvelope['quarantine'],
): NamingStorageEnvelope {
  return {
    storageSchemaVersion: STORAGE_SCHEMA_VERSION,
    dataVersion: DATA_VERSION,
    ruleVersion: RULE_VERSION,
    namingModelVersion: NAMING_MODEL_VERSION,
    ...(migration ? { migration } : {}),
    ...(quarantine?.length ? { quarantine } : {}),
    favorites: data.favorites,
    namingHistory: data.namingHistory,
    recentViews: data.recentViews,
  };
}

function restoreDestination(
  storage: StorageLike,
  previousRaw: string | null,
): void {
  try {
    if (previousRaw === null) {
      storage.removeItem(NAMING_STORAGE_KEY);
    } else {
      storage.setItem(NAMING_STORAGE_KEY, previousRaw);
    }
  } catch {
    // The caller already receives a failed result; the V1 source remains untouched.
  }
}

function commitMigratedEnvelope(
  storage: StorageLike,
  legacyRaw: string,
  previousRaw: string | null,
  migratedAt: string,
): NamingMigrationResult {
  const parsedLegacy = parseLegacyEnvelope(legacyRaw);
  if ('error' in parsedLegacy) {
    return {
      status: 'failed',
      data: { ...EMPTY_NAMING_DATA },
      counts: emptyCounts(),
      diagnostics: [parsedLegacy.error],
      legacyPreserved: storage.getItem(LEGACY_NAMING_STORAGE_KEY) === legacyRaw,
    };
  }

  const envelope = createMigratedEnvelope(parsedLegacy, migratedAt);

  try {
    storage.setItem(NAMING_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    return {
      status: 'failed',
      data: { ...EMPTY_NAMING_DATA },
      counts: parsedLegacy.counts,
      diagnostics: [
        ...parsedLegacy.diagnostics,
        {
          category: 'storage',
          code: 'write-failed',
          message: 'V2 写入失败，V1 原始值保持不变。',
        },
      ],
      legacyPreserved: storage.getItem(LEGACY_NAMING_STORAGE_KEY) === legacyRaw,
    };
  }

  const readbackRaw = storage.getItem(NAMING_STORAGE_KEY);
  const readback = readbackRaw ? parseCurrentEnvelope(readbackRaw) : undefined;
  const countsMatch =
    readback?.favorites.length === parsedLegacy.counts.favorites.migrated &&
    readback.namingHistory.length === parsedLegacy.counts.namingHistory.migrated &&
    readback.recentViews.length === parsedLegacy.counts.recentViews.migrated;
  if (!readback || !countsMatch) {
    restoreDestination(storage, previousRaw);
    return {
      status: 'failed',
      data: { ...EMPTY_NAMING_DATA },
      counts: parsedLegacy.counts,
      diagnostics: [
        ...parsedLegacy.diagnostics,
        {
          category: 'storage',
          code: 'readback-failed',
          message: 'V2 回读或数量核对失败，已恢复迁移前的 V2 值。',
        },
      ],
      legacyPreserved: storage.getItem(LEGACY_NAMING_STORAGE_KEY) === legacyRaw,
    };
  }

  return {
    status: 'migrated',
    data: {
      favorites: readback.favorites,
      namingHistory: readback.namingHistory,
      recentViews: readback.recentViews,
    },
    counts: parsedLegacy.counts,
    diagnostics: parsedLegacy.diagnostics,
    legacyPreserved: storage.getItem(LEGACY_NAMING_STORAGE_KEY) === legacyRaw,
  };
}

export function createFavoriteNameRecord(
  name: GeneratedName,
  savedAt = new Date().toISOString(),
): FavoriteNameRecord {
  return { name, savedAt, ...CURRENT_RECORD_VERSIONS };
}

export function createRecentNameViewRecord(
  name: GeneratedName,
  viewedAt = new Date().toISOString(),
): RecentNameViewRecord {
  return { name, viewedAt, ...CURRENT_RECORD_VERSIONS };
}

export function createNamingHistoryRecord(
  input: CreateNamingHistoryInput,
  createdAt = new Date().toISOString(),
): NamingHistoryRecord {
  const pillarKey = Object.values(input.bazi)
    .map(({ stem, branch }) => `${stem}${branch}`)
    .join('-');

  return {
    ...input,
    id: `${createdAt}-${input.surname}-${pillarKey}`,
    createdAt,
    ...CURRENT_RECORD_VERSIONS,
  };
}

export function migrateV2ToV3(
  storage?: StorageLike,
  migratedAt = new Date().toISOString(),
): NamingMigrationResult {
  const targetStorage = resolveStorage(storage);
  if (!targetStorage) {
    return {
      status: 'failed',
      data: { ...EMPTY_NAMING_DATA },
      counts: emptyCounts(),
      diagnostics: [
        {
          category: 'storage',
          code: 'write-failed',
          message: '浏览器存储不可用，未执行迁移。',
        },
      ],
      legacyPreserved: false,
    };
  }

  try {
    const currentRaw = targetStorage.getItem(NAMING_STORAGE_KEY);
    if (currentRaw) {
      const current = parseCurrentEnvelope(currentRaw);
      if (!current) {
        return {
          status: 'failed',
          data: { ...EMPTY_NAMING_DATA },
          counts: emptyCounts(),
          diagnostics: [
            {
              category: 'storage',
              code: 'destination-invalid',
              message: '现有 V2 值无法校验，自动迁移不会覆盖它。',
            },
          ],
          legacyPreserved: true,
        };
      }
      return {
        status: 'already-migrated',
        data: {
          favorites: current.favorites,
          namingHistory: current.namingHistory,
          recentViews: current.recentViews,
        },
        counts: current.migration?.counts ?? emptyCounts(),
        diagnostics: current.migration?.diagnostics ?? [],
        legacyPreserved: true,
      };
    }

    const legacyRaw = targetStorage.getItem(LEGACY_NAMING_STORAGE_KEY);
    if (!legacyRaw) {
      return {
        status: 'no-legacy-data',
        data: { ...EMPTY_NAMING_DATA },
        counts: emptyCounts(),
        diagnostics: [],
        legacyPreserved: true,
      };
    }

    return commitMigratedEnvelope(
      targetStorage,
      legacyRaw,
      currentRaw,
      migratedAt,
    );
  } catch {
    return {
      status: 'failed',
      data: { ...EMPTY_NAMING_DATA },
      counts: emptyCounts(),
      diagnostics: [
        {
          category: 'storage',
          code: 'write-failed',
          message: '浏览器存储访问失败，未执行迁移。',
        },
      ],
      legacyPreserved: false,
    };
  }
}

export function restoreNamingDataFromV1(
  storage?: StorageLike,
  migratedAt = new Date().toISOString(),
): NamingMigrationResult {
  const targetStorage = resolveStorage(storage);
  if (!targetStorage) {
    return migrateV2ToV3(storage, migratedAt);
  }
  try {
    const legacyRaw = targetStorage.getItem(LEGACY_NAMING_STORAGE_KEY);
    if (!legacyRaw) {
      return {
        status: 'no-legacy-data',
        data: { ...EMPTY_NAMING_DATA },
        counts: emptyCounts(),
        diagnostics: [],
        legacyPreserved: true,
      };
    }
    return commitMigratedEnvelope(
      targetStorage,
      legacyRaw,
      targetStorage.getItem(NAMING_STORAGE_KEY),
      migratedAt,
    );
  } catch {
    return {
      status: 'failed',
      data: { ...EMPTY_NAMING_DATA },
      counts: emptyCounts(),
      diagnostics: [
        {
          category: 'storage',
          code: 'write-failed',
          message: '浏览器存储访问失败，未执行恢复。',
        },
      ],
      legacyPreserved: false,
    };
  }
}

export function loadNamingData(
  storage?: StorageLike,
  { migrate = true } = {},
): NamingPersistenceData {
  const targetStorage = resolveStorage(storage);
  if (!targetStorage) {
    return { ...EMPTY_NAMING_DATA };
  }

  try {
    const currentRaw = targetStorage.getItem(NAMING_STORAGE_KEY);
    if (currentRaw) {
      const current = parseCurrentEnvelope(currentRaw, 'recover');
      return current
        ? {
            favorites: current.favorites,
            namingHistory: current.namingHistory,
            recentViews: current.recentViews,
            ...(current.quarantine ? { quarantinedCount: current.quarantine.length } : {}),
          }
        : { ...EMPTY_NAMING_DATA };
    }

    if (!migrate) {
      const legacyRaw = targetStorage.getItem(LEGACY_NAMING_STORAGE_KEY);
      const legacy = legacyRaw ? parseLegacyEnvelope(legacyRaw) : undefined;
      return legacy && !('error' in legacy) ? legacy.data : { ...EMPTY_NAMING_DATA };
    }

    const migration = migrateV2ToV3(targetStorage);
    return migration.status === 'migrated' || migration.status === 'already-migrated'
      ? migration.data
      : { ...EMPTY_NAMING_DATA };
  } catch {
    return { ...EMPTY_NAMING_DATA };
  }
}

export function saveNamingData(
  data: NamingPersistenceData,
  storage?: StorageLike,
): boolean {
  const targetStorage = resolveStorage(storage);
  if (!targetStorage) {
    return false;
  }

  try {
    let currentRaw = targetStorage.getItem(NAMING_STORAGE_KEY);
    let current = currentRaw ? parseCurrentEnvelope(currentRaw, 'recover') : undefined;
    if (currentRaw && !current) {
      return false;
    }

    if (!currentRaw && targetStorage.getItem(LEGACY_NAMING_STORAGE_KEY)) {
      const migration = migrateV2ToV3(targetStorage);
      if (migration.status !== 'migrated' && migration.status !== 'already-migrated') {
        return false;
      }
      currentRaw = targetStorage.getItem(NAMING_STORAGE_KEY);
      current = currentRaw ? parseCurrentEnvelope(currentRaw) : undefined;
    }

    const envelope = createEnvelope(data, current?.migration, current?.quarantine);
    const serialized = JSON.stringify(envelope);
    targetStorage.setItem(NAMING_STORAGE_KEY, serialized);

    const readbackRaw = targetStorage.getItem(NAMING_STORAGE_KEY);
    const readback = readbackRaw ? parseCurrentEnvelope(readbackRaw, 'strict', false) : undefined;
    const valid =
      readback?.favorites.length === data.favorites.length &&
      readback.namingHistory.length === data.namingHistory.length &&
      readback.recentViews.length === data.recentViews.length;
    if (!readback || !valid) {
      restoreDestination(targetStorage, currentRaw);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function createMigratedEnvelope(
  legacy: Extract<ReturnType<typeof parseLegacyEnvelope>, { data: NamingPersistenceData }>,
  migratedAt: string,
): NamingStorageEnvelope {
  return createEnvelope(legacy.data, {
    sourceKey: LEGACY_NAMING_STORAGE_KEY,
    migratedAt,
    counts: legacy.counts,
    diagnostics: legacy.diagnostics,
  });
}

function readImportEnvelope(storage?: StorageLike): NamingStorageEnvelope | undefined {
  const currentRaw = storage?.getItem(NAMING_STORAGE_KEY);
  if (currentRaw != null) {
    const current = parseCurrentEnvelope(currentRaw, 'recover');
    if (!current) throw new Error('无法导入本地 V2 记录');
    return current;
  }

  const legacyRaw = storage?.getItem(LEGACY_NAMING_STORAGE_KEY);
  if (legacyRaw == null) return undefined;
  const legacy = parseLegacyEnvelope(legacyRaw);
  if ('error' in legacy) throw new Error(legacy.error.message);
  return createMigratedEnvelope(legacy, new Date().toISOString());
}

type UpdateNamingData = (data: NamingPersistenceData) => NamingPersistenceData;
const namingRecordsDatabase = 'traditional-chinese-naming';
const namingRecordsStore = 'records';

export interface NamingPersistenceSnapshot {
  data: NamingPersistenceData;
  raw: string | undefined;
}

export type NamingSyncResult =
  | { status: 'unchanged' }
  | { status: 'updated'; data: NamingPersistenceData; raw: string | undefined }
  | { status: 'failed' };

function transactLocalStorageData(
  update: UpdateNamingData | undefined,
  storage?: StorageLike,
  previousKnownRaw?: string,
): NamingPersistenceSnapshot | 'unchanged' | undefined {
  const targetStorage = resolveStorage(storage);
  if (!targetStorage) return undefined;
  try {
    const previousRaw = targetStorage.getItem(NAMING_STORAGE_KEY);
    if (!update && previousKnownRaw !== undefined && previousRaw === previousKnownRaw) {
      return 'unchanged';
    }
    const current = previousRaw != null ? parseCurrentEnvelope(previousRaw, 'recover') : undefined;
    if (previousRaw != null && !current) return undefined;
    const source = current ?? readImportEnvelope(targetStorage);
    const before = source
      ? { favorites: source.favorites, namingHistory: source.namingHistory, recentViews: source.recentViews }
      : { ...EMPTY_NAMING_DATA };
    let result = update ? update(before) : before;
    let finalRaw = previousRaw ?? undefined;
    if ((!current && source) || result !== before) {
      const serialized = JSON.stringify(createEnvelope(result, source?.migration, source?.quarantine));
      if (!parseCurrentEnvelope(serialized, 'strict', false)) return undefined;
      targetStorage.setItem(NAMING_STORAGE_KEY, serialized);
      const readbackRaw = targetStorage.getItem(NAMING_STORAGE_KEY);
      const readback = readbackRaw ? parseCurrentEnvelope(readbackRaw, 'strict', false) : undefined;
      const valid =
        readback?.favorites.length === result.favorites.length &&
        readback.namingHistory.length === result.namingHistory.length &&
        readback.recentViews.length === result.recentViews.length;
      if (!readback || !valid) {
        restoreDestination(targetStorage, previousRaw);
        return undefined;
      }
      finalRaw = readbackRaw ?? undefined;
    }
    if (source?.quarantine?.length) result = { ...result, quarantinedCount: source.quarantine.length };
    return { data: result, raw: finalRaw };
  } catch (error) {
    if (error instanceof MissingBaziAnalyzerError) throw error;
    return undefined;
  }
}

const NEEDS_ANALYZER = Symbol('needs-bazi-analyzer');
const UNCHANGED_SNAPSHOT = Symbol('unchanged-snapshot');

// Pool one IDBDatabase per IDBFactory instance so repeated reads/writes do not
// reopen the database every time, while staying isolated across test mocks.
const idbConnectionPool = new WeakMap<IDBFactory, Promise<IDBDatabase | undefined>>();

function openNamingDatabase(factory: IDBFactory): Promise<IDBDatabase | undefined> {
  const existing = idbConnectionPool.get(factory);
  if (existing) return existing;

  const pending = new Promise<IDBDatabase | undefined>((resolve) => {
    let open: IDBOpenDBRequest;
    try {
      open = factory.open(namingRecordsDatabase, 1);
    } catch {
      idbConnectionPool.delete(factory);
      resolve(undefined);
      return;
    }
    // An open request cannot be cancelled. Never start a late write after reporting failure.
    let expired = false;
    const finish = (value: IDBDatabase | undefined) => {
      if (expired) return;
      expired = true;
      clearTimeout(timeout);
      if (!value) idbConnectionPool.delete(factory);
      resolve(value);
    };
    const timeout = setTimeout(() => {
      finish(undefined);
    }, 5000);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(namingRecordsStore)) {
        open.result.createObjectStore(namingRecordsStore);
      }
    };
    open.onblocked = () => {
      finish(undefined);
    };
    open.onerror = () => {
      finish(undefined);
    };
    open.onsuccess = () => {
      clearTimeout(timeout);
      const db = open.result;
      if (expired) {
        try {
          db.close();
        } catch {
          // ignore
        }
        return;
      }
      const evict = () => {
        if (idbConnectionPool.get(factory) === pending) {
          idbConnectionPool.delete(factory);
        }
      };
      db.onversionchange = () => {
        evict();
        try {
          db.close();
        } catch {
          // ignore
        }
      };
      db.onclose = evict;
      finish(db);
    };
  }).catch(() => {
    idbConnectionPool.delete(factory);
    return undefined;
  });

  idbConnectionPool.set(factory, pending);
  return pending;
}

function checkIdbRawUnchanged(db: IDBDatabase, expectedRaw: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    try {
      const transaction = db.transaction(namingRecordsStore, 'readonly');
      const request = transaction.objectStore(namingRecordsStore).get(NAMING_STORAGE_KEY);
      request.onsuccess = () => resolve(typeof request.result === 'string' && request.result === expectedRaw);
      request.onerror = () => resolve(false);
      transaction.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function runIdbTransaction(
  update: UpdateNamingData | undefined,
  storage?: StorageLike,
  previousKnownRaw?: string,
): Promise<NamingPersistenceSnapshot | undefined | typeof NEEDS_ANALYZER | typeof UNCHANGED_SNAPSHOT> {
  const factory = indexedDB;
  const db = await openNamingDatabase(factory);
  if (!db) return undefined;

  // Fast path for focus/tab resync: a lightweight readonly check skips
  // JSON.parse, Bazi recomputation, and React state dispatch when unchanged.
  if (!update && previousKnownRaw !== undefined) {
    const unchanged = await checkIdbRawUnchanged(db, previousKnownRaw);
    if (unchanged) return UNCHANGED_SNAPSHOT;
  }

  const execute = (connection: IDBDatabase) =>
    new Promise<NamingPersistenceSnapshot | undefined | typeof NEEDS_ANALYZER>((resolve) => {
      try {
        // Keep the read, import and write within one transaction across tabs.
        const transaction = connection.transaction(namingRecordsStore, 'readwrite');
        const records = transaction.objectStore(namingRecordsStore);
        const request = records.get(NAMING_STORAGE_KEY);
        let result: NamingPersistenceSnapshot | undefined;
        let needsAnalyzer = false;
        transaction.oncomplete = () => resolve(result);
        transaction.onabort = () => resolve(needsAnalyzer ? NEEDS_ANALYZER : undefined);
        request.onsuccess = () => {
          try {
            const raw: unknown = request.result;
            const current = typeof raw === 'string' ? parseCurrentEnvelope(raw, 'recover') : undefined;
            if (raw !== undefined && !current) {
              transaction.abort();
              return;
            }
            const source = current ?? readImportEnvelope(resolveStorage(storage));
            const before = source
              ? { favorites: source.favorites, namingHistory: source.namingHistory, recentViews: source.recentViews }
              : { ...EMPTY_NAMING_DATA };
            let nextData = update ? update(before) : before;
            let finalRaw = typeof raw === 'string' ? raw : undefined;
            if ((!current && source) || nextData !== before) {
              const serialized = JSON.stringify(createEnvelope(nextData, source?.migration, source?.quarantine));
              if (!parseCurrentEnvelope(serialized, 'strict', false)) {
                transaction.abort();
                return;
              }
              records.put(serialized, NAMING_STORAGE_KEY);
              finalRaw = serialized;
            }
            // Only expose a count to the UI. The original entries stay in the same atomic envelope.
            if (source?.quarantine?.length) nextData = { ...nextData, quarantinedCount: source.quarantine.length };
            result = { data: nextData, raw: finalRaw };
          } catch (error) {
            if (error instanceof MissingBaziAnalyzerError) {
              needsAnalyzer = true;
            }
            transaction.abort();
          }
        };
      } catch {
        idbConnectionPool.delete(factory);
        resolve(undefined);
      }
    }).catch(() => undefined);

  return execute(db);
}

async function transactNamingSnapshot(
  update: UpdateNamingData | undefined,
  storage?: StorageLike,
  previousKnownRaw?: string,
): Promise<NamingPersistenceSnapshot | typeof UNCHANGED_SNAPSHOT | undefined> {
  if (typeof indexedDB === 'undefined') {
    try {
      const local = transactLocalStorageData(update, storage, previousKnownRaw);
      return local === 'unchanged' ? UNCHANGED_SNAPSHOT : local;
    } catch (error) {
      if (error instanceof MissingBaziAnalyzerError) {
        await ensureBaziAnalyzer();
        try {
          const retry = transactLocalStorageData(update, storage, previousKnownRaw);
          return retry === 'unchanged' ? UNCHANGED_SNAPSHOT : retry;
        } catch {
          return undefined;
        }
      }
      return undefined;
    }
  }
  const first = await runIdbTransaction(update, storage, previousKnownRaw);
  if (first === NEEDS_ANALYZER) {
    await ensureBaziAnalyzer();
    const retry = await runIdbTransaction(update, storage, previousKnownRaw);
    return retry === NEEDS_ANALYZER ? undefined : retry;
  }
  return first;
}

export async function loadStoredNamingData(storage?: StorageLike): Promise<NamingPersistenceData | undefined> {
  const snapshot = await transactNamingSnapshot(undefined, storage);
  return snapshot && snapshot !== UNCHANGED_SNAPSHOT ? snapshot.data : undefined;
}

export async function updateNamingData(
  update: UpdateNamingData,
  storage?: StorageLike,
): Promise<NamingPersistenceData | undefined> {
  const snapshot = await transactNamingSnapshot(update, storage);
  return snapshot && snapshot !== UNCHANGED_SNAPSHOT ? snapshot.data : undefined;
}

export async function loadStoredNamingDataIfChanged(
  previousRaw: string | undefined,
  storage?: StorageLike,
): Promise<NamingSyncResult> {
  const snapshot = await transactNamingSnapshot(undefined, storage, previousRaw);
  if (snapshot === UNCHANGED_SNAPSHOT) return { status: 'unchanged' };
  if (!snapshot) return { status: 'failed' };
  return { status: 'updated', data: snapshot.data, raw: snapshot.raw };
}

export async function updateNamingDataWithSnapshot(
  update: UpdateNamingData,
  storage?: StorageLike,
): Promise<NamingPersistenceSnapshot | undefined> {
  const snapshot = await transactNamingSnapshot(update, storage);
  return snapshot && snapshot !== UNCHANGED_SNAPSHOT ? snapshot : undefined;
}

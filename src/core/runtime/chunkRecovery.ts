/**
 * 前端发版后旧页面懒加载分块（hashed chunk）失效的自动恢复工具。
 *
 * 当静态站点重新部署（如 GitHub Pages 更新 dist/assets/* 哈希）时，
 * 用户已打开的旧标签页再去动态 import 旧分块会触发 404。
 * 这里通过 sessionStorage 冷却窗限制单次自动刷新，避免断网时陷入死循环。
 */

const RELOAD_GUARD_KEY = 'traditional-chinese-naming:chunk-reload-guard';
const RELOAD_COOLDOWN_MS = 15_000;

const DYNAMIC_IMPORT_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /loading (?:css )?chunk/i,
  /unable to preload css/i,
  /chunkloaderror/i,
];

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function isDynamicImportError(error: unknown): boolean {
  if (!error) return false;
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === 'string'
        ? error
        : typeof error === 'object' && 'message' in error
          ? String((error as { message?: unknown }).message ?? '')
          : String(error);
  return DYNAMIC_IMPORT_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

export function tryRecoverChunkLoad(options?: {
  targetKey?: string;
  now?: number;
  storage?: StorageLike;
  reload?: () => void;
}): boolean {
  if (typeof window === 'undefined' && !options?.reload) {
    return false;
  }

  const now = options?.now ?? Date.now();
  const targetKey =
    options?.targetKey ??
    (typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.hash}`
      : 'default');

  let storage = options?.storage;
  if (!storage && typeof window !== 'undefined') {
    try {
      storage = window.sessionStorage;
    } catch {
      storage = undefined;
    }
  }

  if (storage) {
    try {
      const raw = storage.getItem(RELOAD_GUARD_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { key?: string; ts?: number };
        if (
          parsed.key === targetKey &&
          typeof parsed.ts === 'number' &&
          now - parsed.ts < RELOAD_COOLDOWN_MS
        ) {
          return false;
        }
      }
      storage.setItem(RELOAD_GUARD_KEY, JSON.stringify({ key: targetKey, ts: now }));
    } catch {
      // sessionStorage 不可用时不做自动刷新，回退到错误边界按钮让用户手动刷新
      return false;
    }
  } else {
    return false;
  }

  const reload = options?.reload ?? (() => window.location.reload());
  reload();
  return true;
}

export function withChunkRecovery<T>(loader: () => Promise<T>): () => Promise<T> {
  return async () => {
    try {
      return await loader();
    } catch (error) {
      if (isDynamicImportError(error) && tryRecoverChunkLoad()) {
        // 浏览器即将执行 reload，返回悬置 Promise 避免先闪现错误页
        return new Promise<T>(() => {});
      }
      throw error;
    }
  };
}

export function installVitePreloadRecovery(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('vite:preloadError', (event) => {
    const payload = event.payload;
    if (isDynamicImportError(payload) || payload instanceof Error) {
      if (tryRecoverChunkLoad()) {
        event.preventDefault();
      }
    }
  });
}

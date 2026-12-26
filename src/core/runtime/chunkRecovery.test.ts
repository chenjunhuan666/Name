import { describe, expect, it, vi } from 'vitest';
import {
  isDynamicImportError,
  tryRecoverChunkLoad,
  withChunkRecovery,
} from './chunkRecovery';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('动态分块加载失败恢复', () => {
  it('准确识别常见浏览器的动态导入/分块加载错误，不误判普通业务异常', () => {
    expect(
      isDynamicImportError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://example.com/assets/Names-DJieIKv5.js',
        ),
      ),
    ).toBe(true);
    expect(isDynamicImportError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isDynamicImportError(new Error('Unable to preload CSS for assets/Ziwei.css'))).toBe(true);
    expect(isDynamicImportError(new Error('农历年份必须在 1901～2100 之间'))).toBe(false);
    expect(isDynamicImportError(null)).toBe(false);
  });

  it('冷却时间内只触发一次自动刷新，避免断网时死循环', () => {
    const storage = createMemoryStorage();
    const reload = vi.fn();

    expect(
      tryRecoverChunkLoad({ targetKey: '#/names', now: 1_000, storage, reload }),
    ).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    // 15 秒冷却窗内不重复刷新
    expect(
      tryRecoverChunkLoad({ targetKey: '#/names', now: 5_000, storage, reload }),
    ).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // 超过冷却窗后允许再次恢复
    expect(
      tryRecoverChunkLoad({ targetKey: '#/names', now: 20_000, storage, reload }),
    ).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('普通错误不会被吞掉，仍正常抛出给路由错误边界', async () => {
    const wrapped = withChunkRecovery(async () => {
      throw new Error('ordinary failure');
    });
    await expect(wrapped()).rejects.toThrow('ordinary failure');
  });
});

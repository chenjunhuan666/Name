import { afterEach, describe, expect, it, vi } from 'vitest';

describe('道家音频默认策略', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('无本地偏好时默认关闭背景道乐以避免误触自动播放，保留点击磬音开关', async () => {
    const { daoistAudio } = await import('./daoistAudio');
    const state = daoistAudio.getState();
    expect(state.bgmEnabled).toBe(false);
    expect(state.sfxEnabled).toBe(true);
  });

  it('已保存本地偏好时按用户设置恢复背景道乐状态', async () => {
    const store = new Map<string, string>([
      [
        'daoist-audio-prefs:v2',
        JSON.stringify({
          bgmEnabled: true,
          sfxEnabled: false,
          bgmVolume: 0.5,
          sfxVolume: 0.4,
          scene: 'taihe',
        }),
      ],
    ]);
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
      },
    });
    const { daoistAudio } = await import('./daoistAudio');
    expect(daoistAudio.getState()).toMatchObject({
      bgmEnabled: true,
      sfxEnabled: false,
      bgmVolume: 0.5,
      sfxVolume: 0.4,
      scene: 'taihe',
    });
  });
});

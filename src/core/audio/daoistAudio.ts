import type { DaoistAudioSynth } from './daoistAudioSynth';

export type DaoistSfxKind = 'tap' | 'ritual' | 'favorite' | 'navigate';
export type DaoistAudioScene = 'qingcheng' | 'taihe' | 'songfeng';

export interface DaoistAudioState {
  bgmEnabled: boolean;
  bgmPlaying: boolean;
  sfxEnabled: boolean;
  bgmVolume: number;
  sfxVolume: number;
  scene: DaoistAudioScene;
  unlocked: boolean;
}

export const DAOIST_AUDIO_SCENES: ReadonlyArray<{
  key: DaoistAudioScene;
  label: string;
  desc: string;
}> = [
  { key: 'qingcheng', label: '青城古琴', desc: '古琴洞箫 · 五声慢板' },
  { key: 'taihe', label: '太和法磬', desc: '编钟禅磬 · 空灵玄远' },
  { key: 'songfeng', label: '空山松风', desc: '松涛云岚 · 静心轻磬' },
];

const STORAGE_KEY = 'daoist-audio-prefs:v2';

interface SavedPrefs {
  bgmEnabled: boolean;
  sfxEnabled: boolean;
  bgmVolume: number;
  sfxVolume: number;
  scene: DaoistAudioScene;
}

function clampUnit(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function readSavedPrefs(): SavedPrefs {
  const defaults: SavedPrefs = {
    bgmEnabled: false,
    sfxEnabled: true,
    bgmVolume: 0.65,
    sfxVolume: 0.75,
    scene: 'qingcheng',
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
      ?? window.localStorage.getItem('daoist-audio-prefs:v1');
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SavedPrefs>;
    const validScene: DaoistAudioScene =
      parsed.scene === 'qingcheng' || parsed.scene === 'taihe' || parsed.scene === 'songfeng'
        ? parsed.scene
        : defaults.scene;
    return {
      bgmEnabled: typeof parsed.bgmEnabled === 'boolean' ? parsed.bgmEnabled : defaults.bgmEnabled,
      sfxEnabled: typeof parsed.sfxEnabled === 'boolean' ? parsed.sfxEnabled : defaults.sfxEnabled,
      bgmVolume: typeof parsed.bgmVolume === 'number' ? clampUnit(parsed.bgmVolume, defaults.bgmVolume) : defaults.bgmVolume,
      sfxVolume: typeof parsed.sfxVolume === 'number' ? clampUnit(parsed.sfxVolume, defaults.sfxVolume) : defaults.sfxVolume,
      scene: validScene,
    };
  } catch {
    return defaults;
  }
}

function savePrefs(prefs: SavedPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore private mode / quota errors
  }
}

class DaoistAudioController {
  private ctx: AudioContext | null = null;
  private synth: DaoistAudioSynth | null = null;
  private synthPromise: Promise<DaoistAudioSynth | null> | null = null;

  private bgmEnabled: boolean;
  private sfxEnabled: boolean;
  private bgmVolume: number;
  private sfxVolume: number;
  private scene: DaoistAudioScene;
  private bgmPlaying = false;
  private unlocked = false;
  private listeners = new Set<() => void>();

  constructor() {
    const prefs = readSavedPrefs();
    this.bgmEnabled = prefs.bgmEnabled;
    this.sfxEnabled = prefs.sfxEnabled;
    this.bgmVolume = prefs.bgmVolume;
    this.sfxVolume = prefs.sfxVolume;
    this.scene = prefs.scene;
  }

  private persist(): void {
    savePrefs({
      bgmEnabled: this.bgmEnabled,
      sfxEnabled: this.sfxEnabled,
      bgmVolume: this.bgmVolume,
      sfxVolume: this.sfxVolume,
      scene: this.scene,
    });
  }

  public getState(): DaoistAudioState {
    return {
      bgmEnabled: this.bgmEnabled,
      bgmPlaying: this.bgmPlaying,
      sfxEnabled: this.sfxEnabled,
      bgmVolume: this.bgmVolume,
      sfxVolume: this.sfxVolume,
      scene: this.scene,
      unlocked: this.unlocked,
    };
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private currentParams() {
    return {
      bgmEnabled: this.bgmEnabled,
      sfxEnabled: this.sfxEnabled,
      bgmVolume: this.bgmVolume,
      sfxVolume: this.sfxVolume,
      scene: this.scene,
    };
  }

  // Create/resume AudioContext synchronously inside user gesture so browser
  // autoplay policies never reject playback while the synth chunk loads.
  private ensureRawContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    this.ctx = ctx;
    return ctx;
  }

  private withSynth(action: (synth: DaoistAudioSynth) => void): void {
    if (this.synth) {
      this.synth.syncParams(this.currentParams());
      action(this.synth);
      return;
    }
    const ctx = this.ensureRawContext();
    if (!ctx) return;
    if (!this.synthPromise) {
      this.synthPromise = import('./daoistAudioSynth')
        .then(({ DaoistAudioSynth: SynthCtor }) => {
          const instance = new SynthCtor(ctx, this.currentParams(), (patch) => {
            const changed = this.bgmPlaying !== patch.bgmPlaying || this.unlocked !== patch.unlocked;
            this.bgmPlaying = patch.bgmPlaying;
            this.unlocked = patch.unlocked;
            if (changed) this.emit();
          });
          this.synth = instance;
          return instance;
        })
        .catch(() => {
          this.synthPromise = null;
          return null;
        });
    }
    void this.synthPromise.then((synth) => {
      if (!synth) return;
      synth.syncParams(this.currentParams());
      action(synth);
    });
  }

  public unlockFromGesture(): void {
    this.withSynth((synth) => synth.unlockAndSync());
  }

  public toggleBgm(): void {
    this.setBgmEnabled(!this.bgmEnabled);
  }

  public setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    this.persist();

    if (enabled) {
      this.withSynth((synth) => synth.startBgm());
    } else if (this.synth) {
      this.synth.syncParams(this.currentParams());
      this.synth.stopBgm();
    } else {
      this.bgmPlaying = false;
    }
    this.emit();
  }

  public setBgmVolume(volume: number): void {
    this.bgmVolume = clampUnit(volume, 0.65);
    this.persist();
    this.synth?.syncParams(this.currentParams());
    this.emit();
  }

  public setSfxVolume(volume: number): void {
    this.sfxVolume = clampUnit(volume, 0.75);
    this.persist();
    this.synth?.syncParams(this.currentParams());
    this.emit();
  }

  public setScene(scene: DaoistAudioScene): void {
    if (this.scene === scene) return;
    this.scene = scene;
    this.persist();

    if (this.bgmPlaying && this.synth) {
      this.synth.syncParams(this.currentParams());
    } else if (this.bgmEnabled) {
      this.setBgmEnabled(true);
    }
    this.emit();
  }

  public toggleSfx(): void {
    this.sfxEnabled = !this.sfxEnabled;
    this.persist();
    if (this.sfxEnabled) {
      this.unlockFromGesture();
      this.playSfx('tap');
    }
    this.emit();
  }

  public playRitualSeal(pillarIndex: number): void {
    if (!this.sfxEnabled) return;
    this.withSynth((synth) => synth.playRitualSeal(pillarIndex));
  }

  public playSfx(kind: DaoistSfxKind): void {
    if (!this.sfxEnabled) return;
    this.withSynth((synth) => synth.playSfx(kind));
  }
}

export const daoistAudio = new DaoistAudioController();

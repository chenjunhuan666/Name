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

// D-mode traditional Chinese pentatonic scale (宫商角徵羽: D, E, G, A, B)
const GUQIN_NOTES = [
  146.83, // D3
  164.81, // E3
  196.0,  // G3
  220.0,  // A3
  246.94, // B3
  293.66, // D4
  329.63, // E4
  392.0,  // G4
  440.0,  // A4
];

const XIAO_NOTES = [293.66, 329.63, 392.0, 440.0, 493.88, 587.33];
const TAP_PENTATONIC = [587.33, 659.25, 783.99, 880.0, 987.77, 1174.66];
const RITUAL_SEAL_NOTES = [293.66, 329.63, 440.0, 587.33];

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

class DaoistAudioEngine {
  private ctx: AudioContext | null = null;
  private bgmBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private ambientLayerStop: (() => void) | null = null;
  private guqinTimer: number | null = null;
  private guqinAnswerTimer: number | null = null;
  private xiaoTimer: number | null = null;
  private bellTimer: number | null = null;

  private bgmEnabled: boolean;
  private sfxEnabled: boolean;
  private bgmVolume: number;
  private sfxVolume: number;
  private scene: DaoistAudioScene;
  private bgmPlaying = false;
  private unlocked = false;
  private tapStep = 0;
  private lastPhraseIdx = 2;
  private listeners = new Set<() => void>();
  private visibilityBound = false;

  constructor() {
    const prefs = readSavedPrefs();
    this.bgmEnabled = prefs.bgmEnabled;
    this.sfxEnabled = prefs.sfxEnabled;
    this.bgmVolume = prefs.bgmVolume;
    this.sfxVolume = prefs.sfxVolume;
    this.scene = prefs.scene;
    this.bindVisibilityFade();
  }

  private bindVisibilityFade(): void {
    if (typeof document === 'undefined' || this.visibilityBound) return;
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx || !this.bgmBus || !this.bgmPlaying) return;
      const now = this.ctx.currentTime;
      this.bgmBus.gain.cancelScheduledValues(now);
      this.bgmBus.gain.setValueAtTime(Math.max(this.bgmBus.gain.value, 0.0001), now);
      if (document.hidden) {
        this.bgmBus.gain.linearRampToValueAtTime(0.0001, now + 0.55);
      } else {
        this.bgmBus.gain.linearRampToValueAtTime(this.effectiveBgmGain(), now + 1.1);
      }
    });
  }

  private effectiveBgmGain(): number {
    return Math.max(0.0001, this.bgmVolume * 0.54);
  }

  private effectiveSfxGain(): number {
    return Math.max(0.0001, this.sfxVolume * 1.1);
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

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;

    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.88;
    masterGain.connect(ctx.destination);

    // Temple hall algorithmic impulse response for spacious acoustics
    const reverbNode = ctx.createConvolver();
    reverbNode.buffer = this.createTempleImpulse(ctx, 3.2, 2.75);

    const reverbFilter = ctx.createBiquadFilter();
    reverbFilter.type = 'lowpass';
    reverbFilter.frequency.value = 2600;

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0.46;
    reverbSend.connect(reverbNode);
    reverbNode.connect(reverbFilter);
    reverbFilter.connect(masterGain);

    const bgmBus = ctx.createGain();
    bgmBus.gain.value = 0.0001;
    bgmBus.connect(masterGain);
    bgmBus.connect(reverbSend);

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = this.effectiveSfxGain();
    sfxBus.connect(masterGain);
    sfxBus.connect(reverbSend);

    this.ctx = ctx;
    this.bgmBus = bgmBus;
    this.sfxBus = sfxBus;
    this.noiseBuffer = this.createPinkNoiseBuffer(ctx, 3.0);

    return ctx;
  }

  private createTempleImpulse(
    ctx: AudioContext,
    durationSec: number,
    decay: number,
  ): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      let lp = 0;
      for (let i = 0; i < length; i += 1) {
        const t = i / length;
        const envelope = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * envelope * 0.65;
      }
    }
    return buffer;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.04) * 0.45;
    }
    return buffer;
  }

  public unlockFromGesture(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        this.unlocked = true;
        if (this.bgmEnabled && !this.bgmPlaying) {
          this.startBgmInternal();
        }
        this.emit();
      });
    } else {
      this.unlocked = true;
      if (this.bgmEnabled && !this.bgmPlaying) {
        this.startBgmInternal();
      }
      this.emit();
    }
  }

  public toggleBgm(): void {
    this.setBgmEnabled(!this.bgmEnabled);
  }

  public setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    this.persist();

    if (enabled) {
      const ctx = this.ensureContext();
      if (ctx) {
        if (ctx.state === 'suspended') {
          void ctx.resume().then(() => {
            this.unlocked = true;
            if (this.bgmEnabled && !this.bgmPlaying) {
              this.startBgmInternal();
            }
            this.emit();
          });
        } else {
          this.unlocked = true;
          this.startBgmInternal();
        }
      }
    } else {
      this.stopBgmInternal();
    }
    this.emit();
  }

  public setBgmVolume(volume: number): void {
    this.bgmVolume = clampUnit(volume, 0.65);
    this.persist();
    if (this.ctx && this.bgmBus && this.bgmPlaying && !document.hidden) {
      const now = this.ctx.currentTime;
      this.bgmBus.gain.cancelScheduledValues(now);
      this.bgmBus.gain.setTargetAtTime(this.effectiveBgmGain(), now, 0.08);
    }
    this.emit();
  }

  public setSfxVolume(volume: number): void {
    this.sfxVolume = clampUnit(volume, 0.75);
    this.persist();
    if (this.ctx && this.sfxBus) {
      const now = this.ctx.currentTime;
      this.sfxBus.gain.cancelScheduledValues(now);
      this.sfxBus.gain.setTargetAtTime(this.effectiveSfxGain(), now, 0.05);
    }
    this.emit();
  }

  public setScene(scene: DaoistAudioScene): void {
    if (this.scene === scene) return;
    this.scene = scene;
    this.persist();

    if (this.bgmPlaying) {
      this.stopTimersAndBed();
      this.startSceneLayers();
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

  private clearTimers(): void {
    if (this.guqinTimer !== null) {
      window.clearTimeout(this.guqinTimer);
      this.guqinTimer = null;
    }
    if (this.guqinAnswerTimer !== null) {
      window.clearTimeout(this.guqinAnswerTimer);
      this.guqinAnswerTimer = null;
    }
    if (this.xiaoTimer !== null) {
      window.clearTimeout(this.xiaoTimer);
      this.xiaoTimer = null;
    }
    if (this.bellTimer !== null) {
      window.clearTimeout(this.bellTimer);
      this.bellTimer = null;
    }
  }

  private stopTimersAndBed(): void {
    this.clearTimers();
    const stopBed = this.ambientLayerStop;
    this.ambientLayerStop = null;
    if (stopBed) {
      stopBed();
    }
  }

  private startSceneLayers(): void {
    this.startAmbientBed();
    if (this.scene === 'qingcheng') {
      this.scheduleGuqin(450);
      this.scheduleXiao(2600);
      this.scheduleTempleBell(7200);
    } else if (this.scene === 'taihe') {
      this.scheduleTempleBell(600);
      this.scheduleXiao(4800);
      this.scheduleGuqin(3400);
    } else {
      // songfeng: pine wind bed + sparse distant chimes & rare bamboo sigh
      this.scheduleTempleBell(4600);
      this.scheduleXiao(9500);
    }
  }

  private startBgmInternal(): void {
    if (this.bgmPlaying || !this.ctx || !this.bgmBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    this.bgmPlaying = true;
    this.bgmBus.gain.cancelScheduledValues(now);
    this.bgmBus.gain.setValueAtTime(Math.max(this.bgmBus.gain.value, 0.0001), now);
    this.bgmBus.gain.linearRampToValueAtTime(this.effectiveBgmGain(), now + 1.6);

    this.startSceneLayers();
    this.emit();
  }

  private stopBgmInternal(): void {
    if (!this.bgmPlaying) return;
    this.bgmPlaying = false;
    this.clearTimers();

    if (this.ctx && this.bgmBus) {
      const now = this.ctx.currentTime;
      this.bgmBus.gain.cancelScheduledValues(now);
      this.bgmBus.gain.setValueAtTime(this.bgmBus.gain.value, now);
      this.bgmBus.gain.linearRampToValueAtTime(0.0001, now + 0.6);
    }

    const stopBed = this.ambientLayerStop;
    this.ambientLayerStop = null;
    if (stopBed) {
      window.setTimeout(() => stopBed(), 650);
    }
    this.emit();
  }

  private startAmbientBed(): void {
    if (!this.ctx || !this.bgmBus || this.ambientLayerStop) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const stopCallbacks: Array<() => void> = [];

    // Scene 3 (空山松风): gentle breathing pine wind noise layer
    if (this.scene === 'songfeng' && this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      noise.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 340;
      windFilter.Q.value = 1.4;

      const windLfo = ctx.createOscillator();
      const windLfoGain = ctx.createGain();
      windLfo.frequency.value = 0.09;
      windLfoGain.gain.value = 155;
      windLfo.connect(windLfoGain);
      windLfoGain.connect(windFilter.frequency);

      const windGain = ctx.createGain();
      windGain.gain.value = 0.22;

      noise.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(this.bgmBus);

      noise.start(now);
      windLfo.start(now);
      stopCallbacks.push(() => {
        try {
          noise.stop();
          windLfo.stop();
        } catch {
          // ignore
        }
        windFilter.disconnect();
        windGain.disconnect();
      });
    }

    // Mountain / Temple harmonic drone bed (softer in songfeng, deeper in taihe)
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = this.scene === 'taihe' ? 230 : 190;
    filter.Q.value = 0.85;

    const droneGain = ctx.createGain();
    droneGain.gain.value = this.scene === 'songfeng' ? 0.14 : this.scene === 'taihe' ? 0.28 : 0.23;

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.055;
    lfoGain.gain.value = 62;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const freqs =
      this.scene === 'taihe'
        ? [73.42, 110.0, 146.83, 220.0]
        : [73.42, 110.0, 146.83];
    const oscs: OscillatorNode[] = [];

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx >= 2 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = idx === 1 ? 3 : idx === 2 ? -2.5 : idx === 3 ? 4 : 0;

      const oscGain = ctx.createGain();
      oscGain.gain.value = idx === 0 ? 0.44 : idx === 1 ? 0.3 : idx === 2 ? 0.16 : 0.09;

      osc.connect(oscGain);
      oscGain.connect(filter);
      osc.start(now);
      oscs.push(osc);
    });

    filter.connect(droneGain);
    droneGain.connect(this.bgmBus);
    lfo.start(now);

    stopCallbacks.push(() => {
      try {
        lfo.stop();
        oscs.forEach((osc) => osc.stop());
      } catch {
        // ignore
      }
      filter.disconnect();
      droneGain.disconnect();
    });

    this.ambientLayerStop = () => {
      stopCallbacks.forEach((cb) => cb());
    };
  }

  private scheduleGuqin(delayMs: number): void {
    if (!this.bgmPlaying) return;
    this.guqinTimer = window.setTimeout(() => {
      if (!this.bgmPlaying) return;
      if (!document.hidden) {
        const deltaChoices = [-2, -1, 1, 2, 3];
        const delta = deltaChoices[Math.floor(Math.random() * deltaChoices.length)];
        this.lastPhraseIdx = Math.max(
          0,
          Math.min(GUQIN_NOTES.length - 1, this.lastPhraseIdx + delta),
        );
        const freq = GUQIN_NOTES[this.lastPhraseIdx];
        const vol = this.scene === 'taihe' ? 0.15 : 0.22 + Math.random() * 0.08;
        this.playGuqinNote(freq, vol);

        if (this.scene === 'qingcheng' && Math.random() < 0.38) {
          const answerIdx = Math.max(0, this.lastPhraseIdx - 3);
          if (this.guqinAnswerTimer !== null) {
            window.clearTimeout(this.guqinAnswerTimer);
          }
          this.guqinAnswerTimer = window.setTimeout(() => {
            this.guqinAnswerTimer = null;
            if (this.bgmPlaying && !document.hidden) {
              this.playGuqinNote(GUQIN_NOTES[answerIdx] * 2, 0.12);
            }
          }, 520 + Math.random() * 480);
        }
      }
      const nextDelay =
        this.scene === 'taihe'
          ? 4800 + Math.random() * 4400
          : 2300 + Math.random() * 3000;
      this.scheduleGuqin(nextDelay);
    }, delayMs);
  }

  private playGuqinNote(freq: number, volume: number): void {
    if (!this.ctx || !this.bgmBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(2400, freq * 6.5), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(260, freq * 1.45), now + 2.8);
    filter.Q.value = 1.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(volume * 0.28, now + 1.1);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 4.4);

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq * 0.992, now);
    osc1.frequency.exponentialRampToValueAtTime(freq, now + 0.14);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.26;

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmBus);

    osc1.onended = () => {
      osc1.disconnect();
      osc2.disconnect();
      osc2Gain.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 4.5);
    osc2.stop(now + 4.5);
  }

  private scheduleXiao(delayMs: number): void {
    if (!this.bgmPlaying) return;
    this.xiaoTimer = window.setTimeout(() => {
      if (!this.bgmPlaying) return;
      if (!document.hidden) {
        const freq = XIAO_NOTES[Math.floor(Math.random() * XIAO_NOTES.length)];
        this.playXiaoBreath(freq, 4.4 + Math.random() * 2.2);
      }
      const nextDelay =
        this.scene === 'songfeng'
          ? 12000 + Math.random() * 9000
          : 8000 + Math.random() * 6800;
      this.scheduleXiao(nextDelay);
    }, delayMs);
  }

  private playXiaoBreath(freq: number, duration: number): void {
    if (!this.ctx || !this.bgmBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + duration * 0.36);
    gain.gain.linearRampToValueAtTime(0.085, now + duration * 0.68);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.985, now);
    osc.frequency.linearRampToValueAtTime(freq, now + 0.45);

    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vib.frequency.value = 4.6;
    vibGain.gain.value = freq * 0.006;
    vib.connect(vibGain);
    vibGain.connect(osc.frequency);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq * 1.1;
    filter.Q.value = 1.6;

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmBus);

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      noise.loop = true;

      const breathFilter = ctx.createBiquadFilter();
      breathFilter.type = 'bandpass';
      breathFilter.frequency.value = freq * 1.5;
      breathFilter.Q.value = 5.5;

      const breathGain = ctx.createGain();
      breathGain.gain.value = 0.16;

      noise.connect(breathFilter);
      breathFilter.connect(breathGain);
      breathGain.connect(gain);
      noise.onended = () => {
        noise.disconnect();
        breathFilter.disconnect();
        breathGain.disconnect();
      };
      noise.start(now);
      noise.stop(now + duration + 0.05);
    }

    osc.onended = () => {
      osc.disconnect();
      vib.disconnect();
      vibGain.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    osc.start(now);
    vib.start(now);
    osc.stop(now + duration + 0.05);
    vib.stop(now + duration + 0.05);
  }

  private scheduleTempleBell(delayMs: number): void {
    if (!this.bgmPlaying) return;
    this.bellTimer = window.setTimeout(() => {
      if (!this.bgmPlaying) return;
      if (!document.hidden) {
        const bellFreqs =
          this.scene === 'taihe'
            ? [293.66, 392.0, 440.0, 587.33]
            : [440.0, 587.33, 659.25];
        const freq = bellFreqs[Math.floor(Math.random() * bellFreqs.length)];
        const vol = this.scene === 'taihe' ? 0.13 : this.scene === 'songfeng' ? 0.07 : 0.085;
        const tail = this.scene === 'taihe' ? 5.6 : 4.2;
        this.playBronzeQing(freq, vol, tail, this.bgmBus);
      }
      const nextDelay =
        this.scene === 'taihe'
          ? 4200 + Math.random() * 4600
          : this.scene === 'songfeng'
            ? 9000 + Math.random() * 7000
            : 12000 + Math.random() * 8500;
      this.scheduleTempleBell(nextDelay);
    }, delayMs);
  }

  private playBronzeQing(
    freq: number,
    volume: number,
    duration: number,
    destination: AudioNode | null,
  ): void {
    if (!this.ctx || !destination) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const partials = [
      { ratio: 1.0, amp: 1.0, tail: duration },
      { ratio: 2.756, amp: 0.36, tail: duration * 0.65 },
      { ratio: 5.404, amp: 0.12, tail: duration * 0.35 },
    ];

    partials.forEach(({ ratio, amp, tail }) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * ratio;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(volume * amp, now + 0.007);
      g.gain.exponentialRampToValueAtTime(0.0001, now + tail);

      osc.connect(g);
      g.connect(destination);
      osc.onended = () => {
        osc.disconnect();
        g.disconnect();
      };
      osc.start(now);
      osc.stop(now + tail + 0.05);
    });
  }

  public playRitualSeal(pillarIndex: number): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const freq = RITUAL_SEAL_NOTES[pillarIndex % RITUAL_SEAL_NOTES.length];
    const play = () => {
      this.playBronzeQing(freq, 0.16, 2.0, this.sfxBus);
    };
    if (ctx.state === 'suspended') {
      void ctx.resume().then(play);
    } else {
      play();
    }
  }

  public playSfx(kind: DaoistSfxKind): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        this.unlocked = true;
        if (this.bgmEnabled && !this.bgmPlaying) {
          this.startBgmInternal();
        }
        this.triggerSfxSound(kind);
        this.emit();
      });
      return;
    }

    if (!this.unlocked) {
      this.unlocked = true;
      if (this.bgmEnabled && !this.bgmPlaying) {
        this.startBgmInternal();
      }
      this.emit();
    }

    this.triggerSfxSound(kind);
  }

  private triggerSfxSound(kind: DaoistSfxKind): void {
    if (!this.ctx || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (kind === 'tap') {
      const freq = TAP_PENTATONIC[this.tapStep % TAP_PENTATONIC.length];
      this.tapStep += 1;
      this.playBronzeQing(freq, 0.11, 0.62, this.sfxBus);
      return;
    }

    if (kind === 'favorite') {
      this.playBronzeQing(783.99, 0.12, 0.68, this.sfxBus);
      window.setTimeout(() => {
        this.playBronzeQing(1174.66, 0.11, 0.85, this.sfxBus);
      }, 95);
      return;
    }

    if (kind === 'ritual') {
      this.playBronzeQing(293.66, 0.2, 2.4, this.sfxBus);
      window.setTimeout(() => {
        this.playBronzeQing(440.0, 0.14, 2.2, this.sfxBus);
      }, 65);
      window.setTimeout(() => {
        this.playBronzeQing(587.33, 0.1, 2.0, this.sfxBus);
      }, 130);
      return;
    }

    if (kind === 'navigate') {
      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 2.2;
        filter.frequency.setValueAtTime(320, now);
        filter.frequency.exponentialRampToValueAtTime(1060, now + 0.28);
        filter.frequency.exponentialRampToValueAtTime(420, now + 0.88);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.075, now + 0.2);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.88);

        noise.connect(filter);
        filter.connect(g);
        g.connect(this.sfxBus);
        noise.onended = () => {
          noise.disconnect();
          filter.disconnect();
          g.disconnect();
        };
        noise.start(now);
        noise.stop(now + 0.92);
      }

      this.playBronzeQing(659.25, 0.085, 1.35, this.sfxBus);
      window.setTimeout(() => {
        this.playBronzeQing(880.0, 0.075, 1.45, this.sfxBus);
      }, 160);
    }
  }
}

export const daoistAudio = new DaoistAudioEngine();

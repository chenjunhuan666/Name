import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  DAOIST_AUDIO_SCENES,
  daoistAudio,
} from '../core/audio/daoistAudio';
import { daoistTheme } from '../core/theme/daoistTheme';
import { TaijiEmblem } from './DaoistOrnaments';

let cachedAudio = daoistAudio.getState();

function subscribeAudio(callback: () => void) {
  return daoistAudio.subscribe(() => {
    cachedAudio = daoistAudio.getState();
    callback();
  });
}

function getAudioSnapshot() {
  return cachedAudio;
}

function subscribeTheme(callback: () => void) {
  return daoistTheme.subscribe(callback);
}

function getThemeSnapshot() {
  return daoistTheme.getTheme();
}

export function DaoistAudioControls() {
  const { bgmEnabled, bgmPlaying, sfxEnabled, bgmVolume, sfxVolume, scene } =
    useSyncExternalStore(subscribeAudio, getAudioSnapshot, getAudioSnapshot);
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getThemeSnapshot);

  const [panelOpen, setPanelOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; right: number }>({
    top: 76,
    right: 24,
  });
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const tuneBtnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const updatePopoverPosition = () => {
    const btn = tuneBtnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const right = Math.max(14, Math.round(window.innerWidth - rect.right));
    const top = Math.round(rect.bottom + 10);
    setPopoverPos({ top, right });
  };

  useEffect(() => {
    if (!panelOpen) return;

    popoverRef.current?.focus();

    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        wrapRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setPanelOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setPanelOpen(false);
        tuneBtnRef.current?.focus();
      }
    };
    const handleReposition = () => {
      updatePopoverPosition();
    };

    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition, { passive: true });
    window.addEventListener('scroll', handleReposition, { passive: true });
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition);
    };
  }, [panelOpen]);

  const togglePopover = () => {
    if (!panelOpen) {
      updatePopoverPosition();
    }
    setPanelOpen((open) => !open);
  };

  const toggleTheme = () => {
    daoistTheme.toggle();
    daoistAudio.playSfx('favorite');
  };

  return (
    <div
      className="daoistAudioBar"
      data-audio-control="true"
      ref={wrapRef}
      role="group"
      aria-label="道乐、音效与阴阳主题控制"
    >
      <button
        aria-label={bgmEnabled ? '关闭道家背景音乐' : '开启道家背景音乐'}
        aria-pressed={bgmEnabled}
        className={
          bgmPlaying
            ? 'audioPill isActive isPlaying'
            : bgmEnabled
              ? 'audioPill isActive'
              : 'audioPill'
        }
        data-audio-control="true"
        onClick={() => daoistAudio.toggleBgm()}
        title={
          bgmPlaying
            ? '道家五声雅乐演奏中（点击暂停）'
            : bgmEnabled
              ? '点击开启道家背景雅乐'
              : '背景道乐已静音（点击开启）'
        }
        type="button"
      >
        <span aria-hidden="true" className="audioWave">
          <i />
          <i />
          <i />
        </span>
        <span>{bgmPlaying ? '道乐·奏' : bgmEnabled ? '启道乐' : '道乐·息'}</span>
      </button>

      <button
        aria-expanded={panelOpen}
        aria-haspopup="dialog"
        aria-label="展开仙乐调音面板"
        className={panelOpen ? 'audioPill audioPill--tune isActive' : 'audioPill audioPill--tune'}
        data-audio-control="true"
        onClick={togglePopover}
        ref={tuneBtnRef}
        title="切换道乐意境与音量微调"
        type="button"
      >
        <span>调音</span>
      </button>

      <button
        aria-label={sfxEnabled ? '关闭点击磬声音效' : '开启点击磬声音效'}
        aria-pressed={sfxEnabled}
        className={sfxEnabled ? 'audioPill audioPill--sfx isActive' : 'audioPill audioPill--sfx'}
        data-audio-control="true"
        onClick={() => daoistAudio.toggleSfx()}
        title={sfxEnabled ? '点击磬声音效已开启' : '点击磬声音效已关闭'}
        type="button"
      >
        <span aria-hidden="true" className="audioDot" />
        <span>{sfxEnabled ? '磬音' : '静音'}</span>
      </button>

      <button
        aria-label={theme === 'yin' ? '切换到古宣昼境主题' : '切换到玄墨夜境主题'}
        aria-pressed={theme === 'yang'}
        className={theme === 'yang' ? 'audioPill audioPill--theme isYang' : 'audioPill audioPill--theme'}
        data-audio-control="true"
        onClick={toggleTheme}
        title={
          theme === 'yin'
            ? '当前：玄墨夜境（阴），点击切换古宣昼境（阳）'
            : '当前：古宣昼境（阳），点击切换玄墨夜境（阴）'
        }
        type="button"
      >
        <TaijiEmblem className="themeTaijiIcon" size={14} />
        <span>{theme === 'yin' ? '玄墨' : '古宣'}</span>
      </button>

      {panelOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              aria-label="仙乐调音台"
              className="audioPopover"
              data-audio-control="true"
              ref={popoverRef}
              role="dialog"
              style={{ top: `${popoverPos.top}px`, right: `${popoverPos.right}px` }}
              tabIndex={-1}
            >
              <p className="audioPopover__title">仙乐调音台 · 切页自动淡出</p>

              <div className="audioSceneGrid" role="group" aria-label="声景意境">
                {DAOIST_AUDIO_SCENES.map((item) => (
                  <button
                    aria-pressed={scene === item.key}
                    className={scene === item.key ? 'audioSceneBtn isSelected' : 'audioSceneBtn'}
                    data-audio-control="true"
                    key={item.key}
                    onClick={() => {
                      daoistAudio.setScene(item.key);
                      daoistAudio.playSfx('tap');
                    }}
                    type="button"
                  >
                    <strong>{item.label}</strong>
                    <small>{item.desc}</small>
                  </button>
                ))}
              </div>

              <div className="audioSliders">
                <label>
                  <span>道乐音量</span>
                  <input
                    aria-label="道乐音量"
                    max={100}
                    min={0}
                    onChange={(event) => daoistAudio.setBgmVolume(Number(event.target.value) / 100)}
                    type="range"
                    value={Math.round(bgmVolume * 100)}
                  />
                  <em>{Math.round(bgmVolume * 100)}%</em>
                </label>
                <label>
                  <span>磬音音量</span>
                  <input
                    aria-label="磬音音量"
                    max={100}
                    min={0}
                    onChange={(event) => daoistAudio.setSfxVolume(Number(event.target.value) / 100)}
                    type="range"
                    value={Math.round(sfxVolume * 100)}
                  />
                  <em>{Math.round(sfxVolume * 100)}%</em>
                </label>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { daoistAudio } from '../core/audio/daoistAudio';
import type { Bazi, BaziAnalysis, PillarKey } from '../types';
import { TaijiEmblem } from './DaoistOrnaments';

interface BaziRitualOverlayProps {
  surname: string;
  bazi: Bazi;
  analysis: BaziAnalysis;
  onComplete: () => void;
}

const PILLAR_SEQUENCE: ReadonlyArray<{ key: PillarKey; label: string }> = [
  { key: 'year', label: '年柱' },
  { key: 'month', label: '月柱' },
  { key: 'day', label: '日柱' },
  { key: 'hour', label: '时柱' },
];

export function BaziRitualOverlay({
  surname,
  bazi,
  analysis,
  onComplete,
}: BaziRitualOverlayProps) {
  const [revealedCount, setRevealedCount] = useState(0);
  const [closing, setClosing] = useState(false);
  const completedRef = useRef(false);
  const skipBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const finishOnce = () => {
      if (completedRef.current) return;
      completedRef.current = true;
      onComplete();
    };

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      finishOnce();
      return;
    }

    skipBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        finishOnce();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    const timers: number[] = [];
    const stampDelays = [420, 920, 1420, 1920];

    stampDelays.forEach((delay, idx) => {
      timers.push(
        window.setTimeout(() => {
          setRevealedCount(idx + 1);
          daoistAudio.playRitualSeal(idx);
        }, delay),
      );
    });

    timers.push(
      window.setTimeout(() => {
        setClosing(true);
      }, 2780),
    );

    timers.push(
      window.setTimeout(() => {
        finishOnce();
      }, 3320),
    );

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [onComplete]);

  const handleSkip = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete();
  };

  return (
    <div
      aria-label="正在四柱排盘推演"
      aria-live="assertive"
      className={closing ? 'ritualOverlay isClosing' : 'ritualOverlay'}
      role="status"
    >
      <div aria-hidden="true" className="ritualOverlay__aura" />
      <div className="ritualOverlay__inner">
        <div aria-hidden="true" className="ritualOverlay__crest">
          <TaijiEmblem size={42} />
        </div>
        <p className="ritualOverlay__eyebrow">观象授时 · 四柱落盘</p>
        <h2 className="ritualOverlay__title">为{surname}氏宝宝推演命盘</h2>

        <div className="ritualPillarRow">
          {PILLAR_SEQUENCE.map(({ key, label }, index) => {
            const pillar = bazi[key];
            const detail = analysis.pillars[key];
            const isStamped = index < revealedCount;
            const isDay = key === 'day';

            return (
              <div
                className={
                  isStamped
                    ? isDay
                      ? 'ritualPillar isStamped isDay'
                      : 'ritualPillar isStamped'
                    : 'ritualPillar'
                }
                key={key}
              >
                <span className="ritualPillar__label">{label}</span>
                <strong data-element={detail.stemElement}>{pillar.stem}</strong>
                <strong data-element={detail.branchElement}>{pillar.branch}</strong>
                <small>
                  {detail.stemElement} · {detail.branchElement}
                </small>
              </div>
            );
          })}
        </div>

        <p
          className={
            revealedCount >= 4
              ? 'ritualOverlay__summary isVisible'
              : 'ritualOverlay__summary'
          }
        >
          日主 {analysis.dayMaster.stem}
          {analysis.dayMaster.element} · 月令 {analysis.monthCommand}
        </p>

        <button
          className="ritualSkipBtn"
          onClick={handleSkip}
          ref={skipBtnRef}
          type="button"
        >
          跳过动效 →
        </button>
      </div>
    </div>
  );
}

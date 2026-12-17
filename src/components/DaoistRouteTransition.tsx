import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { daoistAudio } from '../core/audio/daoistAudio';
import { TaijiEmblem } from './DaoistOrnaments';

function getRouteSealLabel(pathname: string): string {
  if (pathname === '/' || pathname === '') return '归元 · 问名';
  if (pathname.startsWith('/analysis')) return '排盘 · 观象';
  if (pathname.startsWith('/names/')) return '鉴名 · 析义';
  if (pathname.startsWith('/names')) return '择字 · 寻根';
  if (pathname.startsWith('/records')) return '藏经 · 拾遗';
  return '玄门 · 归藏';
}

export function DaoistRouteTransition({ children }: { children: ReactNode }) {
  const location = useLocation();
  const prevPathRef = useRef(location.pathname);
  const [veilState, setVeilState] = useState<{ active: boolean; label: string; key: number }>({
    active: false,
    label: '',
    key: 0,
  });
  const stageRef = useRef<HTMLDivElement | null>(null);

  // Trigger mystical Bagua transition veil + sound when route changes
  useEffect(() => {
    if (prevPathRef.current === location.pathname) return;
    prevPathRef.current = location.pathname;

    // Reset scroll to top unless returning to a specific candidate card on /names
    const routeState = location.state as { returnNameId?: unknown; fromRitual?: boolean } | null;
    if (!routeState?.returnNameId) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }

    if (routeState?.fromRitual) {
      return;
    }

    daoistAudio.playSfx('navigate');

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const label = getRouteSealLabel(location.pathname);
    let hideTimer = 0;
    const showTimer = window.setTimeout(() => {
      setVeilState((prev) => ({ active: true, label, key: prev.key + 1 }));
      hideTimer = window.setTimeout(() => {
        setVeilState((prev) => ({ ...prev, active: false }));
      }, 1280);
    }, 0);

    return () => {
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
    };
  }, [location.pathname, location.state]);

  // Progressive scroll-reveal for lower-page cards & sections so scrolling feels alive
  useEffect(() => {
    const root = stageRef.current;
    if (!root) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const selector = [
      '.principleGrid > div',
      '.processCard',
      '.contentCard',
      '.baziConfirmation',
      '.characterFilters',
      '.generatedNamesPanel',
      '.characterLibraryPanel',
      '.scoreLegend',
      '.localRecordSummary',
      '.phaseNotice',
    ].join(',');

    const nodes = Array.from(root.querySelectorAll<HTMLElement>(selector));
    if (prefersReducedMotion || typeof IntersectionObserver === 'undefined') {
      nodes.forEach((node) => node.classList.add('isRevealed'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('isRevealed');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -30px 0px' },
    );

    nodes.forEach((node, index) => {
      const rect = node.getBoundingClientRect();
      node.style.setProperty('--reveal-delay', `${Math.min((index % 4) * 70, 210)}ms`);
      // The results grow after loading. On phones even a full viewport can
      // contain less than 8% of a 60-name list.
      if (node.matches('.generatedNamesPanel') || rect.top < window.innerHeight * 0.92) {
        node.classList.add('isRevealed');
      } else {
        node.classList.add('daoReveal');
        observer.observe(node);
      }
    });

    return () => observer.disconnect();
  }, [location.pathname, location.state]);

  return (
    <>
      {veilState.active ? (
        <div
          aria-hidden="true"
          className="daoistTransitionVeil"
          key={veilState.key}
        >
          <div className="daoistTransitionVeil__ring">
            <TaijiEmblem size={46} />
          </div>
          <span className="daoistTransitionVeil__label">{veilState.label}</span>
        </div>
      ) : null}

      <div
        className="routeStage"
        key={location.pathname}
        ref={stageRef}
      >
        {children}
      </div>
    </>
  );
}

import { useEffect, useState } from 'react';

export interface LiveCelestialTime {
  yearGanZhi: string;
  monthGanZhi: string;
  dayGanZhi: string;
  hourGanZhi: string;
  hourBranch: string;
  solarTerm: string;
  lunarSummary: string;
}

async function computeCurrentCelestialTime(): Promise<LiveCelestialTime> {
  const { Solar } = await import('lunar-typescript');
  const now = new Date();
  const solar = Solar.fromYmdHms(
    now.getFullYear(),
    now.getMonth() + 1,
    now.getDate(),
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
  );
  const lunar = solar.getLunar();
  const eightChar = lunar.getEightChar();
  const yearGanZhi = eightChar.getYear();
  const monthGanZhi = eightChar.getMonth();
  const dayGanZhi = eightChar.getDay();
  const hourGanZhi = eightChar.getTime();
  const hourBranch = hourGanZhi.slice(-1);
  const prevJieQi = lunar.getPrevJieQi(true);
  const solarTerm = prevJieQi ? prevJieQi.getName() : lunar.getJieQi() || '顺时';
  const lunarSummary = `${lunar.getMonthInChinese()}月${lunar.getDayInChinese()}`;

  return {
    yearGanZhi,
    monthGanZhi,
    dayGanZhi,
    hourGanZhi,
    hourBranch,
    solarTerm,
    lunarSummary,
  };
}

export function useLiveCelestialTime(): LiveCelestialTime | null {
  const [celestial, setCelestial] = useState<LiveCelestialTime | null>(null);

  useEffect(() => {
    let active = true;
    let intervalId: number | undefined;
    let idleId: number | undefined;
    let delayTimer: number | undefined;

    const refresh = () => {
      void computeCurrentCelestialTime()
        .then((next) => {
          if (active) setCelestial(next);
        })
        .catch(() => {
          // Non-critical decorative enhancement
        });
    };

    const start = () => {
      if (!active) return;
      refresh();
      intervalId = window.setInterval(refresh, 60_000);
    };

    // Defer decorative lunar-typescript load off the initial render critical path
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(start, { timeout: 1500 });
    } else {
      delayTimer = window.setTimeout(start, 800);
    }

    return () => {
      active = false;
      if (idleId !== undefined && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (delayTimer !== undefined) window.clearTimeout(delayTimer);
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
  }, []);

  return celestial;
}

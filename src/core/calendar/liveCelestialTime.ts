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

    const refresh = () => {
      void computeCurrentCelestialTime()
        .then((next) => {
          if (active) setCelestial(next);
        })
        .catch(() => {
          // Non-critical decorative enhancement
        });
    };

    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return celestial;
}

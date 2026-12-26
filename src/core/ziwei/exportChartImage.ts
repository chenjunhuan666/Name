/**
 * 纯前端 Canvas 2D 紫微斗数十二宫高清星盘导出（PNG）。
 *
 * 零外部截图库依赖，直接按当前昼/夜主题与 4×4 传统方盘坐标绘制 1800×1800 高清图。
 */

import { formatPillar } from '../bazi/ganzhi';
import { PALACE_GRID_POSITIONS } from './constants';
import type {
  ZiweiChart,
  ZiweiDecadalItem,
  ZiweiSiHua,
  ZiweiSiHuaEntry,
  ZiweiYearlyItem,
} from './types';

export type ZiweiExportScope = 'natal' | 'decadal' | 'yearly';

export interface ExportZiweiChartOptions {
  chart: ZiweiChart;
  surname?: string;
  scope: ZiweiExportScope;
  activeDecadal?: ZiweiDecadalItem;
  activeYearly?: ZiweiYearlyItem;
  theme?: 'yin' | 'yang';
}

interface Palette {
  bg: string;
  cardBg: string;
  centerBg: string;
  border: string;
  borderStrong: string;
  inkStrong: string;
  ink: string;
  muted: string;
  gold: string;
  jade: string;
  cinnabar: string;
  laiyin: string;
  scopeBg: string;
}

const YIN_PALETTE: Palette = {
  bg: '#0b1012',
  cardBg: '#12191c',
  centerBg: '#10171a',
  border: 'rgba(223, 185, 109, 0.34)',
  borderStrong: '#dfb96d',
  inkStrong: '#f7efe0',
  ink: '#dfd5c3',
  muted: '#9b9484',
  gold: '#f0d394',
  jade: '#6db89e',
  cinnabar: '#e36954',
  laiyin: '#7fa8d4',
  scopeBg: 'rgba(223, 185, 109, 0.14)',
};

const YANG_PALETTE: Palette = {
  bg: '#f4ecda',
  cardBg: '#fffcf3',
  centerBg: '#faf2df',
  border: 'rgba(154, 110, 37, 0.35)',
  borderStrong: '#9a6e25',
  inkStrong: '#151b18',
  ink: '#2d3430',
  muted: '#5e584a',
  gold: '#8b5c14',
  jade: '#285e4f',
  cinnabar: '#a82f21',
  laiyin: '#2a5f8a',
  scopeBg: 'rgba(154, 110, 37, 0.12)',
};

const SIHUA_COLORS: Record<ZiweiSiHua, { bg: string; fg: string }> = {
  禄: { bg: '#2d7a56', fg: '#f6fff9' },
  权: { bg: '#b27a22', fg: '#fffbf0' },
  科: { bg: '#2c688a', fg: '#f4faff' },
  忌: { bg: '#b02e20', fg: '#fff5f3' },
};

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bg: string,
  fg: string,
  fontSize = 18,
): number {
  ctx.font = `700 ${fontSize}px "PingFang SC", "Microsoft YaHei", sans-serif`;
  const textW = ctx.measureText(text).width;
  const padX = 7;
  const boxW = textW + padX * 2;
  const boxH = fontSize + 8;
  drawRoundRect(ctx, x, y, boxW, boxH, 4);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + boxH / 2 + 1);
  return boxW;
}

function getScopeSiHuaMap(entries?: readonly ZiweiSiHuaEntry[]): Map<string, ZiweiSiHua> {
  const map = new Map<string, ZiweiSiHua>();
  if (!entries) return map;
  for (const item of entries) {
    map.set(item.starName, item.siHua);
  }
  return map;
}

function formatSchoolLabel(chart: ZiweiChart): string {
  const parts = [
    chart.options.sihuaSchool === 'zhongzhou' ? '中州派四化' : '《全书》通行四化',
    chart.options.yearDivide === 'exact' ? '立春换年' : '正月初一换年',
    chart.options.dayDivide === 'current' ? '晚子时归当日' : '晚子时归次日',
    chart.options.leapMonthMode === 'current' ? '闰月归本月' : '闰月月中分界',
  ];
  return parts.join(' · ');
}

export function renderZiweiChartToCanvas(options: ExportZiweiChartOptions): HTMLCanvasElement {
  const { chart, surname, scope, activeDecadal, activeYearly } = options;
  const palette = options.theme === 'yang' ? YANG_PALETTE : YIN_PALETTE;
  const size = 1800;
  const pad = 56;
  const headerH = 92;
  const footerH = 44;
  const gap = 12;
  const gridTop = pad + headerH;
  const gridW = size - pad * 2;
  const gridH = size - pad * 2 - headerH - footerH;
  const cellW = (gridW - gap * 3) / 4;
  const cellH = (gridH - gap * 3) / 4;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('当前浏览器不支持 Canvas 2D 导出');
  }

  // Background
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, size, size);

  // Outer border
  drawRoundRect(ctx, 22, 22, size - 44, size - 44, 10);
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header
  ctx.textBaseline = 'top';
  ctx.fillStyle = palette.inkStrong;
  ctx.font = '700 42px "STKaiti", "KaiTi", "Songti SC", serif';
  const titleText = surname ? `${surname}氏宝宝 · 紫微斗数十二宫星盘` : '紫微斗数十二宫星盘';
  ctx.fillText(titleText, pad, pad);

  const scopeTitle =
    scope === 'decadal' && activeDecadal
      ? `大限叠加：${activeDecadal.palaceName}（${activeDecadal.stem}${activeDecadal.branch} · ${activeDecadal.ageRange[0]}–${activeDecadal.ageRange[1]}岁）`
      : scope === 'yearly' && activeYearly
        ? `流年叠加：${activeYearly.year} 年（${activeYearly.stem}${activeYearly.branch}年 · 虚岁 ${activeYearly.nominalAge} 岁）`
        : '本命十二宫结构';

  ctx.fillStyle = palette.gold;
  ctx.font = '500 22px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`${chart.fiveElementsClass} · ${chart.yinYangGender} · ${scopeTitle}`, pad, pad + 54);

  const activeScopeEntries =
    scope === 'decadal'
      ? activeDecadal?.siHua
      : scope === 'yearly'
        ? activeYearly?.siHua
        : undefined;
  const scopePrefix = scope === 'decadal' ? '大' : scope === 'yearly' ? '流' : '';
  const scopeSiHuaMap = getScopeSiHuaMap(activeScopeEntries);
  const scopePalaceNames =
    scope === 'decadal'
      ? activeDecadal?.palaceNamesByBranch
      : scope === 'yearly'
        ? activeYearly?.palaceNamesByBranch
        : undefined;
  const scopeMingBranch =
    scope === 'decadal'
      ? activeDecadal?.branchIndex
      : scope === 'yearly'
        ? activeYearly?.branchIndex
        : undefined;

  // Draw 12 palaces
  for (const { branchIndex, row, col } of PALACE_GRID_POSITIONS) {
    const palace = chart.palaces[branchIndex];
    const x = pad + (col - 1) * (cellW + gap);
    const y = gridTop + (row - 1) * (cellH + gap);
    const isHighlighted = palace.isMingGong || branchIndex === scopeMingBranch;

    drawRoundRect(ctx, x, y, cellW, cellH, 8);
    ctx.fillStyle = branchIndex === scopeMingBranch ? palette.scopeBg : palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = isHighlighted ? palette.borderStrong : palette.border;
    ctx.lineWidth = isHighlighted ? 2.5 : 1.5;
    ctx.stroke();

    // Right-side flags (命 / 身 / 因 / 大命 / 流命)
    let flagY = y + 14;
    const flags: Array<{ label: string; bg: string }> = [];
    if (palace.isMingGong) flags.push({ label: '命', bg: '#c83d2b' });
    if (palace.isShenGong) flags.push({ label: '身', bg: '#4f8f7d' });
    if (palace.isLaiYinGong) flags.push({ label: '因', bg: '#2c688a' });
    if (scope === 'decadal' && branchIndex === activeDecadal?.branchIndex) {
      flags.push({ label: '大命', bg: '#9a6e25' });
    }
    if (scope === 'yearly' && branchIndex === activeYearly?.branchIndex) {
      flags.push({ label: '流命', bg: '#7b4f9c' });
    }
    for (const flag of flags) {
      ctx.font = '700 18px "PingFang SC", "Microsoft YaHei", sans-serif';
      const w = ctx.measureText(flag.label).width + 14;
      drawBadge(ctx, x + cellW - w - 12, flagY, flag.label, flag.bg, '#fffaf0', 18);
      flagY += 32;
    }

    // Major stars (top-left)
    const contentMaxX = x + cellW - 76;
    let cursorX = x + 16;
    let cursorY = y + 18;
    const drawStarLine = (
      stars: typeof palace.majorStars,
      fontSize: number,
      bold: boolean,
      color: string,
    ) => {
      for (const star of stars) {
        const brightText = star.brightness ? `(${star.brightness})` : '';
        const baseText = `${star.name}${brightText}`;
        ctx.font = `${bold ? '700' : '400'} ${fontSize}px "Songti SC", "Microsoft YaHei", serif`;
        const baseW = ctx.measureText(baseText).width;
        const extraBadges =
          (star.siHua ? 26 : 0) + (scopeSiHuaMap.has(star.name) ? 38 : 0);
        if (cursorX + baseW + extraBadges > contentMaxX && cursorX > x + 16) {
          cursorX = x + 16;
          cursorY += fontSize + 14;
        }
        ctx.fillStyle = color;
        ctx.textBaseline = 'top';
        ctx.fillText(baseText, cursorX, cursorY);
        cursorX += baseW + 4;

        if (star.siHua) {
          const style = SIHUA_COLORS[star.siHua];
          cursorX += drawBadge(ctx, cursorX, cursorY - 2, star.siHua, style.bg, style.fg, 16) + 4;
        }
        const scopeHua = scopeSiHuaMap.get(star.name);
        if (scopeHua) {
          const style = SIHUA_COLORS[scopeHua];
          cursorX +=
            drawBadge(
              ctx,
              cursorX,
              cursorY - 2,
              `${scopePrefix}${scopeHua}`,
              style.bg,
              style.fg,
              15,
            ) + 4;
        }
        cursorX += 8;
      }
      if (stars.length > 0) {
        cursorX = x + 16;
        cursorY += fontSize + 18;
      }
    };

    if (palace.majorStars.length > 0) {
      drawStarLine(palace.majorStars, 26, true, palette.gold);
    } else {
      ctx.font = 'italic 20px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = palette.muted;
      ctx.textBaseline = 'top';
      const borrowText = palace.borrowedStars?.length
        ? `空宫（参看：${palace.borrowedStars.join('、')}）`
        : '空宫';
      ctx.fillText(borrowText, cursorX, cursorY);
      cursorY += 34;
    }

    drawStarLine(palace.luckyStars, 20, false, palette.jade);
    drawStarLine(palace.shaStars, 20, false, palette.cinnabar);

    // Bottom divider & palace metadata
    const bottomY = y + cellH - 74;
    ctx.beginPath();
    ctx.moveTo(x + 14, bottomY);
    ctx.lineTo(x + cellW - 14, bottomY);
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textBaseline = 'top';
    ctx.fillStyle = palette.inkStrong;
    ctx.font = '700 24px "Songti SC", "Microsoft YaHei", serif';
    const scopeName = scopePalaceNames?.[branchIndex];
    const overlayName = scopeName ? ` · ${scopePrefix}${scopeName.replace(/宫$/, '')}` : '';
    ctx.fillText(`${palace.name}${overlayName}`, x + 16, bottomY + 10);

    ctx.fillStyle = palette.muted;
    ctx.font = '400 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(
      `${palace.daXianRange[0]}–${palace.daXianRange[1]}岁 · ${palace.changSheng12} · ${palace.boShi12}`,
      x + 16,
      bottomY + 42,
    );

    ctx.fillStyle = palette.gold;
    ctx.font = '700 24px "Songti SC", "Microsoft YaHei", serif';
    const ganzhi = `${palace.stem}${palace.branch}`;
    const gzW = ctx.measureText(ganzhi).width;
    ctx.fillText(ganzhi, x + cellW - gzW - 16, bottomY + 18);
  }

  // Draw 2×2 Center Palace
  const cx = pad + cellW + gap;
  const cy = gridTop + cellH + gap;
  const cw = cellW * 2 + gap;
  const ch = cellH * 2 + gap;
  drawRoundRect(ctx, cx, cy, cw, ch, 10);
  ctx.fillStyle = palette.centerBg;
  ctx.fill();
  ctx.strokeStyle = palette.borderStrong;
  ctx.lineWidth = 2;
  ctx.stroke();

  const innerX = cx + 32;
  let innerY = cy + 28;
  ctx.textBaseline = 'top';
  ctx.fillStyle = palette.gold;
  ctx.font = '600 22px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`本命中宫 · ${chart.yinYangGender} · ${chart.fiveElementsClass}`, innerX, innerY);
  innerY += 40;

  const fourPillars = Object.values(chart.calendarResult.bazi).map(formatPillar).join(' · ');
  const laiYinPalace = chart.palaces[chart.laiYinGongBranch];
  const metaRows: Array<[string, string]> = [
    ['排盘农历', chart.chartLunarDateText],
    [chart.calendarResult.trueSolarTime ? '地方真太阳时' : '公历（标准时）', chart.solarDateText],
    ['出生时辰', chart.timeLabel],
    ['四柱干支', fourPillars],
    ['命主 / 身主', `${chart.mingZhu} / ${chart.shenZhu}`],
    [
      '来因宫',
      `${chart.laiYinGongName}（${laiYinPalace.stem}${laiYinPalace.branch}）`,
    ],
    [
      '真太阳时',
      chart.calendarResult.trueSolarTime
        ? `${chart.calendarResult.trueSolarTime.locationLabel ?? ''}（东经 ${chart.calendarResult.trueSolarTime.longitude.toFixed(2)}°）`
        : '未启用（中国标准时间）',
    ],
    ['流派口径', formatSchoolLabel(chart)],
  ];

  for (const [label, value] of metaRows) {
    ctx.fillStyle = palette.muted;
    ctx.font = '400 20px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(`${label}：`, innerX, innerY);
    ctx.fillStyle = palette.inkStrong;
    ctx.font = '500 21px "Songti SC", "Microsoft YaHei", serif';
    ctx.fillText(value, innerX + 150, innerY);
    innerY += 38;
  }

  // 生年四化 row
  innerY += 12;
  ctx.fillStyle = palette.muted;
  ctx.font = '600 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`生年四化（${chart.yearStem}干）：`, innerX, innerY);
  innerY += 32;
  let chipX = innerX;
  for (const item of chart.siHua) {
    const style = SIHUA_COLORS[item.siHua];
    chipX += drawBadge(ctx, chipX, innerY, item.siHua, style.bg, style.fg, 18) + 6;
    ctx.fillStyle = palette.inkStrong;
    ctx.font = '500 20px "Songti SC", "Microsoft YaHei", serif';
    const label = `${item.starName}·${item.palaceName.replace(/宫$/, '')}`;
    ctx.textBaseline = 'top';
    ctx.fillText(label, chipX, innerY + 3);
    chipX += ctx.measureText(label).width + 20;
  }

  // Active 运限四化 row if decadal/yearly
  if (activeScopeEntries && activeScopeEntries.length > 0) {
    innerY += 46;
    const scopeStem =
      scope === 'decadal' ? activeDecadal?.stem : activeYearly?.stem;
    ctx.fillStyle = palette.gold;
    ctx.font = '600 20px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(
      `${scope === 'decadal' ? '大限四化' : '流年四化'}（${scopeStem ?? ''}干）：`,
      innerX,
      innerY,
    );
    innerY += 32;
    let sChipX = innerX;
    for (const item of activeScopeEntries) {
      const style = SIHUA_COLORS[item.siHua];
      sChipX +=
        drawBadge(ctx, sChipX, innerY, `${scopePrefix}${item.siHua}`, style.bg, style.fg, 17) + 6;
      ctx.fillStyle = palette.inkStrong;
      ctx.font = '500 19px "Songti SC", "Microsoft YaHei", serif';
      const label = `${item.starName}·${item.palaceName.replace(/宫$/, '')}`;
      ctx.textBaseline = 'top';
      ctx.fillText(label, sChipX, innerY + 3);
      sChipX += ctx.measureText(label).width + 18;
    }
  }

  // Patterns summary in center if room
  if (chart.patterns.length > 0) {
    innerY += 48;
    ctx.fillStyle = palette.muted;
    ctx.font = '400 19px "PingFang SC", "Microsoft YaHei", sans-serif';
    const patternText = `参考格局：${chart.patterns.map((p) => p.name).join('、')}`;
    ctx.fillText(patternText, innerX, innerY);
  }

  // Footer disclaimer
  ctx.fillStyle = palette.muted;
  ctx.font = '400 18px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textBaseline = 'bottom';
  ctx.fillText(
    '传统文化结构参考 · 浏览器本地排盘（不上传出生数据）· 不代表命运判断，不参与姓名打分',
    pad,
    size - 32,
  );

  return canvas;
}

export function downloadZiweiChartPng(options: ExportZiweiChartOptions): void {
  const canvas = renderZiweiChartToCanvas(options);
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  const scopeTag =
    options.scope === 'decadal' && options.activeDecadal
      ? `-大限${options.activeDecadal.ageRange[0]}至${options.activeDecadal.ageRange[1]}岁`
      : options.scope === 'yearly' && options.activeYearly
        ? `-流年${options.activeYearly.year}`
        : '-本命盘';
  const safeSurname = options.surname ? `${options.surname}氏` : '';
  link.download = `${safeSurname}紫微星盘${scopeTag}.png`;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

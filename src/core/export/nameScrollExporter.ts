import type { Bazi, BaziAnalysis, FiveElement, GeneratedName } from '../../types';
import { formatPillar } from '../bazi/ganzhi';
import type { DaoistTheme } from '../theme/daoistTheme';

export interface NameScrollBaziContext {
  bazi?: Bazi;
  analysis?: BaziAnalysis;
  birthLabel?: string;
}

const ELEMENT_COLORS_YIN: Record<FiveElement, string> = {
  木: '#64bd92',
  火: '#e66e58',
  土: '#dfb560',
  金: '#e4dfd0',
  水: '#69aad0',
};

const ELEMENT_COLORS_YANG: Record<FiveElement, string> = {
  木: '#2d7a56',
  火: '#b83c2a',
  土: '#9e6f1e',
  金: '#5b584d',
  水: '#2c688a',
};

function wrapCjkText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  let current = '';

  for (const ch of [...text]) {
    const candidate = current + ch;
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
      if (lines.length === maxLines) {
        const lastChars = [...lines[maxLines - 1]];
        lines[maxLines - 1] = lastChars.length > 1 ? `${lastChars.slice(0, -1).join('')}…` : `${lines[maxLines - 1]}…`;
        return lines;
      }
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawTaiji(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  fg: string,
  bg: string,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = fg;
  ctx.lineWidth = Math.max(1.5, r * 0.08);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, Math.PI / 2);
  ctx.arc(cx, cy + r / 2, r / 2, Math.PI / 2, -Math.PI / 2, true);
  ctx.arc(cx, cy - r / 2, r / 2, Math.PI / 2, -Math.PI / 2, false);
  ctx.closePath();
  ctx.fillStyle = fg;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy - r / 2, r * 0.16, 0, Math.PI * 2);
  ctx.fillStyle = bg;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy + r / 2, r * 0.16, 0, Math.PI * 2);
  ctx.fillStyle = fg;
  ctx.fill();
  ctx.restore();
}

export async function exportDaoistNameScroll(
  name: GeneratedName,
  theme: DaoistTheme,
  baziContext?: NameScrollBaziContext,
): Promise<void> {
  const hasBazi = Boolean(baziContext?.bazi);
  const baziOffset = hasBazi ? 148 : 0;
  const width = 1080;
  const height = 1560 + baziOffset;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('当前浏览器不支持画布拓印导出');
  }

  const isYang = theme === 'yang';
  const palette = isYang
    ? {
        bgTop: '#f7f0e0',
        bgMid: '#f2e8d2',
        bgBottom: '#eadcc1',
        cardBg: 'rgba(255, 251, 241, 0.78)',
        ink: '#222a26',
        inkStrong: '#171d1a',
        muted: '#5e584a',
        gold: '#9c7128',
        goldSoft: 'rgba(156, 113, 40, 0.34)',
        goldFaint: 'rgba(156, 113, 40, 0.16)',
        cinnabar: '#a82e20',
        jade: '#2b6454',
        elementColors: ELEMENT_COLORS_YANG,
      }
    : {
        bgTop: '#0b1012',
        bgMid: '#10171a',
        bgBottom: '#0a0e10',
        cardBg: 'rgba(18, 25, 28, 0.82)',
        ink: '#efe7d5',
        inkStrong: '#faf3e3',
        muted: '#b4aa94',
        gold: '#dfb96d',
        goldSoft: 'rgba(223, 185, 109, 0.42)',
        goldFaint: 'rgba(223, 185, 109, 0.16)',
        cinnabar: '#c83d2b',
        jade: '#6db89e',
        elementColors: ELEMENT_COLORS_YIN,
      };

  // 1. Scroll background
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, palette.bgTop);
  bgGrad.addColorStop(0.52, palette.bgMid);
  bgGrad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Warm celestial mist behind upper center
  const aura = ctx.createRadialGradient(width / 2, 420, 40, width / 2, 420, 560);
  aura.addColorStop(0, isYang ? 'rgba(176, 130, 56, 0.14)' : 'rgba(223, 185, 109, 0.14)');
  aura.addColorStop(0.55, isYang ? 'rgba(43, 100, 84, 0.06)' : 'rgba(79, 143, 125, 0.08)');
  aura.addColorStop(1, 'transparent');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, width, height);

  // Subtle background compass rings watermark
  ctx.save();
  ctx.translate(width / 2, 430);
  ctx.strokeStyle = palette.goldFaint;
  ctx.lineWidth = 1.4;
  for (const r of [185, 250, 315, 360]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([4, 10]);
  ctx.beginPath();
  ctx.arc(0, 0, 282, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // 2. Outer double gilded scroll frame + carved corner fretwork
  const pad = 46;
  ctx.strokeStyle = palette.goldSoft;
  ctx.lineWidth = 2.2;
  ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);
  ctx.lineWidth = 1;
  ctx.strokeRect(pad + 14, pad + 14, width - (pad + 14) * 2, height - (pad + 14) * 2);

  // Four ornate corner L-brackets
  const cornerLen = 44;
  const cOff = pad + 26;
  ctx.strokeStyle = palette.gold;
  ctx.lineWidth = 3;
  const corners = [
    [cOff, cOff, 1, 1],
    [width - cOff, cOff, -1, 1],
    [cOff, height - cOff, 1, -1],
    [width - cOff, height - cOff, -1, -1],
  ] as const;
  for (const [cx, cy, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + sy * cornerLen);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + sx * cornerLen, cy);
    ctx.stroke();
  }

  // 3. Header crest
  drawTaiji(ctx, width / 2, 134, 24, palette.gold, palette.bgTop);
  ctx.fillStyle = palette.gold;
  ctx.font = '600 24px "STSong", "Songti SC", "SimSun", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('◇  传 统 文 化  ·  赐 名 金 帖  ◇', width / 2, 194);

  // Hairline rule under header
  const ruleGrad = ctx.createLinearGradient(160, 0, width - 160, 0);
  ruleGrad.addColorStop(0, 'transparent');
  ruleGrad.addColorStop(0.5, palette.gold);
  ruleGrad.addColorStop(1, 'transparent');
  ctx.strokeStyle = ruleGrad;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(160, 230);
  ctx.lineTo(width - 160, 230);
  ctx.stroke();

  // 4. Pinyin & Tone Line
  ctx.fillStyle = palette.muted;
  ctx.font = '500 28px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`${name.pinyin}   ·   声调 ${name.tones.join(' - ')}`, width / 2, 286);

  // 5. Gilded Mi-Zi-Ge (米字格) Calligraphy Grid
  const chars = [...name.fullName];
  const cellSize = chars.length > 3 ? 196 : 236;
  const totalGridW = cellSize * chars.length;
  const gridX = (width - totalGridW) / 2;
  const gridY = 332;

  ctx.fillStyle = palette.cardBg;
  ctx.fillRect(gridX, gridY, totalGridW, cellSize);
  ctx.strokeStyle = palette.gold;
  ctx.lineWidth = 2;
  ctx.strokeRect(gridX, gridY, totalGridW, cellSize);

  chars.forEach((ch, idx) => {
    const x = gridX + idx * cellSize;
    const y = gridY;

    if (idx > 0) {
      ctx.strokeStyle = palette.goldSoft;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + cellSize);
      ctx.stroke();
    }

    // Internal Mi-Zi-Ge dashed cross and diagonals
    ctx.save();
    ctx.strokeStyle = palette.goldFaint;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(x + cellSize / 2, y);
    ctx.lineTo(x + cellSize / 2, y + cellSize);
    ctx.moveTo(x, y + cellSize / 2);
    ctx.lineTo(x + cellSize, y + cellSize / 2);
    ctx.moveTo(x, y);
    ctx.lineTo(x + cellSize, y + cellSize);
    ctx.moveTo(x + cellSize, y);
    ctx.lineTo(x, y + cellSize);
    ctx.stroke();
    ctx.restore();

    // Calligraphic character
    ctx.fillStyle = isYang ? palette.inkStrong : '#f5dca2';
    ctx.font = `600 ${chars.length > 3 ? 116 : 138}px "STKaiti", "Kaiti SC", "KaiTi", "STSong", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch, x + cellSize / 2, y + cellSize / 2 + 6);
  });

  // 6. Summary tags & Score badge bar
  const barY = gridY + cellSize + 54;
  ctx.fillStyle = palette.jade;
  ctx.font = '600 24px "STSong", "Songti SC", serif';
  ctx.textAlign = 'center';
  const styleLine = name.styleTags.slice(0, 4).join('  ·  ');
  ctx.fillText(`综合参考分 ${name.score}   ｜   ${styleLine || '清雅有根'}`, width / 2, barY);

  // 6b. Optional Four-Pillar Bazi & Element Harmony Band
  const innerPad = 104;
  if (hasBazi && baziContext?.bazi) {
    const baziTop = barY + 34;
    const baziW = width - innerPad * 2;
    const baziH = 118;
    const { bazi, analysis, birthLabel } = baziContext;

    ctx.fillStyle = palette.cardBg;
    ctx.fillRect(innerPad, baziTop, baziW, baziH);
    ctx.strokeStyle = palette.goldSoft;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(innerPad, baziTop, baziW, baziH);

    ctx.fillStyle = palette.gold;
    ctx.fillRect(innerPad, baziTop, 6, baziH);

    const textMaxW = baziW - 56;
    const pillarsLine = `四柱八字：${formatPillar(bazi.year)}年 · ${formatPillar(bazi.month)}月 · ${formatPillar(bazi.day)}日 · ${formatPillar(bazi.hour)}时${birthLabel ? `  （公历 ${birthLabel}）` : ''}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = palette.gold;
    ctx.font = '600 21px "STSong", "Songti SC", serif';
    ctx.fillText(pillarsLine, innerPad + 28, baziTop + 40, textMaxW);

    const topTendencies = (analysis?.namingTendencies ?? [])
      .slice(0, 2)
      .map(({ element, level }) => `${element}${level}星`)
      .join('、');
    const summaryParts = [
      analysis
        ? `日主${analysis.dayMaster.stem}${analysis.dayMaster.element}${analysis.strength ? `（${analysis.strength}）` : ''}`
        : '',
      analysis?.tiaohou ? `调候${analysis.tiaohou.climate}` : '',
      topTendencies ? `宜关注：${topTendencies}` : '',
      `本名五行：${name.elements.join('·')}`,
    ].filter(Boolean);

    ctx.fillStyle = palette.ink;
    ctx.font = '400 20px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(summaryParts.join('  ｜  '), innerPad + 28, baziTop + 82, textMaxW);
  }

  // 7. Side-by-side Single-Character Breakdown Cards
  const cardTop = barY + 46 + baziOffset;
  const cardGap = 28;
  const charCardW = (width - innerPad * 2 - cardGap) / 2;
  const charCardH = 310;

  name.characters.slice(0, 2).forEach((character, idx) => {
    const cx = innerPad + idx * (charCardW + cardGap);
    const cy = cardTop;
    const primaryEl: FiveElement = Array.isArray(character.element)
      ? character.element[0]
      : character.element;
    const elColor = palette.elementColors[primaryEl] ?? palette.gold;

    ctx.fillStyle = palette.cardBg;
    ctx.fillRect(cx, cy, charCardW, charCardH);
    ctx.strokeStyle = palette.goldSoft;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx, cy, charCardW, charCardH);

    // Character elemental circular medallion
    const orbX = cx + 64;
    const orbY = cy + 68;
    ctx.beginPath();
    ctx.arc(orbX, orbY, 38, 0, Math.PI * 2);
    ctx.fillStyle = isYang ? '#fbf5e6' : '#0e1416';
    ctx.fill();
    ctx.strokeStyle = elColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = elColor;
    ctx.font = '600 44px "STKaiti", "Kaiti SC", "KaiTi", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(character.char, orbX, orbY + 2);

    // Character pinyin & element metadata
    ctx.textAlign = 'left';
    ctx.fillStyle = palette.inkStrong;
    ctx.font = '600 28px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(character.pinyin, cx + 120, cy + 54);

    ctx.fillStyle = elColor;
    ctx.font = '600 22px "STSong", "Songti SC", serif';
    const elLabel = Array.isArray(character.element)
      ? character.element.join(' / ')
      : character.element;
    ctx.fillText(
      `五行：${elLabel}   部首：${character.radical ?? '—'}   ${character.strokes ?? '—'}画`,
      cx + 120,
      cy + 92,
    );

    // Divider
    ctx.strokeStyle = palette.goldFaint;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx + 28, cy + 128);
    ctx.lineTo(cx + charCardW - 28, cy + 128);
    ctx.stroke();

    // Wrapped meaning
    ctx.fillStyle = palette.ink;
    ctx.font = '400 24px "PingFang SC", "Microsoft YaHei", sans-serif';
    const meaningLines = wrapCjkText(ctx, character.meaning, charCardW - 56, 4);
    meaningLines.forEach((line, lineIdx) => {
      ctx.fillText(line, cx + 28, cy + 168 + lineIdx * 36);
    });
  });

  // 8. Classical Scripture Quote OR Sound/Meaning Note Card
  const quoteTop = cardTop + charCardH + 34;
  const quoteW = width - innerPad * 2;
  const quoteH = 270;

  ctx.fillStyle = palette.cardBg;
  ctx.fillRect(innerPad, quoteTop, quoteW, quoteH);
  ctx.strokeStyle = palette.goldSoft;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(innerPad, quoteTop, quoteW, quoteH);

  // Left cinnabar vertical accent
  ctx.fillStyle = palette.cinnabar;
  ctx.fillRect(innerPad, quoteTop, 6, quoteH);

  ctx.textAlign = 'left';
  if (name.classic) {
    const levelLabel =
      name.classic.level === 'C'
        ? '意象化用'
        : name.classic.level === 'B'
          ? '同句用字'
          : '原文连用';
    ctx.fillStyle = palette.gold;
    ctx.font = '600 22px "STSong", "Songti SC", serif';
    ctx.fillText(
      `典籍出处 · ${levelLabel}  |  ${name.classic.display}${name.classic.author ? ` · ${name.classic.author}` : ''}`,
      innerPad + 34,
      quoteTop + 50,
    );

    ctx.fillStyle = palette.inkStrong;
    ctx.font = '500 32px "STKaiti", "Kaiti SC", "KaiTi", "STSong", serif';
    const quoteLines = wrapCjkText(ctx, `「${name.classic.text}」`, quoteW - 72, 3);
    quoteLines.forEach((line, idx) => {
      ctx.fillText(line, innerPad + 34, quoteTop + 114 + idx * 50);
    });
  } else {
    ctx.fillStyle = palette.gold;
    ctx.font = '600 22px "STSong", "Songti SC", serif';
    ctx.fillText('音韵字义评注', innerPad + 34, quoteTop + 50);

    ctx.fillStyle = palette.ink;
    ctx.font = '400 26px "PingFang SC", "Microsoft YaHei", sans-serif';
    const noteText =
      name.recommendation ||
      `${name.fullName}读音为 ${name.pinyin}，声调 ${name.tones.join(' - ')}，两字意蕴相承，朗朗上口。`;
    const noteLines = wrapCjkText(ctx, noteText, quoteW - 72, 3);
    noteLines.forEach((line, idx) => {
      ctx.fillText(line, innerPad + 34, quoteTop + 112 + idx * 44);
    });
  }

  // 9. Bottom Inscription & Carved Vermilion Seal Stamp
  const footY = height - 156;
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.gold;
  ctx.font = '600 24px "STKaiti", "Kaiti SC", "KaiTi", serif';
  ctx.fillText('道法自然  ·  字有根  ·  名有据', innerPad, footY);

  ctx.fillStyle = palette.muted;
  ctx.font = '400 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('传统文化宝宝起名 · 本地确定性规则生成 · 仅供文化参考', innerPad, footY + 40);

  // Carved cinnabar seal on bottom-right
  const sealSize = 96;
  const sealX = width - innerPad - sealSize;
  const sealY = footY - 34;
  ctx.save();
  ctx.fillStyle = palette.cinnabar;
  ctx.fillRect(sealX, sealY, sealSize, sealSize);
  ctx.strokeStyle = isYang ? '#fbf1dc' : '#f5d999';
  ctx.lineWidth = 2.4;
  ctx.strokeRect(sealX + 7, sealY + 7, sealSize - 14, sealSize - 14);
  ctx.fillStyle = '#fff6e5';
  ctx.font = '700 32px "STKaiti", "Kaiti SC", "KaiTi", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('名', sealX + sealSize * 0.68, sealY + sealSize * 0.34);
  ctx.fillText('有', sealX + sealSize * 0.68, sealY + sealSize * 0.68);
  ctx.fillText('字', sealX + sealSize * 0.32, sealY + sealSize * 0.34);
  ctx.fillText('根', sealX + sealSize * 0.32, sealY + sealSize * 0.68);
  ctx.restore();

  // Trigger download
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((result) => resolve(result), 'image/png'),
  );
  if (!blob) {
    throw new Error('生成赐名金帖图像失败');
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name.fullName}-赐名金帖.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

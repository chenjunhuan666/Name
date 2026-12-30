import { useEffect, useRef } from 'react';
import { daoistAudio } from '../core/audio/daoistAudio';
import type { DaoistSfxKind } from '../core/audio/daoistAudio';

interface SpiritMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  phase: number;
  speed: number;
  hue: 'gold' | 'jade' | 'cinnabar';
  foreground: boolean;
}

interface StarNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  twinkle: number;
}

interface ClickSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface ClickBurst {
  x: number;
  y: number;
  age: number;
  duration: number;
  maxRadius: number;
  kind: DaoistSfxKind;
  rotation: number;
}

/**
 * Xiantian Bagua (先天八卦) in traditional South-up LuoPan order.
 * Bits represent [outer, middle, inner] yao: 1 = Yang (solid), 0 = Yin (broken).
 */
const BAGUA_TRIGRAMS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 1, 1], // 乾
  [1, 1, 0], // 巽
  [0, 1, 0], // 坎
  [1, 0, 0], // 艮
  [0, 0, 0], // 坤
  [0, 0, 1], // 震
  [1, 0, 1], // 离
  [0, 1, 1], // 兑
];
const BRANCH_MARKS = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;
const SPOTLIGHT_SELECTOR =
  '.namingPanel, .contentCard, .nameResultCard, .characterCard, .processCard, .pillar, .localNameCard';
const INTERACTIVE_SFX_SELECTOR =
  'button, a[href], [role="button"], summary';
const IDLE_FRAME_INTERVAL_MS = 1000 / 30;

export function DaoistAtmosphere() {
  const ambientRef = useRef<HTMLCanvasElement | null>(null);
  const fxRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const ambientCanvas = ambientRef.current;
    const fxCanvas = fxRef.current;
    if (!ambientCanvas || !fxCanvas) return;

    const bgCtx = ambientCanvas.getContext('2d');
    const fxCtx = fxCanvas.getContext('2d');
    if (!bgCtx || !fxCtx) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      for (const [canvas, ctx] of [
        [ambientCanvas, bgCtx],
        [fxCanvas, fxCtx],
      ] as const) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };
    resize();

    const moteCount = width < 720 ? 32 : 68;
    const motes: SpiritMote[] = Array.from({ length: moteCount }, (_, i) => {
      const rand = Math.random();
      const hue: SpiritMote['hue'] =
        rand < 0.62 ? 'gold' : rand < 0.86 ? 'jade' : 'cinnabar';
      const foreground = i % 5 === 0;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * (foreground ? 0.3 : 0.22),
        vy: -(foreground ? 0.22 + Math.random() * 0.4 : 0.14 + Math.random() * 0.32),
        radius: foreground ? 1.2 + Math.random() * 1.6 : 1.0 + Math.random() * 2.1,
        phase: i * 0.7 + Math.random() * Math.PI * 2,
        speed: 0.014 + Math.random() * 0.022,
        hue,
        foreground,
      };
    });

    const starCount = width < 720 ? 16 : 32;
    const stars: StarNode[] = Array.from({ length: starCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.09,
      vy: (Math.random() - 0.5) * 0.09,
      radius: 1.2 + Math.random() * 1.5,
      twinkle: Math.random() * Math.PI * 2,
    }));

    const bursts: ClickBurst[] = [];
    const sparks: ClickSpark[] = [];
    const pointer = { x: -999, y: -999, active: false };

    const isYangTheme = () => document.documentElement.dataset.theme === 'yang';

    const spawnBurst = (x: number, y: number, kind: DaoistSfxKind) => {
      const isRitual = kind === 'ritual';
      const isFav = kind === 'favorite';
      const yang = isYangTheme();

      if (bursts.length >= 12) {
        bursts.shift();
      }
      bursts.push({
        x,
        y,
        age: 0,
        duration: isRitual ? 1140 : isFav ? 980 : 900,
        maxRadius: isRitual ? 124 : isFav ? 88 : 74,
        kind,
        rotation: Math.random() * Math.PI * 2,
      });

      const sparkCount = isRitual ? 26 : isFav ? 18 : 14;
      if (sparks.length > 160) {
        sparks.splice(0, sparks.length - 160);
      }
      for (let i = 0; i < sparkCount; i += 1) {
        const angle = (Math.PI * 2 * i) / sparkCount + (Math.random() - 0.5) * 0.36;
        const speed = (isRitual ? 1.6 : 1.1) + Math.random() * (isRitual ? 3.0 : 2.3);
        const colorPool = yang
          ? isRitual
            ? ['#b83322', '#9c7128', '#2b6454']
            : ['#a82e20', '#9c7128', '#316b5a']
          : isRitual
            ? ['#fae2a8', '#e8715b', '#dfb96d']
            : isFav
              ? ['#fae2a8', '#78cca9', '#e8715b']
              : ['#f5d999', '#dfb96d', '#78cca9'];
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - (isFav ? 0.65 : 0.25),
          life: 0,
          maxLife: 450 + Math.random() * 360,
          size: 1.6 + Math.random() * 2.4,
          color: colorPool[i % colorPool.length],
        });
      }
    };

    let hoveredCard: HTMLElement | null = null;
    let hoveredRect: DOMRect | null = null;
    let pendingSpotlight: { card: HTMLElement; x: number; y: number } | null = null;
    let spotlightRafId = 0;

    const invalidateCardRect = () => {
      hoveredRect = null;
    };

    const flushSpotlight = () => {
      spotlightRafId = 0;
      if (!pendingSpotlight) return;
      const { card, x, y } = pendingSpotlight;
      pendingSpotlight = null;
      if (card !== hoveredCard || !hoveredRect) {
        hoveredCard = card;
        hoveredRect = card.getBoundingClientRect();
      }
      card.style.setProperty('--mx', `${Math.round(x - hoveredRect.left)}px`);
      card.style.setProperty('--my', `${Math.round(y - hoveredRect.top)}px`);
    };

    const handlePointerMove = (event: PointerEvent) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.active = true;

      // Throttle CSS spotlight updates to animation frames and reuse hovered card rect
      if (event.target instanceof Element) {
        const card = event.target.closest<HTMLElement>(SPOTLIGHT_SELECTOR);
        if (card) {
          pendingSpotlight = { card, x: event.clientX, y: event.clientY };
          if (!spotlightRafId) {
            spotlightRafId = window.requestAnimationFrame(flushSpotlight);
          }
        } else {
          hoveredCard = null;
          hoveredRect = null;
        }
      }
    };

    const handlePointerLeave = () => {
      pointer.active = false;
      hoveredCard = null;
      hoveredRect = null;
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;

      const target = event.target instanceof Element ? event.target : null;
      const isAudioControl = Boolean(target?.closest('[data-audio-control="true"]'));
      const interactive = Boolean(target?.closest(INTERACTIVE_SFX_SELECTOR));

      let kind: DaoistSfxKind = 'tap';
      if (target?.closest('.primaryButton, button[type="submit"], .confirmationButton')) {
        kind = 'ritual';
      } else if (target?.closest('.favoriteButton, .exportScrollButton')) {
        kind = 'favorite';
      }

      if (!prefersReducedMotion) {
        spawnBurst(event.clientX, event.clientY, kind);
      }

      const audioState = daoistAudio.getState();
      if (!isAudioControl && (audioState.bgmEnabled || audioState.sfxEnabled)) {
        daoistAudio.unlockFromGesture();
      }

      if (interactive && !isAudioControl && audioState.sfxEnabled) {
        daoistAudio.playSfx(kind);
      }
    };

    const handleResize = () => {
      invalidateCardRect();
      resize();
    };

    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('scroll', invalidateCardRect, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });

    let rafId = 0;
    let lastTime = performance.now();
    let lastRender = 0;
    let elapsed = 0;
    let fxDirty = false;

    // Offscreen sprite caches for static astral wheel rings & pointer halo,
    // avoiding per-frame radial gradients, dashed paths, and 12× fillText calls.
    interface WheelCache {
      key: string;
      outerR: number;
      size: number;
      aura: HTMLCanvasElement;
      outer: HTMLCanvasElement;
      inner: HTMLCanvasElement;
    }
    interface RidgeCache {
      key: string;
      grad0: CanvasGradient;
      grad1: CanvasGradient;
    }
    interface HaloCache {
      key: string;
      canvas: HTMLCanvasElement;
    }
    let wheelCache: WheelCache | null = null;
    let ridgeCache: RidgeCache | null = null;
    let haloCache: HaloCache | null = null;

    const createOffscreen = (w: number, h: number, scale: number) => {
      const c = document.createElement('canvas');
      c.width = Math.ceil(w * scale);
      c.height = Math.ceil(h * scale);
      const cctx = c.getContext('2d');
      cctx?.setTransform(scale, 0, 0, scale, 0, 0);
      return { canvas: c, ctx: cctx };
    };

    const getWheelCache = (yang: boolean): WheelCache => {
      const isWide = width > 900;
      const outerR = isWide ? 280 : 175;
      const key = `${isWide ? 'w' : 'n'}-${yang ? 'y' : 'd'}-${dpr}`;
      if (wheelCache?.key === key) return wheelCache;

      const goldRgb = yang ? '156, 113, 40' : '223, 185, 109';
      const jadeRgb = yang ? '43, 100, 84' : '109, 184, 158';
      const cinRgb = yang ? '168, 46, 32' : '227, 105, 84';
      const radius = Math.ceil(outerR * 1.38);
      const size = radius * 2;
      const center = radius;

      const auraLayer = createOffscreen(size, size, dpr);
      if (auraLayer.ctx) {
        const g = auraLayer.ctx;
        const aura = g.createRadialGradient(center, center, 14, center, center, outerR * 1.35);
        aura.addColorStop(0, `rgba(${goldRgb}, ${yang ? 0.12 : 0.13})`);
        aura.addColorStop(0.52, `rgba(${jadeRgb}, ${yang ? 0.055 : 0.065})`);
        aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
        g.fillStyle = aura;
        g.beginPath();
        g.arc(center, center, outerR * 1.35, 0, Math.PI * 2);
        g.fill();
      }

      const outerLayer = createOffscreen(size, size, dpr);
      if (outerLayer.ctx) {
        const g = outerLayer.ctx;
        g.translate(center, center);
        g.strokeStyle = `rgba(${goldRgb}, ${yang ? 0.22 : 0.18})`;
        g.lineWidth = 1.1;
        g.beginPath();
        g.arc(0, 0, outerR, 0, Math.PI * 2);
        g.stroke();

        g.setLineDash([3, 7]);
        g.strokeStyle = `rgba(${goldRgb}, ${yang ? 0.28 : 0.24})`;
        g.beginPath();
        g.arc(0, 0, outerR * 0.84, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);

        for (let i = 0; i < 24; i += 1) {
          const angle = (Math.PI * 2 * i) / 24;
          const inner = i % 2 === 0 ? outerR * 0.91 : outerR * 0.95;
          g.beginPath();
          g.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
          g.lineTo(Math.cos(angle) * outerR, Math.sin(angle) * outerR);
          g.strokeStyle =
            i % 2 === 0 ? `rgba(${goldRgb}, 0.3)` : `rgba(${goldRgb}, 0.14)`;
          g.stroke();
        }
      }

      const innerLayer = createOffscreen(size, size, dpr);
      if (innerLayer.ctx) {
        const g = innerLayer.ctx;
        g.translate(center, center);
        g.strokeStyle = `rgba(${jadeRgb}, ${yang ? 0.24 : 0.22})`;
        g.lineWidth = 1.1;
        g.beginPath();
        g.arc(0, 0, outerR * 0.62, 0, Math.PI * 2);
        g.stroke();

        g.beginPath();
        for (let i = 0; i < 8; i += 1) {
          const a = (Math.PI * 2 * i) / 8;
          const px = Math.cos(a) * outerR * 0.44;
          const py = Math.sin(a) * outerR * 0.44;
          if (i === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.closePath();
        g.strokeStyle = `rgba(${cinRgb}, 0.22)`;
        g.stroke();

        g.font = `${isWide ? 13 : 10}px "STSong", "Songti SC", serif`;
        g.fillStyle = `rgba(${goldRgb}, ${yang ? 0.42 : 0.34})`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        for (let i = 0; i < 12; i += 1) {
          const a = (Math.PI * 2 * i) / 12;
          g.save();
          g.rotate(a);
          g.fillText(BRANCH_MARKS[i], 0, -outerR * 0.72);
          g.restore();
        }
      }

      wheelCache = {
        key,
        outerR,
        size,
        aura: auraLayer.canvas,
        outer: outerLayer.canvas,
        inner: innerLayer.canvas,
      };
      return wheelCache;
    };

    const getRidgeCache = (ctx: CanvasRenderingContext2D, yang: boolean): RidgeCache => {
      const key = `${height}-${yang ? 'y' : 'd'}`;
      if (ridgeCache?.key === key) return ridgeCache;

      const grad0 = ctx.createLinearGradient(0, height - 102 - 40, 0, height);
      const grad1 = ctx.createLinearGradient(0, height - 58 - 40, 0, height);
      if (yang) {
        grad0.addColorStop(0, 'rgba(43, 100, 84, 0.08)');
        grad0.addColorStop(1, 'rgba(218, 203, 174, 0.26)');
        grad1.addColorStop(0, 'rgba(156, 113, 40, 0.08)');
        grad1.addColorStop(1, 'rgba(218, 203, 174, 0.26)');
      } else {
        grad0.addColorStop(0, 'rgba(212, 175, 104, 0.065)');
        grad0.addColorStop(0.5, 'rgba(79, 143, 125, 0.055)');
        grad0.addColorStop(1, 'rgba(7, 10, 11, 0.22)');
        grad1.addColorStop(0, 'rgba(109, 184, 158, 0.06)');
        grad1.addColorStop(1, 'rgba(7, 10, 11, 0.34)');
      }
      ridgeCache = { key, grad0, grad1 };
      return ridgeCache;
    };

    const getHaloCanvas = (yang: boolean): HTMLCanvasElement => {
      const key = `${yang ? 'y' : 'd'}-${dpr}`;
      if (haloCache?.key === key) return haloCache.canvas;
      const r = 84;
      const layer = createOffscreen(r * 2, r * 2, dpr);
      if (layer.ctx) {
        const g = layer.ctx;
        const halo = g.createRadialGradient(r, r, 0, r, r, r);
        halo.addColorStop(0, yang ? 'rgba(176, 130, 56, 0.08)' : 'rgba(240, 211, 148, 0.085)');
        halo.addColorStop(0.55, yang ? 'rgba(43, 100, 84, 0.025)' : 'rgba(109, 184, 158, 0.03)');
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        g.fillStyle = halo;
        g.fillRect(0, 0, r * 2, r * 2);
      }
      haloCache = { key, canvas: layer.canvas };
      return layer.canvas;
    };

    const drawLowerAstralWheel = (
      ctx: CanvasRenderingContext2D,
      timeSec: number,
      yang: boolean,
    ) => {
      const cx = width > 900 ? width - 170 : width - 80;
      const cy = height - 115;
      const cache = getWheelCache(yang);
      const half = cache.size / 2;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.drawImage(cache.aura, -half, -half, cache.size, cache.size);

      ctx.save();
      ctx.rotate(timeSec * 0.03);
      ctx.drawImage(cache.outer, -half, -half, cache.size, cache.size);
      ctx.restore();

      ctx.save();
      ctx.rotate(-timeSec * 0.044);
      ctx.drawImage(cache.inner, -half, -half, cache.size, cache.size);
      ctx.restore();

      ctx.restore();
    };

    const drawFlowingQiMist = (
      ctx: CanvasRenderingContext2D,
      timeSec: number,
      yang: boolean,
    ) => {
      const jadeRgb = yang ? '43, 100, 84' : '79, 143, 125';
      const goldRgb = yang ? '176, 130, 56' : '223, 185, 109';
      const cinRgb = yang ? '168, 46, 32' : '201, 74, 52';

      const mistA_X = width * (0.18 + Math.sin(timeSec * 0.16) * 0.08);
      const mistA_Y = height * (0.76 + Math.cos(timeSec * 0.12) * 0.05);
      const gradA = ctx.createRadialGradient(
        mistA_X,
        mistA_Y,
        10,
        mistA_X,
        mistA_Y,
        Math.max(width, height) * 0.42,
      );
      gradA.addColorStop(0, `rgba(${jadeRgb}, ${yang ? 0.11 : 0.16})`);
      gradA.addColorStop(0.55, `rgba(${jadeRgb}, ${yang ? 0.04 : 0.065})`);
      gradA.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = gradA;
      ctx.fillRect(0, 0, width, height);

      const mistB_X = width * (0.76 + Math.cos(timeSec * 0.13) * 0.07);
      const mistB_Y = height * (0.62 + Math.sin(timeSec * 0.16) * 0.06);
      const gradB = ctx.createRadialGradient(
        mistB_X,
        mistB_Y,
        10,
        mistB_X,
        mistB_Y,
        Math.max(width, height) * 0.4,
      );
      gradB.addColorStop(0, `rgba(${goldRgb}, ${yang ? 0.12 : 0.13})`);
      gradB.addColorStop(0.5, `rgba(${cinRgb}, ${yang ? 0.04 : 0.06})`);
      gradB.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = gradB;
      ctx.fillRect(0, 0, width, height);

      const mistC_X = width * (0.48 + Math.sin(timeSec * 0.1) * 0.05);
      const mistC_Y = height * 0.94;
      const gradC = ctx.createRadialGradient(mistC_X, mistC_Y, 10, mistC_X, mistC_Y, width * 0.42);
      gradC.addColorStop(0, `rgba(${cinRgb}, ${yang ? 0.075 : 0.1})`);
      gradC.addColorStop(0.5, `rgba(${goldRgb}, 0.05)`);
      gradC.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = gradC;
      ctx.fillRect(0, 0, width, height);

      // Dual flowing mountain-cloud ink silhouettes along bottom horizon
      const ridges = getRidgeCache(ctx, yang);
      for (let layer = 0; layer < 2; layer += 1) {
        ctx.save();
        ctx.beginPath();
        const baseOffset = layer === 0 ? 102 : 58;
        const speedMult = layer === 0 ? 0.24 : -0.32;
        const freqA = layer === 0 ? 0.0038 : 0.0052;
        const ampA = layer === 0 ? 30 : 20;
        const phaseB = -timeSec * 0.18 + layer * 1.8;
        const phaseA = timeSec * speedMult;
        ctx.moveTo(0, height);
        for (let x = 0; x <= width; x += 26) {
          const wave = Math.sin(x * freqA + phaseA) * ampA + Math.cos(x * 0.0086 + phaseB) * 14;
          ctx.lineTo(x, height - baseOffset + wave);
        }
        ctx.lineTo(width, height);
        ctx.closePath();

        ctx.fillStyle = layer === 0 ? ridges.grad0 : ridges.grad1;
        ctx.fill();

        ctx.beginPath();
        for (let x = 0; x <= width; x += 26) {
          const wave = Math.sin(x * freqA + phaseA) * ampA + Math.cos(x * 0.0086 + phaseB) * 14;
          if (x === 0) ctx.moveTo(x, height - baseOffset + wave);
          else ctx.lineTo(x, height - baseOffset + wave);
        }
        ctx.strokeStyle =
          layer === 0
            ? `rgba(${goldRgb}, ${yang ? 0.24 : 0.18})`
            : `rgba(${jadeRgb}, ${yang ? 0.2 : 0.16})`;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }
    };

    const drawMote = (ctx: CanvasRenderingContext2D, mote: SpiritMote, yang: boolean) => {
      const pulse = (mote.foreground ? 0.3 : 0.26) + (Math.sin(mote.phase * 1.4) + 1) * 0.28;
      const rgb = yang
        ? mote.hue === 'gold'
          ? '168, 120, 38'
          : mote.hue === 'jade'
            ? '43, 104, 86'
            : '172, 48, 34'
        : mote.hue === 'gold'
          ? '242, 208, 134'
          : mote.hue === 'jade'
            ? '116, 198, 170'
            : '234, 114, 92';

      ctx.beginPath();
      ctx.arc(mote.x, mote.y, mote.radius * 2.6, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${rgb}, ${(pulse * (yang ? 0.16 : 0.24)).toFixed(3)})`;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(mote.x, mote.y, mote.radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${rgb}, ${(pulse * (yang ? 0.72 : 1)).toFixed(3)})`;
      ctx.fill();
    };

    const drawFrame = (now: number) => {
      rafId = 0;
      if (document.hidden && !prefersReducedMotion) {
        return;
      }

      const hasActiveFx = bursts.length > 0 || sparks.length > 0;
      if (!prefersReducedMotion && !hasActiveFx && lastRender > 0 && now - lastRender < IDLE_FRAME_INTERVAL_MS) {
        rafId = window.requestAnimationFrame(drawFrame);
        return;
      }
      lastRender = now;
      const dt = Math.min(48, Math.max(0, now - lastTime));
      lastTime = now;

      if (!document.hidden) {
        elapsed += dt;
        const timeSec = elapsed / 1000;
        const yang = isYangTheme();
        const starRgb = yang ? '156, 113, 40' : '245, 218, 158';
        const linkRgb = yang ? '156, 113, 40' : '228, 192, 118';

        bgCtx.clearRect(0, 0, width, height);

        drawFlowingQiMist(bgCtx, timeSec, yang);
        drawLowerAstralWheel(bgCtx, timeSec, yang);

        for (const star of stars) {
          star.x += star.vx;
          star.y += star.vy;
          star.twinkle += 0.026;
          if (star.x < 0) star.x = width;
          if (star.x > width) star.x = 0;
          if (star.y < 0) star.y = height;
          if (star.y > height) star.y = 0;

          const alpha = (yang ? 0.18 : 0.24) + (Math.sin(star.twinkle) + 1) * (yang ? 0.16 : 0.24);
          bgCtx.beginPath();
          bgCtx.arc(star.x, star.y, star.radius, 0, Math.PI * 2);
          bgCtx.fillStyle = `rgba(${starRgb}, ${alpha.toFixed(3)})`;
          bgCtx.fill();

          if (pointer.active) {
            const dist = Math.hypot(star.x - pointer.x, star.y - pointer.y);
            if (dist < 190) {
              const linkAlpha = (1 - dist / 190) * (yang ? 0.3 : 0.36);
              bgCtx.beginPath();
              bgCtx.moveTo(star.x, star.y);
              bgCtx.lineTo(pointer.x, pointer.y);
              bgCtx.strokeStyle = `rgba(${linkRgb}, ${linkAlpha.toFixed(3)})`;
              bgCtx.lineWidth = 0.9;
              bgCtx.stroke();
            }
          }
        }

        for (const mote of motes) {
          mote.phase += mote.speed;
          mote.x += mote.vx + Math.sin(mote.phase) * 0.2;
          mote.y += mote.vy;
          if (mote.y < -18) {
            mote.y = height + 18;
            mote.x = Math.random() * width;
          }
          if (mote.x < -18) mote.x = width + 18;
          if (mote.x > width + 18) mote.x = -18;

          drawMote(bgCtx, mote, yang);
        }

        const needsFxFrame = pointer.active || bursts.length > 0 || sparks.length > 0;
        if (!needsFxFrame) {
          if (fxDirty) {
            fxCtx.clearRect(0, 0, width, height);
            fxDirty = false;
          }
        } else {
          fxCtx.clearRect(0, 0, width, height);
          fxDirty = true;

          if (pointer.active) {
            const haloCanvas = getHaloCanvas(yang);
            fxCtx.drawImage(haloCanvas, pointer.x - 84, pointer.y - 84, 168, 168);
          }

          // Foreground Click Bursts: Bagua Trigram Ring + Counter-Rotating Taiji Yin-Yang Fish
          for (let i = bursts.length - 1; i >= 0; i -= 1) {
            const b = bursts[i];
            b.age += dt;
            const progress = b.age / b.duration;
            if (progress >= 1) {
              bursts.splice(i, 1);
              continue;
            }
            const ease = 1 - Math.pow(1 - progress, 3);
            const alpha = Math.min(1, progress / 0.08) * Math.pow(1 - progress, 1.15);
            const r = 16 + ease * b.maxRadius;
            const isRitual = b.kind === 'ritual';
            const isFav = b.kind === 'favorite';

            const outerRgb = yang
              ? isRitual
                ? '168, 46, 32'
                : '156, 113, 40'
              : isRitual
                ? '248, 224, 166'
                : '235, 200, 128';
            const innerRgb = yang
              ? isFav
                ? '43, 100, 84'
                : '168, 46, 32'
              : isFav
                ? '116, 198, 170'
                : '232, 114, 92';
            const yangFishFill = yang
              ? `rgba(255, 251, 241, ${(alpha * 0.96).toFixed(3)})`
              : `rgba(246, 224, 168, ${(alpha * 0.94).toFixed(3)})`;
            const yinFishFill = yang
              ? `rgba(30, 38, 34, ${(alpha * 0.88).toFixed(3)})`
              : `rgba(12, 18, 22, ${(alpha * 0.92).toFixed(3)})`;

            fxCtx.save();
            fxCtx.translate(b.x, b.y);

            // Soft radial aura flash
            const flash = fxCtx.createRadialGradient(0, 0, 0, 0, 0, r * 1.05);
            flash.addColorStop(0, `rgba(${outerRgb}, ${(alpha * 0.24).toFixed(3)})`);
            flash.addColorStop(0.65, `rgba(${innerRgb}, ${(alpha * 0.08).toFixed(3)})`);
            flash.addColorStop(1, 'rgba(0, 0, 0, 0)');
            fxCtx.fillStyle = flash;
            fxCtx.beginPath();
            fxCtx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
            fxCtx.fill();

            // Outer expanding ripple ring
            fxCtx.beginPath();
            fxCtx.arc(0, 0, r, 0, Math.PI * 2);
            fxCtx.strokeStyle = `rgba(${outerRgb}, ${(alpha * 0.78).toFixed(3)})`;
            fxCtx.lineWidth = isRitual ? 2 : 1.3;
            fxCtx.stroke();

            // Rotating Bagua octagon + 8 Xiantian trigrams
            fxCtx.save();
            fxCtx.rotate(b.rotation + ease * 0.95);

            const octR = r * 0.88;
            fxCtx.beginPath();
            for (let s = 0; s < 8; s += 1) {
              const a = (Math.PI * 2 * s) / 8 + Math.PI / 8;
              const px = Math.cos(a) * octR;
              const py = Math.sin(a) * octR;
              if (s === 0) fxCtx.moveTo(px, py);
              else fxCtx.lineTo(px, py);
            }
            fxCtx.closePath();
            fxCtx.strokeStyle = `rgba(${outerRgb}, ${(alpha * 0.76).toFixed(3)})`;
            fxCtx.lineWidth = isRitual ? 1.4 : 1.1;
            fxCtx.stroke();

            const innerRingR = r * 0.5;
            fxCtx.beginPath();
            fxCtx.arc(0, 0, innerRingR, 0, Math.PI * 2);
            fxCtx.strokeStyle = `rgba(${innerRgb}, ${(alpha * 0.66).toFixed(3)})`;
            fxCtx.lineWidth = 1;
            fxCtx.stroke();

            const yaoHalfW = Math.max(3, r * 0.115);
            const yaoGap = Math.max(1.4, r * 0.032);
            const yaoLineW = Math.max(1.2, Math.min(2.6, r * 0.026));
            fxCtx.strokeStyle = `rgba(${outerRgb}, ${(alpha * 0.9).toFixed(3)})`;
            fxCtx.lineWidth = yaoLineW;
            fxCtx.lineCap = 'round';

            for (let idx = 0; idx < BAGUA_TRIGRAMS.length; idx += 1) {
              const lines = BAGUA_TRIGRAMS[idx];
              const angle = (Math.PI * 2 * idx) / 8;
              fxCtx.save();
              fxCtx.rotate(angle);
              for (let lineIdx = 0; lineIdx < 3; lineIdx += 1) {
                const y = -(r * (0.74 - lineIdx * 0.075));
                fxCtx.beginPath();
                if (lines[lineIdx] === 1) {
                  fxCtx.moveTo(-yaoHalfW, y);
                  fxCtx.lineTo(yaoHalfW, y);
                } else {
                  fxCtx.moveTo(-yaoHalfW, y);
                  fxCtx.lineTo(-yaoGap, y);
                  fxCtx.moveTo(yaoGap, y);
                  fxCtx.lineTo(yaoHalfW, y);
                }
                fxCtx.stroke();
              }
              fxCtx.restore();
            }
            fxCtx.restore();

            // Counter-rotating central Taiji Yin-Yang fish
            const taijiR = r * 0.42;
            fxCtx.save();
            fxCtx.rotate(-b.rotation * 0.65 - ease * 1.45);

            // Base Yin fish disk
            fxCtx.beginPath();
            fxCtx.arc(0, 0, taijiR, 0, Math.PI * 2);
            fxCtx.fillStyle = yinFishFill;
            fxCtx.fill();

            // Yang fish S-curve (right outer arc + bottom inward arc + top outward head)
            fxCtx.beginPath();
            fxCtx.arc(0, 0, taijiR, -Math.PI / 2, Math.PI / 2, false);
            fxCtx.arc(0, taijiR / 2, taijiR / 2, Math.PI / 2, -Math.PI / 2, true);
            fxCtx.arc(0, -taijiR / 2, taijiR / 2, Math.PI / 2, -Math.PI / 2, false);
            fxCtx.closePath();
            fxCtx.fillStyle = yangFishFill;
            fxCtx.fill();

            // Yin eye inside Yang fish head (top) & Yang eye inside Yin fish head (bottom)
            const eyeR = taijiR * 0.16;
            fxCtx.beginPath();
            fxCtx.arc(0, -taijiR / 2, eyeR, 0, Math.PI * 2);
            fxCtx.fillStyle = yinFishFill;
            fxCtx.fill();

            fxCtx.beginPath();
            fxCtx.arc(0, taijiR / 2, eyeR, 0, Math.PI * 2);
            fxCtx.fillStyle = yangFishFill;
            fxCtx.fill();

            // Crisp outer Taiji rim
            fxCtx.beginPath();
            fxCtx.arc(0, 0, taijiR, 0, Math.PI * 2);
            fxCtx.strokeStyle = `rgba(${outerRgb}, ${(alpha * 0.9).toFixed(3)})`;
            fxCtx.lineWidth = isRitual ? 1.5 : 1.2;
            fxCtx.stroke();

            fxCtx.restore();
            fxCtx.restore();
          }

          for (let i = sparks.length - 1; i >= 0; i -= 1) {
            const sp = sparks[i];
            sp.life += dt;
            if (sp.life >= sp.maxLife) {
              sparks.splice(i, 1);
              continue;
            }
            const t = sp.life / sp.maxLife;
            sp.x += sp.vx;
            sp.y += sp.vy;
            sp.vx *= 0.962;
            sp.vy *= 0.962;

            fxCtx.save();
            fxCtx.globalAlpha = 1 - t;
            fxCtx.fillStyle = sp.color;
            fxCtx.beginPath();
            const sz = sp.size * (1 - t * 0.4);
            fxCtx.moveTo(sp.x, sp.y - sz * 1.5);
            fxCtx.lineTo(sp.x + sz, sp.y);
            fxCtx.lineTo(sp.x, sp.y + sz * 1.5);
            fxCtx.lineTo(sp.x - sz, sp.y);
            fxCtx.closePath();
            fxCtx.fill();
            fxCtx.restore();
          }
        }
      }

      if (!prefersReducedMotion && !document.hidden) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const handleVisibilityChange = () => {
      if (prefersReducedMotion) return;
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastTime = performance.now();
        lastRender = 0;
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (prefersReducedMotion) {
      drawFrame(performance.now());
    } else if (!document.hidden) {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (spotlightRafId) window.cancelAnimationFrame(spotlightRafId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', invalidateCardRect);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, []);

  return (
    <>
      <canvas aria-hidden="true" className="daoistAmbientCanvas" ref={ambientRef} />
      <canvas aria-hidden="true" className="daoistFxCanvas" ref={fxRef} />
    </>
  );
}

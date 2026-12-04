import type {
  CarBrandId,
  CrewBadgeVisualStyle,
  CrewDisplayMode,
  CrewFlagId,
  EnterAnimationType,
  ExitAnimationType,
  FreeTextFont,
  FreeTextItem,
  LoopAnimationType,
  OverlayId,
  OverlayRect,
  OverlayStyle,
  RallyStage,
  StudioState,
  TimelineClip,
  TrackPoint,
} from '../types/studio';
import { applyCanvasColorGrade, buildMediaCssFilter } from './canvasFilters';
import { calculateAvgSpeedKmh, extractStageCodeAndName } from './kmlParser';
import { getTotalTimelineDuration, resolveClipAtTime } from './timeline';

export const CANVAS_W = 1080;
export const CANVAS_H = 1920;
export const PREVIEW_SCALE = 0.5;
export const PREVIEW_W = CANVAS_W * PREVIEW_SCALE;
export const PREVIEW_H = CANVAS_H * PREVIEW_SCALE;

export interface RenderFrameOptions {
  backgroundOverride?: 'transparent' | '#00B140' | '#000000';
  mediaMap?: Map<string, HTMLImageElement | HTMLVideoElement>;
  watermarkCanvas?: HTMLCanvasElement | HTMLImageElement | null;
  hideOverlays?: boolean;
  disableBgCache?: boolean;
  previewMode?: boolean;
}

let cachedMediaCanvas: HTMLCanvasElement | null = null;
function getMediaBufferCanvas(): HTMLCanvasElement {
  if (!cachedMediaCanvas) {
    cachedMediaCanvas = document.createElement('canvas');
    cachedMediaCanvas.width = CANVAS_W;
    cachedMediaCanvas.height = CANVAS_H;
  }
  return cachedMediaCanvas;
}

let cachedBgCompositeCanvas: HTMLCanvasElement | null = null;
let cachedBgCompositeKey = '';
function getBgCompositeCanvas(): HTMLCanvasElement {
  if (!cachedBgCompositeCanvas) {
    cachedBgCompositeCanvas = document.createElement('canvas');
    cachedBgCompositeCanvas.width = CANVAS_W;
    cachedBgCompositeCanvas.height = CANVAS_H;
  }
  return cachedBgCompositeCanvas;
}

let cachedPreviewBgCanvas: HTMLCanvasElement | null = null;
let cachedPreviewBgKey = '';
function getPreviewBgCompositeCanvas(): HTMLCanvasElement {
  if (!cachedPreviewBgCanvas) {
    cachedPreviewBgCanvas = document.createElement('canvas');
    cachedPreviewBgCanvas.width = PREVIEW_W;
    cachedPreviewBgCanvas.height = PREVIEW_H;
  }
  return cachedPreviewBgCanvas;
}

let cachedMeasureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (!cachedMeasureCtx && typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    cachedMeasureCtx = c.getContext('2d');
  }
  return cachedMeasureCtx;
}

const FONT_DISPLAY = '"Barlow Condensed", "Plus Jakarta Sans", sans-serif';
const FONT_IMPACT = '"Anton", Impact, "Barlow Condensed", sans-serif';
const FONT_SANS = '"Plus Jakarta Sans", system-ui, sans-serif';
const FONT_MONO = '"JetBrains Mono", monospace';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const words = cleaned.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines;
}

function drawCrispText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  style: OverlayStyle,
  strokeWidth = 3.5
) {
  if (!text) return;
  if (style === 'clean') {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = strokeWidth;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.88)';
    ctx.strokeText(text, x, y);
    ctx.restore();
  }
  ctx.fillText(text, x, y);
}

interface ElementAnimState {
  visibleNow: boolean;
  alpha: number;
  dx: number;
  dy: number;
  line1Dx: number;
  line2Dx: number;
  scaleMul: number;
  rotRad: number;
  wipeProgress: number; // 0..1 for typewriter card wipe
  curtainProgress: number; // 0..1 horizontal center-out curtain
  glitchIntensity: number; // 0..1 RGB chromatic glitch
  visibleChars: number;
  showCursor: boolean;
  extraGlow: number;
}

function computeTimedElementAnimation(
  enterAnim: EnterAnimationType | undefined,
  loopAnim: LoopAnimationType | undefined,
  exitAnim: ExitAnimationType | undefined,
  startTime: number | undefined,
  endTime: number | null | undefined,
  tSec: number,
  durationSec: number,
  fullTextLen: number
): ElementAnimState {
  const effStart = Math.max(0, startTime ?? 0);
  const effEnd =
    endTime !== null && endTime !== undefined
      ? Math.min(durationSec, Math.max(effStart + 0.1, endTime))
      : durationSec;

  if (tSec < effStart || tSec > effEnd) {
    return {
      visibleNow: false,
      alpha: 0,
      dx: 0,
      dy: 0,
      line1Dx: 0,
      line2Dx: 0,
      scaleMul: 1,
      rotRad: 0,
      wipeProgress: 1,
      curtainProgress: 1,
      glitchIntensity: 0,
      visibleChars: fullTextLen,
      showCursor: false,
      extraGlow: 0,
    };
  }

  const localT = tSec - effStart;
  const remainingT = effEnd - tSec;

  let alpha = 1;
  let dx = 0;
  let dy = 0;
  let line1Dx = 0;
  let line2Dx = 0;
  let scaleMul = 1;
  let rotRad = 0;
  let wipeProgress = 1;
  let curtainProgress = 1;
  let glitchIntensity = 0;
  let visibleChars = fullTextLen;
  let showCursor = false;
  let extraGlow = 0;

  // === 1. ENTER ANIMATION ===
  const enter = enterAnim || 'none';
  if (enter === 'neon-flash') {
    const dur = 0.78;
    if (localT < dur) {
      const p = clamp(localT / dur, 0, 1);
      if (p < 0.14) alpha *= 0.15;
      else if (p < 0.28) {
        extraGlow = 26;
      } else if (p < 0.4) alpha *= 0.12;
      else if (p < 0.56) {
        alpha *= 0.95;
        extraGlow = 22;
      } else if (p < 0.68) alpha *= 0.28;
      else {
        extraGlow = 18 * (1 - (p - 0.68) / 0.32);
      }
    }
  } else if (enter === 'slide') {
    const dur = 0.45;
    if (localT < dur) {
      const p = clamp(localT / dur, 0, 1);
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const easeOutBack = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
      dx += (1 - easeOutBack) * -360;
      alpha *= clamp(p * 2.2, 0.15, 1);
    }
  } else if (enter === 'split-slide') {
    const dur = 0.52;
    if (localT < dur) {
      const p = clamp(localT / dur, 0, 1);
      const c1 = 1.45;
      const c3 = c1 + 1;
      const easeOutBack = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
      const offset = (1 - easeOutBack) * 390;
      line1Dx -= offset;
      line2Dx += offset;
      alpha *= clamp(p * 2.4, 0.12, 1);
    }
  } else if (enter === 'shake-hit') {
    const dur = 0.58;
    if (localT < dur) {
      const p = clamp(localT / dur, 0, 1);
      if (p < 0.34) {
        const k = p / 0.34;
        const slam = 1 - Math.pow(1 - k, 3);
        scaleMul *= 2.05 - 1.05 * slam;
        alpha *= clamp(k * 2.8, 0.15, 1);
      } else {
        const k = (p - 0.34) / 0.66;
        const decay = Math.pow(1 - k, 1.8);
        dx += Math.sin(k * Math.PI * 7.5) * 20 * decay;
        dy += Math.cos(k * Math.PI * 5.5) * 14 * decay;
        rotRad += Math.sin(k * Math.PI * 6) * 0.045 * decay;
        scaleMul *= 1 + 0.07 * Math.sin(k * Math.PI * 3) * decay;
      }
    }
  } else if (enter === 'wipe-curtain') {
    const dur = 0.55;
    if (localT < dur) {
      const p = clamp(localT / dur, 0, 1);
      const ease = 1 - Math.pow(1 - p, 3);
      curtainProgress = Math.max(0.03, ease);
      alpha *= clamp(p * 3.5, 0.2, 1);
    }
  } else if (enter === 'glitch') {
    const dur = 0.58;
    if (localT < dur) {
      const p = clamp(localT / dur, 0, 1);
      if (p < 0.86) {
        const step = Math.floor(localT * 30);
        const h1 = Math.sin(step * 12.9898);
        const h2 = Math.cos(step * 78.233);
        const env = 1 - p * 0.85;
        glitchIntensity = clamp(env, 0.15, 1);
        dx += h1 * 18 * env;
        dy += h2 * 7 * env;
        if (Math.abs(h1) > 0.78) alpha *= 0.48;
      }
    }
  } else if (enter === 'bounce') {
    const dur = 0.55;
    if (localT < dur) {
      const p = clamp(localT / dur, 0, 1);
      if (p < 0.45) {
        const k = p / 0.45;
        scaleMul *= 0.18 + 1.04 * (1 - Math.pow(1 - k, 2));
      } else if (p < 0.75) {
        const k = (p - 0.45) / 0.3;
        scaleMul *= 1.22 - 0.3 * Math.sin(k * Math.PI * 0.5);
      } else {
        const k = (p - 0.75) / 0.25;
        scaleMul *= 0.92 + 0.08 * k;
      }
      alpha *= clamp(p * 3, 0.15, 1);
    }
  } else if (enter === 'spin') {
    const dur = 0.55;
    if (localT < dur) {
      const p = clamp(localT / dur, 0, 1);
      const ease = 1 - Math.pow(1 - p, 3);
      rotRad += (1 - ease) * (-Math.PI * 2);
      scaleMul *= 0.2 + 0.8 * ease;
      alpha *= clamp(p * 2.4, 0.15, 1);
    }
  } else if (enter === 'zoom-in') {
    const dur = 0.44;
    if (localT < dur) {
      const p = clamp(localT / dur, 0, 1);
      const ease = 1 - Math.pow(1 - p, 3);
      scaleMul *= 0.35 + 0.65 * ease;
      alpha *= clamp(p * 2.2, 0.15, 1);
    }
  } else if (enter === 'typewriter') {
    const dur = 0.8;
    if (localT < dur) {
      const p = clamp(localT / dur, 0, 1);
      wipeProgress = Math.max(0.06, p);
      visibleChars = Math.max(1, Math.ceil(p * Math.max(1, fullTextLen)));
      showCursor = true;
    }
  }

  // === 2. CONTINUOUS LOOP ANIMATION ===
  const loop = loopAnim || 'none';
  if (loop === 'neon-pulse') {
    const wave = 0.5 + 0.5 * Math.sin(localT * Math.PI * 2.4);
    alpha *= 0.84 + 0.16 * wave;
    extraGlow = Math.max(extraGlow, 10 + 14 * wave);
  } else if (loop === 'pulse') {
    const beat = Math.sin(localT * Math.PI * 2.2);
    scaleMul *= 1 + 0.036 * beat;
  }

  // === 3. EXIT ANIMATION ===
  const exit = exitAnim || 'none';
  if (exit !== 'none') {
    const exitDur = exit === 'flicker-off' || exit === 'glitch-out' ? 0.52 : 0.44;
    if (remainingT < exitDur && effEnd - effStart > exitDur * 0.6) {
      const pOut = clamp(1 - remainingT / exitDur, 0, 1); // 0 -> 1 as exiting
      const easeIn = pOut * pOut * pOut;
      if (exit === 'slide-out') {
        dx += easeIn * 420;
        alpha *= 1 - pOut;
      } else if (exit === 'split-slide-out') {
        line1Dx -= easeIn * 400;
        line2Dx += easeIn * 400;
        alpha *= 1 - pOut;
      } else if (exit === 'wipe-close') {
        curtainProgress = Math.max(0.01, 1 - easeIn);
        alpha *= 1 - pOut * 0.4;
      } else if (exit === 'glitch-out') {
        const step = Math.floor(pOut * 16);
        const h1 = Math.sin(step * 17.13);
        glitchIntensity = Math.max(glitchIntensity, clamp(pOut * 1.15, 0.2, 1));
        dx += h1 * 22 * pOut;
        alpha *= 1 - pOut * 0.92;
      } else if (exit === 'shake-out') {
        dx += Math.sin(pOut * Math.PI * 8) * 16;
        scaleMul *= 1 - 0.72 * easeIn;
        alpha *= 1 - pOut;
      } else if (exit === 'flicker-off') {
        if (pOut < 0.2) alpha *= 0.2;
        else if (pOut < 0.38) {
          alpha *= 0.9;
          extraGlow = 20;
        } else if (pOut < 0.56) alpha *= 0.12;
        else if (pOut < 0.72) alpha *= 0.55;
        else alpha *= clamp(1 - (pOut - 0.72) / 0.28, 0, 1);
      } else if (exit === 'shrink') {
        scaleMul *= 1 - 0.85 * easeIn;
        alpha *= 1 - pOut;
      } else if (exit === 'fade-out') {
        alpha *= 1 - pOut;
      }
    }
  }

  return {
    visibleNow: alpha > 0.01,
    alpha,
    dx,
    dy,
    line1Dx,
    line2Dx,
    scaleMul,
    rotRad,
    wipeProgress,
    curtainProgress,
    glitchIntensity,
    visibleChars,
    showCursor,
    extraGlow,
  };
}

interface StageStatsLayout {
  baseW: number;
  baseH: number;
  lengthLines: string[];
  lengthY: number;
  scheduleLines: string[];
  scheduleY: number;
  barHeight: number;
  statsY: number;
  dividerY: number;
  bottomY: number;
}

function computeStageStatsLayout(
  ctx: CanvasRenderingContext2D | null,
  state: StudioState,
  activeStage: RallyStage | undefined
): StageStatsLayout {
  const baseW = 580;
  const textMaxW = baseW - 72;
  const lengthText = (activeStage?.officialLengthLine || '').trim();
  const scheduleText = (activeStage?.scheduleLine || '').trim();

  let lengthLines: string[] = lengthText ? [lengthText] : [];
  let scheduleLines: string[] = scheduleText ? [scheduleText] : [];

  if (ctx) {
    ctx.save();
    if (lengthText) {
      ctx.font = `800 22px ${FONT_MONO}`;
      lengthLines = wrapTextLines(ctx, lengthText, textMaxW);
    }
    if (scheduleText) {
      ctx.font = `800 23px ${FONT_SANS}`;
      scheduleLines = wrapTextLines(ctx, scheduleText, textMaxW);
    }
    ctx.restore();
  }

  let curY = 66;
  const lengthY = curY;
  if (lengthLines.length > 0) {
    curY += lengthLines.length * 26 + 5;
  }

  const scheduleY = curY;
  if (scheduleLines.length > 0) {
    curY += scheduleLines.length * 28 + 4;
  }

  const hasDetails = lengthLines.length > 0 || scheduleLines.length > 0;
  const barHeight = hasDetails ? Math.max(46, curY - 24) : 40;
  const statsY = hasDetails ? curY + 14 : 78;
  const dividerY = statsY + 68;
  const bottomY = dividerY + 18;
  const showBottomRow = state.stageStats.showTime || state.stageStats.showAvgSpeed;
  const baseH = showBottomRow ? dividerY + 104 : statsY + 84;

  return {
    baseW,
    baseH,
    lengthLines,
    lengthY,
    scheduleLines,
    scheduleY,
    barHeight,
    statsY,
    dividerY,
    bottomY,
  };
}

function computeStageScheduleHeight(state: StudioState): number {
  const list = state.ignoreTransit
    ? state.stages.filter((s) => !s.isIgnoredByDefault)
    : state.stages;
  const count = Math.max(1, Math.min(state.stageSchedule.maxItems || 6, list.length));
  return 58 + count * 48 + 16;
}

function applyCleanTextShadow(ctx: CanvasRenderingContext2D, style: OverlayStyle) {
  if (style === 'clean') {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.94)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 3;
  } else {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }
}

function resetShadow(ctx: CanvasRenderingContext2D) {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

function drawOverlaySurface(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  style: OverlayStyle,
  radius = 24
) {
  if (style !== 'card') return;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = 'rgba(10, 10, 14, 0.80)';
  ctx.fill();
  resetShadow(ctx);

  roundRectPath(ctx, x, y, w, h, radius);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.stroke();
  ctx.restore();
}

function drawMetallicTrophy(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  tier: 'gold' | 'silver' | 'bronze'
) {
  const palette =
    tier === 'gold'
      ? { light: '#FEF08A', mid: '#FACC15', dark: '#B45309' }
      : tier === 'silver'
      ? { light: '#F8FAFC', mid: '#E2E8F0', dark: '#64748B' }
      : { light: '#FDBA74', mid: '#D97706', dark: '#78350F' };

  ctx.save();
  ctx.translate(cx, cy);
  const s = size / 48;
  ctx.scale(s, s);

  const grad = ctx.createLinearGradient(-18, -20, 18, 20);
  grad.addColorStop(0, palette.light);
  grad.addColorStop(0.5, palette.mid);
  grad.addColorStop(1, palette.dark);

  ctx.strokeStyle = grad;
  ctx.fillStyle = grad;
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(-11, -13);
  ctx.bezierCurveTo(-21, -13, -21, 0, -10, 2);
  ctx.moveTo(11, -13);
  ctx.bezierCurveTo(21, -13, 21, 0, 10, 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-12, -17);
  ctx.lineTo(12, -17);
  ctx.lineTo(10, -2);
  ctx.quadraticCurveTo(9, 7, 0, 9);
  ctx.quadraticCurveTo(-9, 7, -10, -2);
  ctx.closePath();
  ctx.fill();

  ctx.fillRect(-2.5, 8, 5, 8);

  ctx.beginPath();
  ctx.moveTo(-10, 16);
  ctx.lineTo(10, 16);
  ctx.lineTo(12, 21);
  ctx.lineTo(-12, 21);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.beginPath();
  ctx.moveTo(-7, -14);
  ctx.lineTo(-3, -14);
  ctx.lineTo(-4, 2);
  ctx.lineTo(-7, 0);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawDefaultMotorsportCrest(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
) {
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  const r = size / 2;

  ctx.beginPath();
  ctx.moveTo(-r * 0.85, -r * 0.85);
  ctx.lineTo(r * 0.85, -r * 0.85);
  ctx.lineTo(r * 0.85, r * 0.25);
  ctx.quadraticCurveTo(0, r * 1.0, 0, r * 1.0);
  ctx.quadraticCurveTo(0, r * 1.0, -r * 0.85, r * 0.25);
  ctx.closePath();
  ctx.fillStyle = '#DC2626';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(-r * 0.42, -r * 0.45);
  ctx.lineTo(r * 0.05, -r * 0.45);
  ctx.lineTo(-r * 0.2, r * 0.42);
  ctx.lineTo(-r * 0.52, r * 0.15);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.beginPath();
  ctx.moveTo(r * 0.16, -r * 0.45);
  ctx.lineTo(r * 0.48, -r * 0.45);
  ctx.lineTo(r * 0.2, r * 0.48);
  ctx.lineTo(-r * 0.06, r * 0.56);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function chamferedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number
) {
  const c = Math.min(cut, w / 3, h / 3);
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

function drawSteeringWheelIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number
) {
  ctx.save();
  ctx.translate(cx, cy);

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, radius, -Math.PI / 2 - 0.32, -Math.PI / 2 + 0.32);
  ctx.strokeStyle = '#DC2626';
  ctx.lineWidth = 3.1;
  ctx.stroke();

  ctx.strokeStyle = '#E4E4E7';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-radius * 0.82, 0);
  ctx.lineTo(radius * 0.82, 0);
  ctx.moveTo(0, 0);
  ctx.lineTo(0, radius * 0.82);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.29, 0, Math.PI * 2);
  ctx.fillStyle = '#DC2626';
  ctx.fill();

  ctx.restore();
}

function drawStopwatchIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number
) {
  ctx.save();
  ctx.translate(cx, cy);

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.92);
  ctx.lineTo(0, -radius * 1.28);
  ctx.moveTo(-radius * 0.28, -radius * 1.28);
  ctx.lineTo(radius * 0.28, -radius * 1.28);
  ctx.moveTo(radius * 0.68, -radius * 0.68);
  ctx.lineTo(radius * 0.96, -radius * 0.96);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, radius * 0.08, radius * 0.88, 0, Math.PI * 2);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, radius * 0.08);
  ctx.lineTo(radius * 0.48, -radius * 0.34);
  ctx.strokeStyle = '#FACC15';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, radius * 0.08, 1.8, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.restore();
}

function drawGpsPinIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  const r = size * 0.45;
  ctx.beginPath();
  ctx.arc(0, -r * 0.35, r, Math.PI * 0.85, Math.PI * 0.15, false);
  ctx.lineTo(0, r * 1.45);
  ctx.closePath();
  ctx.fillStyle = '#FACC15';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -r * 0.35, r * 0.38, 0, Math.PI * 2);
  ctx.fillStyle = '#09090B';
  ctx.fill();
  ctx.restore();
}

function drawDoorPlate(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  carNumber: string,
  bandHeight = 32,
  labelSize = 15,
  numSize = 84
) {
  const cut = Math.min(12, w * 0.12);
  ctx.save();
  resetShadow(ctx);
  chamferedRectPath(ctx, x, y, w, h, cut);
  const plateGrad = ctx.createLinearGradient(x, y, x, y + h);
  plateGrad.addColorStop(0, '#FFFFFF');
  plateGrad.addColorStop(1, '#E4E4E7');
  ctx.fillStyle = plateGrad;
  ctx.fill();

  ctx.save();
  chamferedRectPath(ctx, x, y, w, h, cut);
  ctx.clip();

  const bandGrad = ctx.createLinearGradient(x, y, x + w, y + bandHeight);
  bandGrad.addColorStop(0, '#DC2626');
  bandGrad.addColorStop(1, '#991B1B');
  ctx.fillStyle = bandGrad;
  ctx.fillRect(x, y, w, bandHeight);

  ctx.fillStyle = '#09090B';
  ctx.fillRect(x, y + bandHeight, w, 2.5);

  ctx.fillStyle = 'rgba(24, 24, 27, 0.30)';
  ctx.fillRect(x + 12, y + h - 7, 14, 2);
  ctx.fillRect(x + w - 26, y + h - 7, 14, 2);
  ctx.restore();

  chamferedRectPath(ctx, x, y, w, h, cut);
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  ctx.font = `900 ${labelSize}px ${FONT_SANS}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CAR · Nº', x + w / 2, y + bandHeight / 2 + 0.5);

  ctx.font = `900 ${numSize}px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#09090B';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    truncateText(ctx, carNumber || '00', w - 12),
    x + w / 2,
    y + bandHeight + (h - bandHeight) / 2 + 2
  );
  ctx.restore();
}

function drawMiniFlag(
  ctx: CanvasRenderingContext2D,
  flag: CrewFlagId,
  x: number,
  y: number,
  w: number,
  h: number
) {
  if (!flag || flag === 'none') return;

  ctx.save();
  roundRectPath(ctx, x, y, w, h, 2.5);
  ctx.clip();

  switch (flag) {
    case 'br': {
      ctx.fillStyle = '#009C3B';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#FFDF00';
      ctx.beginPath();
      ctx.moveTo(x + w / 2, y + 2);
      ctx.lineTo(x + w - 2.5, y + h / 2);
      ctx.lineTo(x + w / 2, y + h - 2);
      ctx.lineTo(x + 2.5, y + h / 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#002776';
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, h * 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x + w / 2 - h * 0.24, y + h / 2 - 0.7, h * 0.48, 1.4);
      break;
    }
    case 'rs': {
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#00923F';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w * 0.67, y);
      ctx.lineTo(x, y + h * 0.83);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.moveTo(x + w, y + h);
      ctx.lineTo(x + w * 0.33, y + h);
      ctx.lineTo(x + w, y + h * 0.17);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w * 0.08, h * 0.17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#00923F';
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, h * 0.075, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, h * 0.032, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'ar': {
      ctx.fillStyle = '#74ACDF';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y + h / 3, w, h / 3);
      ctx.fillStyle = '#F6B40E';
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, h * 0.14, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'uy': {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#0038A8';
      const stripeH = h / 9;
      for (let i = 1; i < 9; i += 2) {
        ctx.fillRect(x, y + i * stripeH, w, stripeH);
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y, w * 0.44, h * 0.56);
      ctx.fillStyle = '#FCD116';
      ctx.beginPath();
      ctx.arc(x + w * 0.22, y + h * 0.28, h * 0.14, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'py': {
      ctx.fillStyle = '#D52B1E';
      ctx.fillRect(x, y, w, h / 3);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y + h / 3, w, h / 3);
      ctx.fillStyle = '#0038A8';
      ctx.fillRect(x, y + (2 * h) / 3, w, h / 3);
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, h * 0.12, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'cl': {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y, w, h / 2);
      ctx.fillStyle = '#D52B1E';
      ctx.fillRect(x, y + h / 2, w, h / 2);
      ctx.fillStyle = '#0039A6';
      ctx.fillRect(x, y, w * 0.38, h / 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x + w * 0.19, y + h * 0.25, h * 0.12, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'pt': {
      ctx.fillStyle = '#006600';
      ctx.fillRect(x, y, w * 0.4, h);
      ctx.fillStyle = '#FF0000';
      ctx.fillRect(x + w * 0.4, y, w * 0.6, h);
      ctx.fillStyle = '#FFCC00';
      ctx.beginPath();
      ctx.arc(x + w * 0.4, y + h / 2, h * 0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'it': {
      ctx.fillStyle = '#009246';
      ctx.fillRect(x, y, w / 3, h);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x + w / 3, y, w / 3, h);
      ctx.fillStyle = '#CE2B37';
      ctx.fillRect(x + (2 * w) / 3, y, w / 3, h);
      break;
    }
  }

  ctx.restore();

  ctx.save();
  roundRectPath(ctx, x, y, w, h, 2.5);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.stroke();
  ctx.restore();
}

function drawCarBrandMark(
  ctx: CanvasRenderingContext2D,
  brand: CarBrandId | undefined,
  x: number,
  y: number,
  size: number
) {
  if (!brand || brand === 'none') return;
  ctx.save();
  ctx.translate(x, y);
  const s = size / 32;
  ctx.scale(s, s);

  switch (brand) {
    case 'fiat': {
      ctx.beginPath();
      ctx.arc(16, 16, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#B91C1C';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#E4E4E7';
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 11px ${FONT_DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FIAT', 16, 16.5);
      break;
    }
    case 'peugeot': {
      ctx.beginPath();
      ctx.moveTo(6, 4);
      ctx.lineTo(26, 4);
      ctx.lineTo(26, 17.5);
      ctx.quadraticCurveTo(26, 24, 16, 29);
      ctx.quadraticCurveTo(6, 24, 6, 17.5);
      ctx.closePath();
      ctx.fillStyle = '#18181B';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#E4E4E7';
      ctx.stroke();
      ctx.fillStyle = '#F4F4F5';
      ctx.beginPath();
      ctx.moveTo(12, 22);
      ctx.lineTo(13.5, 15);
      ctx.lineTo(11, 12.5);
      ctx.lineTo(14.5, 9);
      ctx.lineTo(19, 9.5);
      ctx.lineTo(21, 12);
      ctx.lineTo(18, 14);
      ctx.lineTo(19.5, 18);
      ctx.lineTo(17, 22);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'volkswagen': {
      ctx.beginPath();
      ctx.arc(16, 16, 13.5, 0, Math.PI * 2);
      ctx.fillStyle = '#0F172A';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#E4E4E7';
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(9.5, 8);
      ctx.lineTo(16, 21);
      ctx.lineTo(22.5, 8);
      ctx.moveTo(11.5, 23.5);
      ctx.lineTo(16, 14.5);
      ctx.lineTo(20.5, 23.5);
      ctx.stroke();
      break;
    }
    case 'hyundai': {
      ctx.beginPath();
      ctx.ellipse(16, 16, 14, 9.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#0F172A';
      ctx.fill();
      ctx.lineWidth = 2.1;
      ctx.strokeStyle = '#E4E4E7';
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(9.5, 21);
      ctx.lineTo(12.5, 11);
      ctx.moveTo(19.5, 21);
      ctx.lineTo(22.5, 11);
      ctx.moveTo(11, 16.5);
      ctx.quadraticCurveTo(16, 14.5, 21, 15.5);
      ctx.stroke();
      break;
    }
    case 'renault': {
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(16, 3);
      ctx.lineTo(26, 16);
      ctx.lineTo(16, 29);
      ctx.lineTo(6, 16);
      ctx.closePath();
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(16, 8.5);
      ctx.lineTo(21.5, 16);
      ctx.lineTo(16, 23.5);
      ctx.lineTo(10.5, 16);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case 'ford': {
      ctx.beginPath();
      ctx.ellipse(16, 16, 14.2, 9.2, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#1D4ED8';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'italic 900 10.5px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Ford', 16, 16.5);
      break;
    }
    case 'mitsubishi': {
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.moveTo(16, 3);
      ctx.lineTo(20.2, 10.5);
      ctx.lineTo(16, 18);
      ctx.lineTo(11.8, 10.5);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(16, 18);
      ctx.lineTo(24.5, 18);
      ctx.lineTo(28.5, 25.5);
      ctx.lineTo(20, 25.5);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(16, 18);
      ctx.lineTo(7.5, 18);
      ctx.lineTo(3.5, 25.5);
      ctx.lineTo(12, 25.5);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'subaru': {
      ctx.beginPath();
      ctx.ellipse(16, 16, 14, 9.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#1E3A8A';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#E4E4E7';
      ctx.stroke();
      ctx.fillStyle = '#FACC15';
      [
        [10.5, 14.8, 3.4],
        [19, 12, 1.5],
        [23, 14, 1.3],
        [19, 17.5, 1.4],
        [23.5, 18.5, 1.2],
      ].forEach(([sx, sy, sr]) => {
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      });
      break;
    }
    case 'toyota': {
      ctx.strokeStyle = '#E4E4E7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(16, 16, 14, 9.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#DC2626';
      ctx.beginPath();
      ctx.ellipse(16, 16, 4.2, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#E4E4E7';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(16, 12.5, 9, 3.2, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'citroen': {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = '#DC2626';
      ctx.beginPath();
      ctx.moveTo(6.5, 15);
      ctx.lineTo(16, 6.5);
      ctx.lineTo(25.5, 15);
      ctx.stroke();
      ctx.strokeStyle = '#F4F4F5';
      ctx.beginPath();
      ctx.moveTo(6.5, 23.5);
      ctx.lineTo(16, 15);
      ctx.lineTo(25.5, 23.5);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

function fitTextWithoutEllipsis(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontBuilder: (sizePx: number) => string,
  maxPx: number,
  minPx: number
): number {
  let size = maxPx;
  while (size > minPx) {
    ctx.font = fontBuilder(size);
    if (ctx.measureText(text).width <= maxWidth) {
      return size;
    }
    size -= 1;
  }
  ctx.font = fontBuilder(minPx);
  return minPx;
}

function computeCrewBadgeSize(state: StudioState): {
  baseW: number;
  baseH: number;
  hasFooter: boolean;
  visualStyle: CrewBadgeVisualStyle;
  displayMode: CrewDisplayMode;
} {
  const cfg = state.crewBadge;
  const visualStyle: CrewBadgeVisualStyle = cfg.visualStyle || 'classic';
  const displayMode: CrewDisplayMode = cfg.displayMode || 'both';
  const hasFooter = Boolean(cfg.team.trim() || cfg.instagram.trim());

  switch (visualStyle) {
    case 'wrc-strip':
      return {
        baseW: 780,
        baseH: displayMode === 'both' ? 116 : 84,
        hasFooter,
        visualStyle,
        displayMode,
      };
    case 'footer-bar':
      return {
        baseW: 960,
        baseH: 76,
        hasFooter,
        visualStyle,
        displayMode,
      };
    case 'vertical-sport':
      return {
        baseW: 310,
        baseH:
          displayMode === 'both'
            ? hasFooter
              ? 308
              : 278
            : hasFooter
            ? 266
            : 236,
        hasFooter,
        visualStyle,
        displayMode,
      };
    case 'classic':
    default:
      return {
        baseW: 560,
        baseH:
          displayMode === 'both'
            ? hasFooter
              ? 196
              : 168
            : hasFooter
            ? 162
            : 134,
        hasFooter,
        visualStyle,
        displayMode,
      };
  }
}

interface InterviewHeadlineLayout {
  baseW: number;
  baseH: number;
  tag: string;
  tagColor: string;
  tagW: number;
  upperHeadline: string;
  lines: string[];
}

function computeInterviewHeadlineLayout(
  ctx: CanvasRenderingContext2D | null,
  state: StudioState
): InterviewHeadlineLayout {
  const cfg = state.interviewHeadline || {
    tag: 'ENTREVISTA',
    tagColor: '#DC2626',
    headline: 'PILOTO ANDERSON GRAEFF PROJETA PRÓXIMA ESPECIAL',
  };
  const baseW = 760;
  const tag = (cfg.tag || 'ENTREVISTA').trim().toUpperCase() || 'ENTREVISTA';
  const tagColor = cfg.tagColor || '#DC2626';
  const upperHeadline =
    (cfg.headline || 'PILOTO ANDERSON GRAEFF PROJETA PRÓXIMA ESPECIAL').trim().toUpperCase() ||
    'MANCHETE DE ENTREVISTA';

  let tagW = 190;
  let lines: string[] = [upperHeadline];
  const textMaxW = baseW - 56;

  if (ctx) {
    ctx.save();
    ctx.font = `900 22px ${FONT_DISPLAY}`;
    tagW = clamp(Math.ceil(ctx.measureText(tag).width + 44), 130, baseW - 60);

    ctx.font = `900 36px ${FONT_DISPLAY}`;
    lines = wrapTextLines(ctx, upperHeadline, textMaxW);
    ctx.restore();
  }

  const shownLines = lines.slice(0, 3);
  const lineH = 42;
  const tabH = 36;
  const bodyPadY = 18;
  const baseH = tabH + bodyPadY * 2 + Math.max(1, shownLines.length) * lineH;

  return {
    baseW,
    baseH,
    tag,
    tagColor,
    tagW,
    upperHeadline: shownLines.join(' '),
    lines: shownLines,
  };
}

const projectedPointsCache = new WeakMap<
  TrackPoint[],
  Map<string, Array<{ x: number; y: number; distKm: number }>>
>();

function projectPointsToBox(
  points: TrackPoint[],
  bounds: { minLat: number; maxLat: number; minLon: number; maxLon: number },
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): Array<{ x: number; y: number; distKm: number }> {
  const key = `${bounds.minLat.toFixed(6)},${bounds.maxLat.toFixed(6)},${bounds.minLon.toFixed(
    6
  )},${bounds.maxLon.toFixed(6)}|${boxX.toFixed(1)},${boxY.toFixed(1)},${boxW.toFixed(
    1
  )},${boxH.toFixed(1)}`;
  let innerMap = projectedPointsCache.get(points);
  if (innerMap) {
    const cached = innerMap.get(key);
    if (cached) return cached;
  } else {
    innerMap = new Map();
    projectedPointsCache.set(points, innerMap);
  }

  const avgLatRad = (((bounds.minLat + bounds.maxLat) / 2) * Math.PI) / 180;
  const lonScale = Math.cos(avgLatRad);

  const rawW = Math.max((bounds.maxLon - bounds.minLon) * lonScale, 1e-6);
  const rawH = Math.max(bounds.maxLat - bounds.minLat, 1e-6);

  const scale = Math.min(boxW / rawW, boxH / rawH);
  const drawnW = rawW * scale;
  const drawnH = rawH * scale;
  const offsetX = boxX + (boxW - drawnW) / 2;
  const offsetY = boxY + (boxH - drawnH) / 2;

  const projected = points.map((p) => {
    const nx = (p.lon - bounds.minLon) * lonScale;
    const ny = bounds.maxLat - p.lat;
    return {
      x: offsetX + nx * scale,
      y: offsetY + ny * scale,
      distKm: p.distKm,
    };
  });

  if (innerMap.size >= 8) {
    const firstKey = innerMap.keys().next().value;
    if (firstKey !== undefined) innerMap.delete(firstKey);
  }
  innerMap.set(key, projected);
  return projected;
}

function getInterpolatedPointAtProgress(
  projected: Array<{ x: number; y: number; distKm: number }>,
  progress: number
): { slice: Array<{ x: number; y: number }>; head: { x: number; y: number } } {
  if (projected.length === 0) {
    return { slice: [], head: { x: 0, y: 0 } };
  }
  if (projected.length === 1 || progress <= 0) {
    return { slice: [projected[0]], head: projected[0] };
  }
  if (progress >= 1) {
    return { slice: projected, head: projected[projected.length - 1] };
  }

  const totalDist = projected[projected.length - 1].distKm;
  if (totalDist <= 0) {
    const exactIdx = progress * (projected.length - 1);
    const i = Math.floor(exactIdx);
    const f = exactIdx - i;
    const a = projected[i];
    const b = projected[Math.min(i + 1, projected.length - 1)];
    const head = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    return { slice: [...projected.slice(0, i + 1), head], head };
  }

  const targetDist = totalDist * progress;
  let segIdx = 0;
  while (segIdx < projected.length - 2 && projected[segIdx + 1].distKm < targetDist) {
    segIdx++;
  }
  const a = projected[segIdx];
  const b = projected[segIdx + 1];
  const segLen = Math.max(b.distKm - a.distKm, 1e-6);
  const f = clamp((targetDist - a.distKm) / segLen, 0, 1);
  const head = {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
  };
  return {
    slice: [...projected.slice(0, segIdx + 1), head],
    head,
  };
}

function getElevationAtProgress(points: TrackPoint[], progress: number): number {
  if (points.length === 0) return 0;
  const totalDist = points[points.length - 1].distKm;
  if (totalDist <= 0) {
    const idx = Math.round(progress * (points.length - 1));
    return points[idx]?.ele ?? 0;
  }
  const targetDist = totalDist * progress;
  let segIdx = 0;
  while (segIdx < points.length - 2 && points[segIdx + 1].distKm < targetDist) {
    segIdx++;
  }
  const a = points[segIdx];
  const b = points[segIdx + 1];
  const eleA = a.ele ?? 0;
  const eleB = b.ele ?? eleA;
  const segLen = Math.max(b.distKm - a.distKm, 1e-6);
  const f = clamp((targetDist - a.distKm) / segLen, 0, 1);
  return eleA + (eleB - eleA) * f;
}

function drawTrackTraceInBox(
  ctx: CanvasRenderingContext2D,
  stage: RallyStage,
  state: StudioState,
  progress: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  isCleanBg: boolean,
  lineColor: string,
  lineThickness: number,
  neonGlow: number,
  showOtherStages: boolean
) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;

  for (const pt of stage.points) {
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lon < minLon) minLon = pt.lon;
    if (pt.lon > maxLon) maxLon = pt.lon;
  }
  const bounds = { minLat, maxLat, minLon, maxLon };

  if (showOtherStages) {
    const otherStages = state.stages.filter(
      (s) => s.id !== stage.id && (!state.ignoreTransit || !s.isIgnoredByDefault)
    );
    for (const other of otherStages) {
      if (other.points.length < 2) continue;
      const projOther = projectPointsToBox(other.points, bounds, boxX, boxY, boxW, boxH);
      ctx.save();
      ctx.beginPath();
      projOther.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = Math.max(2.5, lineThickness * 0.5);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }
  }

  const projectedActive = projectPointsToBox(stage.points, bounds, boxX, boxY, boxW, boxH);

  ctx.save();
  if (isCleanBg) {
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 12;
  }
  ctx.beginPath();
  projectedActive.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = lineThickness;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();

  const startPt = projectedActive[0];
  const endPt = projectedActive[projectedActive.length - 1];

  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.arc(startPt.x, startPt.y, Math.max(5, lineThickness * 0.65), 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(endPt.x, endPt.y, Math.max(5.5, lineThickness * 0.72), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  const { slice, head } = getInterpolatedPointAtProgress(projectedActive, progress);
  if (slice.length >= 2) {
    ctx.save();
    ctx.shadowColor = lineColor;
    ctx.shadowBlur = neonGlow * 1.8;
    ctx.beginPath();
    slice.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = lineThickness;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    resetShadow(ctx);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = Math.max(1.5, lineThickness * 0.28);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  const haloR = Math.max(16, lineThickness * 2.4 + neonGlow * 0.45);
  const tipGrad = ctx.createRadialGradient(head.x, head.y, 1, head.x, head.y, haloR);
  tipGrad.addColorStop(0, '#FFFFFF');
  tipGrad.addColorStop(0.32, lineColor);
  tipGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = tipGrad;
  ctx.beginPath();
  ctx.arc(head.x, head.y, haloR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(head.x, head.y, Math.max(5.5, lineThickness * 0.78), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function getFreeTextFontFamily(font: FreeTextFont): string {
  switch (font) {
    case 'impact':
      return FONT_IMPACT;
    case 'modern':
      return FONT_SANS;
    case 'condensed':
    default:
      return FONT_DISPLAY;
  }
}

interface FreeTextMetrics {
  baseW: number;
  baseH: number;
  fontStr1: string;
  fontStr2: string;
  fontSize1: number;
  fontSize2: number;
  lineGap: number;
  padX: number;
  padY: number;
  line1Content: string;
  line2Content: string;
  isTwoLine: boolean;
}

function getFreeTextMetrics(
  ctx: CanvasRenderingContext2D | null,
  item: FreeTextItem
): FreeTextMetrics {
  const isTwoLine = item.layoutMode === 'two-line';
  const line1Content = item.text.trim() || (isTwoLine ? 'PÉ EMBAIXO' : 'TEXTO RALLY');
  const line2Content = (item.subtitleText ?? '').trim() || 'SS2 • CURVA DE ALTA';

  const family = getFreeTextFontFamily(item.font);
  const baseFontSize = item.font === 'impact' ? 68 : item.font === 'condensed' ? 72 : 56;
  const line1Mul = isTwoLine ? clamp(item.line1Scale ?? 1.2, 1.0, 1.5) : 1;
  const line2Mul = clamp(item.line2Scale ?? 0.65, 0.5, 0.85);

  const fontSize1 = Math.round(baseFontSize * line1Mul);
  const fontSize2 = Math.round(baseFontSize * line2Mul);
  const weight1 = item.font === 'impact' ? 400 : 900;
  const weight2 = item.font === 'impact' ? 400 : 800;

  const fontStr1 = `${weight1} ${fontSize1}px ${family}`;
  const fontStr2 = `${weight2} ${fontSize2}px ${family}`;

  let textW1 = line1Content.length * fontSize1 * 0.54;
  let textW2 = isTwoLine ? line2Content.length * fontSize2 * 0.54 : 0;
  if (ctx) {
    ctx.save();
    ctx.font = fontStr1;
    textW1 = ctx.measureText(line1Content).width;
    if (isTwoLine) {
      ctx.font = fontStr2;
      textW2 = ctx.measureText(line2Content).width;
    }
    ctx.restore();
  }

  const maxTextW = isTwoLine ? Math.max(textW1, textW2) : textW1;
  const lineGap = isTwoLine ? Math.round(fontSize2 * 0.24) : 0;
  const padX = item.style === 'clean-outline' ? 28 : 42;
  const padY = item.style === 'clean-outline' ? 16 : 22;
  const baseW = Math.min(1000, Math.max(200, maxTextW + padX * 2));
  const baseH = isTwoLine
    ? fontSize1 + lineGap + fontSize2 + padY * 2
    : fontSize1 + padY * 2;

  return {
    baseW,
    baseH,
    fontStr1,
    fontStr2,
    fontSize1,
    fontSize2,
    lineGap,
    padX,
    padY,
    line1Content,
    line2Content,
    isTwoLine,
  };
}

function drawClipMediaToContext(
  targetCtx: CanvasRenderingContext2D,
  mediaObj: HTMLImageElement | HTMLVideoElement,
  clip: TimelineClip,
  clipProgress: number,
  alpha = 1,
  extra?: { offsetX?: number; offsetY?: number; extraZoom?: number }
) {
  const srcW =
    mediaObj instanceof HTMLVideoElement ? mediaObj.videoWidth : mediaObj.naturalWidth;
  const srcH =
    mediaObj instanceof HTMLVideoElement ? mediaObj.videoHeight : mediaObj.naturalHeight;
  if (srcW <= 0 || srcH <= 0) return;

  const baseScale = Math.max(CANVAS_W / srcW, CANVAS_H / srcH);
  const kbMultiplier =
    clip.type === 'image' && clip.kenBurns ? 1 + 0.12 * clipProgress : 1;
  const totalZoom = clamp(clip.zoom, 1, 3) * kbMultiplier * (extra?.extraZoom ?? 1);

  const drawW = srcW * baseScale * totalZoom;
  const drawH = srcH * baseScale * totalZoom;

  const extraW = Math.max(0, (drawW - CANVAS_W) / 2);
  const extraH = Math.max(0, (drawH - CANVAS_H) / 2);

  const maxPanX = Math.max(extraW, CANVAS_W * 0.25 * (totalZoom - 1 + 0.25));
  const maxPanY = Math.max(extraH, CANVAS_H * 0.25 * (totalZoom - 1 + 0.25));

  const drawX = (CANVAS_W - drawW) / 2 + clip.panX * maxPanX + (extra?.offsetX ?? 0);
  const drawY = (CANVAS_H - drawH) / 2 + clip.panY * maxPanY + (extra?.offsetY ?? 0);

  targetCtx.save();
  targetCtx.globalAlpha = clamp(alpha, 0, 1);
  targetCtx.drawImage(mediaObj, drawX, drawY, drawW, drawH);
  targetCtx.restore();
}

function easeInOutCubic(p: number): number {
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

export function renderStudioFrame(
  ctx: CanvasRenderingContext2D,
  state: StudioState,
  currentTimeSec: number,
  mediaEl: HTMLImageElement | HTMLVideoElement | null,
  logoEl: HTMLImageElement | null,
  options?: RenderFrameOptions
): OverlayRect[] {
  const duration = Math.max(getTotalTimelineDuration(state), 0.1);
  const progress = clamp(currentTimeSec / duration, 0, 1);

  const bgOverride = options?.backgroundOverride;
  const isTransparentPreview =
    bgOverride === 'transparent' || (!bgOverride && state.media.backgroundMode === 'transparent');
  const isSolidVideoOverlay = bgOverride === '#00B140' || bgOverride === '#000000';

  // 1. Background Clear / Base + Cached Media & Filter Pass (for 60 FPS mobile dragging)
  ctx.save();
  if (isTransparentPreview) {
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  } else if (isSolidVideoOverlay && bgOverride) {
    ctx.fillStyle = bgOverride;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  } else {
    const resolved = resolveClipAtTime(state.clips, currentTimeSec);
    const filterId = state.media.visualFilter || 'original';
    const intensity = state.media.filterIntensity ?? 1;
    const cssFilter = buildMediaCssFilter(
      filterId,
      intensity,
      state.media.brightness,
      state.media.contrast
    );
    const isPreviewMode = Boolean(options?.previewMode);
    const needsIsolatedGrade = !isPreviewMode && filterId !== 'original' && intensity > 0.005;

    const getMediaSignature = (m: HTMLImageElement | HTMLVideoElement | null | undefined) => {
      if (!m) return 'none';
      if (m instanceof HTMLVideoElement) {
        return `v:${m.currentTime.toFixed(3)}:${m.readyState}:${m.videoWidth}x${m.videoHeight}`;
      }
      return `i:${m.complete}:${m.naturalWidth}x${m.naturalHeight}`;
    };

    const curMedia = resolved
      ? options?.mediaMap?.get(resolved.segment.clip.id) ??
        options?.mediaMap?.get(resolved.segment.clip.src) ??
        mediaEl
      : mediaEl;
    const prevMedia = resolved?.prevSegment
      ? options?.mediaMap?.get(resolved.prevSegment.clip.id) ??
        options?.mediaMap?.get(resolved.prevSegment.clip.src)
      : undefined;

    const localProg = resolved
      ? clamp(resolved.localTime / Math.max(0.1, resolved.segment.durationSec), 0, 1)
      : progress;

    const canUseBgCache = !options?.disableBgCache && typeof document !== 'undefined';
    let bgKey = '';
    if (canUseBgCache) {
      if (resolved) {
        const c = resolved.segment.clip;
        const trSig =
          resolved.transitionType !== 'cut'
            ? `${resolved.transitionType}:${resolved.transitionProgress.toFixed(3)}:${
                resolved.prevSegment?.clip.id || ''
              }:${getMediaSignature(prevMedia)}`
            : 'cut';
        const kbSig = c.type === 'image' && c.kenBurns ? localProg.toFixed(4) : '0';
        bgKey = [
          isPreviewMode ? 'p' : 'f',
          c.id,
          c.panX.toFixed(4),
          c.panY.toFixed(4),
          c.zoom.toFixed(4),
          kbSig,
          getMediaSignature(curMedia),
          trSig,
          resolved.flashAlpha.toFixed(3),
          cssFilter,
          filterId,
          intensity.toFixed(2),
          state.media.vignette.toFixed(3),
        ].join('|');
      } else {
        bgKey = `${isPreviewMode ? 'p' : 'f'}|fallback|${getMediaSignature(
          mediaEl
        )}|${cssFilter}|${filterId}|${intensity.toFixed(2)}|${state.media.vignette.toFixed(3)}`;
      }
    }

    const activeBgCanvas = isPreviewMode ? cachedPreviewBgCanvas : cachedBgCompositeCanvas;
    const activeBgKey = isPreviewMode ? cachedPreviewBgKey : cachedBgCompositeKey;

    if (canUseBgCache && activeBgCanvas && activeBgKey === bgKey) {
      ctx.drawImage(activeBgCanvas, 0, 0, CANVAS_W, CANVAS_H);
    } else {
      const bgTargetCanvas = canUseBgCache
        ? isPreviewMode
          ? getPreviewBgCompositeCanvas()
          : getBgCompositeCanvas()
        : null;
      const bgTargetCtx = bgTargetCanvas ? bgTargetCanvas.getContext('2d') : null;
      if (bgTargetCtx && isPreviewMode) {
        bgTargetCtx.setTransform(PREVIEW_SCALE, 0, 0, PREVIEW_SCALE, 0, 0);
      }
      const targetCtx = bgTargetCtx ?? ctx;

      targetCtx.save();
      targetCtx.fillStyle = '#09090B';
      targetCtx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      if (resolved) {
        const { segment, prevSegment, transitionType, transitionProgress, flashAlpha } = resolved;
        const curClip = segment.clip;
        // In preview mode or when no multi-pass color grade is needed, draw directly with GPU ctx.filter (0 offscreen blits)
        const bufCanvas = needsIsolatedGrade ? getMediaBufferCanvas() : null;
        const bctx = bufCanvas ? bufCanvas.getContext('2d') : targetCtx;

        if (bctx) {
          bctx.save();
          if (bufCanvas) {
            bctx.fillStyle = '#09090B';
            bctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          }
          if ('filter' in bctx) {
            bctx.filter = cssFilter;
          }

          if (transitionType === 'whip-pan') {
            const e = easeInOutCubic(transitionProgress);
            const blurPeak = Math.sin(transitionProgress * Math.PI);
            if (prevSegment && prevMedia) {
              const outX = -e * CANVAS_W;
              drawClipMediaToContext(bctx, prevMedia, prevSegment.clip, 1, 1, { offsetX: outX });
              if (blurPeak > 0.08) {
                drawClipMediaToContext(bctx, prevMedia, prevSegment.clip, 1, 0.35 * blurPeak, {
                  offsetX: outX - 38 * blurPeak,
                });
              }
            }
            if (curMedia) {
              const inX = (1 - e) * CANVAS_W;
              drawClipMediaToContext(bctx, curMedia, curClip, localProg, 1, { offsetX: inX });
              if (blurPeak > 0.08) {
                drawClipMediaToContext(bctx, curMedia, curClip, localProg, 0.35 * blurPeak, {
                  offsetX: inX + 38 * blurPeak,
                });
              }
            }
          } else if (transitionType === 'zoom-through') {
            const p = transitionProgress;
            if (prevSegment && prevMedia) {
              const prevZoom = 1 + 0.9 * (p * p);
              const prevAlpha = clamp(1 - p * 1.15, 0, 1);
              drawClipMediaToContext(bctx, prevMedia, prevSegment.clip, 1, prevAlpha, {
                extraZoom: prevZoom,
              });
            }
            if (curMedia) {
              const curEase = 1 - Math.pow(1 - p, 3);
              const curZoom = 1.52 - 0.52 * curEase;
              const curAlpha = clamp(p * 1.4, 0, 1);
              drawClipMediaToContext(bctx, curMedia, curClip, localProg, curAlpha, {
                extraZoom: curZoom,
              });
            }
          } else if (transitionType === 'racing-wipe') {
            const e = easeInOutCubic(transitionProgress);
            if (prevSegment && prevMedia) {
              drawClipMediaToContext(bctx, prevMedia, prevSegment.clip, 1, 1);
            }
            const skew = 260;
            const xTop = -40 + e * (CANVAS_W + skew + 80);
            const xBot = xTop - skew;

            if (curMedia) {
              bctx.save();
              bctx.beginPath();
              bctx.moveTo(0, 0);
              bctx.lineTo(xTop, 0);
              bctx.lineTo(xBot, CANVAS_H);
              bctx.lineTo(0, CANVAS_H);
              bctx.closePath();
              bctx.clip();
              drawClipMediaToContext(bctx, curMedia, curClip, localProg, 1);
              bctx.restore();
            }

            bctx.save();
            bctx.filter = 'none';
            bctx.beginPath();
            bctx.moveTo(xTop - 36, 0);
            bctx.lineTo(xTop + 28, 0);
            bctx.lineTo(xBot + 28, CANVAS_H);
            bctx.lineTo(xBot - 36, CANVAS_H);
            bctx.closePath();
            bctx.fillStyle = '#DC2626';
            bctx.fill();

            bctx.beginPath();
            bctx.moveTo(xTop + 28, 0);
            bctx.lineTo(xTop + 42, 0);
            bctx.lineTo(xBot + 42, CANVAS_H);
            bctx.lineTo(xBot + 28, CANVAS_H);
            bctx.closePath();
            bctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
            bctx.fill();
            bctx.restore();
          } else if (transitionType === 'fade') {
            if (prevSegment && prevMedia && transitionProgress < 0.5) {
              drawClipMediaToContext(
                bctx,
                prevMedia,
                prevSegment.clip,
                1,
                1 - transitionProgress * 2
              );
            } else if (curMedia) {
              const inAlpha = prevSegment
                ? clamp((transitionProgress - 0.5) * 2, 0, 1)
                : transitionProgress;
              drawClipMediaToContext(bctx, curMedia, curClip, localProg, inAlpha);
            }
          } else {
            if (curMedia) {
              drawClipMediaToContext(bctx, curMedia, curClip, localProg, 1);
            }
          }

          if ('filter' in bctx) {
            bctx.filter = 'none';
          }
          bctx.restore();

          if (bufCanvas) {
            if (needsIsolatedGrade) {
              applyCanvasColorGrade(bctx, CANVAS_W, CANVAS_H, filterId, intensity);
            }
            targetCtx.drawImage(bufCanvas, 0, 0, CANVAS_W, CANVAS_H);
          }
        }

        if (flashAlpha > 0.01) {
          targetCtx.save();
          targetCtx.fillStyle = `rgba(255, 255, 255, ${flashAlpha.toFixed(3)})`;
          targetCtx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          targetCtx.restore();
        }
      } else if (mediaEl) {
        targetCtx.save();
        if ('filter' in targetCtx) targetCtx.filter = cssFilter;
        const fallbackClip: TimelineClip = {
          id: 'fallback',
          type: mediaEl instanceof HTMLVideoElement ? 'video' : 'image',
          src: '',
          fileName: '',
          rawDuration: duration,
          trimStart: 0,
          trimEnd: duration,
          speed: 1,
          transitionIn: 'cut',
          volume: 1,
          panX: 0,
          panY: 0,
          zoom: 1,
          kenBurns: false,
        };
        drawClipMediaToContext(targetCtx, mediaEl, fallbackClip, progress, 1);
        targetCtx.restore();
      }

      // Vignette (GPU radial gradient)
      if (state.media.vignette > 0.01) {
        const vigGrad = targetCtx.createRadialGradient(
          CANVAS_W / 2,
          CANVAS_H / 2,
          CANVAS_W * 0.26,
          CANVAS_W / 2,
          CANVAS_H / 2,
          CANVAS_H * 0.72
        );
        vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vigGrad.addColorStop(1, `rgba(0, 0, 0, ${(state.media.vignette * 0.88).toFixed(3)})`);
        targetCtx.fillStyle = vigGrad;
        targetCtx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      }

      targetCtx.restore();

      if (bgTargetCanvas && bgTargetCtx) {
        if (isPreviewMode) {
          cachedPreviewBgKey = bgKey;
        } else {
          cachedBgCompositeKey = bgKey;
        }
        ctx.drawImage(bgTargetCanvas, 0, 0, CANVAS_W, CANVAS_H);
      }
    }
  }

  if (options?.hideOverlays) {
    ctx.restore();
    return [];
  }

  const activeStage: RallyStage | undefined =
    state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];

  const rects: OverlayRect[] = [];

  const placeOverlay = (
    id: OverlayId,
    baseW: number,
    baseH: number,
    drawFn: (w: number, h: number, anim: ElementAnimState) => void,
    opts?: { fullTextLen?: number; skipWipeClip?: boolean }
  ) => {
    const tr = state.overlays[id];
    if (!tr || !tr.visible) return;
    const anim = computeTimedElementAnimation(
      tr.enterAnimation,
      tr.loopAnimation,
      tr.exitAnimation,
      tr.startTime,
      tr.endTime,
      currentTimeSec,
      duration,
      opts?.fullTextLen ?? 20
    );
    if (!anim.visibleNow || anim.alpha <= 0.01) return;

    const effScale = tr.scale * anim.scaleMul;
    const cx = tr.x * CANVAS_W + anim.dx + anim.line1Dx * 0.65;
    const cy = tr.y * CANVAS_H + anim.dy;

    ctx.save();
    ctx.globalAlpha = anim.alpha;
    ctx.translate(cx, cy);
    if (anim.rotRad !== 0) ctx.rotate(anim.rotRad);
    ctx.scale(effScale, effScale);
    ctx.translate(-baseW / 2, -baseH / 2);

    if (!opts?.skipWipeClip && anim.wipeProgress < 0.999) {
      ctx.beginPath();
      ctx.rect(0, 0, baseW * anim.wipeProgress, baseH);
      ctx.clip();
    }
    if (anim.curtainProgress < 0.999) {
      const cw = baseW * anim.curtainProgress;
      ctx.beginPath();
      ctx.rect((baseW - cw) / 2, -20, cw, baseH + 40);
      ctx.clip();
    }

    if (anim.extraGlow > 0) {
      ctx.shadowColor = 'rgba(220, 38, 38, 0.75)';
      ctx.shadowBlur = anim.extraGlow;
    }

    drawFn(baseW, baseH, anim);
    ctx.restore();

    rects.push({
      kind: 'overlay',
      id,
      x: tr.x * CANVAS_W - (baseW * tr.scale) / 2,
      y: tr.y * CANVAS_H - (baseH * tr.scale) / 2,
      width: baseW * tr.scale,
      height: baseH * tr.scale,
    });
  };

  // === OVERLAY 1: EVENT HEADER & LOGO ===
  placeOverlay('eventHeader', 940, 134, (w, h) => {
    const cfg = state.eventHeader;
    const style = state.overlays.eventHeader.bgStyle;
    drawOverlaySurface(ctx, 0, 0, w, h, style, 22);

    ctx.save();
    applyCleanTextShadow(ctx, style);

    let textStartX = 28;
    if (cfg.showLogo) {
      const logoBox = 84;
      const logoX = 24;
      const logoY = (h - logoBox) / 2;
      if (logoEl && logoEl.naturalWidth > 0) {
        const aspect = logoEl.naturalWidth / logoEl.naturalHeight;
        let lw = logoBox;
        let lh = logoBox;
        if (aspect > 1) lh = logoBox / aspect;
        else lw = logoBox * aspect;
        ctx.drawImage(
          logoEl,
          logoX + (logoBox - lw) / 2,
          logoY + (logoBox - lh) / 2,
          lw,
          lh
        );
      } else {
        drawDefaultMotorsportCrest(ctx, logoX, logoY, logoBox);
      }
      textStartX = logoX + logoBox + 22;
    }

    const availW = w - textStartX - 28;

    ctx.fillStyle = '#DC2626';
    ctx.fillRect(textStartX, 24, 52, 6);

    ctx.font = `900 48px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'top';
    drawCrispText(
      ctx,
      truncateText(ctx, cfg.title || 'CAMPEONATO DE RALLY', availW),
      textStartX,
      36,
      style,
      4
    );

    ctx.font = `800 28px ${FONT_SANS}`;
    ctx.fillStyle = '#F4F4F5';
    drawCrispText(
      ctx,
      truncateText(ctx, cfg.subtitle || 'Etapa Oficial', availW),
      textStartX,
      88,
      style,
      3.5
    );

    ctx.restore();
  });

  // === OVERLAY 2: MINIMAPA ANIMADO DA PISTA ===
  if (activeStage && activeStage.points.length >= 2) {
    placeOverlay('minimap', 450, 450, (w, h) => {
      const cfg = state.minimap;
      const style = state.overlays.minimap.bgStyle;
      drawOverlaySurface(ctx, 0, 0, w, h, style, 28);

      const pad = 42;
      ctx.save();
      roundRectPath(ctx, 10, 10, w - 20, h - 20, 20);
      ctx.clip();

      drawTrackTraceInBox(
        ctx,
        activeStage,
        state,
        progress,
        pad,
        pad,
        w - pad * 2,
        h - pad * 2,
        style === 'clean',
        cfg.color,
        cfg.thickness,
        cfg.neonGlow,
        cfg.showOtherStages
      );

      ctx.restore();
    });
  }

  // === OVERLAY 3: STAGE STATS ===
  if (activeStage) {
    const sc = state.stageStats;
    const showBottomRow = sc.showTime || sc.showAvgSpeed;
    const layout = computeStageStatsLayout(ctx, state, activeStage);

    placeOverlay('stageStats', layout.baseW, layout.baseH, (w) => {
      const style = state.overlays.stageStats.bgStyle;
      drawOverlaySurface(ctx, 0, 0, w, layout.baseH, style, 22);

      ctx.save();
      applyCleanTextShadow(ctx, style);

      ctx.fillStyle = '#DC2626';
      ctx.fillRect(26, 24, 7, layout.barHeight);

      ctx.font = `900 38px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'top';
      drawCrispText(ctx, truncateText(ctx, activeStage.customName, w - 70), 46, 20, style, 4);

      if (layout.lengthLines.length > 0) {
        ctx.font = `800 22px ${FONT_MONO}`;
        ctx.fillStyle = '#FACC15';
        layout.lengthLines.forEach((line, idx) => {
          drawCrispText(ctx, line, 46, layout.lengthY + idx * 26, style, 3.5);
        });
      }

      if (layout.scheduleLines.length > 0) {
        ctx.font = `800 23px ${FONT_SANS}`;
        ctx.fillStyle = '#FFFFFF';
        layout.scheduleLines.forEach((line, idx) => {
          drawCrispText(ctx, line, 46, layout.scheduleY + idx * 28, style, 3.5);
        });
      }

      const animatedKm = activeStage.distanceKm * progress;
      ctx.font = `900 50px ${FONT_MONO}`;
      ctx.fillStyle = '#FFFFFF';
      const kmText = `${animatedKm.toFixed(1)}`;
      drawCrispText(ctx, kmText, 26, layout.statsY, style, 4);
      const kmWidth = ctx.measureText(kmText).width;

      ctx.font = `800 27px ${FONT_MONO}`;
      ctx.fillStyle = '#E4E4E7';
      drawCrispText(ctx, ` / ${activeStage.distanceKm.toFixed(1)} km`, 26 + kmWidth + 2, layout.statsY + 18, style, 3.5);

      const eleMax = activeStage.maxElevation ?? 0;
      const eleGain = activeStage.elevationGain ?? 0;
      ctx.font = `800 24px ${FONT_MONO}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'right';
      drawCrispText(ctx, `ALT ${eleMax}m · +${eleGain}m`, w - 26, layout.statsY + 18, style, 3.5);
      ctx.textAlign = 'left';

      if (showBottomRow) {
        ctx.fillStyle = style === 'card' ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.45)';
        ctx.fillRect(26, layout.dividerY, w - 52, 2);

        let colX = 26;
        if (sc.showTime) {
          ctx.font = `800 20px ${FONT_SANS}`;
          ctx.fillStyle = '#E4E4E7';
          drawCrispText(ctx, 'TEMPO OFICIAL', colX, layout.bottomY, style, 3.5);

          ctx.font = `900 38px ${FONT_MONO}`;
          ctx.fillStyle = '#FFFFFF';
          drawCrispText(ctx, sc.officialTime.trim() || '--:--', colX, layout.bottomY + 26, style, 4);
          colX += 270;
        }

        if (sc.showAvgSpeed) {
          const avgSpeed = calculateAvgSpeedKmh(activeStage.distanceKm, sc.officialTime);
          ctx.font = `800 20px ${FONT_SANS}`;
          ctx.fillStyle = '#E4E4E7';
          drawCrispText(ctx, 'VELOCIDADE MÉDIA', colX, layout.bottomY, style, 3.5);

          ctx.font = `900 38px ${FONT_MONO}`;
          ctx.fillStyle = '#FACC15';
          drawCrispText(
            ctx,
            avgSpeed ? `${avgSpeed.toFixed(1)} km/h` : '-- km/h',
            colX,
            layout.bottomY + 26,
            style,
            4
          );
        }
      }

      ctx.restore();
    });
  }

  // === OVERLAY 4A: CREW BADGE (4 VISUAL STYLES + BOTH / PILOT ONLY / CO-DRIVER ONLY) ===
  const crewSize = computeCrewBadgeSize(state);
  placeOverlay('crewBadge', crewSize.baseW, crewSize.baseH, (w, h) => {
    const cfg = state.crewBadge;
    const style = state.overlays.crewBadge.bgStyle;
    const visualStyle = crewSize.visualStyle;
    const displayMode = crewSize.displayMode;
    const carNumStr = (cfg.carNumber || '00').trim() || '00';
    const driverName = cfg.driver || 'Piloto';
    const coDriverName = cfg.coDriver || 'Navegador';
    const driverFlag = cfg.flag || 'none';
    const coDriverFlag = cfg.coDriverFlag || 'none';
    const hasBrandLogo = Boolean(cfg.carBrand && cfg.carBrand !== 'none');
    const carModelText = (cfg.carModel || '').trim();
    const catText = (cfg.category || '').trim();
    const modelLineFull = [carModelText, catText].filter(Boolean).join(' • ').toUpperCase();
    const handleRaw = cfg.instagram.trim();
    const handle = handleRaw
      ? handleRaw.startsWith('@')
        ? handleRaw
        : `@${handleRaw}`
      : '';
    const footerFull = [cfg.team.trim(), handle].filter(Boolean).join(' · ');

    if (visualStyle === 'wrc-strip') {
      // === STYLE 2: FAIXA WRC SIMPLES (ESTILO TV: "// NOME [Bandeira] / [Logo Carro]") ===
      if (style === 'card') {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 8;
        ctx.beginPath();
        ctx.moveTo(16, 0);
        ctx.lineTo(w, 0);
        ctx.lineTo(w - 16, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        const barGrad = ctx.createLinearGradient(0, 0, w, 0);
        barGrad.addColorStop(0, 'rgba(12, 14, 18, 0.92)');
        barGrad.addColorStop(1, 'rgba(20, 22, 28, 0.88)');
        ctx.fillStyle = barGrad;
        ctx.fill();
        resetShadow(ctx);
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      applyCleanTextShadow(ctx, style);

      // Left WRC slanted "//" stripes
      const drawSlantStripe = (sx: number, color: string) => {
        ctx.save();
        resetShadow(ctx);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(sx + 12, 12);
        ctx.lineTo(sx + 23, 12);
        ctx.lineTo(sx + 9, h - 12);
        ctx.lineTo(sx - 2, h - 12);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      drawSlantStripe(16, '#DC2626');
      drawSlantStripe(32, '#FFFFFF');

      // Right brand mark + diagonal "/" separator
      const rightAreaW = hasBrandLogo ? 96 : 0;
      if (hasBrandLogo) {
        const divX = w - rightAreaW - 8;
        ctx.save();
        resetShadow(ctx);
        ctx.fillStyle = '#DC2626';
        ctx.beginPath();
        ctx.moveTo(divX + 10, 16);
        ctx.lineTo(divX + 16, 16);
        ctx.lineTo(divX + 4, h - 16);
        ctx.lineTo(divX - 2, h - 16);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        const bSz = displayMode === 'both' ? 54 : 44;
        drawCarBrandMark(ctx, cfg.carBrand, w - rightAreaW + 14, (h - bSz) / 2, bSz);
      }

      const contentX = 68;
      const contentMaxW = w - contentX - rightAreaW - 26;
      const flagW = 30;
      const flagH = 20;

      const drawWrcPersonRow = (
        name: string,
        flag: CrewFlagId,
        rowY: number,
        maxFont: number,
        color: string
      ) => {
        const hasFlag = flag !== 'none';
        const upper = name.toUpperCase();
        const availNameW = Math.max(80, contentMaxW - (hasFlag ? flagW + 14 : 0));
        const fontSize = fitTextWithoutEllipsis(
          ctx,
          upper,
          availNameW,
          (sz) => `900 ${sz}px ${FONT_DISPLAY}`,
          maxFont,
          22
        );
        ctx.font = `900 ${fontSize}px ${FONT_DISPLAY}`;
        ctx.fillStyle = color;
        ctx.textBaseline = 'middle';
        const textToDraw = truncateText(ctx, upper, availNameW);
        drawCrispText(ctx, textToDraw, contentX, rowY, style, 4);
        if (hasFlag) {
          const textW = ctx.measureText(textToDraw).width;
          drawMiniFlag(ctx, flag, contentX + textW + 12, rowY - flagH / 2 - 1, flagW, flagH);
        }
      };

      if (displayMode === 'both') {
        drawWrcPersonRow(driverName, driverFlag, h * 0.32, 38, '#FFFFFF');
        drawWrcPersonRow(coDriverName, coDriverFlag, h * 0.7, 32, '#E4E4E7');
      } else if (displayMode === 'driver') {
        drawWrcPersonRow(driverName, driverFlag, h / 2 + 1, 44, '#FFFFFF');
      } else {
        drawWrcPersonRow(coDriverName, coDriverFlag, h / 2 + 1, 44, '#FFFFFF');
      }

      ctx.restore();
      return;
    }

    if (visualStyle === 'footer-bar') {
      // === STYLE 3: BARRA RODAPÉ COMPACTA (1 LINHA COM NÚMERO NA PONTA + NOMES + MARCA) ===
      drawOverlaySurface(ctx, 0, 0, w, h, style, 14);
      ctx.save();
      applyCleanTextShadow(ctx, style);

      // Left vibrant number block
      ctx.font = `900 40px ${FONT_DISPLAY}`;
      const numW = clamp(Math.ceil(ctx.measureText(carNumStr).width + 32), 68, 108);
      ctx.save();
      resetShadow(ctx);
      chamferedRectPath(ctx, 6, 6, numW, h - 12, 8);
      const numGrad = ctx.createLinearGradient(6, 6, 6, h - 6);
      numGrad.addColorStop(0, '#EF4444');
      numGrad.addColorStop(1, '#B91C1C');
      ctx.fillStyle = numGrad;
      ctx.fill();
      ctx.font = `900 42px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(truncateText(ctx, carNumStr, numW - 10), 6 + numW / 2, h / 2 + 1);
      ctx.restore();

      // Right Car Brand Logo (+ optional short model tag)
      let rightEdge = w - 16;
      if (hasBrandLogo) {
        const bSz = 40;
        drawCarBrandMark(ctx, cfg.carBrand, rightEdge - bSz, (h - bSz) / 2, bSz);
        rightEdge -= bSz + 14;
      }
      if (carModelText) {
        ctx.font = `800 22px ${FONT_DISPLAY}`;
        const mUpper = carModelText.toUpperCase();
        const mWidth = Math.min(180, ctx.measureText(mUpper).width);
        ctx.fillStyle = '#FACC15';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        drawCrispText(ctx, truncateText(ctx, mUpper, 180), rightEdge, h / 2 + 1, style, 3.5);
        ctx.textAlign = 'left';
        rightEdge -= mWidth + 16;
      }

      // Middle: Names side-by-side (or single person)
      let curX = 6 + numW + 18;
      const availMidW = Math.max(120, rightEdge - curX);
      const fW = 26;
      const fH = 17;

      const drawInlinePerson = (
        name: string,
        flag: CrewFlagId,
        maxW: number,
        maxPx: number,
        color: string
      ): number => {
        const hasF = flag !== 'none';
        let xStart = curX;
        if (hasF) {
          drawMiniFlag(ctx, flag, xStart, h / 2 - fH / 2, fW, fH);
          xStart += fW + 8;
        }
        const upper = name.toUpperCase();
        const textMax = Math.max(60, maxW - (xStart - curX));
        const px = fitTextWithoutEllipsis(
          ctx,
          upper,
          textMax,
          (sz) => `900 ${sz}px ${FONT_DISPLAY}`,
          maxPx,
          20
        );
        ctx.font = `900 ${px}px ${FONT_DISPLAY}`;
        ctx.fillStyle = color;
        ctx.textBaseline = 'middle';
        const txt = truncateText(ctx, upper, textMax);
        drawCrispText(ctx, txt, xStart, h / 2 + 1, style, 3.8);
        return xStart + ctx.measureText(txt).width;
      };

      if (displayMode === 'both') {
        const halfW = (availMidW - 26) / 2;
        const endPilot = drawInlinePerson(driverName, driverFlag, halfW, 33, '#FFFFFF');
        curX = endPilot + 12;
        ctx.font = `800 28px ${FONT_DISPLAY}`;
        ctx.fillStyle = '#DC2626';
        ctx.textBaseline = 'middle';
        drawCrispText(ctx, '/', curX, h / 2 + 1, style, 3);
        curX += 18;
        drawInlinePerson(coDriverName, coDriverFlag, Math.max(80, rightEdge - curX), 30, '#E4E4E7');
      } else if (displayMode === 'driver') {
        drawInlinePerson(driverName, driverFlag, availMidW, 36, '#FFFFFF');
      } else {
        drawInlinePerson(coDriverName, coDriverFlag, availMidW, 36, '#FFFFFF');
      }

      ctx.restore();
      return;
    }

    if (visualStyle === 'vertical-sport') {
      // === STYLE 4: CARD VERTICAL ESPORTIVO (NÚMERO TOPO + MARCA CENTRO + NOMES EMBAIXO) ===
      drawOverlaySurface(ctx, 0, 0, w, h, style, 22);
      ctx.save();
      applyCleanTextShadow(ctx, style);

      // Top red racing header bar + Hero Car Number
      const plateW = 148;
      const plateH = 98;
      drawDoorPlate(ctx, (w - plateW) / 2, 16, plateW, plateH, carNumStr, 24, 12, 64);

      // Center: Car Brand Mark + Model/Category
      const brandY = 128;
      if (hasBrandLogo) {
        const bSz = 44;
        drawCarBrandMark(ctx, cfg.carBrand, (w - bSz) / 2, brandY, bSz);
      }

      const modelY = hasBrandLogo ? brandY + 50 : brandY + 12;
      if (modelLineFull) {
        const mSz = fitTextWithoutEllipsis(
          ctx,
          modelLineFull,
          w - 32,
          (sz) => `800 ${sz}px ${FONT_DISPLAY}`,
          22,
          14
        );
        ctx.font = `800 ${mSz}px ${FONT_DISPLAY}`;
        ctx.fillStyle = '#FACC15';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        drawCrispText(ctx, modelLineFull, w / 2, modelY, style, 3.5);
        ctx.textAlign = 'left';
      }

      // Divider
      const divY = hasBrandLogo ? 204 : 178;
      ctx.fillStyle = style === 'card' ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.45)';
      ctx.fillRect(22, divY, w - 44, 2);

      // Bottom centered names
      const drawCenteredName = (
        name: string,
        flag: CrewFlagId,
        yPos: number,
        maxPx: number,
        color: string
      ) => {
        const hasF = flag !== 'none';
        const fW = 24;
        const fH = 16;
        const upper = name.toUpperCase();
        const availW = w - 36 - (hasF ? fW + 8 : 0);
        const px = fitTextWithoutEllipsis(
          ctx,
          upper,
          availW,
          (sz) => `900 ${sz}px ${FONT_DISPLAY}`,
          maxPx,
          18
        );
        ctx.font = `900 ${px}px ${FONT_DISPLAY}`;
        const txt = truncateText(ctx, upper, availW);
        const txtW = ctx.measureText(txt).width;
        const totalW = txtW + (hasF ? fW + 8 : 0);
        let sx = (w - totalW) / 2;
        if (hasF) {
          drawMiniFlag(ctx, flag, sx, yPos + (px - fH) / 2 - 1, fW, fH);
          sx += fW + 8;
        }
        ctx.fillStyle = color;
        ctx.textBaseline = 'top';
        drawCrispText(ctx, txt, sx, yPos, style, 3.8);
      };

      if (displayMode === 'both') {
        drawCenteredName(driverName, driverFlag, divY + 12, 30, '#FFFFFF');
        drawCenteredName(coDriverName, coDriverFlag, divY + 46, 26, '#E4E4E7');
      } else if (displayMode === 'driver') {
        drawCenteredName(driverName, driverFlag, divY + 14, 34, '#FFFFFF');
      } else {
        drawCenteredName(coDriverName, coDriverFlag, divY + 14, 34, '#FFFFFF');
      }

      if (crewSize.hasFooter) {
        const fSz = fitTextWithoutEllipsis(
          ctx,
          footerFull,
          w - 28,
          (sz) => `700 ${sz}px ${FONT_SANS}`,
          16,
          12
        );
        ctx.font = `700 ${fSz}px ${FONT_SANS}`;
        ctx.fillStyle = '#D4D4D8';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        drawCrispText(ctx, footerFull, w / 2, h - 26, style, 3);
        ctx.textAlign = 'left';
      }

      ctx.restore();
      return;
    }

    // === STYLE 1: RALLY CLÁSSICO (ATUAL + MODO INDIVIDUAL) ===
    drawOverlaySurface(ctx, 0, 0, w, h, style, 20);

    ctx.save();
    applyCleanTextShadow(ctx, style);

    ctx.font = `900 76px ${FONT_DISPLAY}`;
    const numMeasuredW = ctx.measureText(carNumStr).width;
    const plateW = clamp(Math.ceil(numMeasuredW + 22), 74, 114);
    const plateX = 14;
    const plateY = 14;
    const plateH = h - 28;
    drawDoorPlate(
      ctx,
      plateX,
      plateY,
      plateW,
      plateH,
      carNumStr,
      displayMode === 'both' ? 29 : 25,
      14,
      displayMode === 'both' ? 76 : 64
    );

    const infoX = plateX + plateW + 16;
    const infoMaxW = w - infoX - 18;
    const flagW = 28;
    const flagH = 19;
    const iconCenterX = infoX + 10;
    const flagX = iconCenterX + 18;

    ctx.textBaseline = 'top';

    if (displayMode === 'both') {
      const hasDriverFlag = driverFlag !== 'none';
      const hasCoDriverFlag = coDriverFlag !== 'none';

      drawSteeringWheelIcon(ctx, iconCenterX, 31, 10);
      if (hasDriverFlag) {
        drawMiniFlag(ctx, driverFlag, flagX, 21, flagW, flagH);
      }
      const driverTextX = hasDriverFlag ? flagX + flagW + 9 : flagX;
      const driverAvailW = Math.max(80, infoMaxW - (driverTextX - infoX));
      const driverSize = fitTextWithoutEllipsis(
        ctx,
        driverName,
        driverAvailW,
        (sz) => `900 ${sz}px ${FONT_DISPLAY}`,
        40,
        26
      );
      ctx.font = `900 ${driverSize}px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      drawCrispText(
        ctx,
        truncateText(ctx, driverName, driverAvailW),
        driverTextX,
        13 + (40 - driverSize) * 0.35,
        style,
        4
      );

      drawStopwatchIcon(ctx, iconCenterX, 72, 10);
      if (hasCoDriverFlag) {
        drawMiniFlag(ctx, coDriverFlag, flagX, 62, flagW, flagH);
      }
      const coDriverTextX = hasCoDriverFlag ? flagX + flagW + 9 : flagX;
      const coDriverAvailW = Math.max(80, infoMaxW - (coDriverTextX - infoX));
      const coDriverSize = fitTextWithoutEllipsis(
        ctx,
        coDriverName,
        coDriverAvailW,
        (sz) => `800 ${sz}px ${FONT_DISPLAY}`,
        36,
        24
      );
      ctx.font = `800 ${coDriverSize}px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#F4F4F5';
      drawCrispText(
        ctx,
        truncateText(ctx, coDriverName, coDriverAvailW),
        coDriverTextX,
        54 + (36 - coDriverSize) * 0.35,
        style,
        3.8
      );
    } else {
      const isDriver = displayMode === 'driver';
      const singleName = isDriver ? driverName : coDriverName;
      const singleFlag = isDriver ? driverFlag : coDriverFlag;
      const hasSingleFlag = singleFlag !== 'none';

      if (isDriver) drawSteeringWheelIcon(ctx, iconCenterX, 37, 11);
      else drawStopwatchIcon(ctx, iconCenterX, 37, 11);

      if (hasSingleFlag) {
        drawMiniFlag(ctx, singleFlag, flagX, 27, flagW, flagH);
      }
      const singleTextX = hasSingleFlag ? flagX + flagW + 10 : flagX;
      const singleAvailW = Math.max(80, infoMaxW - (singleTextX - infoX));
      const singleSize = fitTextWithoutEllipsis(
        ctx,
        singleName,
        singleAvailW,
        (sz) => `900 ${sz}px ${FONT_DISPLAY}`,
        44,
        28
      );
      ctx.font = `900 ${singleSize}px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      drawCrispText(
        ctx,
        truncateText(ctx, singleName, singleAvailW),
        singleTextX,
        16 + (44 - singleSize) * 0.35,
        style,
        4
      );
    }

    const divY = displayMode === 'both' ? 97 : 66;
    ctx.fillStyle = style === 'card' ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.45)';
    ctx.fillRect(infoX, divY, infoMaxW, 2);

    const brandSize = 30;
    const brandOffset = hasBrandLogo ? brandSize + 10 : 0;
    const modelY = displayMode === 'both' ? 110 : 79;

    if (modelLineFull || hasBrandLogo) {
      if (hasBrandLogo) {
        drawCarBrandMark(ctx, cfg.carBrand, infoX, modelY, brandSize);
      }
      const lineText = modelLineFull || 'RALLY';
      const modelAvailW = Math.max(80, infoMaxW - brandOffset);
      const modelSize = fitTextWithoutEllipsis(
        ctx,
        lineText,
        modelAvailW,
        (sz) => `800 ${sz}px ${FONT_DISPLAY}`,
        31,
        18
      );
      ctx.font = `800 ${modelSize}px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FACC15';
      drawCrispText(
        ctx,
        lineText,
        infoX + brandOffset,
        modelY + 1 + (31 - modelSize) * 0.4,
        style,
        3.6
      );
    }

    if (crewSize.hasFooter) {
      const footerSize = fitTextWithoutEllipsis(
        ctx,
        footerFull,
        infoMaxW,
        (sz) => `700 ${sz}px ${FONT_SANS}`,
        20,
        13
      );
      ctx.font = `700 ${footerSize}px ${FONT_SANS}`;
      ctx.fillStyle = '#E4E4E7';
      drawCrispText(
        ctx,
        footerFull,
        infoX,
        displayMode === 'both' ? 152 : 120,
        style,
        3.2
      );
    }

    ctx.restore();
  });

  // === OVERLAY 4B: SELO DE PÓDIO / TROFÉU (CARD 100% INDEPENDENTE) ===
  placeOverlay('podiumSeal', 180, 198, (w, h) => {
    const cfg = state.crewBadge;
    const style = state.overlays.podiumSeal.bgStyle;
    const normPlace = cfg.placement.trim() || '1º';
    const isGold = normPlace === '1º' || normPlace === '1';
    const isSilver = normPlace === '2º' || normPlace === '2';
    const isBronze = normPlace === '3º' || normPlace === '3';
    const isTop3 = isGold || isSilver || isBronze;

    const accentColor = isGold
      ? '#FACC15'
      : isSilver
      ? '#E2E8F0'
      : isBronze
      ? '#F59E0B'
      : '#FFFFFF';

    drawOverlaySurface(ctx, 0, 0, w, h, style, 22);

    ctx.save();
    if (style === 'card') {
      resetShadow(ctx);
      roundRectPath(ctx, 6, 6, w - 12, h - 12, 18);
      const sealGrad = ctx.createLinearGradient(6, 6, w - 6, h - 6);
      if (isGold) {
        sealGrad.addColorStop(0, 'rgba(250, 204, 21, 0.30)');
        sealGrad.addColorStop(0.5, 'rgba(234, 179, 8, 0.12)');
        sealGrad.addColorStop(1, 'rgba(161, 98, 7, 0.36)');
      } else if (isSilver) {
        sealGrad.addColorStop(0, 'rgba(241, 245, 249, 0.28)');
        sealGrad.addColorStop(0.5, 'rgba(148, 163, 184, 0.14)');
        sealGrad.addColorStop(1, 'rgba(71, 85, 105, 0.36)');
      } else if (isBronze) {
        sealGrad.addColorStop(0, 'rgba(251, 146, 60, 0.30)');
        sealGrad.addColorStop(0.5, 'rgba(217, 119, 6, 0.14)');
        sealGrad.addColorStop(1, 'rgba(120, 53, 15, 0.38)');
      } else {
        sealGrad.addColorStop(0, 'rgba(82, 82, 91, 0.45)');
        sealGrad.addColorStop(1, 'rgba(24, 24, 27, 0.65)');
      }
      ctx.fillStyle = sealGrad;
      ctx.fill();

      roundRectPath(ctx, 6, 6, w - 12, h - 12, 18);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = accentColor;
      ctx.stroke();
    } else {
      applyCleanTextShadow(ctx, 'clean');
    }

    const sealCenterX = w / 2;

    if (isTop3) {
      ctx.save();
      ctx.shadowColor = style === 'clean' ? 'rgba(0,0,0,0.92)' : accentColor;
      ctx.shadowBlur = style === 'clean' ? 14 : 12;
      drawMetallicTrophy(
        ctx,
        sealCenterX,
        44,
        48,
        isGold ? 'gold' : isSilver ? 'silver' : 'bronze'
      );
      ctx.restore();

      ctx.font = `900 50px ${FONT_DISPLAY}`;
      ctx.fillStyle = accentColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      drawCrispText(ctx, normPlace, sealCenterX, 76, style, 4.5);
    } else {
      ctx.font = `800 18px ${FONT_SANS}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      drawCrispText(ctx, 'POSIÇÃO', sealCenterX, 26, style, 3.5);

      ctx.font = `900 52px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      drawCrispText(ctx, truncateText(ctx, normPlace, w - 24), sealCenterX, 54, style, 4.5);
    }

    ctx.fillStyle = style === 'card' ? 'rgba(255, 255, 255, 0.28)' : accentColor;
    ctx.fillRect(22, 136, w - 44, 2);

    const placementTag = (cfg.podiumLabel?.trim() || 'PÓDIO').toUpperCase();
    ctx.font = `800 20px ${FONT_MONO}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    drawCrispText(ctx, truncateText(ctx, placementTag, w - 22), sealCenterX, 148, style, 3.8);

    ctx.restore();
  });

  // === OVERLAY 5: GRÁFICO DE ALTIMETRIA ===
  if (activeStage && activeStage.points.length >= 2) {
    placeOverlay('elevationChart', 940, 202, (w, h) => {
      const style = state.overlays.elevationChart.bgStyle;
      drawOverlaySurface(ctx, 0, 0, w, h, style, 22);

      const pts = activeStage.points;
      const eles = pts.map((p) => p.ele ?? 0);
      const minE = Math.min(...eles);
      const maxE = Math.max(...eles);
      const spanE = Math.max(maxE - minE, 10);

      ctx.save();
      applyCleanTextShadow(ctx, style);

      ctx.font = `900 26px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'top';
      drawCrispText(ctx, 'PERFIL DE ALTIMETRIA', 26, 16, style, 3.5);

      const curEle = getElevationAtProgress(pts, progress);
      ctx.font = `800 25px ${FONT_MONO}`;
      ctx.fillStyle = '#FACC15';
      ctx.textAlign = 'right';
      drawCrispText(
        ctx,
        `${Math.round(curEle)}m · MÍN ${Math.round(minE)}m / MÁX ${Math.round(maxE)}m`,
        w - 26,
        16,
        style,
        3.5
      );
      ctx.textAlign = 'left';
      resetShadow(ctx);

      const chartX = 26;
      const chartY = 60;
      const chartW = w - 52;
      const chartH = h - 80;
      const totalDist = Math.max(pts[pts.length - 1].distKm, 0.001);

      const coords = pts.map((p) => {
        const px = chartX + (p.distKm / totalDist) * chartW;
        const normY = (p.ele ?? minE) - minE;
        const py = chartY + chartH - (normY / spanE) * (chartH - 12) - 4;
        return { x: px, y: py };
      });

      ctx.beginPath();
      ctx.moveTo(coords[0].x, chartY + chartH);
      coords.forEach((c) => ctx.lineTo(c.x, c.y));
      ctx.lineTo(coords[coords.length - 1].x, chartY + chartH);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fill();

      ctx.beginPath();
      coords.forEach((c, i) => {
        if (i === 0) ctx.moveTo(c.x, c.y);
        else ctx.lineTo(c.x, c.y);
      });
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      const activeX = chartX + progress * chartW;
      ctx.save();
      ctx.beginPath();
      ctx.rect(chartX, chartY - 12, Math.max(0, activeX - chartX), chartH + 20);
      ctx.clip();

      const areaGrad = ctx.createLinearGradient(0, chartY, 0, chartY + chartH);
      areaGrad.addColorStop(0, 'rgba(220, 38, 38, 0.58)');
      areaGrad.addColorStop(1, 'rgba(220, 38, 38, 0.05)');

      ctx.beginPath();
      ctx.moveTo(coords[0].x, chartY + chartH);
      coords.forEach((c) => ctx.lineTo(c.x, c.y));
      ctx.lineTo(coords[coords.length - 1].x, chartY + chartH);
      ctx.closePath();
      ctx.fillStyle = areaGrad;
      ctx.fill();

      ctx.beginPath();
      coords.forEach((c, i) => {
        if (i === 0) ctx.moveTo(c.x, c.y);
        else ctx.lineTo(c.x, c.y);
      });
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 4.5;
      ctx.stroke();
      ctx.restore();

      const markerY = chartY + chartH - ((curEle - minE) / spanE) * (chartH - 12) - 4;
      ctx.beginPath();
      ctx.moveTo(activeX, chartY);
      ctx.lineTo(activeX, chartY + chartH);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.shadowColor = '#DC2626';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(activeX, markerY, 7, 0, Math.PI * 2);
      ctx.fill();
      resetShadow(ctx);

      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.restore();
    });
  }

  // === OVERLAY 6 (NEW): LOCALIZAÇÃO & COORDENADAS GPS (ESTILO WRC) ===
  placeOverlay('gpsLocation', 720, 174, (w, h) => {
    const cfg = state.gpsLocation;
    const style = state.overlays.gpsLocation.bgStyle;
    drawOverlaySurface(ctx, 0, 0, w, h, style, 18);

    ctx.save();
    applyCleanTextShadow(ctx, style);

    // Bold WRC vertical red accent bar
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(22, 20, 10, h - 40);

    const textX = 48;
    const availW = w - textX - 24;
    ctx.textBaseline = 'top';

    // Line 1: Giant condensed title
    ctx.font = `900 58px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FFFFFF';
    drawCrispText(
      ctx,
      truncateText(ctx, (cfg.title || 'SHAKEDOWN').toUpperCase(), availW),
      textX,
      16,
      style,
      4.5
    );

    // Line 2: Pin icon + City or real KML DMS GPS Coords
    drawGpsPinIcon(ctx, textX + 10, 92, 16);
    ctx.font = `800 27px ${FONT_MONO}`;
    ctx.fillStyle = '#FACC15';
    drawCrispText(
      ctx,
      truncateText(ctx, cfg.coordsOrCity || '29°08\'40.2"S 51°29\'45.6"W', availW - 28),
      textX + 28,
      78,
      style,
      3.5
    );

    // Line 3: Day / Shift
    ctx.font = `800 26px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#F4F4F5';
    drawCrispText(
      ctx,
      truncateText(ctx, (cfg.dayShift || 'SEXTA-FEIRA').toUpperCase(), availW),
      textX,
      118,
      style,
      3.5
    );

    ctx.restore();
  });

  // === OVERLAY 7 (NEW): CRONOGRAMA DA ETAPA (ESTILO BR DE RALLY) ===
  const scheduleH = computeStageScheduleHeight(state);
  placeOverlay('stageSchedule', 680, scheduleH, (w, h) => {
    const cfg = state.stageSchedule;
    const style = state.overlays.stageSchedule.bgStyle;
    drawOverlaySurface(ctx, 0, 0, w, h, style, 18);

    const list = (state.ignoreTransit
      ? state.stages.filter((s) => !s.isIgnoredByDefault)
      : state.stages
    ).slice(0, Math.max(1, cfg.maxItems || 6));

    ctx.save();

    // Red broadcast header bar
    ctx.save();
    roundRectPath(ctx, 0, 0, w, 54, 16);
    const hdrGrad = ctx.createLinearGradient(0, 0, w, 0);
    hdrGrad.addColorStop(0, '#DC2626');
    hdrGrad.addColorStop(1, '#991B1B');
    ctx.fillStyle = hdrGrad;
    ctx.fill();
    ctx.fillRect(0, 32, w, 22);
    ctx.restore();

    ctx.font = `900 30px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    ctx.fillText((cfg.headerLabel || 'CRONOGRAMA').toUpperCase(), 22, 27);

    ctx.font = `800 18px ${FONT_MONO}`;
    ctx.fillStyle = '#FACC15';
    ctx.textAlign = 'right';
    ctx.fillText(`${list.length} ESPECIAIS`, w - 22, 27);
    ctx.textAlign = 'left';

    applyCleanTextShadow(ctx, style);

    list.forEach((st, idx) => {
      const rowY = 62 + idx * 48;
      const isCurrent = st.id === activeStage?.id;

      if (style === 'card') {
        ctx.fillStyle = isCurrent
          ? 'rgba(220, 38, 38, 0.24)'
          : idx % 2 === 0
          ? 'rgba(255, 255, 255, 0.05)'
          : 'rgba(255, 255, 255, 0.02)';
        roundRectPath(ctx, 12, rowY, w - 24, 42, 8);
        ctx.fill();
      }

      const { code, label } = extractStageCodeAndName(st.customName, idx);

      // SS Code badge
      ctx.save();
      resetShadow(ctx);
      roundRectPath(ctx, 18, rowY + 6, 68, 30, 6);
      ctx.fillStyle = isCurrent ? '#FACC15' : '#DC2626';
      ctx.fill();
      ctx.font = `900 20px ${FONT_DISPLAY}`;
      ctx.fillStyle = isCurrent ? '#09090B' : '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(truncateText(ctx, code, 60), 52, rowY + 21);
      ctx.restore();

      // Stage name
      ctx.font = `800 25px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'middle';
      drawCrispText(ctx, truncateText(ctx, label, w - 240), 98, rowY + 21, style, 3.5);

      // Distance
      const kmStr = `${st.distanceKm.toFixed(2).replace('.', ',')} Km`;
      ctx.font = `800 22px ${FONT_MONO}`;
      ctx.fillStyle = isCurrent ? '#FACC15' : '#FFFFFF';
      ctx.textAlign = 'right';
      drawCrispText(ctx, kmStr, w - 22, rowY + 21, style, 3.5);
      ctx.textAlign = 'left';
    });

    ctx.restore();
  });

  // === OVERLAY 8 (NEW): CARD DE APRESENTAÇÃO DA ESPECIAL ===
  if (activeStage) {
    placeOverlay('stageIntro', 540, 540, (w, h) => {
      const cfg = state.stageIntro;
      const style = state.overlays.stageIntro.bgStyle;
      drawOverlaySurface(ctx, 0, 0, w, h, style, 22);

      ctx.save();
      roundRectPath(ctx, 0, 0, w, h, 22);
      ctx.clip();

      // 1. Top Red Banner
      const bannerGrad = ctx.createLinearGradient(0, 0, w, 0);
      bannerGrad.addColorStop(0, '#DC2626');
      bannerGrad.addColorStop(1, '#991B1B');
      ctx.fillStyle = bannerGrad;
      ctx.fillRect(0, 0, w, 56);

      ctx.font = `900 26px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        truncateText(ctx, (cfg.topBannerText || state.eventHeader.title || 'ETAPA OFICIAL').toUpperCase(), w - 36),
        w / 2,
        28
      );
      ctx.textAlign = 'left';

      // 2. Center Track Drawing Box
      if (activeStage.points.length >= 2) {
        drawTrackTraceInBox(
          ctx,
          activeStage,
          state,
          progress,
          38,
          72,
          w - 76,
          292,
          style === 'clean',
          state.minimap.color || '#DC2626',
          Math.max(7, state.minimap.thickness),
          state.minimap.neonGlow,
          false
        );
      }

      // 3. White Horizontal Band with Stage Name
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 382, w, 72);
      ctx.font = `900 40px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#09090B';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(truncateText(ctx, activeStage.customName.toUpperCase(), w - 32), w / 2, 418);

      // 4. Bottom Two Red Technical Badges (Km + Passagens)
      const badgeY = 468;
      const badgeH = 54;
      const badgeW = (w - 52) / 2;

      const kmLabel =
        cfg.lengthBadgeText.trim() || `${activeStage.distanceKm.toFixed(2).replace('.', ',')} KM`;
      const passLabel = cfg.passCountText.trim() || '2 PASSAGENS';

      [
        { x: 18, text: kmLabel.toUpperCase(), accent: '#FFFFFF' },
        { x: 18 + badgeW + 16, text: passLabel.toUpperCase(), accent: '#FACC15' },
      ].forEach((b) => {
        chamferedRectPath(ctx, b.x, badgeY, badgeW, badgeH, 10);
        ctx.fillStyle = '#DC2626';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.stroke();

        ctx.font = `900 24px ${FONT_MONO}`;
        ctx.fillStyle = b.accent;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(truncateText(ctx, b.text, badgeW - 18), b.x + badgeW / 2, badgeY + badgeH / 2 + 1);
      });

      ctx.restore();
    });
  }

  // === OVERLAY 9 (NEW): BARRA INFERIOR OFICIAL (LOWER-THIRD WRC/BR) ===
  placeOverlay('broadcastBar', 980, 126, (w, h) => {
    const cfg = state.broadcastBar;
    const crew = state.crewBadge;
    const style = state.overlays.broadcastBar.bgStyle;
    drawOverlaySurface(ctx, 0, 0, w, h, style, 14);

    ctx.save();
    applyCleanTextShadow(ctx, style);

    // 1. Left: Snug Rally Door Plate
    const barCarNum = (crew.carNumber || '00').trim() || '00';
    ctx.font = `900 54px ${FONT_DISPLAY}`;
    const barPlateW = clamp(Math.ceil(ctx.measureText(barCarNum).width + 18), 64, 92);
    drawDoorPlate(ctx, 10, 10, barPlateW, h - 20, barCarNum, 24, 12, 54);

    // 2. Right Colored Stage/Metric Block
    const rightW = 320;
    const rightX = w - rightW - 10;
    const blockColor = cfg.rightBlockColor || '#DC2626';
    const isLightBlock =
      blockColor.toUpperCase() === '#FACC15' || blockColor.toUpperCase() === '#FFFFFF';
    const blockTextColor = isLightBlock ? '#09090B' : '#FFFFFF';

    ctx.save();
    resetShadow(ctx);
    chamferedRectPath(ctx, rightX, 10, rightW, h - 20, 10);
    ctx.fillStyle = blockColor;
    ctx.fill();
    ctx.restore();

    const stageLabel = activeStage?.customName || 'ESPECIAL';
    ctx.font = `900 24px ${FONT_DISPLAY}`;
    ctx.fillStyle = blockTextColor;
    ctx.textBaseline = 'top';
    ctx.fillText(truncateText(ctx, stageLabel.toUpperCase(), rightW - 28), rightX + 16, 20);

    const metricStr =
      cfg.rightMetricMode === 'distance' && activeStage
        ? `${activeStage.distanceKm.toFixed(2).replace('.', ',')} KM`
        : state.stageStats.officialTime.trim() || '--:--';
    ctx.font = `900 42px ${FONT_MONO}`;
    ctx.fillStyle = blockTextColor;
    ctx.fillText(truncateText(ctx, metricStr, rightW - 28), rightX + 16, 54);

    // 3. Center: Driver & Co-Driver with Flags + Car Model / Category
    const tagStr = [crew.team?.trim(), crew.instagram?.trim()].filter(Boolean).join(' · ');
    const yShift = tagStr ? 0 : 12;
    const midX = 10 + barPlateW + 16;
    const midW = rightX - midX - 16;
    const flagId = crew.flag || 'none';
    const hasFlag = flagId !== 'none';

    if (hasFlag) {
      drawMiniFlag(ctx, flagId, midX, 18 + yShift, 24, 16);
    }
    const nameX = hasFlag ? midX + 34 : midX;
    ctx.font = `900 32px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FFFFFF';
    drawCrispText(
      ctx,
      truncateText(
        ctx,
        `${(crew.driver || 'Piloto').toUpperCase()} / ${(crew.coDriver || 'Navegador').toUpperCase()}`,
        midW - (nameX - midX)
      ),
      nameX,
      12 + yShift,
      style,
      3.5
    );

    // Car Model + Brand + Category line (auto-fitted without ellipsis)
    const hasBrandBar = Boolean(crew.carBrand && crew.carBrand !== 'none');
    const brandBarOffset = hasBrandBar ? 30 : 0;
    if (hasBrandBar) {
      drawCarBrandMark(ctx, crew.carBrand, midX, 53 + yShift, 24);
    }
    const modelAndCat = [crew.carModel?.trim(), crew.category?.trim()]
      .filter(Boolean)
      .join(' • ')
      .toUpperCase();
    const modelLineStr = modelAndCat || crew.team || 'RALLY';
    const modelAvailW = Math.max(80, midW - brandBarOffset);
    const barModelSize = fitTextWithoutEllipsis(
      ctx,
      modelLineStr,
      modelAvailW,
      (sz) => `800 ${sz}px ${FONT_DISPLAY}`,
      24,
      15
    );
    ctx.font = `800 ${barModelSize}px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FACC15';
    drawCrispText(ctx, modelLineStr, midX + brandBarOffset, 54 + yShift, style, 3.5);

    // Team / Instagram subtle bottom tag (only when provided)
    if (tagStr) {
      ctx.font = `800 18px ${FONT_SANS}`;
      ctx.fillStyle = '#E4E4E7';
      drawCrispText(ctx, truncateText(ctx, tagStr, midW), midX, 88, style, 3.2);
    }

    ctx.restore();
  });

  // === OVERLAY 9B: MANCHETE DE ENTREVISTA (ESTILO TELEJORNAL ESPORTIVO + TYPEWRITER) ===
  const headlineLayout = computeInterviewHeadlineLayout(ctx, state);
  placeOverlay(
    'interviewHeadline',
    headlineLayout.baseW,
    headlineLayout.baseH,
    (w, h, anim) => {
      const style = state.overlays.interviewHeadline.bgStyle;
      const tabH = 36;
      const whiteY = tabH;
      const isLightTag =
        headlineLayout.tagColor.toUpperCase() === '#FACC15' ||
        headlineLayout.tagColor.toUpperCase() === '#FFFFFF';

      ctx.save();

      // 1. Colored Upper Tab (angled sports broadcast style)
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(headlineLayout.tagW, 0);
      ctx.lineTo(headlineLayout.tagW + 16, tabH);
      ctx.lineTo(0, tabH);
      ctx.closePath();
      ctx.fillStyle = headlineLayout.tagColor;
      ctx.fill();
      ctx.restore();

      ctx.font = `900 22px ${FONT_DISPLAY}`;
      ctx.fillStyle = isLightTag ? '#09090B' : '#FFFFFF';
      ctx.textBaseline = 'middle';
      ctx.fillText(headlineLayout.tag, 18, tabH / 2 + 1);

      // 2. Solid White Broadcast Strip with bold dark uppercase text
      ctx.save();
      ctx.shadowColor = style === 'card' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = style === 'card' ? 24 : 14;
      ctx.shadowOffsetY = 8;
      ctx.beginPath();
      ctx.moveTo(0, whiteY);
      ctx.lineTo(w, whiteY);
      ctx.lineTo(w - 14, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.restore();

      // Crisp bottom colored sports accent stripe
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, h - 5);
      ctx.lineTo(w - 13, h - 5);
      ctx.lineTo(w - 14, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fillStyle = headlineLayout.tagColor;
      ctx.fill();
      ctx.restore();

      // 3. Dark Bold Headline Text (rapid typewriter letter-by-letter reveal)
      ctx.font = `900 36px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#09090B';
      ctx.textBaseline = 'top';

      let remainingChars =
        state.overlays.interviewHeadline.enterAnimation === 'typewriter'
          ? anim.visibleChars
          : headlineLayout.upperHeadline.length + 10;

      const lineH = 42;
      const startTextY = whiteY + 18;

      headlineLayout.lines.forEach((lineText, idx) => {
        if (remainingChars <= 0) return;
        const take = Math.min(lineText.length, remainingChars);
        let slice = lineText.slice(0, take);
        const isTypingThisLine =
          state.overlays.interviewHeadline.enterAnimation === 'typewriter' &&
          anim.showCursor &&
          remainingChars <= lineText.length;

        if (isTypingThisLine) {
          slice += '|';
        }
        ctx.fillText(slice, 22, startTextY + idx * lineH);
        remainingChars -= lineText.length + 1;
      });

      ctx.restore();
    },
    {
      fullTextLen: Math.max(4, headlineLayout.upperHeadline.length),
      skipWipeClip: true,
    }
  );

  // === OVERLAY 10: MARCA D'ÁGUA AUTOMÁTICA DO EVENTO ===
  const wmEl = options?.watermarkCanvas;
  if (state.eventWatermark?.enabled && wmEl) {
    const wmW = wmEl instanceof HTMLImageElement ? wmEl.naturalWidth : wmEl.width;
    const wmH = wmEl instanceof HTMLImageElement ? wmEl.naturalHeight : wmEl.height;
    if (wmW > 0 && wmH > 0) {
      const boxMax = 300;
      const ratio = wmW / wmH;
      const baseW = ratio >= 1 ? boxMax : Math.round(boxMax * ratio);
      const baseH = ratio >= 1 ? Math.round(boxMax / ratio) : boxMax;
      const wmOpacity = clamp(state.eventWatermark.opacity ?? 0.45, 0.15, 1);

      placeOverlay('eventWatermark', Math.max(80, baseW), Math.max(80, baseH), (w, h) => {
        ctx.save();
        ctx.globalAlpha *= wmOpacity;
        if (state.overlays.eventWatermark.bgStyle === 'card') {
          drawOverlaySurface(ctx, -12, -12, w + 24, h + 24, 'card', 18);
        }
        ctx.drawImage(wmEl, 0, 0, w, h);
        ctx.restore();
      });
    }
  }

  // === FREE ANIMATED TEXTS (1 OR 2 LINES + CAPCUT ANIMATIONS + ALIGNMENT) ===
  for (const item of state.freeTexts) {
    if (!item.visible) continue;
    const metrics = getFreeTextMetrics(ctx, item);
    const {
      baseW,
      baseH,
      fontStr1,
      fontStr2,
      fontSize1,
      fontSize2,
      lineGap,
      padX,
      padY,
      line1Content,
      line2Content,
      isTwoLine,
    } = metrics;

    const totalLen = isTwoLine
      ? line1Content.length + line2Content.length
      : line1Content.length;

    const animState = computeTimedElementAnimation(
      item.enterAnimation,
      item.loopAnimation,
      item.exitAnimation,
      item.startTime,
      item.endTime,
      currentTimeSec,
      duration,
      totalLen
    );

    if (!animState.visibleNow || animState.alpha <= 0.01) continue;

    const cx = item.x * CANVAS_W + animState.dx;
    const cy = item.y * CANVAS_H + animState.dy;

    ctx.save();
    ctx.globalAlpha = animState.alpha;
    ctx.translate(cx, cy);
    if (animState.rotRad !== 0) ctx.rotate(animState.rotRad);
    ctx.scale(item.scale * animState.scaleMul, item.scale * animState.scaleMul);

    if (animState.curtainProgress < 0.999) {
      const cw = (baseW + 60) * animState.curtainProgress;
      ctx.beginPath();
      ctx.rect(-cw / 2, -baseH / 2 - 24, cw, baseH + 48);
      ctx.clip();
    }

    // Background Banner / Box (shifted smoothly unless split-slide separates lines cleanly)
    const boxShiftX = isTwoLine ? 0 : animState.line1Dx;
    if (item.style === 'red-banner') {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
      chamferedRectPath(ctx, -baseW / 2 + boxShiftX, -baseH / 2, baseW, baseH, 10);
      const g = ctx.createLinearGradient(-baseW / 2 + boxShiftX, 0, baseW / 2 + boxShiftX, 0);
      g.addColorStop(0, '#DC2626');
      g.addColorStop(1, '#991B1B');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.stroke();
      ctx.restore();
    } else if (item.style === 'dark-box') {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 6;
      roundRectPath(ctx, -baseW / 2 + boxShiftX, -baseH / 2, baseW, baseH, 14);
      ctx.fillStyle = 'rgba(9, 9, 11, 0.84)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.stroke();
      ctx.restore();
    }

    const align = item.align || 'center';
    const baseTextX =
      align === 'left' ? -baseW / 2 + padX : align === 'right' ? baseW / 2 - padX : 0;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';

    const drawStyledLine = (
      text: string,
      fontStr: string,
      color: string,
      xPos: number,
      yPos: number,
      strokeW: number
    ) => {
      if (!text) return;
      ctx.save();
      ctx.font = fontStr;

      if (animState.glitchIntensity > 0.02) {
        const gShift = 10 * animState.glitchIntensity;
        ctx.save();
        ctx.globalAlpha *= 0.65 * animState.glitchIntensity;
        ctx.fillStyle = '#22D3EE';
        ctx.fillText(text, xPos - gShift, yPos + 2);
        ctx.fillStyle = '#EF4444';
        ctx.fillText(text, xPos + gShift, yPos - 2);
        ctx.restore();
      }

      if (item.style === 'clean-outline' || animState.extraGlow > 0) {
        ctx.shadowColor = animState.extraGlow > 0 ? color : 'rgba(0, 0, 0, 0.96)';
        ctx.shadowBlur = animState.extraGlow > 0 ? animState.extraGlow : 16;
        ctx.shadowOffsetY = animState.extraGlow > 0 ? 0 : 4;
      }

      if (item.style === 'clean-outline') {
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.lineWidth = strokeW;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.94)';
        ctx.strokeText(text, xPos, yPos);
      } else {
        // Subtle crisp outline inside banners/boxes too for maximum readability
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.strokeText(text, xPos, yPos);
      }

      ctx.fillStyle = color;
      ctx.fillText(text, xPos, yPos);
      ctx.restore();
    };

    const isTypewriter = item.enterAnimation === 'typewriter';
    const shown1 =
      isTypewriter && animState.visibleChars < line1Content.length
        ? `${line1Content.slice(0, animState.visibleChars)}${animState.showCursor ? '|' : ''}`
        : line1Content;

    if (!isTwoLine) {
      drawStyledLine(
        shown1,
        fontStr1,
        item.color || '#FFFFFF',
        baseTextX + animState.line1Dx,
        2,
        6
      );
    } else {
      const y1 = -baseH / 2 + padY + fontSize1 / 2 + 1;
      const y2 = -baseH / 2 + padY + fontSize1 + lineGap + fontSize2 / 2 + 1;

      drawStyledLine(
        shown1,
        fontStr1,
        item.color || '#FFFFFF',
        baseTextX + animState.line1Dx,
        y1,
        7
      );

      const remChars = animState.visibleChars - line1Content.length;
      let shown2 = line2Content;
      let shouldDrawLine2 = true;
      if (isTypewriter) {
        if (remChars <= 0) {
          shouldDrawLine2 = false;
        } else if (remChars < line2Content.length) {
          shown2 = `${line2Content.slice(0, remChars)}${animState.showCursor ? '|' : ''}`;
        }
      }

      if (shouldDrawLine2) {
        drawStyledLine(
          shown2,
          fontStr2,
          item.subtitleColor || '#FACC15',
          baseTextX + animState.line2Dx,
          y2,
          5
        );
      }
    }

    ctx.restore();

    const scaledW = baseW * item.scale;
    const scaledH = baseH * item.scale;
    rects.push({
      kind: 'text',
      id: item.id,
      x: item.x * CANVAS_W - scaledW / 2,
      y: item.y * CANVAS_H - scaledH / 2,
      width: scaledW,
      height: scaledH,
    });
  }

  ctx.restore();
  return rects;
}

export function getOverlayRect(id: OverlayId, state: StudioState): OverlayRect | null {
  const tr = state.overlays[id];
  if (!tr || !tr.visible) return null;

  let baseW = 0;
  let baseH = 0;

  switch (id) {
    case 'eventHeader':
      baseW = 940;
      baseH = 134;
      break;
    case 'minimap':
      baseW = 450;
      baseH = 450;
      break;
    case 'stageStats': {
      const active =
        state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];
      const layout = computeStageStatsLayout(getMeasureCtx(), state, active);
      baseW = layout.baseW;
      baseH = layout.baseH;
      break;
    }
    case 'crewBadge': {
      const sz = computeCrewBadgeSize(state);
      baseW = sz.baseW;
      baseH = sz.baseH;
      break;
    }
    case 'podiumSeal':
      baseW = 180;
      baseH = 198;
      break;
    case 'elevationChart':
      baseW = 940;
      baseH = 202;
      break;
    case 'gpsLocation':
      baseW = 720;
      baseH = 174;
      break;
    case 'stageSchedule':
      baseW = 680;
      baseH = computeStageScheduleHeight(state);
      break;
    case 'stageIntro':
      baseW = 540;
      baseH = 540;
      break;
    case 'broadcastBar':
      baseW = 980;
      baseH = 126;
      break;
    case 'interviewHeadline': {
      const hl = computeInterviewHeadlineLayout(getMeasureCtx(), state);
      baseW = hl.baseW;
      baseH = hl.baseH;
      break;
    }
    case 'eventWatermark':
      baseW = 280;
      baseH = 280;
      break;
  }

  const scaledW = baseW * tr.scale;
  const scaledH = baseH * tr.scale;
  return {
    kind: 'overlay',
    id,
    x: tr.x * CANVAS_W - scaledW / 2,
    y: tr.y * CANVAS_H - scaledH / 2,
    width: scaledW,
    height: scaledH,
  };
}

export function getFreeTextRect(item: FreeTextItem): OverlayRect | null {
  if (!item.visible) return null;
  const { baseW, baseH } = getFreeTextMetrics(getMeasureCtx(), item);
  const scaledW = baseW * item.scale;
  const scaledH = baseH * item.scale;
  return {
    kind: 'text',
    id: item.id,
    x: item.x * CANVAS_W - scaledW / 2,
    y: item.y * CANVAS_H - scaledH / 2,
    width: scaledW,
    height: scaledH,
  };
}

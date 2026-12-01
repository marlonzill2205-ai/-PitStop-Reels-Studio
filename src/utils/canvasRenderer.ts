import type {
  CrewFlagId,
  OverlayId,
  OverlayRect,
  OverlayStyle,
  RallyStage,
  StudioState,
  TrackPoint,
} from '../types/studio';
import { applyCanvasColorGrade, buildMediaCssFilter } from './canvasFilters';
import { calculateAvgSpeedKmh } from './kmlParser';

export const CANVAS_W = 1080;
export const CANVAS_H = 1920;

let cachedMediaCanvas: HTMLCanvasElement | null = null;
function getMediaBufferCanvas(): HTMLCanvasElement {
  if (!cachedMediaCanvas) {
    cachedMediaCanvas = document.createElement('canvas');
    cachedMediaCanvas.width = CANVAS_W;
    cachedMediaCanvas.height = CANVAS_H;
  }
  return cachedMediaCanvas;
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
  const baseW = 540;
  const textMaxW = baseW - 70;
  const lengthText = (activeStage?.officialLengthLine || '').trim();
  const scheduleText = (activeStage?.scheduleLine || '').trim();

  let lengthLines: string[] = lengthText ? [lengthText] : [];
  let scheduleLines: string[] = scheduleText ? [scheduleText] : [];

  if (ctx) {
    ctx.save();
    if (lengthText) {
      ctx.font = `700 17px ${FONT_MONO}`;
      lengthLines = wrapTextLines(ctx, lengthText, textMaxW);
    }
    if (scheduleText) {
      ctx.font = `500 18px ${FONT_SANS}`;
      scheduleLines = wrapTextLines(ctx, scheduleText, textMaxW);
    }
    ctx.restore();
  }

  let curY = 58;
  const lengthY = curY;
  if (lengthLines.length > 0) {
    curY += lengthLines.length * 22 + 4;
  }

  const scheduleY = curY;
  if (scheduleLines.length > 0) {
    curY += scheduleLines.length * 24 + 2;
  }

  const hasDetails = lengthLines.length > 0 || scheduleLines.length > 0;
  const barHeight = hasDetails ? Math.max(42, curY - 24) : 36;
  const statsY = hasDetails ? curY + 12 : 72;
  const dividerY = statsY + 62;
  const bottomY = dividerY + 16;
  const showBottomRow = state.stageStats.showTime || state.stageStats.showAvgSpeed;
  const baseH = showBottomRow ? dividerY + 92 : statsY + 76;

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

function applyCleanTextShadow(ctx: CanvasRenderingContext2D, style: OverlayStyle) {
  if (style === 'clean') {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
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
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = 'rgba(10, 10, 14, 0.76)';
  ctx.fill();
  resetShadow(ctx);

  roundRectPath(ctx, x, y, w, h, radius);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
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

  // Left & Right Handles
  ctx.beginPath();
  ctx.moveTo(-11, -13);
  ctx.bezierCurveTo(-21, -13, -21, 0, -10, 2);
  ctx.moveTo(11, -13);
  ctx.bezierCurveTo(21, -13, 21, 0, 10, 2);
  ctx.stroke();

  // Cup bowl
  ctx.beginPath();
  ctx.moveTo(-12, -17);
  ctx.lineTo(12, -17);
  ctx.lineTo(10, -2);
  ctx.quadraticCurveTo(9, 7, 0, 9);
  ctx.quadraticCurveTo(-9, 7, -10, -2);
  ctx.closePath();
  ctx.fill();

  // Stem
  ctx.fillRect(-2.5, 8, 5, 8);

  // Pedestal base
  ctx.beginPath();
  ctx.moveTo(-10, 16);
  ctx.lineTo(10, 16);
  ctx.lineTo(12, 21);
  ctx.lineTo(-12, 21);
  ctx.closePath();
  ctx.fill();

  // Highlight stripe on cup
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

  // Checkered / racing stripes inside crest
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

  // Outer wheel rim
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.strokeStyle = '#E4E4E7';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Red 12-o'clock motorsport center stripe
  ctx.beginPath();
  ctx.arc(0, 0, radius, -Math.PI / 2 - 0.3, -Math.PI / 2 + 0.3);
  ctx.strokeStyle = '#DC2626';
  ctx.lineWidth = 2.8;
  ctx.stroke();

  // 3 steering spokes
  ctx.strokeStyle = '#D4D4D8';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-radius * 0.82, 0);
  ctx.lineTo(radius * 0.82, 0);
  ctx.moveTo(0, 0);
  ctx.lineTo(0, radius * 0.82);
  ctx.stroke();

  // Center horn/hub cap
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.28, 0, Math.PI * 2);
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

  // Top crown & side pusher
  ctx.strokeStyle = '#E4E4E7';
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.92);
  ctx.lineTo(0, -radius * 1.28);
  ctx.moveTo(-radius * 0.28, -radius * 1.28);
  ctx.lineTo(radius * 0.28, -radius * 1.28);
  ctx.moveTo(radius * 0.68, -radius * 0.68);
  ctx.lineTo(radius * 0.96, -radius * 0.96);
  ctx.stroke();

  // Watch body bezel
  ctx.beginPath();
  ctx.arc(0, radius * 0.08, radius * 0.88, 0, Math.PI * 2);
  ctx.strokeStyle = '#E4E4E7';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Red sweep hand
  ctx.beginPath();
  ctx.moveTo(0, radius * 0.08);
  ctx.lineTo(radius * 0.48, -radius * 0.34);
  ctx.strokeStyle = '#EF4444';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Center pivot
  ctx.beginPath();
  ctx.arc(0, radius * 0.08, 1.7, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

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
      // Bandeira oficial do Rio Grande do Sul (diagonal verde / vermelho / amarelo)
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#00923F';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w * 0.72, y);
      ctx.lineTo(x, y + h * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.moveTo(x + w, y + h);
      ctx.lineTo(x + w * 0.28, y + h);
      ctx.lineTo(x + w, y + h * 0.15);
      ctx.closePath();
      ctx.fill();
      // Subtle center crest emblem
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w * 0.08, h * 0.17, 0, 0, Math.PI * 2);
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
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.stroke();
  ctx.restore();
}

function projectPointsToBox(
  points: TrackPoint[],
  bounds: { minLat: number; maxLat: number; minLon: number; maxLon: number },
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): Array<{ x: number; y: number; distKm: number }> {
  const avgLatRad = (((bounds.minLat + bounds.maxLat) / 2) * Math.PI) / 180;
  const lonScale = Math.cos(avgLatRad);

  const rawW = Math.max((bounds.maxLon - bounds.minLon) * lonScale, 1e-6);
  const rawH = Math.max(bounds.maxLat - bounds.minLat, 1e-6);

  const scale = Math.min(boxW / rawW, boxH / rawH);
  const drawnW = rawW * scale;
  const drawnH = rawH * scale;
  const offsetX = boxX + (boxW - drawnW) / 2;
  const offsetY = boxY + (boxH - drawnH) / 2;

  return points.map((p) => {
    const nx = (p.lon - bounds.minLon) * lonScale;
    const ny = bounds.maxLat - p.lat;
    return {
      x: offsetX + nx * scale,
      y: offsetY + ny * scale,
      distKm: p.distKm,
    };
  });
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

export function renderStudioFrame(
  ctx: CanvasRenderingContext2D,
  state: StudioState,
  currentTimeSec: number,
  mediaEl: HTMLImageElement | HTMLVideoElement | null,
  logoEl: HTMLImageElement | null
): OverlayRect[] {
  const duration = Math.max(state.durationSec, 0.1);
  const progress = clamp(currentTimeSec / duration, 0, 1);

  // 1. Background Clear
  ctx.save();
  ctx.fillStyle = '#09090B';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // 2. Background Media (Photo or Video)
  if (mediaEl) {
    const srcW =
      mediaEl instanceof HTMLVideoElement ? mediaEl.videoWidth : mediaEl.naturalWidth;
    const srcH =
      mediaEl instanceof HTMLVideoElement ? mediaEl.videoHeight : mediaEl.naturalHeight;

    if (srcW > 0 && srcH > 0) {
      const baseScale = Math.max(CANVAS_W / srcW, CANVAS_H / srcH);
      const kbMultiplier =
        state.media.type === 'image' && state.media.kenBurns ? 1 + 0.12 * progress : 1;
      const totalZoom = clamp(state.media.zoom, 1, 3) * kbMultiplier;

      const drawW = srcW * baseScale * totalZoom;
      const drawH = srcH * baseScale * totalZoom;

      const extraW = Math.max(0, (drawW - CANVAS_W) / 2);
      const extraH = Math.max(0, (drawH - CANVAS_H) / 2);

      // Allow free pan even at 1.0x slightly or strictly proportional + comfortable range
      const maxPanX = Math.max(extraW, CANVAS_W * 0.25 * (totalZoom - 1 + 0.25));
      const maxPanY = Math.max(extraH, CANVAS_H * 0.25 * (totalZoom - 1 + 0.25));

      const drawX = (CANVAS_W - drawW) / 2 + state.media.panX * maxPanX;
      const drawY = (CANVAS_H - drawH) / 2 + state.media.panY * maxPanY;

      const filterId = state.media.visualFilter || 'original';
      const intensity = state.media.filterIntensity ?? 1;
      const cssFilter = buildMediaCssFilter(
        filterId,
        intensity,
        state.media.brightness,
        state.media.contrast
      );

      const needsIsolatedGrade = filterId !== 'original' && intensity > 0.005;
      if (needsIsolatedGrade) {
        const bufCanvas = getMediaBufferCanvas();
        const bctx = bufCanvas.getContext('2d');
        if (bctx) {
          bctx.save();
          bctx.fillStyle = '#09090B';
          bctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          if ('filter' in bctx) {
            bctx.filter = cssFilter;
          }
          bctx.drawImage(mediaEl, drawX, drawY, drawW, drawH);
          bctx.filter = 'none';
          bctx.restore();

          applyCanvasColorGrade(bctx, CANVAS_W, CANVAS_H, filterId, intensity);
          ctx.drawImage(bufCanvas, 0, 0);
        }
      } else {
        ctx.save();
        if ('filter' in ctx) {
          ctx.filter = cssFilter;
        }
        ctx.drawImage(mediaEl, drawX, drawY, drawW, drawH);
        ctx.restore();
      }
    }
  }

  // 3. Vignette & subtle edge contrast
  if (state.media.vignette > 0.01) {
    const vigGrad = ctx.createRadialGradient(
      CANVAS_W / 2,
      CANVAS_H / 2,
      CANVAS_W * 0.26,
      CANVAS_W / 2,
      CANVAS_H / 2,
      CANVAS_H * 0.72
    );
    vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vigGrad.addColorStop(1, `rgba(0, 0, 0, ${(state.media.vignette * 0.88).toFixed(3)})`);
    ctx.fillStyle = vigGrad;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  }

  const activeStage: RallyStage | undefined =
    state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];

  const rects: OverlayRect[] = [];

  // Helper to position an overlay centered at (normX, normY) with scale
  const placeOverlay = (
    id: OverlayId,
    baseW: number,
    baseH: number,
    drawFn: (w: number, h: number) => void
  ) => {
    const tr = state.overlays[id];
    if (!tr || !tr.visible) return;
    const scaledW = baseW * tr.scale;
    const scaledH = baseH * tr.scale;
    const cx = tr.x * CANVAS_W;
    const cy = tr.y * CANVAS_H;
    const topLeftX = cx - scaledW / 2;
    const topLeftY = cy - scaledH / 2;

    ctx.save();
    ctx.translate(topLeftX, topLeftY);
    ctx.scale(tr.scale, tr.scale);
    drawFn(baseW, baseH);
    ctx.restore();

    rects.push({
      id,
      x: topLeftX,
      y: topLeftY,
      width: scaledW,
      height: scaledH,
    });
  };

  // === OVERLAY 1: EVENT HEADER & LOGO ===
  placeOverlay('eventHeader', 940, 122, (w, h) => {
    const cfg = state.eventHeader;
    const style = state.overlays.eventHeader.bgStyle;
    drawOverlaySurface(ctx, 0, 0, w, h, style, 22);

    ctx.save();
    applyCleanTextShadow(ctx, style);

    let textStartX = 28;
    if (cfg.showLogo) {
      const logoBox = 78;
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

    // Red motorsport stripe marker
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(textStartX, 26, 44, 5);

    ctx.font = `800 44px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'top';
    ctx.fillText(truncateText(ctx, cfg.title || 'CAMPEONATO DE RALLY', availW), textStartX, 36);

    ctx.font = `600 22px ${FONT_SANS}`;
    ctx.fillStyle = '#D4D4D8';
    ctx.fillText(truncateText(ctx, cfg.subtitle || 'Etapa Oficial', availW), textStartX, 82);

    ctx.restore();
  });

  // === OVERLAY 2: MINIMAPA ANIMADO DA PISTA ===
  if (activeStage && activeStage.points.length >= 2) {
    placeOverlay('minimap', 450, 450, (w, h) => {
      const cfg = state.minimap;
      const style = state.overlays.minimap.bgStyle;
      drawOverlaySurface(ctx, 0, 0, w, h, style, 28);

      const pad = 42;
      const boxX = pad;
      const boxY = pad;
      const boxW = w - pad * 2;
      const boxH = h - pad * 2;

      // Compute geographic bounding box
      // If showOtherStages is on, use activeStage bounds so active stage stays prominent, or include visible stages?
      // Keeping bounds focused on activeStage ensures the target special fills the frame nicely while background stages still pass through!
      let minLat = Infinity;
      let maxLat = -Infinity;
      let minLon = Infinity;
      let maxLon = -Infinity;

      for (const pt of activeStage.points) {
        if (pt.lat < minLat) minLat = pt.lat;
        if (pt.lat > maxLat) maxLat = pt.lat;
        if (pt.lon < minLon) minLon = pt.lon;
        if (pt.lon > maxLon) maxLon = pt.lon;
      }

      const bounds = { minLat, maxLat, minLon, maxLon };

      // Clip inside minimap box with small bleed for glow
      ctx.save();
      roundRectPath(ctx, 10, 10, w - 20, h - 20, 20);
      ctx.clip();

      // Other stages at 20% opacity if enabled
      if (cfg.showOtherStages) {
        const otherStages = state.stages.filter(
          (s) => s.id !== activeStage.id && (!state.ignoreTransit || !s.isIgnoredByDefault)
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
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
          ctx.lineWidth = Math.max(2.5, cfg.thickness * 0.5);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
          ctx.restore();
        }
      }

      const projectedActive = projectPointsToBox(
        activeStage.points,
        bounds,
        boxX,
        boxY,
        boxW,
        boxH
      );

      // Ghost full track of active stage
      ctx.save();
      if (style === 'clean') {
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 10;
      }
      ctx.beginPath();
      projectedActive.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = cfg.thickness;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      // Discrete start and end dots (no text clutter!)
      const startPt = projectedActive[0];
      const endPt = projectedActive[projectedActive.length - 1];

      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath();
      ctx.arc(startPt.x, startPt.y, Math.max(5, cfg.thickness * 0.65), 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(endPt.x, endPt.y, Math.max(5.5, cfg.thickness * 0.72), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Animated active route up to progress
      const { slice, head } = getInterpolatedPointAtProgress(projectedActive, progress);
      if (slice.length >= 2) {
        ctx.save();
        ctx.shadowColor = cfg.color;
        ctx.shadowBlur = cfg.neonGlow * 1.8;
        ctx.beginPath();
        slice.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.strokeStyle = cfg.color;
        ctx.lineWidth = cfg.thickness;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();

        // Crisp inner bright filament
        resetShadow(ctx);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = Math.max(1.5, cfg.thickness * 0.28);
        ctx.stroke();
        ctx.restore();
      }

      // Luminous neon tip dot
      ctx.save();
      const haloR = Math.max(16, cfg.thickness * 2.4 + cfg.neonGlow * 0.45);
      const tipGrad = ctx.createRadialGradient(head.x, head.y, 1, head.x, head.y, haloR);
      tipGrad.addColorStop(0, '#FFFFFF');
      tipGrad.addColorStop(0.32, cfg.color);
      tipGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = tipGrad;
      ctx.beginPath();
      ctx.arc(head.x, head.y, haloR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(head.x, head.y, Math.max(5.5, cfg.thickness * 0.78), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    });
  }

  // === OVERLAY 3: STAGE STATS (Especial, Extensão, Horários, Km Animado, Elevação, Tempo & Média) ===
  if (activeStage) {
    const sc = state.stageStats;
    const showBottomRow = sc.showTime || sc.showAvgSpeed;
    const layout = computeStageStatsLayout(ctx, state, activeStage);

    placeOverlay('stageStats', layout.baseW, layout.baseH, (w, h) => {
      const style = state.overlays.stageStats.bgStyle;
      drawOverlaySurface(ctx, 0, 0, w, h, style, 22);

      ctx.save();
      applyCleanTextShadow(ctx, style);

      // Left motorsport accent bar spanning title + 2 detail lines
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(26, 24, 6, layout.barHeight);

      ctx.font = `700 32px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'top';
      ctx.fillText(truncateText(ctx, activeStage.customName, w - 68), 44, 22);

      // Linha 1: Extensão oficial em destaque sutil (sem truncar)
      if (layout.lengthLines.length > 0) {
        ctx.font = `700 17px ${FONT_MONO}`;
        ctx.fillStyle = '#FCA5A5';
        layout.lengthLines.forEach((line, idx) => {
          ctx.fillText(line, 44, layout.lengthY + idx * 22);
        });
      }

      // Linha 2: Largadas / passagens com quebra de linha automática (sem truncar)
      if (layout.scheduleLines.length > 0) {
        ctx.font = `500 18px ${FONT_SANS}`;
        ctx.fillStyle = '#E4E4E7';
        layout.scheduleLines.forEach((line, idx) => {
          ctx.fillText(line, 44, layout.scheduleY + idx * 24);
        });
      }

      // Animated distance + elevation summary
      const animatedKm = activeStage.distanceKm * progress;
      ctx.font = `700 44px ${FONT_MONO}`;
      ctx.fillStyle = '#FFFFFF';
      const kmText = `${animatedKm.toFixed(1)}`;
      ctx.fillText(kmText, 26, layout.statsY);
      const kmWidth = ctx.measureText(kmText).width;

      ctx.font = `500 22px ${FONT_MONO}`;
      ctx.fillStyle = '#A1A1AA';
      ctx.fillText(` / ${activeStage.distanceKm.toFixed(1)} km`, 26 + kmWidth + 2, layout.statsY + 16);

      // Elevation right-aligned
      const eleMax = activeStage.maxElevation ?? 0;
      const eleGain = activeStage.elevationGain ?? 0;
      ctx.font = `600 20px ${FONT_MONO}`;
      ctx.fillStyle = '#D4D4D8';
      ctx.textAlign = 'right';
      ctx.fillText(`ALT ${eleMax}m · +${eleGain}m`, w - 26, layout.statsY + 16);
      ctx.textAlign = 'left';

      // Bottom row: Official Time & Avg Speed
      if (showBottomRow) {
        ctx.fillStyle = style === 'card' ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.35)';
        ctx.fillRect(26, layout.dividerY, w - 52, 1.5);

        let colX = 26;
        if (sc.showTime) {
          ctx.font = `600 16px ${FONT_SANS}`;
          ctx.fillStyle = '#A1A1AA';
          ctx.fillText('TEMPO OFICIAL', colX, layout.bottomY);

          ctx.font = `700 32px ${FONT_MONO}`;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(sc.officialTime.trim() || '--:--', colX, layout.bottomY + 23);
          colX += 250;
        }

        if (sc.showAvgSpeed) {
          const avgSpeed = calculateAvgSpeedKmh(activeStage.distanceKm, sc.officialTime);
          ctx.font = `600 16px ${FONT_SANS}`;
          ctx.fillStyle = '#A1A1AA';
          ctx.fillText('VELOCIDADE MÉDIA', colX, layout.bottomY);

          ctx.font = `700 32px ${FONT_MONO}`;
          ctx.fillStyle = '#DC2626';
          ctx.fillText(
            avgSpeed ? `${avgSpeed.toFixed(1)} km/h` : '-- km/h',
            colX,
            layout.bottomY + 23
          );
        }
      }

      ctx.restore();
    });
  }

  // === OVERLAY 4: CREW BADGE & PODIUM (COMPACT FIA TIMING / WRC TV STYLE) ===
  placeOverlay('crewBadge', 640, 178, (w, h) => {
    const cfg = state.crewBadge;
    const style = state.overlays.crewBadge.bgStyle;
    drawOverlaySurface(ctx, 0, 0, w, h, style, 20);

    ctx.save();
    applyCleanTextShadow(ctx, style);

    const normPlace = cfg.placement.trim();
    const hasPlacement = normPlace.length > 0;
    const isGold = normPlace === '1º' || normPlace === '1';
    const isSilver = normPlace === '2º' || normPlace === '2';
    const isBronze = normPlace === '3º' || normPlace === '3';
    const isTop3 = isGold || isSilver || isBronze;

    // 1. Left: Official Rally Door Plate (white high-contrast plate, red top band, chamfered border)
    const plateX = 18;
    const plateY = 18;
    const plateW = 108;
    const plateH = h - 36;
    const plateCut = 12;

    ctx.save();
    resetShadow(ctx);
    chamferedRectPath(ctx, plateX, plateY, plateW, plateH, plateCut);
    const plateGrad = ctx.createLinearGradient(plateX, plateY, plateX, plateY + plateH);
    plateGrad.addColorStop(0, '#FFFFFF');
    plateGrad.addColorStop(1, '#E4E4E7');
    ctx.fillStyle = plateGrad;
    ctx.fill();

    // Red top header band ("CAR · Nº") inside clipped chamfered plate
    ctx.save();
    chamferedRectPath(ctx, plateX, plateY, plateW, plateH, plateCut);
    ctx.clip();

    const bandGrad = ctx.createLinearGradient(plateX, plateY, plateX + plateW, plateY + 30);
    bandGrad.addColorStop(0, '#DC2626');
    bandGrad.addColorStop(1, '#B91C1C');
    ctx.fillStyle = bandGrad;
    ctx.fillRect(plateX, plateY, plateW, 30);

    // Subtle dark hairline under red header band
    ctx.fillStyle = '#18181B';
    ctx.fillRect(plateX, plateY + 30, plateW, 2);

    // Subtle corner technical tick marks at bottom
    ctx.fillStyle = 'rgba(24, 24, 27, 0.25)';
    ctx.fillRect(plateX + 12, plateY + plateH - 7, 14, 2);
    ctx.fillRect(plateX + plateW - 26, plateY + plateH - 7, 14, 2);
    ctx.restore();

    // Chamfered technical outer border
    chamferedRectPath(ctx, plateX, plateY, plateW, plateH, plateCut);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.stroke();

    ctx.font = `800 13px ${FONT_SANS}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('CAR · Nº', plateX + plateW / 2, plateY + 8);

    ctx.font = `800 76px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#09090B';
    ctx.fillText(
      truncateText(ctx, cfg.carNumber || '00', plateW - 14),
      plateX + plateW / 2,
      plateY + 42
    );
    ctx.restore();

    // 2. Center: Flags + Steering Wheel (Driver) / Stopwatch (Co-Driver) + FIA Timing Car Model
    const infoX = plateX + plateW + 18;
    const sealW = 132;
    const podiumReserve = hasPlacement ? sealW + 34 : 24;
    const infoMaxW = w - infoX - podiumReserve;

    const flagId = cfg.flag || 'none';
    const hasFlag = flagId !== 'none';
    const flagW = 24;
    const flagH = 16;

    ctx.textBaseline = 'top';

    // Driver row: [Flag] + [Steering Wheel] + Driver Name
    if (hasFlag) {
      drawMiniFlag(ctx, flagId, infoX, 24, flagW, flagH);
    }
    const driverIconX = (hasFlag ? infoX + flagW + 9 : infoX) + 10;
    drawSteeringWheelIcon(ctx, driverIconX, 32, 9.5);
    const driverTextX = driverIconX + 16;

    ctx.font = `800 35px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(
      truncateText(ctx, cfg.driver || 'Piloto', infoMaxW - (driverTextX - infoX)),
      driverTextX,
      15
    );

    // Co-Driver row: [Flag] + [Stopwatch] + Larger Co-Driver Name
    if (hasFlag) {
      drawMiniFlag(ctx, flagId, infoX, 61, flagW, flagH);
    }
    const coDriverIconX = (hasFlag ? infoX + flagW + 9 : infoX) + 10;
    drawStopwatchIcon(ctx, coDriverIconX, 69, 9.5);
    const coDriverTextX = coDriverIconX + 16;

    ctx.font = `700 30px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#F4F4F5';
    ctx.fillText(
      truncateText(ctx, cfg.coDriver || 'Navegador', infoMaxW - (coDriverTextX - infoX)),
      coDriverTextX,
      54
    );

    // Divider above FIA Timing footer
    ctx.fillStyle = style === 'card' ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.35)';
    ctx.fillRect(infoX, 94, infoMaxW, 1.5);

    const carModelText = (cfg.carModel || '').trim();
    const handleRaw = cfg.instagram.trim();
    const handle = handleRaw
      ? handleRaw.startsWith('@')
        ? handleRaw
        : `@${handleRaw}`
      : '';
    const teamText = cfg.team.trim();
    const footerParts = [teamText, handle].filter(Boolean);
    const footerFull = footerParts.join(' · ') || 'Equipe Rally';

    if (carModelText) {
      // FIA Timing condensed Car Model / Category line
      ctx.font = `700 22px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(
        truncateText(ctx, carModelText.toUpperCase(), infoMaxW),
        infoX,
        101
      );

      const categoryWhenNoPodium = !hasPlacement ? cfg.category.trim().toUpperCase() : '';
      const teamAvailW = categoryWhenNoPodium ? Math.max(110, infoMaxW - 115) : infoMaxW;
      ctx.font = `600 17px ${FONT_SANS}`;
      ctx.fillStyle = '#D4D4D8';
      ctx.fillText(truncateText(ctx, footerFull, teamAvailW), infoX, 133);

      if (categoryWhenNoPodium) {
        ctx.font = `700 16px ${FONT_MONO}`;
        ctx.fillStyle = '#FCA5A5';
        ctx.textAlign = 'right';
        ctx.fillText(truncateText(ctx, categoryWhenNoPodium, 108), w - 22, 134);
        ctx.textAlign = 'left';
      }
    } else {
      const categoryWhenNoPodium = !hasPlacement ? cfg.category.trim().toUpperCase() : '';
      const footerAvailW = categoryWhenNoPodium ? Math.max(120, infoMaxW - 120) : infoMaxW;

      ctx.font = `600 19px ${FONT_SANS}`;
      ctx.fillStyle = '#E4E4E7';
      ctx.fillText(truncateText(ctx, footerFull, footerAvailW), infoX, 114);

      if (categoryWhenNoPodium) {
        ctx.font = `700 16px ${FONT_MONO}`;
        ctx.fillStyle = '#FCA5A5';
        ctx.textAlign = 'right';
        ctx.fillText(truncateText(ctx, categoryWhenNoPodium, 110), w - 22, 115);
        ctx.textAlign = 'left';
      }
    }

    // 3. Right: Sleek Vertical Metallic Translucent Podium Seal
    if (hasPlacement) {
      const sealH = h - 32;
      const sealX = w - sealW - 16;
      const sealY = 16;

      const accentColor = isGold
        ? '#FACC15'
        : isSilver
        ? '#E2E8F0'
        : isBronze
        ? '#F59E0B'
        : '#D4D4D8';

      ctx.save();
      resetShadow(ctx);

      // Translucent metallic gradient fill
      roundRectPath(ctx, sealX, sealY, sealW, sealH, 16);
      const sealGrad = ctx.createLinearGradient(sealX, sealY, sealX + sealW, sealY + sealH);
      if (isGold) {
        sealGrad.addColorStop(0, 'rgba(250, 204, 21, 0.30)');
        sealGrad.addColorStop(0.5, 'rgba(234, 179, 8, 0.14)');
        sealGrad.addColorStop(1, 'rgba(161, 98, 7, 0.36)');
      } else if (isSilver) {
        sealGrad.addColorStop(0, 'rgba(241, 245, 249, 0.28)');
        sealGrad.addColorStop(0.5, 'rgba(148, 163, 184, 0.14)');
        sealGrad.addColorStop(1, 'rgba(71, 85, 105, 0.36)');
      } else if (isBronze) {
        sealGrad.addColorStop(0, 'rgba(251, 146, 60, 0.28)');
        sealGrad.addColorStop(0.5, 'rgba(217, 119, 6, 0.14)');
        sealGrad.addColorStop(1, 'rgba(120, 53, 15, 0.40)');
      } else {
        sealGrad.addColorStop(0, 'rgba(82, 82, 91, 0.48)');
        sealGrad.addColorStop(1, 'rgba(24, 24, 27, 0.68)');
      }
      ctx.fillStyle = sealGrad;
      ctx.fill();

      // Subtle diagonal metallic highlight inside clipped seal
      ctx.save();
      roundRectPath(ctx, sealX, sealY, sealW, sealH, 16);
      ctx.clip();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.beginPath();
      ctx.moveTo(sealX, sealY + 18);
      ctx.lineTo(sealX + sealW, sealY - 8);
      ctx.lineTo(sealX + sealW, sealY + 36);
      ctx.lineTo(sealX, sealY + 62);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Metallic border
      roundRectPath(ctx, sealX, sealY, sealW, sealH, 16);
      ctx.lineWidth = 2;
      ctx.strokeStyle = accentColor;
      ctx.stroke();

      const sealCenterX = sealX + sealW / 2;

      if (isTop3) {
        // Radial glow behind trophy
        const glowGrad = ctx.createRadialGradient(
          sealCenterX,
          sealY + 34,
          2,
          sealCenterX,
          sealY + 34,
          38
        );
        glowGrad.addColorStop(
          0,
          isGold
            ? 'rgba(250, 204, 21, 0.42)'
            : isSilver
            ? 'rgba(226, 232, 240, 0.34)'
            : 'rgba(245, 158, 11, 0.38)'
        );
        glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = glowGrad;
        ctx.beginPath();
        ctx.arc(sealCenterX, sealY + 34, 38, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.shadowColor = accentColor;
        ctx.shadowBlur = 12;
        drawMetallicTrophy(
          ctx,
          sealCenterX,
          sealY + 34,
          40,
          isGold ? 'gold' : isSilver ? 'silver' : 'bronze'
        );
        ctx.restore();

        ctx.font = `800 40px ${FONT_DISPLAY}`;
        ctx.fillStyle = accentColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(normPlace, sealCenterX, sealY + 60);
      } else {
        ctx.font = `700 13px ${FONT_SANS}`;
        ctx.fillStyle = '#D4D4D8';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('POSIÇÃO', sealCenterX, sealY + 22);

        ctx.font = `800 46px ${FONT_DISPLAY}`;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(truncateText(ctx, normPlace, sealW - 16), sealCenterX, sealY + 42);
      }

      // Subtle divider + placement label right below ("GERAL", "RALLY 5", etc.)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fillRect(sealX + 18, sealY + 108, sealW - 36, 1.2);

      const placementTag = (cfg.category.trim() || 'GERAL').toUpperCase();
      ctx.font = `700 15px ${FONT_MONO}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(truncateText(ctx, placementTag, sealW - 18), sealCenterX, sealY + 116);

      ctx.restore();
    }

    ctx.restore();
  });

  // === OVERLAY 5: GRÁFICO DE ALTIMETRIA ===
  if (activeStage && activeStage.points.length >= 2) {
    placeOverlay('elevationChart', 940, 190, (w, h) => {
      const style = state.overlays.elevationChart.bgStyle;
      drawOverlaySurface(ctx, 0, 0, w, h, style, 22);

      const pts = activeStage.points;
      const eles = pts.map((p) => p.ele ?? 0);
      const minE = Math.min(...eles);
      const maxE = Math.max(...eles);
      const spanE = Math.max(maxE - minE, 10);

      ctx.save();
      applyCleanTextShadow(ctx, style);

      ctx.font = `700 22px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#E4E4E7';
      ctx.textBaseline = 'top';
      ctx.fillText('PERFIL DE ALTIMETRIA', 26, 18);

      const curEle = getElevationAtProgress(pts, progress);
      ctx.font = `700 22px ${FONT_MONO}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'right';
      ctx.fillText(
        `${Math.round(curEle)} m  ·  MÍN ${Math.round(minE)}m / MÁX ${Math.round(maxE)}m`,
        w - 26,
        18
      );
      ctx.textAlign = 'left';
      resetShadow(ctx);

      const chartX = 26;
      const chartY = 58;
      const chartW = w - 52;
      const chartH = h - 78;
      const totalDist = Math.max(pts[pts.length - 1].distKm, 0.001);

      const coords = pts.map((p) => {
        const px = chartX + (p.distKm / totalDist) * chartW;
        const normY = (p.ele ?? minE) - minE;
        const py = chartY + chartH - (normY / spanE) * (chartH - 12) - 4;
        return { x: px, y: py };
      });

      // Full ghost profile
      ctx.beginPath();
      ctx.moveTo(coords[0].x, chartY + chartH);
      coords.forEach((c) => ctx.lineTo(c.x, c.y));
      ctx.lineTo(coords[coords.length - 1].x, chartY + chartH);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.fill();

      ctx.beginPath();
      coords.forEach((c, i) => {
        if (i === 0) ctx.moveTo(c.x, c.y);
        else ctx.lineTo(c.x, c.y);
      });
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.30)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Active progress clip for filled area
      const activeX = chartX + progress * chartW;
      ctx.save();
      ctx.beginPath();
      ctx.rect(chartX, chartY - 12, Math.max(0, activeX - chartX), chartH + 20);
      ctx.clip();

      const areaGrad = ctx.createLinearGradient(0, chartY, 0, chartY + chartH);
      areaGrad.addColorStop(0, 'rgba(220, 38, 38, 0.55)');
      areaGrad.addColorStop(1, 'rgba(220, 38, 38, 0.04)');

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
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();

      // Synchronized marker vertical line & dot
      const markerY = chartY + chartH - ((curEle - minE) / spanE) * (chartH - 12) - 4;
      ctx.beginPath();
      ctx.moveTo(activeX, chartY);
      ctx.lineTo(activeX, chartY + chartH);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Glow dot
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
      baseH = 122;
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
    case 'crewBadge':
      baseW = 640;
      baseH = 178;
      break;
    case 'elevationChart':
      baseW = 940;
      baseH = 190;
      break;
  }

  const scaledW = baseW * tr.scale;
  const scaledH = baseH * tr.scale;
  return {
    id,
    x: tr.x * CANVAS_W - scaledW / 2,
    y: tr.y * CANVAS_H - scaledH / 2,
    width: scaledW,
    height: scaledH,
  };
}


import type {
  AspectRatioId,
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
import {
  applyCanvasColorGrade,
  applyCanvasTemperatureGrade,
  buildMediaCssFilter,
} from './canvasFilters';
import { calculateAvgSpeedKmh, extractStageCodeAndName } from './kmlParser';
import {
  formatTelemetryClock,
  isBeforeLockedTelemetryStart,
  resolveActiveTelemetryTrack,
  resolveTelemetryTimeSec,
  sampleTelemetryAtTime,
} from './telemetryParser';
import { getTotalTimelineDuration, resolveClipAtTime } from './timeline';

export const CANVAS_W = 1080;
export const CANVAS_H = 1920;
export const PREVIEW_SCALE = 0.5;
export const PREVIEW_W = CANVAS_W * PREVIEW_SCALE;
export const PREVIEW_H = CANVAS_H * PREVIEW_SCALE;

export interface AspectRatioMeta {
  id: AspectRatioId;
  label: string;
  shortLabel: string;
  description: string;
  width: number;
  height: number;
  previewScale: number;
  previewW: number;
  previewH: number;
  cssAspect: string;
}

export const ASPECT_RATIO_OPTIONS: AspectRatioMeta[] = [
  {
    id: '9:16',
    label: 'Stories / Reels',
    shortLabel: '9:16',
    description: '1080×1920 Vertical',
    width: 1080,
    height: 1920,
    previewScale: 0.5,
    previewW: 540,
    previewH: 960,
    cssAspect: '9 / 16',
  },
  {
    id: '4:5',
    label: 'Feed Retrato',
    shortLabel: '4:5',
    description: '1080×1350 Ideal Fotos',
    width: 1080,
    height: 1350,
    previewScale: 0.5,
    previewW: 540,
    previewH: 675,
    cssAspect: '4 / 5',
  },
  {
    id: '1:1',
    label: 'Feed Quadrado',
    shortLabel: '1:1',
    description: '1080×1080 Carrossel',
    width: 1080,
    height: 1080,
    previewScale: 0.5,
    previewW: 540,
    previewH: 540,
    cssAspect: '1 / 1',
  },
  {
    id: '16:9',
    label: 'Widescreen / YouTube 4K',
    shortLabel: '16:9',
    description: '1920×1080 / 4K 3840×2160',
    width: 1920,
    height: 1080,
    previewScale: 0.5,
    previewW: 960,
    previewH: 540,
    cssAspect: '16 / 9',
  },
];

export function getCanvasDimensions(aspectRatio?: AspectRatioId): AspectRatioMeta {
  return (
    ASPECT_RATIO_OPTIONS.find((opt) => opt.id === aspectRatio) || ASPECT_RATIO_OPTIONS[0]
  );
}

export type ExportLayerSurface = OffscreenCanvas | HTMLCanvasElement;

export interface StaticExportLayerCache {
  exportScale: number;
  canvasW: number;
  canvasH: number;
  staticSceneCanvas: ExportLayerSurface | null;
  bakedOverlayIds: Set<OverlayId>;
  staticTopCanvas: ExportLayerSurface | null;
  bakedTopOverlayIds: Set<OverlayId>;
  bakedFreeTextIds: Set<string>;
  bakedSponsorBar: boolean;
  minimapBaseCanvas: ExportLayerSurface | null;
  minimapProjectedActive: Array<{ x: number; y: number; distKm: number }> | null;
  hudFooterBaseCanvas: ExportLayerSurface | null;
  hudFooterMinimapProjected: Array<{ x: number; y: number; distKm: number }> | null;
  hudFooterSepColor: string;
  elevationBaseCanvas: ExportLayerSurface | null;
  elevationCoords: Array<{ x: number; y: number }> | null;
  elevationMinE: number;
  elevationMaxE: number;
  speedoBaseCanvas: ExportLayerSurface | null;
  gForceBaseCanvas: ExportLayerSurface | null;
  timeDeltaBaseCanvas: ExportLayerSurface | null;
  dispose: () => void;
}

export interface RenderFrameOptions {
  backgroundOverride?: 'transparent' | '#00B140' | '#000000';
  mediaMap?: Map<string, HTMLImageElement | HTMLVideoElement>;
  watermarkCanvas?: HTMLCanvasElement | HTMLImageElement | null;
  sponsorCanvases?: Map<string, HTMLCanvasElement | HTMLImageElement>;
  hideOverlays?: boolean;
  disableBgCache?: boolean;
  previewMode?: boolean;
  exportScale?: number;
  staticExportCache?: StaticExportLayerCache | null;
  /** Internal filter used during one-time static layer baking */
  _bakePass?: {
    onlyOverlayIds?: Set<OverlayId>;
    includeFreeTextIds?: Set<string>;
    includeSponsorBar?: boolean;
  };
}

let cachedMediaCanvas: HTMLCanvasElement | null = null;
function getMediaBufferCanvas(w: number, h: number): HTMLCanvasElement {
  if (!cachedMediaCanvas) {
    cachedMediaCanvas = document.createElement('canvas');
  }
  if (cachedMediaCanvas.width !== w || cachedMediaCanvas.height !== h) {
    cachedMediaCanvas.width = w;
    cachedMediaCanvas.height = h;
  }
  return cachedMediaCanvas;
}

let cachedBgCompositeCanvas: HTMLCanvasElement | null = null;
let cachedBgCompositeKey = '';
function getBgCompositeCanvas(w: number, h: number): HTMLCanvasElement {
  if (!cachedBgCompositeCanvas) {
    cachedBgCompositeCanvas = document.createElement('canvas');
  }
  if (cachedBgCompositeCanvas.width !== w || cachedBgCompositeCanvas.height !== h) {
    cachedBgCompositeCanvas.width = w;
    cachedBgCompositeCanvas.height = h;
    cachedBgCompositeKey = '';
  }
  return cachedBgCompositeCanvas;
}

let cachedPreviewBgCanvas: HTMLCanvasElement | null = null;
let cachedPreviewBgKey = '';
function getPreviewBgCompositeCanvas(pw: number, ph: number): HTMLCanvasElement {
  if (!cachedPreviewBgCanvas) {
    cachedPreviewBgCanvas = document.createElement('canvas');
  }
  if (cachedPreviewBgCanvas.width !== pw || cachedPreviewBgCanvas.height !== ph) {
    cachedPreviewBgCanvas.width = pw;
    cachedPreviewBgCanvas.height = ph;
    cachedPreviewBgKey = '';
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
  stageCode: string;
  showTag: boolean;
  tagW: number;
  titleLines: string[];
  firstLineWidth: number;
  barHeight: number;
  dividerY: number;
  colsY: number;
  altY: number;
}

function computeStageStatsLayout(
  ctx: CanvasRenderingContext2D | null,
  state: StudioState,
  activeStage: RallyStage | undefined
): StageStatsLayout {
  const nonTransit = state.stages.filter((s) => !s.isIgnoredByDefault);
  const nonTransitIdx = activeStage
    ? nonTransit.findIndex((s) => s.id === activeStage.id)
    : -1;
  const fallbackIdx =
    nonTransitIdx >= 0
      ? nonTransitIdx
      : Math.max(
          0,
          activeStage ? state.stages.findIndex((s) => s.id === activeStage.id) : 0
        );
  const rawName = activeStage?.customName || `Especial ${fallbackIdx + 1}`;
  const { code: extractedCode, label: extractedLabel } = extractStageCodeAndName(
    rawName,
    fallbackIdx
  );
  const stageCode = extractedCode || `SS${fallbackIdx + 1}`;
  const stageTitle = (extractedLabel || rawName).trim();
  const showTag = stageTitle.toUpperCase() !== stageCode.toUpperCase();

  const showTime = Boolean(state.stageStats.showTime);
  const showAvg = Boolean(state.stageStats.showAvgSpeed);
  const colCount = 1 + (showTime ? 1 : 0) + (showAvg ? 1 : 0);
  const minColsW = colCount === 3 ? 660 : colCount === 2 ? 480 : 340;

  let tagW = 58;
  let baseW = minColsW;
  let titleLines: string[] = [stageTitle];
  let firstLineWidth = Math.min(400, stageTitle.length * 16);

  if (ctx) {
    ctx.save();
    ctx.font = `900 19px ${FONT_DISPLAY}`;
    tagW = Math.max(52, Math.ceil(ctx.measureText(stageCode).width + 20));

    ctx.font = `900 32px ${FONT_DISPLAY}`;
    const fullTitleW = ctx.measureText(stageTitle).width;
    const tagSpace = showTag ? tagW + 14 : 0;
    const headerPad = 40 + 22;
    const neededW = Math.ceil(headerPad + fullTitleW + tagSpace);

    baseW = Math.min(860, Math.max(minColsW, neededW));
    const maxTitleW = baseW - headerPad - tagSpace;

    if (fullTitleW <= maxTitleW + 1) {
      titleLines = [stageTitle];
      firstLineWidth = fullTitleW;
    } else {
      titleLines = wrapTextLines(ctx, stageTitle, maxTitleW);
      firstLineWidth = ctx.measureText(titleLines[0] || '').width;
    }
    ctx.restore();
  }

  const lineHeight = 35;
  const headerH = Math.max(34, titleLines.length * lineHeight);
  const barHeight = headerH;
  const dividerY = 18 + headerH + 11;
  const colsY = dividerY + 13;
  const altY = colsY + 64;
  const showAltitude = Boolean(state.stageStats.showAltitude);
  const baseH = showAltitude ? altY + 34 : colsY + 68;

  return {
    baseW,
    baseH,
    stageCode,
    showTag,
    tagW,
    titleLines,
    firstLineWidth,
    barHeight,
    dividerY,
    colsY,
    altY,
  };
}

function computeStageScheduleHeight(state: StudioState): number {
  const list = state.ignoreTransit
    ? state.stages.filter((s) => !s.isIgnoredByDefault)
    : state.stages;
  const count = Math.max(1, Math.min(state.stageSchedule.maxItems || 6, list.length));
  return 58 + count * 48 + 16;
}

function computeEventSummaryLayout(state: StudioState): { baseW: number; baseH: number } {
  const stages = state.eventSummary?.stages || [];
  const rowCount = Math.max(1, Math.min(8, stages.length));
  const headerH = 58;
  const topPad = 14;
  const rowH = 74;
  const rowGap = 10;
  const bottomPad = 12;
  const footerH = 48;
  return {
    baseW: 760,
    baseH: headerH + topPad + rowCount * rowH + (rowCount - 1) * rowGap + bottomPad + footerH,
  };
}

function drawMiniVectorTrackThumbnail(
  ctx: CanvasRenderingContext2D,
  stage: RallyStage,
  x: number,
  y: number,
  size: number,
  style: OverlayStyle
) {
  if (stage.points.length < 2) return;
  ctx.save();
  resetShadow(ctx);

  if (style === 'card') {
    roundRectPath(ctx, x, y, size, size, 10);
    ctx.fillStyle = 'rgba(9, 9, 11, 0.58)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.stroke();
  }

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

  const avgLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const cosLat = Math.max(0.25, Math.cos(avgLatRad));
  const spanX = Math.max(1e-6, (maxLon - minLon) * cosLat);
  const spanY = Math.max(1e-6, maxLat - minLat);

  const innerPad = 8;
  const drawW = size - innerPad * 2;
  const drawH = size - innerPad * 2;
  const scale = Math.min(drawW / spanX, drawH / spanY);
  const offsetX = x + innerPad + (drawW - spanX * scale) / 2;
  const offsetY = y + innerPad + (drawH - spanY * scale) / 2;

  const toX = (lon: number) => offsetX + (lon - minLon) * cosLat * scale;
  const toY = (lat: number) => offsetY + (maxLat - lat) * scale;

  ctx.beginPath();
  stage.points.forEach((pt, idx) => {
    const px = toX(pt.lon);
    const py = toY(pt.lat);
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(239, 68, 68, 0.55)';
  ctx.shadowBlur = 6;
  ctx.stroke();

  resetShadow(ctx);
  const startPt = stage.points[0];
  ctx.beginPath();
  ctx.arc(toX(startPt.lon), toY(startPt.lat), 3, 0, Math.PI * 2);
  ctx.fillStyle = '#FACC15';
  ctx.fill();

  ctx.restore();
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

function drawTrackTraceStaticBase(
  ctx: CanvasRenderingContext2D,
  stage: RallyStage,
  state: StudioState,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  isCleanBg: boolean,
  lineThickness: number,
  showOtherStages: boolean
): Array<{ x: number; y: number; distKm: number }> {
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

  return projectedActive;
}

function drawTrackTraceDynamicHead(
  ctx: CanvasRenderingContext2D,
  projectedActive: Array<{ x: number; y: number; distKm: number }>,
  progress: number,
  lineColor: string,
  lineThickness: number,
  neonGlow: number
) {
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
  const projectedActive = drawTrackTraceStaticBase(
    ctx,
    stage,
    state,
    boxX,
    boxY,
    boxW,
    boxH,
    isCleanBg,
    lineThickness,
    showOtherStages
  );
  drawTrackTraceDynamicHead(
    ctx,
    projectedActive,
    progress,
    lineColor,
    lineThickness,
    neonGlow
  );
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

interface MediaViewport {
  x: number;
  y: number;
  w: number;
  h: number;
}

function drawClipMediaToContext(
  targetCtx: CanvasRenderingContext2D,
  mediaObj: HTMLImageElement | HTMLVideoElement,
  clip: Pick<TimelineClip, 'type' | 'kenBurns' | 'zoom' | 'panX' | 'panY'>,
  clipProgress: number,
  alpha = 1,
  extra?: { offsetX?: number; offsetY?: number; extraZoom?: number },
  viewport: MediaViewport = { x: 0, y: 0, w: CANVAS_W, h: CANVAS_H }
) {
  const srcW =
    mediaObj instanceof HTMLVideoElement ? mediaObj.videoWidth : mediaObj.naturalWidth;
  const srcH =
    mediaObj instanceof HTMLVideoElement ? mediaObj.videoHeight : mediaObj.naturalHeight;
  if (srcW <= 0 || srcH <= 0) return;

  const baseScale = Math.max(viewport.w / srcW, viewport.h / srcH);
  const kbMultiplier =
    clip.type === 'image' && clip.kenBurns ? 1 + 0.12 * clipProgress : 1;
  const totalZoom = clamp(clip.zoom, 1, 3) * kbMultiplier * (extra?.extraZoom ?? 1);

  const drawW = srcW * baseScale * totalZoom;
  const drawH = srcH * baseScale * totalZoom;

  const extraW = Math.max(0, (drawW - viewport.w) / 2);
  const extraH = Math.max(0, (drawH - viewport.h) / 2);

  const maxPanX = Math.max(extraW, viewport.w * 0.25 * (totalZoom - 1 + 0.25));
  const maxPanY = Math.max(extraH, viewport.h * 0.25 * (totalZoom - 1 + 0.25));

  const drawX =
    viewport.x + (viewport.w - drawW) / 2 + clip.panX * maxPanX + (extra?.offsetX ?? 0);
  const drawY =
    viewport.y + (viewport.h - drawH) / 2 + clip.panY * maxPanY + (extra?.offsetY ?? 0);

  targetCtx.save();
  targetCtx.beginPath();
  targetCtx.rect(viewport.x, viewport.y, viewport.w, viewport.h);
  targetCtx.clip();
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
  const dims = getCanvasDimensions(state.aspectRatio);
  const canvasW = dims.width;
  const canvasH = dims.height;
  const previewW = dims.previewW;
  const previewH = dims.previewH;
  const previewScale = dims.previewScale;

  const duration = Math.max(getTotalTimelineDuration(state), 0.1);
  const progress = clamp(currentTimeSec / duration, 0, 1);

  const bgOverride = options?.backgroundOverride;
  const isTransparentPreview =
    bgOverride === 'transparent' || (!bgOverride && state.media.backgroundMode === 'transparent');
  const isSolidVideoOverlay = bgOverride === '#00B140' || bgOverride === '#000000';

  // 1. Background Clear / Base + Cached Media & Filter Pass (for 60 FPS mobile dragging)
  ctx.save();
  if (isTransparentPreview) {
    ctx.clearRect(0, 0, canvasW, canvasH);
  } else if (isSolidVideoOverlay && bgOverride) {
    ctx.fillStyle = bgOverride;
    ctx.fillRect(0, 0, canvasW, canvasH);
  } else {
    const resolved = resolveClipAtTime(state.clips, currentTimeSec);
    const filterId = state.media.visualFilter || 'original';
    const intensity = state.media.filterIntensity ?? 1;
    const saturation = state.media.saturation ?? 1;
    const temperature = state.media.temperature ?? 0;
    const cssFilter = buildMediaCssFilter(
      filterId,
      intensity,
      state.media.brightness,
      state.media.contrast,
      saturation
    );
    const isPreviewMode = Boolean(options?.previewMode);
    const needsIsolatedGrade = !isPreviewMode && filterId !== 'original' && intensity > 0.005;

    const splitCfg = state.splitScreen;
    const splitMode = splitCfg?.mode || 'none';
    const splitGap = splitMode === 'none' ? 0 : Math.max(0, splitCfg?.dividerGap ?? 6);
    const secondaryCfg = splitCfg?.secondaryMedia || null;
    const secondaryMediaEl =
      splitMode !== 'none' ? options?.mediaMap?.get('split-secondary') : undefined;

    let vpA: MediaViewport = { x: 0, y: 0, w: canvasW, h: canvasH };
    let vpB: MediaViewport | null = null;
    if (splitMode === 'top-bottom') {
      const halfH = Math.floor((canvasH - splitGap) / 2);
      vpA = { x: 0, y: 0, w: canvasW, h: halfH };
      vpB = { x: 0, y: halfH + splitGap, w: canvasW, h: canvasH - (halfH + splitGap) };
    } else if (splitMode === 'left-right') {
      const halfW = Math.floor((canvasW - splitGap) / 2);
      vpA = { x: 0, y: 0, w: halfW, h: canvasH };
      vpB = { x: halfW + splitGap, y: 0, w: canvasW - (halfW + splitGap), h: canvasH };
    }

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
      const splitSig =
        splitMode === 'none'
          ? 'single'
          : `${splitMode}:${splitGap}:${secondaryCfg?.src || 'empty'}:${
              secondaryCfg ? secondaryCfg.panX.toFixed(4) : '0'
            }:${secondaryCfg ? secondaryCfg.panY.toFixed(4) : '0'}:${
              secondaryCfg ? secondaryCfg.zoom.toFixed(4) : '1'
            }:${getMediaSignature(secondaryMediaEl)}`;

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
          `${canvasW}x${canvasH}`,
          splitSig,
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
          saturation.toFixed(2),
          temperature.toFixed(2),
          state.media.vignette.toFixed(3),
        ].join('|');
      } else {
        bgKey = `${isPreviewMode ? 'p' : 'f'}|${canvasW}x${canvasH}|${splitSig}|fallback|${getMediaSignature(
          mediaEl
        )}|${cssFilter}|${filterId}|${intensity.toFixed(2)}|${saturation.toFixed(
          2
        )}|${temperature.toFixed(2)}|${state.media.vignette.toFixed(3)}`;
      }
    }

    const activeBgCanvas = isPreviewMode ? cachedPreviewBgCanvas : cachedBgCompositeCanvas;
    const activeBgKey = isPreviewMode ? cachedPreviewBgKey : cachedBgCompositeKey;

    if (canUseBgCache && activeBgCanvas && activeBgKey === bgKey) {
      ctx.drawImage(activeBgCanvas, 0, 0, canvasW, canvasH);
    } else {
      const bgTargetCanvas = canUseBgCache
        ? isPreviewMode
          ? getPreviewBgCompositeCanvas(previewW, previewH)
          : getBgCompositeCanvas(canvasW, canvasH)
        : null;
      const bgTargetCtx = bgTargetCanvas ? bgTargetCanvas.getContext('2d') : null;
      if (bgTargetCtx && isPreviewMode) {
        bgTargetCtx.setTransform(previewScale, 0, 0, previewScale, 0, 0);
      }
      const targetCtx = bgTargetCtx ?? ctx;

      targetCtx.save();
      targetCtx.fillStyle = '#09090B';
      targetCtx.fillRect(0, 0, canvasW, canvasH);

      const effExportScale =
        !isPreviewMode && options?.exportScale && options.exportScale > 1
          ? options.exportScale
          : 1;
      const bufW = Math.round(canvasW * effExportScale);
      const bufH = Math.round(canvasH * effExportScale);
      const bufCanvas = needsIsolatedGrade ? getMediaBufferCanvas(bufW, bufH) : null;
      const bctx = bufCanvas ? bufCanvas.getContext('2d') : targetCtx;

      if (bctx) {
        bctx.save();
        if (bufCanvas) {
          bctx.setTransform(effExportScale, 0, 0, effExportScale, 0, 0);
          bctx.fillStyle = '#09090B';
          bctx.fillRect(0, 0, canvasW, canvasH);
        }
        if ('filter' in bctx) {
          bctx.filter = cssFilter;
        }

        // Primary Region A (Timeline clip + transitions)
        if (resolved) {
          const { segment, prevSegment, transitionType, transitionProgress } = resolved;
          const curClip = segment.clip;

          if (transitionType === 'cross-dissolve') {
            const e = easeInOutCubic(transitionProgress);
            if (prevSegment && prevMedia) {
              drawClipMediaToContext(bctx, prevMedia, prevSegment.clip, 1, 1, undefined, vpA);
            }
            if (curMedia) {
              drawClipMediaToContext(bctx, curMedia, curClip, localProg, e, undefined, vpA);
            }
          } else if (transitionType === 'whip-pan') {
            const e = easeInOutCubic(transitionProgress);
            const blurPeak = Math.sin(transitionProgress * Math.PI);
            if (prevSegment && prevMedia) {
              const outX = -e * vpA.w;
              drawClipMediaToContext(
                bctx,
                prevMedia,
                prevSegment.clip,
                1,
                1,
                { offsetX: outX },
                vpA
              );
              if (blurPeak > 0.08) {
                drawClipMediaToContext(
                  bctx,
                  prevMedia,
                  prevSegment.clip,
                  1,
                  0.35 * blurPeak,
                  { offsetX: outX - 38 * blurPeak },
                  vpA
                );
              }
            }
            if (curMedia) {
              const inX = (1 - e) * vpA.w;
              drawClipMediaToContext(
                bctx,
                curMedia,
                curClip,
                localProg,
                1,
                { offsetX: inX },
                vpA
              );
              if (blurPeak > 0.08) {
                drawClipMediaToContext(
                  bctx,
                  curMedia,
                  curClip,
                  localProg,
                  0.35 * blurPeak,
                  { offsetX: inX + 38 * blurPeak },
                  vpA
                );
              }
            }
          } else if (transitionType === 'zoom-through') {
            const p = transitionProgress;
            if (prevSegment && prevMedia) {
              const prevZoom = 1 + 0.9 * (p * p);
              const prevAlpha = clamp(1 - p * 1.15, 0, 1);
              drawClipMediaToContext(
                bctx,
                prevMedia,
                prevSegment.clip,
                1,
                prevAlpha,
                { extraZoom: prevZoom },
                vpA
              );
            }
            if (curMedia) {
              const curEase = 1 - Math.pow(1 - p, 3);
              const curZoom = 1.52 - 0.52 * curEase;
              const curAlpha = clamp(p * 1.4, 0, 1);
              drawClipMediaToContext(
                bctx,
                curMedia,
                curClip,
                localProg,
                curAlpha,
                { extraZoom: curZoom },
                vpA
              );
            }
          } else if (transitionType === 'racing-wipe') {
            const e = easeInOutCubic(transitionProgress);
            if (prevSegment && prevMedia) {
              drawClipMediaToContext(bctx, prevMedia, prevSegment.clip, 1, 1, undefined, vpA);
            }
            const skew = 220;
            const xTop = vpA.x - 40 + e * (vpA.w + skew + 80);
            const xBot = xTop - skew;

            if (curMedia) {
              bctx.save();
              bctx.beginPath();
              bctx.moveTo(vpA.x, vpA.y);
              bctx.lineTo(xTop, vpA.y);
              bctx.lineTo(xBot, vpA.y + vpA.h);
              bctx.lineTo(vpA.x, vpA.y + vpA.h);
              bctx.closePath();
              bctx.clip();
              drawClipMediaToContext(bctx, curMedia, curClip, localProg, 1, undefined, vpA);
              bctx.restore();
            }

            bctx.save();
            bctx.filter = 'none';
            bctx.beginPath();
            bctx.rect(vpA.x, vpA.y, vpA.w, vpA.h);
            bctx.clip();
            bctx.beginPath();
            bctx.moveTo(xTop - 36, vpA.y);
            bctx.lineTo(xTop + 28, vpA.y);
            bctx.lineTo(xBot + 28, vpA.y + vpA.h);
            bctx.lineTo(xBot - 36, vpA.y + vpA.h);
            bctx.closePath();
            bctx.fillStyle = '#DC2626';
            bctx.fill();

            bctx.beginPath();
            bctx.moveTo(xTop + 28, vpA.y);
            bctx.lineTo(xTop + 42, vpA.y);
            bctx.lineTo(xBot + 42, vpA.y + vpA.h);
            bctx.lineTo(xBot + 28, vpA.y + vpA.h);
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
                1 - transitionProgress * 2,
                undefined,
                vpA
              );
            } else if (curMedia) {
              const inAlpha = prevSegment
                ? clamp((transitionProgress - 0.5) * 2, 0, 1)
                : transitionProgress;
              drawClipMediaToContext(bctx, curMedia, curClip, localProg, inAlpha, undefined, vpA);
            }
          } else if (curMedia) {
            drawClipMediaToContext(bctx, curMedia, curClip, localProg, 1, undefined, vpA);
          }
        } else if (mediaEl) {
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
          drawClipMediaToContext(bctx, mediaEl, fallbackClip, progress, 1, undefined, vpA);
        }

        // Secondary Region B (Split Screen Mode)
        if (splitMode !== 'none' && vpB) {
          if (secondaryCfg && secondaryMediaEl) {
            drawClipMediaToContext(
              bctx,
              secondaryMediaEl,
              {
                type: secondaryCfg.type,
                kenBurns: false,
                zoom: secondaryCfg.zoom ?? 1,
                panX: secondaryCfg.panX ?? 0,
                panY: secondaryCfg.panY ?? 0,
              },
              progress,
              1,
              undefined,
              vpB
            );
          } else {
            bctx.save();
            bctx.filter = 'none';
            bctx.fillStyle = '#141418';
            bctx.fillRect(vpB.x, vpB.y, vpB.w, vpB.h);
            bctx.strokeStyle = 'rgba(220, 38, 38, 0.45)';
            bctx.lineWidth = 3;
            bctx.setLineDash([14, 10]);
            bctx.strokeRect(vpB.x + 28, vpB.y + 28, vpB.w - 56, vpB.h - 56);
            bctx.setLineDash([]);
            bctx.fillStyle = '#FFFFFF';
            bctx.font = `800 30px ${FONT_DISPLAY}`;
            bctx.textAlign = 'center';
            bctx.textBaseline = 'middle';
            bctx.fillText('2ª MÍDIA (TELA DIVIDIDA)', vpB.x + vpB.w / 2, vpB.y + vpB.h / 2 - 18);
            bctx.fillStyle = '#A1A1AA';
            bctx.font = `600 20px ${FONT_SANS}`;
            bctx.fillText(
              'Envie uma foto ou vídeo em "Montar Vídeo"',
              vpB.x + vpB.w / 2,
              vpB.y + vpB.h / 2 + 22
            );
            bctx.restore();
          }
        }

        if ('filter' in bctx) {
          bctx.filter = 'none';
        }
        bctx.restore();

        // Crisp split screen divider bar
        if (splitMode !== 'none' && vpB && splitGap > 0) {
          const divTarget = bufCanvas ? bctx : targetCtx;
          divTarget.save();
          divTarget.fillStyle = '#09090B';
          if (splitMode === 'top-bottom') {
            divTarget.fillRect(0, vpA.h, canvasW, splitGap);
            divTarget.fillStyle = 'rgba(220, 38, 38, 0.72)';
            divTarget.fillRect(0, vpA.h + Math.max(0, splitGap / 2 - 1), canvasW, 2);
          } else {
            divTarget.fillRect(vpA.w, 0, splitGap, canvasH);
            divTarget.fillStyle = 'rgba(220, 38, 38, 0.72)';
            divTarget.fillRect(vpA.w + Math.max(0, splitGap / 2 - 1), 0, 2, canvasH);
          }
          divTarget.restore();
        }

        if (bufCanvas) {
          if (needsIsolatedGrade) {
            bctx.save();
            bctx.setTransform(1, 0, 0, 1, 0, 0);
            applyCanvasColorGrade(bctx, bufW, bufH, filterId, intensity);
            bctx.restore();
          }
          targetCtx.drawImage(bufCanvas, 0, 0, canvasW, canvasH);
        } else if (filterId === 'hdr-parabrisa' && intensity > 0.005) {
          applyCanvasColorGrade(targetCtx, canvasW, canvasH, filterId, intensity);
        }

        if (Math.abs(temperature) >= 0.015) {
          applyCanvasTemperatureGrade(targetCtx, canvasW, canvasH, temperature);
        }
      }

      if (resolved && resolved.flashAlpha > 0.01) {
        targetCtx.save();
        targetCtx.fillStyle = `rgba(255, 255, 255, ${resolved.flashAlpha.toFixed(3)})`;
        targetCtx.fillRect(0, 0, canvasW, canvasH);
        targetCtx.restore();
      }

      // Vignette (GPU radial gradient)
      if (state.media.vignette > 0.01) {
        const vigGrad = targetCtx.createRadialGradient(
          canvasW / 2,
          canvasH / 2,
          canvasW * 0.26,
          canvasW / 2,
          canvasH / 2,
          Math.max(canvasW, canvasH) * 0.72
        );
        vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vigGrad.addColorStop(1, `rgba(0, 0, 0, ${(state.media.vignette * 0.88).toFixed(3)})`);
        targetCtx.fillStyle = vigGrad;
        targetCtx.fillRect(0, 0, canvasW, canvasH);
      }

      targetCtx.restore();

      if (bgTargetCanvas && bgTargetCtx) {
        if (isPreviewMode) {
          cachedPreviewBgKey = bgKey;
        } else {
          cachedBgCompositeKey = bgKey;
        }
        ctx.drawImage(bgTargetCanvas, 0, 0, canvasW, canvasH);
      }
    }
  }

  if (options?.hideOverlays) {
    ctx.restore();
    return [];
  }

  const staticCache = options?.staticExportCache ?? null;
  const bakePass = options?._bakePass;

  if (staticCache?.staticSceneCanvas && !bakePass) {
    ctx.drawImage(staticCache.staticSceneCanvas, 0, 0, canvasW, canvasH);
  }

  const activeStage: RallyStage | undefined =
    state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];

  const activeTelemTrack = resolveActiveTelemetryTrack(state.telemetrySync, activeStage?.id);
  const beforeLockedStart = isBeforeLockedTelemetryStart(currentTimeSec, state.telemetrySync);
  const telemTimeSec = beforeLockedStart
    ? 0
    : resolveTelemetryTimeSec(currentTimeSec, state.telemetrySync);
  const rawTelemetrySample = sampleTelemetryAtTime(
    activeTelemTrack,
    activeStage,
    telemTimeSec,
    duration,
    state.stageStats.officialTime
  );
  const isStoppedAtInitial =
    beforeLockedStart ||
    telemTimeSec <= 0.05 ||
    (currentTimeSec <= 0.05 &&
      (!state.telemetrySync?.isLocked || (state.telemetrySync?.telemetryAnchorSec ?? 0) <= 0.5) &&
      (state.telemetrySync?.previewTelemetrySec ?? 0) <= 0.05);
  const telemetrySample = isStoppedAtInitial
    ? {
        ...rawTelemetrySample,
        speedKmh: 0,
        gLat: 0,
        gLon: 0,
        gTotal: 0,
        elapsedMs: 0,
        distKm: 0,
        progress: 0,
      }
    : rawTelemetrySample;
  const mapProgress =
    activeTelemTrack || state.telemetrySync?.isLocked ? telemetrySample.progress : progress;

  const rects: OverlayRect[] = [];

  const placeOverlay = (
    id: OverlayId,
    baseW: number,
    baseH: number,
    drawFn: (w: number, h: number, anim: ElementAnimState) => void,
    opts?: { fullTextLen?: number; skipWipeClip?: boolean }
  ) => {
    if (bakePass?.onlyOverlayIds && !bakePass.onlyOverlayIds.has(id)) return;
    if (
      !bakePass &&
      staticCache &&
      (staticCache.bakedOverlayIds.has(id) || staticCache.bakedTopOverlayIds.has(id))
    ) {
      return;
    }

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
    const cx = tr.x * canvasW + anim.dx + anim.line1Dx * 0.65;
    const cy = tr.y * canvasH + anim.dy;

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
      x: tr.x * canvasW - (baseW * tr.scale) / 2,
      y: tr.y * canvasH - (baseH * tr.scale) / 2,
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
      const pad = 42;

      if (
        !bakePass &&
        staticCache?.minimapBaseCanvas &&
        staticCache.minimapProjectedActive
      ) {
        ctx.drawImage(staticCache.minimapBaseCanvas, 0, 0, w, h);
        ctx.save();
        roundRectPath(ctx, 10, 10, w - 20, h - 20, 20);
        ctx.clip();
        drawTrackTraceDynamicHead(
          ctx,
          staticCache.minimapProjectedActive,
          mapProgress,
          cfg.color,
          cfg.thickness,
          cfg.neonGlow
        );
        ctx.restore();
        return;
      }

      drawOverlaySurface(ctx, 0, 0, w, h, style, 28);

      ctx.save();
      roundRectPath(ctx, 10, 10, w - 20, h - 20, 20);
      ctx.clip();

      drawTrackTraceInBox(
        ctx,
        activeStage,
        state,
        mapProgress,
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

  // === OVERLAY 3: STAGE STATS (CLEAN WRC 3-COL BROADCAST LAYOUT) ===
  if (activeStage) {
    const sc = state.stageStats;
    const layout = computeStageStatsLayout(ctx, state, activeStage);

    placeOverlay('stageStats', layout.baseW, layout.baseH, (w) => {
      const style = state.overlays.stageStats.bgStyle;
      drawOverlaySurface(ctx, 0, 0, w, layout.baseH, style, 20);

      ctx.save();
      applyCleanTextShadow(ctx, style);

      // Left red accent bar + clean stage name (no truncation)
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(22, 18, 6, layout.barHeight);

      ctx.font = `900 32px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'top';
      layout.titleLines.forEach((line, idx) => {
        drawCrispText(ctx, line, 40, 18 + idx * 35, style, 4);
      });

      // Short stage code tag (e.g. SS1) right next to the stage name
      if (layout.showTag) {
        const tagX =
          layout.titleLines.length === 1
            ? 40 + layout.firstLineWidth + 12
            : w - 22 - layout.tagW;
        const tagY = 19;
        const tagH = 29;
        ctx.save();
        resetShadow(ctx);
        roundRectPath(ctx, tagX, tagY, layout.tagW, tagH, 7);
        ctx.fillStyle = '#DC2626';
        ctx.fill();
        ctx.font = `900 19px ${FONT_DISPLAY}`;
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(layout.stageCode, tagX + layout.tagW / 2, tagY + tagH / 2 + 1);
        ctx.restore();
      }

      // Thin horizontal divider
      ctx.fillStyle =
        style === 'card' ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.40)';
      ctx.fillRect(22, layout.dividerY, w - 44, 1.5);

      // Horizontal 3-column metrics row: DISTÂNCIA | TEMPO | MÉDIA
      const innerW = w - 44;
      const showTime = Boolean(sc.showTime);
      const showAvg = Boolean(sc.showAvgSpeed);
      const cols: Array<'dist' | 'time' | 'avg'> = ['dist'];
      if (showTime) cols.push('time');
      if (showAvg) cols.push('avg');

      const ratios: Record<string, number> =
        cols.length === 3
          ? { dist: 0.4, time: 0.29, avg: 0.31 }
          : cols.length === 2
          ? { dist: 0.54, time: 0.46, avg: 0.46 }
          : { dist: 1.0 };

      const labelColor = style === 'card' ? '#A1A1AA' : '#E4E4E7';
      const sepColor =
        style === 'card' ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.32)';
      const valueBaselineY = layout.colsY + 50;

      let cursorX = 22;
      cols.forEach((colKey, idx) => {
        const colW = Math.round(innerW * (ratios[colKey] ?? 0.33));
        const contentX = idx === 0 ? cursorX : cursorX + 18;

        if (idx > 0) {
          ctx.fillStyle = sepColor;
          ctx.fillRect(cursorX, layout.colsY + 2, 1.5, 48);
        }

        if (colKey === 'dist') {
          ctx.font = `800 14px ${FONT_SANS}`;
          ctx.fillStyle = labelColor;
          ctx.textBaseline = 'top';
          drawCrispText(ctx, 'DISTÂNCIA', contentX, layout.colsY, style, 3);

          const animatedKm = activeStage.distanceKm * mapProgress;
          const kmMain = animatedKm.toFixed(1);
          const kmTotal = ` / ${activeStage.distanceKm.toFixed(1)} km`;

          ctx.textBaseline = 'alphabetic';
          ctx.font = `900 32px ${FONT_MONO}`;
          ctx.fillStyle = '#FFFFFF';
          drawCrispText(ctx, kmMain, contentX, valueBaselineY, style, 4);
          const kmMainW = ctx.measureText(kmMain).width;

          ctx.font = `700 20px ${FONT_MONO}`;
          ctx.fillStyle = '#D4D4D8';
          drawCrispText(ctx, kmTotal, contentX + kmMainW, valueBaselineY, style, 3.2);
        } else if (colKey === 'time') {
          ctx.font = `800 14px ${FONT_SANS}`;
          ctx.fillStyle = labelColor;
          ctx.textBaseline = 'top';
          drawCrispText(ctx, 'TEMPO', contentX, layout.colsY, style, 3);

          ctx.textBaseline = 'alphabetic';
          ctx.font = `900 32px ${FONT_MONO}`;
          ctx.fillStyle = '#FFFFFF';
          drawCrispText(
            ctx,
            sc.officialTime.trim() || '--:--',
            contentX,
            valueBaselineY,
            style,
            4
          );
        } else if (colKey === 'avg') {
          ctx.font = `800 14px ${FONT_SANS}`;
          ctx.fillStyle = labelColor;
          ctx.textBaseline = 'top';
          drawCrispText(ctx, 'MÉDIA', contentX, layout.colsY, style, 3);

          const avgSpeed = calculateAvgSpeedKmh(activeStage.distanceKm, sc.officialTime);
          ctx.textBaseline = 'alphabetic';
          if (avgSpeed) {
            const avgNum = avgSpeed.toFixed(1);
            ctx.font = `900 32px ${FONT_MONO}`;
            ctx.fillStyle = '#FACC15';
            drawCrispText(ctx, avgNum, contentX, valueBaselineY, style, 4);
            const avgNumW = ctx.measureText(avgNum).width;

            ctx.font = `800 20px ${FONT_MONO}`;
            ctx.fillStyle = '#FACC15';
            drawCrispText(ctx, ' km/h', contentX + avgNumW, valueBaselineY, style, 3.5);
          } else {
            ctx.font = `900 28px ${FONT_MONO}`;
            ctx.fillStyle = '#FACC15';
            drawCrispText(ctx, '-- km/h', contentX, valueBaselineY, style, 3.5);
          }
        }

        cursorX += colW;
      });

      // Optional altitude line (disabled by default)
      if (sc.showAltitude) {
        const eleMax = activeStage.maxElevation ?? 0;
        const eleGain = activeStage.elevationGain ?? 0;
        ctx.font = `800 18px ${FONT_MONO}`;
        ctx.fillStyle = style === 'card' ? '#CBD5E1' : '#FFFFFF';
        ctx.textBaseline = 'top';
        drawCrispText(ctx, `ALT ${eleMax}m • +${eleGain}m`, 22, layout.altY, style, 3.2);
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
      const pts = activeStage.points;
      const chartX = 26;
      const chartY = 60;
      const chartW = w - 52;
      const chartH = h - 80;

      const useElevCache =
        !bakePass &&
        Boolean(staticCache?.elevationBaseCanvas && staticCache.elevationCoords);

      let minE: number;
      let maxE: number;
      let coords: Array<{ x: number; y: number }>;

      if (useElevCache && staticCache?.elevationBaseCanvas && staticCache.elevationCoords) {
        ctx.drawImage(staticCache.elevationBaseCanvas, 0, 0, w, h);
        minE = staticCache.elevationMinE;
        maxE = staticCache.elevationMaxE;
        coords = staticCache.elevationCoords;
      } else {
        drawOverlaySurface(ctx, 0, 0, w, h, style, 22);
        const eles = pts.map((p) => p.ele ?? 0);
        minE = Math.min(...eles);
        maxE = Math.max(...eles);
        const spanE = Math.max(maxE - minE, 10);
        const totalDist = Math.max(pts[pts.length - 1].distKm, 0.001);

        coords = pts.map((p) => {
          const px = chartX + (p.distKm / totalDist) * chartW;
          const normY = (p.ele ?? minE) - minE;
          const py = chartY + chartH - (normY / spanE) * (chartH - 12) - 4;
          return { x: px, y: py };
        });

        ctx.save();
        applyCleanTextShadow(ctx, style);
        ctx.font = `900 26px ${FONT_DISPLAY}`;
        ctx.fillStyle = '#FFFFFF';
        ctx.textBaseline = 'top';
        drawCrispText(ctx, 'PERFIL DE ALTIMETRIA', 26, 16, style, 3.5);
        resetShadow(ctx);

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
        ctx.restore();
      }

      const spanE = Math.max(maxE - minE, 10);
      const curEle = getElevationAtProgress(pts, mapProgress);

      ctx.save();
      applyCleanTextShadow(ctx, style);
      ctx.font = `800 25px ${FONT_MONO}`;
      ctx.fillStyle = '#FACC15';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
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

      const activeX = chartX + mapProgress * chartW;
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

  // === OVERLAY 7B: RESUMO DA PROVA (ETAPA) — METADADOS AUTOMÁTICOS DO KML ===
  {
    const summarySize = computeEventSummaryLayout(state);
    placeOverlay('eventSummary', summarySize.baseW, summarySize.baseH, (w, h) => {
      const cfg = state.eventSummary;
      const style = state.overlays.eventSummary.bgStyle;
      drawOverlaySurface(ctx, 0, 0, w, h, style, 20);

      ctx.save();
      if (style === 'card') {
        roundRectPath(ctx, 0, 0, w, h, 20);
        ctx.clip();
      }

      // 1. Top Red Header Band (#ef4444)
      const headerH = 58;
      ctx.save();
      const hdrGrad = ctx.createLinearGradient(0, 0, w, 0);
      hdrGrad.addColorStop(0, '#ef4444');
      hdrGrad.addColorStop(1, '#DC2626');
      ctx.fillStyle = hdrGrad;
      if (style === 'clean') {
        roundRectPath(ctx, 0, 0, w, headerH, 14);
        ctx.fill();
      } else {
        ctx.fillRect(0, 0, w, headerH);
      }
      ctx.restore();

      // Right badge: CRONOGRAMA & ESPECIAIS
      const badgeText = (cfg.badgeLabel || 'CRONOGRAMA & ESPECIAIS').toUpperCase();
      ctx.font = `800 13px ${FONT_SANS}`;
      const badgeTextW = ctx.measureText(badgeText).width;
      const badgeW = Math.min(240, Math.ceil(badgeTextW + 22));
      const badgeX = w - 18 - badgeW;
      const badgeY = 15;
      const badgeH = 28;
      ctx.save();
      roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 7);
      ctx.fillStyle = 'rgba(9, 9, 11, 0.34)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.stroke();
      ctx.fillStyle = '#FEF2F2';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(truncateText(ctx, badgeText, badgeW - 12), badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);
      ctx.restore();

      // Left Event Name
      ctx.font = `900 30px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'middle';
      const titleAvailW = badgeX - 34;
      ctx.fillText(
        truncateText(ctx, (cfg.eventName || 'EVENTO DE RALLY').toUpperCase(), titleAvailW),
        20,
        headerH / 2 + 1
      );

      applyCleanTextShadow(ctx, style);

      // 2. Stages List
      const list = (cfg.stages || []).slice(0, 8);
      const nonTransitStages = state.stages.filter((s) => !s.isIgnoredByDefault);
      const rowX = 16;
      const rowW = w - 32;
      const rowH = 74;
      const rowGap = 10;
      let curY = headerH + 14;

      if (list.length === 0) {
        ctx.font = `700 22px ${FONT_SANS}`;
        ctx.fillStyle = '#CBD5E1';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        drawCrispText(ctx, 'Importe um arquivo KML para listar as especiais', w / 2, curY + rowH / 2, style, 3.5);
        ctx.textAlign = 'left';
      } else {
        list.forEach((item, idx) => {
          if (style === 'card') {
            ctx.save();
            resetShadow(ctx);
            roundRectPath(ctx, rowX, curY, rowW, rowH, 12);
            ctx.fillStyle = idx % 2 === 0 ? 'rgba(255, 255, 255, 0.055)' : 'rgba(255, 255, 255, 0.032)';
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
            ctx.stroke();
            ctx.restore();
          }

          const matchedStage =
            (item.stageId ? state.stages.find((s) => s.id === item.stageId) : undefined) ||
            nonTransitStages[idx];
          const showThumb =
            cfg.showMiniTracks !== false && matchedStage && matchedStage.points.length >= 2;

          let textX = rowX + 16;
          if (showThumb && matchedStage) {
            drawMiniVectorTrackThumbnail(ctx, matchedStage, rowX + 10, curY + 10, 54, style);
            textX = rowX + 76;
          }

          // Right side: Distance (e.g. 9,6 km) + passes hint
          const kmNum = (Number(item.distanceKm) || 0).toFixed(1).replace('.', ',');
          ctx.font = `900 28px ${FONT_MONO}`;
          const kmNumW = ctx.measureText(kmNum).width;
          ctx.font = `700 18px ${FONT_MONO}`;
          const kmUnitW = ctx.measureText(' km').width;
          const distTotalW = kmNumW + kmUnitW;
          const distRightX = rowX + rowW - 16;
          const distStartX = distRightX - distTotalW;

          ctx.textBaseline = 'alphabetic';
          ctx.font = `900 28px ${FONT_MONO}`;
          ctx.fillStyle = '#FFFFFF';
          drawCrispText(ctx, kmNum, distStartX, curY + 38, style, 3.8);

          ctx.font = `700 18px ${FONT_MONO}`;
          ctx.fillStyle = '#CBD5E1';
          drawCrispText(ctx, ' km', distStartX + kmNumW, curY + 38, style, 3.2);

          if ((item.passCount || 1) > 1) {
            ctx.font = `700 13px ${FONT_SANS}`;
            ctx.fillStyle = '#A1A1AA';
            ctx.textAlign = 'right';
            ctx.textBaseline = 'top';
            drawCrispText(ctx, `${item.passCount} passagens`, distRightX, curY + 46, style, 2.8);
            ctx.textAlign = 'left';
          }

          // Left side Line 1: SS1/3/5 • Nome da Especial
          const maxTextW = Math.max(120, distStartX - textX - 14);
          const codeStr = (item.codeLabel || '').trim();
          let titleCursorX = textX;
          ctx.textBaseline = 'top';

          if (codeStr) {
            ctx.font = `900 24px ${FONT_DISPLAY}`;
            ctx.fillStyle = '#FACC15';
            drawCrispText(ctx, codeStr, titleCursorX, curY + 13, style, 3.5);
            titleCursorX += ctx.measureText(codeStr).width;

            ctx.font = `900 24px ${FONT_DISPLAY}`;
            ctx.fillStyle = '#ef4444';
            drawCrispText(ctx, ' • ', titleCursorX, curY + 13, style, 3.5);
            titleCursorX += ctx.measureText(' • ').width;
          }

          const remTitleW = Math.max(60, textX + maxTextW - titleCursorX);
          ctx.font = `800 24px ${FONT_DISPLAY}`;
          ctx.fillStyle = '#FFFFFF';
          drawCrispText(
            ctx,
            truncateText(ctx, item.name || `Especial ${idx + 1}`, remTitleW),
            titleCursorX,
            curY + 13,
            style,
            3.6
          );

          // Left side Line 2: Compact times
          const timesStr =
            (item.timesText || '').trim() ||
            `${item.passCount || 1} ${(item.passCount || 1) === 1 ? 'passagem' : 'passagens'}`;
          ctx.font = `700 17px ${FONT_MONO}`;
          ctx.fillStyle = '#CBD5E1';
          drawCrispText(
            ctx,
            truncateText(ctx, timesStr, maxTextW),
            textX,
            curY + 44,
            style,
            3.2
          );

          curY += rowH + rowGap;
        });
      }

      // 3. Footer Total Summary Bar
      const footerH = 48;
      const footerY = h - footerH;

      ctx.save();
      resetShadow(ctx);
      if (style === 'card') {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
        ctx.fillRect(0, footerY, w, footerH);
      }
      ctx.fillStyle = style === 'card' ? 'rgba(239, 68, 68, 0.42)' : 'rgba(255, 255, 255, 0.35)';
      ctx.fillRect(0, footerY, w, 1.5);
      ctx.restore();

      const totalCount = cfg.totalStagesCount ?? list.reduce((s, i) => s + Math.max(1, i.passCount || 1), 0);
      const totalKmVal =
        cfg.totalTimedKm ??
        Number(
          list
            .reduce((s, i) => s + (Number(i.distanceKm) || 0) * Math.max(1, i.passCount || 1), 0)
            .toFixed(1)
        );
      const totalStagesLabel = `${totalCount} ${totalCount === 1 ? 'ESPECIAL' : 'ESPECIAIS'}`;
      const totalKmLabel = `${totalKmVal.toFixed(1).replace('.', ',')} KM CRONOMETRADOS`;

      ctx.font = `800 17px ${FONT_SANS}`;
      const p1W = ctx.measureText('TOTAL: ').width;
      ctx.font = `900 20px ${FONT_MONO}`;
      const p2W = ctx.measureText(totalStagesLabel).width;
      const p3W = ctx.measureText(' • ').width;
      const p4W = ctx.measureText(totalKmLabel).width;
      const fullFooterW = p1W + p2W + p3W + p4W;

      let fx = (w - fullFooterW) / 2;
      const fy = footerY + footerH / 2 + 1;
      ctx.textBaseline = 'middle';

      ctx.font = `800 17px ${FONT_SANS}`;
      ctx.fillStyle = '#CBD5E1';
      drawCrispText(ctx, 'TOTAL: ', fx, fy, style, 3.2);
      fx += p1W;

      ctx.font = `900 20px ${FONT_MONO}`;
      ctx.fillStyle = '#FFFFFF';
      drawCrispText(ctx, totalStagesLabel, fx, fy, style, 3.6);
      fx += p2W;

      ctx.fillStyle = '#ef4444';
      drawCrispText(ctx, ' • ', fx, fy, style, 3.6);
      fx += p3W;

      ctx.fillStyle = '#FACC15';
      drawCrispText(ctx, totalKmLabel, fx, fy, style, 3.6);

      ctx.restore();
    });
  }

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

  // === OVERLAY 9C: RODAPÉ HUD COMPLETO (DUPLA + VELOCIDADE + TEMPO + DELTA + MINIMAPA GPS) ===
  placeOverlay('hudFooter', 980, 156, (w, h) => {
    const style = state.overlays.hudFooter.bgStyle;
    const crew = state.crewBadge;
    const speedColX = 414;
    const timeColX = 636;
    const mapSize = 124;
    const mapX = w - mapSize - 18;
    const mapY = (h - mapSize) / 2;

    const useHudFooterCache = !bakePass && Boolean(staticCache?.hudFooterBaseCanvas);

    if (useHudFooterCache && staticCache?.hudFooterBaseCanvas) {
      ctx.drawImage(staticCache.hudFooterBaseCanvas, 0, 0, w, h);
      ctx.save();
      applyCleanTextShadow(ctx, style);
    } else {
      drawOverlaySurface(ctx, 0, 0, w, h, style, 22);
      ctx.save();
      applyCleanTextShadow(ctx, style);

      // 1. Left Crew Info: Car Plate + Driver / Co-Driver
      const plateW = 64;
      const plateH = 92;
      drawDoorPlate(ctx, 18, (h - plateH) / 2, plateW, plateH, crew.carNumber || '00', 22, 10, 44);

      const crewX = 18 + plateW + 16;
      const crewMaxW = 290;
      const driverFlag = crew.flag || 'none';
      const hasFlag = driverFlag !== 'none';
      if (hasFlag) {
        drawMiniFlag(ctx, driverFlag, crewX, 30, 24, 16);
      }
      const nameStartX = hasFlag ? crewX + 32 : crewX;
      ctx.font = `900 32px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'top';
      drawCrispText(
        ctx,
        truncateText(ctx, (crew.driver || 'PILOTO').toUpperCase(), crewMaxW - (nameStartX - crewX)),
        nameStartX,
        22,
        style,
        3.5
      );

      ctx.font = `800 24px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#E4E4E7';
      drawCrispText(
        ctx,
        truncateText(ctx, (crew.coDriver || 'NAVEGADOR').toUpperCase(), crewMaxW),
        crewX,
        62,
        style,
        3.2
      );

      const subInfo = [crew.carModel?.trim(), crew.category?.trim()]
        .filter(Boolean)
        .join(' · ')
        .toUpperCase();
      ctx.font = `800 16px ${FONT_SANS}`;
      ctx.fillStyle = '#FACC15';
      drawCrispText(
        ctx,
        truncateText(ctx, subInfo || activeStage?.customName?.toUpperCase() || 'TELEMETRIA', crewMaxW),
        crewX,
        102,
        style,
        3
      );

      const sepColor = style === 'card' ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.42)';
      ctx.fillStyle = sepColor;
      ctx.fillRect(speedColX - 18, 22, 1.5, h - 44);
      ctx.fillRect(timeColX - 18, 22, 1.5, h - 44);
      ctx.fillRect(mapX - 16, 22, 1.5, h - 44);

      ctx.font = `800 13px ${FONT_SANS}`;
      ctx.fillStyle = style === 'card' ? '#A1A1AA' : '#E4E4E7';
      drawCrispText(ctx, 'VELOCIDADE', speedColX, 22, style, 2.8);
      drawCrispText(ctx, 'DELTA', timeColX, 102, style, 2.8);
    }

    // 2. Center Speedometer Readout (Dynamic)
    const spdStr = String(Math.round(telemetrySample.speedKmh));
    ctx.font = `900 64px ${FONT_MONO}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'alphabetic';
    drawCrispText(ctx, spdStr, speedColX, 102, style, 4.2);
    const spdW = ctx.measureText(spdStr).width;

    ctx.font = `800 20px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FACC15';
    drawCrispText(ctx, 'KM/H', speedColX + spdW + 6, 100, style, 3);

    ctx.font = `800 16px ${FONT_MONO}`;
    ctx.fillStyle = '#CBD5E1';
    ctx.textBaseline = 'top';
    drawCrispText(
      ctx,
      `${telemetrySample.gTotal.toFixed(1)}G · ${telemetrySample.distKm.toFixed(1)} km`,
      speedColX,
      112,
      style,
      2.8
    );

    // 3. Tempo & Delta Column (Dynamic)
    ctx.font = `800 13px ${FONT_SANS}`;
    ctx.fillStyle = style === 'card' ? '#A1A1AA' : '#E4E4E7';
    drawCrispText(
      ctx,
      truncateText(ctx, `TEMPO · ${telemetrySample.currentTrapLabel.toUpperCase()}`, 184),
      timeColX,
      22,
      style,
      2.8
    );

    const timeStr = formatTelemetryClock(telemetrySample.elapsedMs, true);
    ctx.font = `900 38px ${FONT_MONO}`;
    ctx.fillStyle = '#FFFFFF';
    drawCrispText(ctx, timeStr, timeColX, 46, style, 3.8);

    const deltaSec = telemetrySample.deltaSec ?? 0;
    const deltaSign = deltaSec > 0.04 ? '+' : deltaSec < -0.04 ? '' : '±';
    const deltaStr = `${deltaSign}${deltaSec.toFixed(1)}s`;
    const deltaColor = deltaSec < -0.04 ? '#4ADE80' : deltaSec > 0.04 ? '#F87171' : '#FACC15';

    ctx.font = `900 24px ${FONT_MONO}`;
    ctx.fillStyle = deltaColor;
    drawCrispText(ctx, deltaStr, timeColX + 58, 96, style, 3.5);

    // 4. Right Mini GPS Map
    if (useHudFooterCache && staticCache?.hudFooterMinimapProjected) {
      drawTrackTraceDynamicHead(
        ctx,
        staticCache.hudFooterMinimapProjected,
        mapProgress,
        state.minimap.color,
        Math.max(4, Math.min(7, state.minimap.thickness * 0.65)),
        Math.max(8, state.minimap.neonGlow * 0.7)
      );
    } else {
      const minimapStage: RallyStage | undefined =
        activeStage && activeStage.points.length >= 2
          ? activeStage
          : activeTelemTrack && activeTelemTrack.baseTrace.length >= 2
          ? {
              id: activeTelemTrack.id,
              name: activeTelemTrack.name,
              customName: activeTelemTrack.name,
              description: `${activeTelemTrack.referenceDistanceKm.toFixed(1)} km`,
              officialLengthLine: '',
              scheduleLine: '',
              isIgnoredByDefault: false,
              distanceKm: activeTelemTrack.referenceDistanceKm,
              points: activeTelemTrack.baseTrace.map((pt) => ({
                lat: pt.lat,
                lon: pt.lon,
                ele: pt.altitudeM,
                distKm: pt.distKm,
              })),
              minElevation: null,
              maxElevation: null,
              elevationGain: null,
              elevationSource: 'fallback',
            }
          : undefined;

      if (minimapStage) {
        drawTrackTraceInBox(
          ctx,
          minimapStage,
          state,
          mapProgress,
          mapX + 6,
          mapY + 6,
          mapSize - 12,
          mapSize - 12,
          style === 'clean',
          state.minimap.color,
          Math.max(4, Math.min(7, state.minimap.thickness * 0.65)),
          Math.max(8, state.minimap.neonGlow * 0.7),
          false
        );
      }
    }

    ctx.restore();
  });

  // === OVERLAY 9D: VELOCÍMETRO CIRCULAR DIGITAL (KM/H) ===
  placeOverlay('hudSpeedometer', 270, 270, (w, h) => {
    const style = state.overlays.hudSpeedometer.bgStyle;
    const cx = w / 2;
    const cy = h / 2;
    const outerR = 126;
    const ringR = 104;
    const startAngle = Math.PI * 0.75; // 135 deg
    const sweepAngle = Math.PI * 1.5; // 270 deg
    const maxKmh = 180;
    const spd = Math.max(0, telemetrySample.speedKmh);
    const ratio = clamp(spd / maxKmh, 0, 1);

    const useSpeedoCache = !bakePass && Boolean(staticCache?.speedoBaseCanvas);
    ctx.save();
    if (useSpeedoCache && staticCache?.speedoBaseCanvas) {
      ctx.drawImage(staticCache.speedoBaseCanvas, 0, 0, w, h);
    } else {
      if (style === 'card') {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 8;
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(10, 10, 14, 0.82)';
        ctx.fill();
        resetShadow(ctx);
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      resetShadow(ctx);
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, startAngle, startAngle + sweepAngle);
      ctx.strokeStyle = style === 'card' ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.34)';
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.stroke();

      for (let i = 0; i <= 9; i++) {
        const ang = startAngle + (i / 9) * sweepAngle;
        const rIn = ringR - 18;
        const rOut = ringR - 10;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
        ctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
        ctx.strokeStyle = i >= 7 ? 'rgba(239, 68, 68, 0.85)' : 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    applyCleanTextShadow(ctx, style);

    // Active Speed Arc
    if (ratio > 0.005) {
      ctx.save();
      const endAng = startAngle + ratio * sweepAngle;
      const arcGrad = ctx.createLinearGradient(cx - ringR, cy + ringR, cx + ringR, cy - ringR);
      arcGrad.addColorStop(0, '#FACC15');
      arcGrad.addColorStop(0.55, '#EF4444');
      arcGrad.addColorStop(1, '#DC2626');

      ctx.shadowColor = 'rgba(220, 38, 38, 0.78)';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, startAngle, endAng);
      ctx.strokeStyle = arcGrad;
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.stroke();
      resetShadow(ctx);

      const tipX = cx + Math.cos(endAng) * ringR;
      const tipY = cy + Math.sin(endAng) * ringR;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Center Digital Readout
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 72px ${FONT_MONO}`;
    ctx.fillStyle = '#FFFFFF';
    drawCrispText(ctx, String(Math.round(spd)), cx, cy - 6, style, 4.5);

    if (!useSpeedoCache) {
      ctx.font = `800 19px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FACC15';
      drawCrispText(ctx, 'KM/H', cx, cy + 40, style, 3.2);
    }

    ctx.font = `800 16px ${FONT_MONO}`;
    ctx.fillStyle = '#CBD5E1';
    drawCrispText(ctx, `${telemetrySample.distKm.toFixed(1)} KM`, cx, cy + 78, style, 3);

    ctx.restore();
  });

  // === OVERLAY 9E: MEDIDOR DE FORÇA G (2D CIRCULAR) ===
  placeOverlay('hudGForce', 250, 250, (w, h) => {
    const style = state.overlays.hudGForce.bgStyle;
    const cx = w / 2;
    const cy = h / 2 - 6;
    const outerR = 116;
    const plotR = 76;
    const maxG = 1.5;

    const useGCache = !bakePass && Boolean(staticCache?.gForceBaseCanvas);
    ctx.save();
    if (useGCache && staticCache?.gForceBaseCanvas) {
      ctx.drawImage(staticCache.gForceBaseCanvas, 0, 0, w, h);
    } else {
      if (style === 'card') {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 8;
        roundRectPath(ctx, 4, 4, w - 8, h - 8, 28);
        ctx.fillStyle = 'rgba(10, 10, 14, 0.82)';
        ctx.fill();
        resetShadow(ctx);
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      applyCleanTextShadow(ctx, style);
      ctx.font = `900 16px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#E4E4E7';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      drawCrispText(ctx, 'FORÇA G', 18, 14, style, 3);
      resetShadow(ctx);

      [0.33, 0.66, 1].forEach((mul, idx) => {
        ctx.beginPath();
        ctx.arc(cx, cy, plotR * mul, 0, Math.PI * 2);
        ctx.strokeStyle =
          idx === 2 ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = idx === 2 ? 2 : 1.2;
        ctx.stroke();
      });

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - plotR, cy);
      ctx.lineTo(cx + plotR, cy);
      ctx.moveTo(cx, cy - plotR);
      ctx.lineTo(cx, cy + plotR);
      ctx.stroke();
      ctx.restore();
    }

    applyCleanTextShadow(ctx, style);

    ctx.font = `800 15px ${FONT_MONO}`;
    ctx.fillStyle = '#FACC15';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    drawCrispText(ctx, `${telemetrySample.gTotal.toFixed(2)}G`, w - 18, 14, style, 3);

    // Clamped 2D vector for Lateral & Longitudinal G
    ctx.save();
    resetShadow(ctx);
    const normX = clamp(telemetrySample.gLat / maxG, -1, 1);
    const normY = clamp(-telemetrySample.gLon / maxG, -1, 1);
    const mag = Math.hypot(normX, normY);
    const clampedX = mag > 1 ? normX / mag : normX;
    const clampedY = mag > 1 ? normY / mag : normY;
    const ballX = cx + clampedX * plotR;
    const ballY = cy + clampedY * plotR;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(ballX, ballY);
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    const gHalo = ctx.createRadialGradient(ballX, ballY, 1, ballX, ballY, 20);
    gHalo.addColorStop(0, '#FFFFFF');
    gHalo.addColorStop(0.35, '#EF4444');
    gHalo.addColorStop(1, 'rgba(220, 38, 38, 0)');
    ctx.fillStyle = gHalo;
    ctx.beginPath();
    ctx.arc(ballX, ballY, 20, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ballX, ballY, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.font = `800 14px ${FONT_MONO}`;
    ctx.fillStyle = '#E4E4E7';
    const formatGAxis = (v: number) =>
      Math.abs(v) < 0.05 ? '0.0' : `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
    drawCrispText(
      ctx,
      `LAT ${formatGAxis(telemetrySample.gLat)} · LON ${formatGAxis(telemetrySample.gLon)}`,
      w / 2,
      h - 14,
      style,
      2.8
    );

    void outerR;
    ctx.restore();
  });

  // === OVERLAY 9F: TEMPO & DELTA ===
  placeOverlay('hudTimeDelta', 370, 126, (w, h) => {
    const style = state.overlays.hudTimeDelta.bgStyle;
    const rightX = 248;
    const useTimeDeltaCache = !bakePass && Boolean(staticCache?.timeDeltaBaseCanvas);

    if (useTimeDeltaCache && staticCache?.timeDeltaBaseCanvas) {
      ctx.drawImage(staticCache.timeDeltaBaseCanvas, 0, 0, w, h);
      ctx.save();
      applyCleanTextShadow(ctx, style);
    } else {
      drawOverlaySurface(ctx, 0, 0, w, h, style, 18);
      ctx.save();
      applyCleanTextShadow(ctx, style);

      ctx.fillStyle = '#DC2626';
      ctx.fillRect(16, 18, 6, h - 36);

      const sepColor = style === 'card' ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.38)';
      ctx.fillStyle = sepColor;
      ctx.fillRect(rightX - 14, 20, 1.5, h - 40);

      ctx.font = `800 13px ${FONT_SANS}`;
      ctx.fillStyle = style === 'card' ? '#A1A1AA' : '#E4E4E7';
      ctx.textBaseline = 'top';
      drawCrispText(ctx, 'DELTA', rightX, 20, style, 2.8);
    }

    ctx.textBaseline = 'top';
    ctx.font = `800 14px ${FONT_SANS}`;
    ctx.fillStyle = style === 'card' ? '#A1A1AA' : '#E4E4E7';
    drawCrispText(
      ctx,
      truncateText(ctx, `TEMPO · ${telemetrySample.currentTrapLabel.toUpperCase()}`, 210),
      32,
      18,
      style,
      2.8
    );

    const clockStr = formatTelemetryClock(telemetrySample.elapsedMs, true);
    ctx.font = `900 48px ${FONT_MONO}`;
    ctx.fillStyle = '#FFFFFF';
    drawCrispText(ctx, clockStr, 32, 42, style, 4);

    const deltaSec = telemetrySample.deltaSec ?? 0;
    const deltaSign = deltaSec > 0.04 ? '+' : deltaSec < -0.04 ? '' : '±';
    const deltaStr = `${deltaSign}${deltaSec.toFixed(1)}s`;
    const deltaColor = deltaSec < -0.04 ? '#4ADE80' : deltaSec > 0.04 ? '#F87171' : '#FACC15';

    ctx.font = `900 32px ${FONT_MONO}`;
    ctx.fillStyle = deltaColor;
    drawCrispText(ctx, deltaStr, rightX, 50, style, 3.6);

    ctx.restore();
  });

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
    if (bakePass && !bakePass.includeFreeTextIds?.has(item.id)) continue;
    if (!bakePass && staticCache?.bakedFreeTextIds.has(item.id)) continue;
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

    const cx = item.x * canvasW + animState.dx;
    const cy = item.y * canvasH + animState.dy;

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
      x: item.x * canvasW - scaledW / 2,
      y: item.y * canvasH - scaledH / 2,
      width: scaledW,
      height: scaledH,
    });
  }

  // === SPONSOR BAR (ATÉ 5 LOGOS ALINHADAS NO RODAPÉ OU TOPO) ===
  const sponsorBar = state.sponsorBar;
  const allowSponsorThisPass = bakePass
    ? Boolean(bakePass.includeSponsorBar)
    : !staticCache?.bakedSponsorBar;
  if (
    allowSponsorThisPass &&
    sponsorBar?.enabled &&
    sponsorBar.logos.length > 0 &&
    options?.sponsorCanvases
  ) {
    const items = sponsorBar.logos
      .slice(0, 5)
      .map((logo) => {
        const el = options.sponsorCanvases?.get(logo.id);
        if (!el) return null;
        const sw = el instanceof HTMLImageElement ? el.naturalWidth : el.width;
        const sh = el instanceof HTMLImageElement ? el.naturalHeight : el.height;
        if (sw <= 0 || sh <= 0) return null;
        return { logo, el, sw, sh };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (items.length > 0) {
      const sizeMul = clamp(sponsorBar.size ?? 1, 0.65, 1.4);
      const opacity = clamp(sponsorBar.opacity ?? 0.9, 0.2, 1);
      const maxH = Math.round(54 * sizeMul);
      const stripH = maxH + 26;
      const edgeMargin = sponsorBar.position === 'top' ? 22 : 24;
      const stripY =
        sponsorBar.position === 'top' ? edgeMargin : canvasH - edgeMargin - stripH;

      const count = items.length;
      const baseGap = count <= 3 ? 42 : count === 4 ? 32 : 24;
      const maxTotalStripW = canvasW - 110;
      const maxSlotW = Math.min(
        Math.round(210 * sizeMul),
        (maxTotalStripW - baseGap * (count - 1)) / count
      );

      const sized = items.map((it) => {
        const aspect = it.sw / it.sh;
        let dw = maxH * aspect;
        let dh = maxH;
        if (dw > maxSlotW) {
          dw = maxSlotW;
          dh = dw / aspect;
        }
        return { ...it, dw, dh };
      });

      const totalLogosW = sized.reduce((sum, s) => sum + s.dw, 0) + baseGap * (count - 1);
      const boxW = Math.min(canvasW - 56, Math.max(totalLogosW + 56, 280));
      const boxX = (canvasW - boxW) / 2;

      ctx.save();
      ctx.globalAlpha = opacity;

      if (sponsorBar.showBackdrop) {
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 4;
        roundRectPath(ctx, boxX, stripY, boxW, stripH, 16);
        ctx.fillStyle = 'rgba(9, 9, 11, 0.66)';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.shadowColor = 'rgba(0,0,0,0.75)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 2;
      }

      let curX = (canvasW - totalLogosW) / 2;
      const centerY = stripY + stripH / 2;
      for (const s of sized) {
        ctx.drawImage(s.el, curX, centerY - s.dh / 2, s.dw, s.dh);
        curX += s.dw + baseGap;
      }

      ctx.restore();
    }
  }

  if (staticCache?.staticTopCanvas && !bakePass) {
    ctx.drawImage(staticCache.staticTopCanvas, 0, 0, canvasW, canvasH);
  }

  ctx.restore();
  return rects;
}

function createExportSurface(
  pixelW: number,
  pixelH: number
): { surface: ExportLayerSurface; ctx: CanvasRenderingContext2D } | null {
  const w = Math.max(1, Math.round(pixelW));
  const h = Math.max(1, Math.round(pixelH));
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const off = new OffscreenCanvas(w, h);
      const offCtx = off.getContext('2d');
      if (offCtx) {
        return { surface: off, ctx: offCtx as unknown as CanvasRenderingContext2D };
      }
    } catch {
      // Fallback to HTMLCanvasElement below
    }
  }
  if (typeof document !== 'undefined') {
    const el = document.createElement('canvas');
    el.width = w;
    el.height = h;
    const c = el.getContext('2d');
    if (c) return { surface: el, ctx: c };
  }
  return null;
}

function disposeExportSurface(surface: ExportLayerSurface | null) {
  if (!surface) return;
  surface.width = 0;
  surface.height = 0;
}

/**
 * Pre-renders all static export overlays, backgrounds, borders, logos, sponsors,
 * and unlit track traces once onto OffscreenCanvas layers so 4K export frames
 * only composite video + dynamic cursors/numbers.
 */
export function createStaticExportLayerCache(
  state: StudioState,
  logoEl: HTMLImageElement | null,
  options: {
    watermarkCanvas?: HTMLCanvasElement | HTMLImageElement | null;
    sponsorCanvases?: Map<string, HTMLCanvasElement | HTMLImageElement>;
    exportScale: number;
  }
): StaticExportLayerCache {
  const dims = getCanvasDimensions(state.aspectRatio);
  const canvasW = dims.width;
  const canvasH = dims.height;
  const exportScale = Math.max(1, options.exportScale || 1);
  const duration = Math.max(getTotalTimelineDuration(state), 0.1);

  const isStaticFullDuration = (tr: {
    visible: boolean;
    enterAnimation: EnterAnimationType;
    loopAnimation: LoopAnimationType;
    exitAnimation: ExitAnimationType;
    startTime: number;
    endTime: number | null;
  } | undefined) =>
    Boolean(
      tr &&
        tr.visible &&
        tr.enterAnimation === 'none' &&
        tr.loopAnimation === 'none' &&
        tr.exitAnimation === 'none' &&
        tr.startTime <= 0.001 &&
        (tr.endTime === null || tr.endTime >= duration - 0.001)
    );

  // 1. Static bottom/middle fixed cards
  const staticSceneCandidates: OverlayId[] = [
    'eventHeader',
    'crewBadge',
    'podiumSeal',
    'gpsLocation',
    'stageSchedule',
    'eventSummary',
    'broadcastBar',
  ];
  const bakedOverlayIds = new Set<OverlayId>();
  for (const id of staticSceneCandidates) {
    if (isStaticFullDuration(state.overlays[id])) {
      bakedOverlayIds.add(id);
    }
  }

  let staticSceneCanvas: ExportLayerSurface | null = null;
  if (bakedOverlayIds.size > 0) {
    const surf = createExportSurface(canvasW * exportScale, canvasH * exportScale);
    if (surf) {
      surf.ctx.setTransform(exportScale, 0, 0, exportScale, 0, 0);
      renderStudioFrame(surf.ctx, state, 0, null, logoEl, {
        backgroundOverride: 'transparent',
        watermarkCanvas: options.watermarkCanvas,
        sponsorCanvases: options.sponsorCanvases,
        disableBgCache: true,
        exportScale,
        _bakePass: { onlyOverlayIds: bakedOverlayIds },
      });
      staticSceneCanvas = surf.surface;
    } else {
      bakedOverlayIds.clear();
    }
  }

  // 2. Static top layer (watermark + static free texts + sponsor bar)
  const bakedTopOverlayIds = new Set<OverlayId>();
  if (
    state.eventWatermark?.enabled &&
    options.watermarkCanvas &&
    isStaticFullDuration(state.overlays.eventWatermark)
  ) {
    bakedTopOverlayIds.add('eventWatermark');
  }

  const bakedFreeTextIds = new Set<string>();
  for (const ft of state.freeTexts) {
    if (isStaticFullDuration(ft)) {
      bakedFreeTextIds.add(ft.id);
    }
  }

  let bakedSponsorBar = Boolean(
    state.sponsorBar?.enabled &&
      state.sponsorBar.logos.length > 0 &&
      options.sponsorCanvases &&
      options.sponsorCanvases.size > 0
  );

  let staticTopCanvas: ExportLayerSurface | null = null;
  if (bakedTopOverlayIds.size > 0 || bakedFreeTextIds.size > 0 || bakedSponsorBar) {
    const surf = createExportSurface(canvasW * exportScale, canvasH * exportScale);
    if (surf) {
      surf.ctx.setTransform(exportScale, 0, 0, exportScale, 0, 0);
      renderStudioFrame(surf.ctx, state, 0, null, logoEl, {
        backgroundOverride: 'transparent',
        watermarkCanvas: options.watermarkCanvas,
        sponsorCanvases: options.sponsorCanvases,
        disableBgCache: true,
        exportScale,
        _bakePass: {
          onlyOverlayIds: bakedTopOverlayIds,
          includeFreeTextIds: bakedFreeTextIds,
          includeSponsorBar: bakedSponsorBar,
        },
      });
      staticTopCanvas = surf.surface;
    } else {
      bakedTopOverlayIds.clear();
      bakedFreeTextIds.clear();
      bakedSponsorBar = false;
    }
  }

  const activeStage: RallyStage | undefined =
    state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];
  const activeTelemTrack = resolveActiveTelemetryTrack(state.telemetrySync, activeStage?.id);

  // 3. Minimap static base surface + unlit base track
  let minimapBaseCanvas: ExportLayerSurface | null = null;
  let minimapProjectedActive: Array<{ x: number; y: number; distKm: number }> | null = null;
  if (state.overlays.minimap?.visible && activeStage && activeStage.points.length >= 2) {
    const surf = createExportSurface(450 * exportScale, 450 * exportScale);
    if (surf) {
      const mctx = surf.ctx;
      const cfg = state.minimap;
      const style = state.overlays.minimap.bgStyle;
      mctx.setTransform(exportScale, 0, 0, exportScale, 0, 0);
      drawOverlaySurface(mctx, 0, 0, 450, 450, style, 28);
      mctx.save();
      roundRectPath(mctx, 10, 10, 430, 430, 20);
      mctx.clip();
      minimapProjectedActive = drawTrackTraceStaticBase(
        mctx,
        activeStage,
        state,
        42,
        42,
        450 - 84,
        450 - 84,
        style === 'clean',
        cfg.thickness,
        cfg.showOtherStages
      );
      mctx.restore();
      minimapBaseCanvas = surf.surface;
    }
  }

  // 4. HUD Footer static base (surface + crew plate/names/model + dividers + labels + unlit minimap)
  let hudFooterBaseCanvas: ExportLayerSurface | null = null;
  let hudFooterMinimapProjected: Array<{ x: number; y: number; distKm: number }> | null = null;
  const hudFooterStyle = state.overlays.hudFooter?.bgStyle || 'card';
  const hudFooterSepColor =
    hudFooterStyle === 'card' ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.42)';

  if (state.overlays.hudFooter?.visible) {
    const surf = createExportSurface(980 * exportScale, 156 * exportScale);
    if (surf) {
      const fctx = surf.ctx;
      const w = 980;
      const h = 156;
      const crew = state.crewBadge;
      fctx.setTransform(exportScale, 0, 0, exportScale, 0, 0);
      drawOverlaySurface(fctx, 0, 0, w, h, hudFooterStyle, 22);

      fctx.save();
      applyCleanTextShadow(fctx, hudFooterStyle);
      const plateW = 64;
      const plateH = 92;
      drawDoorPlate(fctx, 18, (h - plateH) / 2, plateW, plateH, crew.carNumber || '00', 22, 10, 44);

      const crewX = 18 + plateW + 16;
      const crewMaxW = 290;
      const driverFlag = crew.flag || 'none';
      const hasFlag = driverFlag !== 'none';
      if (hasFlag) {
        drawMiniFlag(fctx, driverFlag, crewX, 30, 24, 16);
      }
      const nameStartX = hasFlag ? crewX + 32 : crewX;
      fctx.font = `900 32px ${FONT_DISPLAY}`;
      fctx.fillStyle = '#FFFFFF';
      fctx.textBaseline = 'top';
      drawCrispText(
        fctx,
        truncateText(fctx, (crew.driver || 'PILOTO').toUpperCase(), crewMaxW - (nameStartX - crewX)),
        nameStartX,
        22,
        hudFooterStyle,
        3.5
      );

      fctx.font = `800 24px ${FONT_DISPLAY}`;
      fctx.fillStyle = '#E4E4E7';
      drawCrispText(
        fctx,
        truncateText(fctx, (crew.coDriver || 'NAVEGADOR').toUpperCase(), crewMaxW),
        crewX,
        62,
        hudFooterStyle,
        3.2
      );

      const subInfo = [crew.carModel?.trim(), crew.category?.trim()]
        .filter(Boolean)
        .join(' · ')
        .toUpperCase();
      fctx.font = `800 16px ${FONT_SANS}`;
      fctx.fillStyle = '#FACC15';
      drawCrispText(
        fctx,
        truncateText(fctx, subInfo || activeStage?.customName?.toUpperCase() || 'TELEMETRIA', crewMaxW),
        crewX,
        102,
        hudFooterStyle,
        3
      );

      const speedColX = 414;
      const timeColX = 636;
      const mapSize = 124;
      const mapX = w - mapSize - 18;
      const mapY = (h - mapSize) / 2;

      fctx.fillStyle = hudFooterSepColor;
      fctx.fillRect(speedColX - 18, 22, 1.5, h - 44);
      fctx.fillRect(timeColX - 18, 22, 1.5, h - 44);
      fctx.fillRect(mapX - 16, 22, 1.5, h - 44);

      fctx.font = `800 13px ${FONT_SANS}`;
      fctx.fillStyle = hudFooterStyle === 'card' ? '#A1A1AA' : '#E4E4E7';
      drawCrispText(fctx, 'VELOCIDADE', speedColX, 22, hudFooterStyle, 2.8);
      drawCrispText(fctx, 'DELTA', timeColX, 102, hudFooterStyle, 2.8);

      const minimapStage: RallyStage | undefined =
        activeStage && activeStage.points.length >= 2
          ? activeStage
          : activeTelemTrack && activeTelemTrack.baseTrace.length >= 2
          ? {
              id: activeTelemTrack.id,
              name: activeTelemTrack.name,
              customName: activeTelemTrack.name,
              description: `${activeTelemTrack.referenceDistanceKm.toFixed(1)} km`,
              officialLengthLine: '',
              scheduleLine: '',
              isIgnoredByDefault: false,
              distanceKm: activeTelemTrack.referenceDistanceKm,
              points: activeTelemTrack.baseTrace.map((pt) => ({
                lat: pt.lat,
                lon: pt.lon,
                ele: pt.altitudeM,
                distKm: pt.distKm,
              })),
              minElevation: null,
              maxElevation: null,
              elevationGain: null,
              elevationSource: 'fallback',
            }
          : undefined;

      if (minimapStage) {
        hudFooterMinimapProjected = drawTrackTraceStaticBase(
          fctx,
          minimapStage,
          state,
          mapX + 6,
          mapY + 6,
          mapSize - 12,
          mapSize - 12,
          hudFooterStyle === 'clean',
          Math.max(4, Math.min(7, state.minimap.thickness * 0.65)),
          false
        );
      }
      fctx.restore();
      hudFooterBaseCanvas = surf.surface;
    }
  }

  // 5. Elevation Chart static base
  let elevationBaseCanvas: ExportLayerSurface | null = null;
  let elevationCoords: Array<{ x: number; y: number }> | null = null;
  let elevationMinE = 0;
  let elevationMaxE = 0;

  if (state.overlays.elevationChart?.visible && activeStage && activeStage.points.length >= 2) {
    const surf = createExportSurface(940 * exportScale, 202 * exportScale);
    if (surf) {
      const ectx = surf.ctx;
      const w = 940;
      const h = 202;
      const style = state.overlays.elevationChart.bgStyle;
      ectx.setTransform(exportScale, 0, 0, exportScale, 0, 0);
      drawOverlaySurface(ectx, 0, 0, w, h, style, 22);

      const pts = activeStage.points;
      const eles = pts.map((p) => p.ele ?? 0);
      elevationMinE = Math.min(...eles);
      elevationMaxE = Math.max(...eles);
      const spanE = Math.max(elevationMaxE - elevationMinE, 10);
      const chartX = 26;
      const chartY = 60;
      const chartW = w - 52;
      const chartH = h - 80;
      const totalDist = Math.max(pts[pts.length - 1].distKm, 0.001);

      elevationCoords = pts.map((p) => {
        const px = chartX + (p.distKm / totalDist) * chartW;
        const normY = (p.ele ?? elevationMinE) - elevationMinE;
        const py = chartY + chartH - (normY / spanE) * (chartH - 12) - 4;
        return { x: px, y: py };
      });

      ectx.save();
      applyCleanTextShadow(ectx, style);
      ectx.font = `900 26px ${FONT_DISPLAY}`;
      ectx.fillStyle = '#FFFFFF';
      ectx.textBaseline = 'top';
      drawCrispText(ectx, 'PERFIL DE ALTIMETRIA', 26, 16, style, 3.5);
      resetShadow(ectx);

      ectx.beginPath();
      ectx.moveTo(elevationCoords[0].x, chartY + chartH);
      elevationCoords.forEach((c) => ectx.lineTo(c.x, c.y));
      ectx.lineTo(elevationCoords[elevationCoords.length - 1].x, chartY + chartH);
      ectx.closePath();
      ectx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ectx.fill();

      ectx.beginPath();
      elevationCoords.forEach((c, i) => {
        if (i === 0) ectx.moveTo(c.x, c.y);
        else ectx.lineTo(c.x, c.y);
      });
      ectx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ectx.lineWidth = 2.5;
      ectx.stroke();
      ectx.restore();

      elevationBaseCanvas = surf.surface;
    }
  }

  // 6. Speedometer static base
  let speedoBaseCanvas: ExportLayerSurface | null = null;
  if (state.overlays.hudSpeedometer?.visible) {
    const surf = createExportSurface(270 * exportScale, 270 * exportScale);
    if (surf) {
      const sctx = surf.ctx;
      const style = state.overlays.hudSpeedometer.bgStyle;
      const cx = 135;
      const cy = 135;
      const outerR = 126;
      const ringR = 104;
      const startAngle = Math.PI * 0.75;
      const sweepAngle = Math.PI * 1.5;

      sctx.setTransform(exportScale, 0, 0, exportScale, 0, 0);
      if (style === 'card') {
        sctx.save();
        sctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
        sctx.shadowBlur = 24;
        sctx.shadowOffsetY = 8;
        sctx.beginPath();
        sctx.arc(cx, cy, outerR, 0, Math.PI * 2);
        sctx.fillStyle = 'rgba(10, 10, 14, 0.82)';
        sctx.fill();
        resetShadow(sctx);
        sctx.lineWidth = 2;
        sctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
        sctx.stroke();
        sctx.restore();
      }

      sctx.save();
      sctx.beginPath();
      sctx.arc(cx, cy, ringR, startAngle, startAngle + sweepAngle);
      sctx.strokeStyle = style === 'card' ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.34)';
      sctx.lineWidth = 14;
      sctx.lineCap = 'round';
      sctx.stroke();

      for (let i = 0; i <= 9; i++) {
        const ang = startAngle + (i / 9) * sweepAngle;
        const rIn = ringR - 18;
        const rOut = ringR - 10;
        sctx.beginPath();
        sctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
        sctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
        sctx.strokeStyle = i >= 7 ? 'rgba(239, 68, 68, 0.85)' : 'rgba(255, 255, 255, 0.45)';
        sctx.lineWidth = 2.5;
        sctx.stroke();
      }

      applyCleanTextShadow(sctx, style);
      sctx.textAlign = 'center';
      sctx.textBaseline = 'middle';
      sctx.font = `800 19px ${FONT_DISPLAY}`;
      sctx.fillStyle = '#FACC15';
      drawCrispText(sctx, 'KM/H', cx, cy + 40, style, 3.2);
      sctx.restore();

      speedoBaseCanvas = surf.surface;
    }
  }

  // 7. G-Force meter static base
  let gForceBaseCanvas: ExportLayerSurface | null = null;
  if (state.overlays.hudGForce?.visible) {
    const surf = createExportSurface(250 * exportScale, 250 * exportScale);
    if (surf) {
      const gctx = surf.ctx;
      const w = 250;
      const h = 250;
      const cx = w / 2;
      const cy = h / 2 - 6;
      const plotR = 76;
      const style = state.overlays.hudGForce.bgStyle;

      gctx.setTransform(exportScale, 0, 0, exportScale, 0, 0);
      if (style === 'card') {
        gctx.save();
        gctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
        gctx.shadowBlur = 24;
        gctx.shadowOffsetY = 8;
        roundRectPath(gctx, 4, 4, w - 8, h - 8, 28);
        gctx.fillStyle = 'rgba(10, 10, 14, 0.82)';
        gctx.fill();
        resetShadow(gctx);
        gctx.lineWidth = 1.8;
        gctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        gctx.stroke();
        gctx.restore();
      }

      gctx.save();
      applyCleanTextShadow(gctx, style);
      gctx.font = `900 16px ${FONT_DISPLAY}`;
      gctx.fillStyle = '#E4E4E7';
      gctx.textAlign = 'left';
      gctx.textBaseline = 'top';
      drawCrispText(gctx, 'FORÇA G', 18, 14, style, 3);
      resetShadow(gctx);

      [0.33, 0.66, 1].forEach((mul, idx) => {
        gctx.beginPath();
        gctx.arc(cx, cy, plotR * mul, 0, Math.PI * 2);
        gctx.strokeStyle =
          idx === 2 ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.16)';
        gctx.lineWidth = idx === 2 ? 2 : 1.2;
        gctx.stroke();
      });

      gctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      gctx.lineWidth = 1.2;
      gctx.beginPath();
      gctx.moveTo(cx - plotR, cy);
      gctx.lineTo(cx + plotR, cy);
      gctx.moveTo(cx, cy - plotR);
      gctx.lineTo(cx, cy + plotR);
      gctx.stroke();
      gctx.restore();

      gForceBaseCanvas = surf.surface;
    }
  }

  // 8. Time & Delta static base
  let timeDeltaBaseCanvas: ExportLayerSurface | null = null;
  if (state.overlays.hudTimeDelta?.visible) {
    const surf = createExportSurface(370 * exportScale, 126 * exportScale);
    if (surf) {
      const tdctx = surf.ctx;
      const w = 370;
      const h = 126;
      const rightX = 248;
      const style = state.overlays.hudTimeDelta.bgStyle;
      tdctx.setTransform(exportScale, 0, 0, exportScale, 0, 0);
      drawOverlaySurface(tdctx, 0, 0, w, h, style, 18);

      tdctx.save();
      applyCleanTextShadow(tdctx, style);
      tdctx.fillStyle = '#DC2626';
      tdctx.fillRect(16, 18, 6, h - 36);

      const sepColor = style === 'card' ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.38)';
      tdctx.fillStyle = sepColor;
      tdctx.fillRect(rightX - 14, 20, 1.5, h - 40);

      tdctx.font = `800 13px ${FONT_SANS}`;
      tdctx.fillStyle = style === 'card' ? '#A1A1AA' : '#E4E4E7';
      tdctx.textBaseline = 'top';
      drawCrispText(tdctx, 'DELTA', rightX, 20, style, 2.8);
      tdctx.restore();

      timeDeltaBaseCanvas = surf.surface;
    }
  }

  return {
    exportScale,
    canvasW,
    canvasH,
    staticSceneCanvas,
    bakedOverlayIds,
    staticTopCanvas,
    bakedTopOverlayIds,
    bakedFreeTextIds,
    bakedSponsorBar,
    minimapBaseCanvas,
    minimapProjectedActive,
    hudFooterBaseCanvas,
    hudFooterMinimapProjected,
    hudFooterSepColor,
    elevationBaseCanvas,
    elevationCoords,
    elevationMinE,
    elevationMaxE,
    speedoBaseCanvas,
    gForceBaseCanvas,
    timeDeltaBaseCanvas,
    dispose: () => {
      disposeExportSurface(staticSceneCanvas);
      disposeExportSurface(staticTopCanvas);
      disposeExportSurface(minimapBaseCanvas);
      disposeExportSurface(hudFooterBaseCanvas);
      disposeExportSurface(elevationBaseCanvas);
      disposeExportSurface(speedoBaseCanvas);
      disposeExportSurface(gForceBaseCanvas);
      disposeExportSurface(timeDeltaBaseCanvas);
    },
  };
}

export function getOverlayBaseSize(
  id: OverlayId,
  state: StudioState
): { baseW: number; baseH: number } {
  switch (id) {
    case 'eventHeader':
      return { baseW: 940, baseH: 134 };
    case 'minimap':
      return { baseW: 450, baseH: 450 };
    case 'stageStats': {
      const active =
        state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];
      const layout = computeStageStatsLayout(getMeasureCtx(), state, active);
      return { baseW: layout.baseW, baseH: layout.baseH };
    }
    case 'crewBadge': {
      const sz = computeCrewBadgeSize(state);
      return { baseW: sz.baseW, baseH: sz.baseH };
    }
    case 'podiumSeal':
      return { baseW: 180, baseH: 198 };
    case 'elevationChart':
      return { baseW: 940, baseH: 202 };
    case 'gpsLocation':
      return { baseW: 720, baseH: 174 };
    case 'stageSchedule':
      return { baseW: 680, baseH: computeStageScheduleHeight(state) };
    case 'eventSummary': {
      const sz = computeEventSummaryLayout(state);
      return { baseW: sz.baseW, baseH: sz.baseH };
    }
    case 'stageIntro':
      return { baseW: 540, baseH: 540 };
    case 'broadcastBar':
      return { baseW: 980, baseH: 126 };
    case 'interviewHeadline': {
      const hl = computeInterviewHeadlineLayout(getMeasureCtx(), state);
      return { baseW: hl.baseW, baseH: hl.baseH };
    }
    case 'hudFooter':
      return { baseW: 980, baseH: 156 };
    case 'hudSpeedometer':
      return { baseW: 270, baseH: 270 };
    case 'hudGForce':
      return { baseW: 250, baseH: 250 };
    case 'hudTimeDelta':
      return { baseW: 370, baseH: 126 };
    case 'eventWatermark':
      return { baseW: 280, baseH: 280 };
  }
}

export function getOverlayRect(id: OverlayId, state: StudioState): OverlayRect | null {
  const tr = state.overlays[id];
  if (!tr || !tr.visible) return null;

  const { width: canvasW, height: canvasH } = getCanvasDimensions(state.aspectRatio);
  const { baseW, baseH } = getOverlayBaseSize(id, state);

  const scaledW = baseW * tr.scale;
  const scaledH = baseH * tr.scale;
  return {
    kind: 'overlay',
    id,
    x: tr.x * canvasW - scaledW / 2,
    y: tr.y * canvasH - scaledH / 2,
    width: scaledW,
    height: scaledH,
  };
}

export function getFreeTextRect(
  item: FreeTextItem,
  aspectRatio?: AspectRatioId
): OverlayRect | null {
  if (!item.visible) return null;
  const { width: canvasW, height: canvasH } = getCanvasDimensions(aspectRatio);
  const { baseW, baseH } = getFreeTextMetrics(getMeasureCtx(), item);
  const scaledW = baseW * item.scale;
  const scaledH = baseH * item.scale;
  return {
    kind: 'text',
    id: item.id,
    x: item.x * canvasW - scaledW / 2,
    y: item.y * canvasH - scaledH / 2,
    width: scaledW,
    height: scaledH,
  };
}

function clampSingleTransformToCanvas(
  x: number,
  y: number,
  baseW: number,
  baseH: number,
  scale: number,
  canvasW: number,
  canvasH: number,
  margin = 18
): { x: number; y: number; scale: number } {
  const maxAllowedW = Math.max(120, canvasW - margin * 2);
  const maxAllowedH = Math.max(120, canvasH - margin * 2);
  let nextScale = scale;
  if (baseW * nextScale > maxAllowedW) {
    nextScale = Math.max(0.6, Number((maxAllowedW / baseW).toFixed(2)));
  }
  if (baseH * nextScale > maxAllowedH) {
    nextScale = Math.max(0.6, Number((maxAllowedH / baseH).toFixed(2)));
  }

  const halfW = (baseW * nextScale) / 2;
  const halfH = (baseH * nextScale) / 2;
  const minX = Math.min(0.5, (halfW + margin) / canvasW);
  const maxX = Math.max(0.5, 1 - (halfW + margin) / canvasW);
  const minY = Math.min(0.5, (halfH + margin) / canvasH);
  const maxY = Math.max(0.5, 1 - (halfH + margin) / canvasH);

  return {
    x: Number(clamp(x, minX, maxX).toFixed(4)),
    y: Number(clamp(y, minY, maxY).toFixed(4)),
    scale: nextScale,
  };
}

const WIDESCREEN_16_9_LAYOUT: Record<
  OverlayId,
  { x: number; y: number; scale: number }
> = {
  eventHeader: { x: 0.5, y: 0.085, scale: 0.82 },
  minimap: { x: 0.895, y: 0.22, scale: 0.7 },
  stageStats: { x: 0.175, y: 0.285, scale: 0.78 },
  crewBadge: { x: 0.155, y: 0.56, scale: 0.8 },
  podiumSeal: { x: 0.915, y: 0.55, scale: 0.82 },
  elevationChart: { x: 0.5, y: 0.885, scale: 0.82 },
  gpsLocation: { x: 0.17, y: 0.115, scale: 0.78 },
  stageSchedule: { x: 0.5, y: 0.48, scale: 0.74 },
  stageIntro: { x: 0.5, y: 0.48, scale: 0.76 },
  broadcastBar: { x: 0.5, y: 0.895, scale: 0.9 },
  interviewHeadline: { x: 0.5, y: 0.835, scale: 0.84 },
  eventWatermark: { x: 0.92, y: 0.13, scale: 0.74 },
  eventSummary: { x: 0.5, y: 0.48, scale: 0.76 },
  hudFooter: { x: 0.5, y: 0.9, scale: 0.9 },
  hudSpeedometer: { x: 0.085, y: 0.855, scale: 0.78 },
  hudGForce: { x: 0.915, y: 0.855, scale: 0.78 },
  hudTimeDelta: { x: 0.5, y: 0.11, scale: 0.84 },
};

const PORTRAIT_DEFAULT_POSITIONS: Partial<Record<OverlayId, { x: number; y: number }>> = {
  eventHeader: { x: 0.5, y: 0.095 },
  minimap: { x: 0.74, y: 0.31 },
  stageStats: { x: 0.32, y: 0.59 },
  crewBadge: { x: 0.35, y: 0.735 },
  podiumSeal: { x: 0.83, y: 0.735 },
  elevationChart: { x: 0.5, y: 0.875 },
  gpsLocation: { x: 0.42, y: 0.22 },
  broadcastBar: { x: 0.5, y: 0.88 },
  hudFooter: { x: 0.5, y: 0.875 },
  hudSpeedometer: { x: 0.22, y: 0.72 },
  hudGForce: { x: 0.78, y: 0.72 },
  hudTimeDelta: { x: 0.5, y: 0.22 },
};

export function clampStudioElementsToAspectRatio(
  prev: StudioState,
  targetRatio: AspectRatioId
): StudioState {
  const prevDim = getCanvasDimensions(prev.aspectRatio);
  const nextDim = getCanvasDimensions(targetRatio);
  const nextStateBase: StudioState = { ...prev, aspectRatio: targetRatio };

  const enteringWidescreen = prevDim.id !== '16:9' && nextDim.id === '16:9';
  const leavingWidescreen = prevDim.id === '16:9' && nextDim.id !== '16:9';

  const heightScaleRatio = nextDim.height / prevDim.height;
  // Slightly soften large card scales when jumping between 9:16, 4:5, 1:1 and 16:9
  const gentleScaleAdjust =
    prevDim.id === '9:16' && nextDim.id === '1:1'
      ? 0.86
      : prevDim.id === '9:16' && nextDim.id === '4:5'
      ? 0.92
      : prevDim.id === '1:1' && nextDim.id === '9:16'
      ? 1.12
      : prevDim.id === '4:5' && nextDim.id === '9:16'
      ? 1.06
      : prevDim.id === '4:5' && nextDim.id === '1:1'
      ? 0.93
      : prevDim.id === '1:1' && nextDim.id === '4:5'
      ? 1.07
      : leavingWidescreen
      ? 1.2
      : 1;

  const nextOverlays = { ...prev.overlays };
  (Object.keys(prev.overlays) as OverlayId[]).forEach((id) => {
    const tr = prev.overlays[id];
    const { baseW, baseH } = getOverlayBaseSize(id, nextStateBase);

    let targetX = tr.x;
    let targetY = tr.y;
    let adjustedScale = clamp(
      Number((tr.scale * gentleScaleAdjust).toFixed(2)),
      0.55,
      1.6
    );

    if (enteringWidescreen) {
      const preset169 = WIDESCREEN_16_9_LAYOUT[id];
      targetX = preset169.x;
      targetY = preset169.y;
      adjustedScale = preset169.scale;
    } else if (leavingWidescreen) {
      const portraitFallback = PORTRAIT_DEFAULT_POSITIONS[id];
      if (portraitFallback) {
        targetX = portraitFallback.x;
        targetY = portraitFallback.y;
      } else {
        targetX = clamp(tr.x, 0.18, 0.82);
        targetY = clamp(tr.y, 0.1, 0.9);
      }
      adjustedScale = clamp(Number((tr.scale * 1.18).toFixed(2)), 0.72, 1.25);
    } else {
      // Keep top-edge & bottom-edge proportional padding feeling balanced
      if (heightScaleRatio < 1) {
        if (tr.y < 0.22) {
          targetY = Math.max(0.08, tr.y * 1.15);
        } else if (tr.y > 0.78) {
          targetY = Math.min(0.92, 1 - (1 - tr.y) * 1.15);
        }
      } else if (heightScaleRatio > 1) {
        if (tr.y < 0.22) {
          targetY = Math.max(0.075, tr.y * 0.88);
        } else if (tr.y > 0.78) {
          targetY = Math.min(0.93, 1 - (1 - tr.y) * 0.88);
        }
      }
    }

    const clamped = clampSingleTransformToCanvas(
      targetX,
      targetY,
      baseW,
      baseH,
      adjustedScale,
      nextDim.width,
      nextDim.height,
      nextDim.id === '16:9' ? 24 : 18
    );
    nextOverlays[id] = {
      ...tr,
      x: clamped.x,
      y: clamped.y,
      scale: clamped.scale,
    };
  });

  const measureCtx = getMeasureCtx();
  const freeTextScaleFactor = enteringWidescreen ? 0.78 : leavingWidescreen ? 1.22 : 1;
  const nextFreeTexts = prev.freeTexts.map((item) => {
    const { baseW, baseH } = getFreeTextMetrics(measureCtx, item);
    const nextScale = clamp(Number((item.scale * freeTextScaleFactor).toFixed(2)), 0.55, 2.2);
    const clamped = clampSingleTransformToCanvas(
      item.x,
      item.y,
      baseW,
      baseH,
      nextScale,
      nextDim.width,
      nextDim.height,
      nextDim.id === '16:9' ? 24 : 18
    );
    return {
      ...item,
      x: clamped.x,
      y: clamped.y,
      scale: clamped.scale,
    };
  });

  return {
    ...nextStateBase,
    overlays: nextOverlays,
    freeTexts: nextFreeTexts,
  };
}

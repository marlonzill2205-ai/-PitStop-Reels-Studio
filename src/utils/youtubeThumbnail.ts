import type { StudioState } from '../types/studio';
import {
  applyCanvasColorGrade,
  applyCanvasTemperatureGrade,
  buildMediaCssFilter,
} from './canvasFilters';
import { formatTelemetryClock, resolveActiveTelemetryTrack } from './telemetryParser';
import { resolveClipAtTime } from './timeline';

export interface GeneratedYoutubeThumbnail {
  bytes: Uint8Array;
  mimeType: 'image/png' | 'image/jpeg';
  previewDataUrl: string;
  width: number;
  height: number;
}

const YOUTUBE_THUMB_MAX_BYTES = 1_950_000;

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function getSourceDims(el: HTMLImageElement | HTMLVideoElement): { w: number; h: number } {
  if (el instanceof HTMLVideoElement) {
    return { w: el.videoWidth || 1920, h: el.videoHeight || 1080 };
  }
  return { w: el.naturalWidth || 1920, h: el.naturalHeight || 1080 };
}

function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function seekVideoElementSafe(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve) => {
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 999999;
    const target = Math.max(0, Math.min(dur - 0.02, timeSec));
    if (Math.abs(video.currentTime - target) < 0.03 && video.readyState >= 2) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener('seeked', finish);
      resolve();
    };
    const timer = window.setTimeout(finish, 900);
    video.addEventListener(
      'seeked',
      () => {
        window.clearTimeout(timer);
        finish();
      },
      { once: true }
    );
    try {
      video.currentTime = target;
    } catch {
      window.clearTimeout(timer);
      finish();
    }
  });
}

/**
 * Renders a 1920x1080 16:9 YouTube thumbnail combining the current video frame
 * (with active color grade) and a high-impact rally highlight card
 * (Stage Name, Official/Pass Time, Max Speed, and Crew).
 */
export async function generateYoutubeThumbnail1920x1080(
  state: StudioState,
  currentTimeSec: number,
  mediaMap: Map<string, HTMLImageElement | HTMLVideoElement>,
  logoEl: HTMLImageElement | null
): Promise<GeneratedYoutubeThumbnail> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const W = 1920;
  const H = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D indisponível para gerar capa 1920x1080.');
  }

  ctx.fillStyle = '#09090B';
  ctx.fillRect(0, 0, W, H);

  const resolved = resolveClipAtTime(state.clips, currentTimeSec);
  const clip = resolved?.segment.clip || state.clips[0] || null;
  const mediaEl = clip
    ? mediaMap.get(clip.id) || mediaMap.get(clip.src) || null
    : null;

  if (mediaEl instanceof HTMLVideoElement && resolved) {
    await seekVideoElementSafe(mediaEl, resolved.sourceTime);
  }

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

  // 1. Draw current video/image frame in full 16:9 1920x1080
  if (mediaEl) {
    const { w: srcW, h: srcH } = getSourceDims(mediaEl);
    const srcRatio = srcW / Math.max(1, srcH);

    ctx.save();
    if ('filter' in ctx) {
      ctx.filter = cssFilter;
    }

    if (srcRatio >= 1.15) {
      // Landscape / GoPro frame -> crisp full-bleed 16:9 cover with pan/zoom respected
      const zoom = Math.max(1, clip?.zoom ?? 1);
      const scale = Math.max(W / srcW, H / srcH) * zoom;
      const drawW = srcW * scale;
      const drawH = srcH * scale;
      const extraX = Math.max(0, (drawW - W) * 0.5);
      const extraY = Math.max(0, (drawH - H) * 0.5);
      const dx = (W - drawW) / 2 + (clip?.panX ?? 0) * Math.max(extraX, W * 0.18);
      const dy = (H - drawH) / 2 + (clip?.panY ?? 0) * Math.max(extraY, H * 0.18);
      ctx.drawImage(mediaEl, dx, dy, drawW, drawH);
    } else {
      // Vertical / square footage -> blurred dark 16:9 fill + centered foreground
      const bgScale = Math.max(W / srcW, H / srcH);
      const bgW = srcW * bgScale;
      const bgH = srcH * bgScale;
      ctx.save();
      if ('filter' in ctx) {
        ctx.filter = `${cssFilter} blur(26px) brightness(0.55)`;
      }
      ctx.drawImage(mediaEl, (W - bgW) / 2, (H - bgH) / 2, bgW, bgH);
      ctx.restore();

      const fgScale = Math.min(W / srcW, H / srcH);
      const fgW = srcW * fgScale;
      const fgH = srcH * fgScale;
      ctx.drawImage(mediaEl, (W - fgW) / 2, (H - fgH) / 2, fgW, fgH);
    }

    if ('filter' in ctx) {
      ctx.filter = 'none';
    }
    ctx.restore();

    if (filterId !== 'original' && intensity > 0.005) {
      applyCanvasColorGrade(ctx, W, H, filterId, intensity);
    }
    if (Math.abs(temperature) >= 0.015) {
      applyCanvasTemperatureGrade(ctx, W, H, temperature);
    }
  }

  // 2. Broadcast dark vignette gradient for legible highlight card
  const bottomGrad = ctx.createLinearGradient(0, H * 0.34, 0, H);
  bottomGrad.addColorStop(0, 'rgba(9, 9, 11, 0)');
  bottomGrad.addColorStop(0.55, 'rgba(9, 9, 11, 0.45)');
  bottomGrad.addColorStop(1, 'rgba(9, 9, 11, 0.94)');
  ctx.fillStyle = bottomGrad;
  ctx.fillRect(0, 0, W, H);

  const leftGrad = ctx.createLinearGradient(0, 0, W * 0.65, 0);
  leftGrad.addColorStop(0, 'rgba(9, 9, 11, 0.55)');
  leftGrad.addColorStop(1, 'rgba(9, 9, 11, 0)');
  ctx.fillStyle = leftGrad;
  ctx.fillRect(0, 0, W, H);

  // 3. Extract Highlight Card Data
  const activeStage =
    state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];
  const stageName = (
    activeStage?.customName ||
    activeStage?.name ||
    'ESPECIAL RALLY'
  )
    .trim()
    .toUpperCase();
  const track = resolveActiveTelemetryTrack(state.telemetrySync, activeStage?.id);
  const activePass =
    track?.passes?.find((p) => p.id === track.activePassId) || track?.passes?.[0] || null;

  const officialTime =
    (state.stageStats.showTime && state.stageStats.officialTime?.trim()) ||
    (activePass && activePass.durationMs > 0
      ? formatTelemetryClock(activePass.durationMs, true)
      : '') ||
    '';

  const maxSpeed = Math.round(activePass?.maxSpeedKmh || track?.maxSpeedKmh || 0);
  const distKm =
    activeStage && activeStage.distanceKm > 0
      ? activeStage.distanceKm
      : track?.referenceDistanceKm || 0;

  const crew = state.crewBadge;
  const carNum = crew.carNumber?.trim() ? `#${crew.carNumber.trim()}` : '';
  const crewNames = [crew.driver?.trim(), crew.coDriver?.trim()]
    .filter(Boolean)
    .join(' / ')
    .toUpperCase();
  const carModel = [crew.carModel?.trim(), crew.category?.trim()]
    .filter(Boolean)
    .join(' · ')
    .toUpperCase();

  const eventTitle = (state.eventHeader.title || 'RALLY ONBOARD 4K').trim().toUpperCase();

  // Top-left Motorsport Tag + Event Logo
  let topX = 64;
  const topY = 54;
  if (logoEl && logoEl.complete && logoEl.naturalWidth > 0) {
    const lh = 76;
    const lw = Math.min(220, (logoEl.naturalWidth / Math.max(1, logoEl.naturalHeight)) * lh);
    roundRectPath(ctx, topX - 10, topY - 10, lw + 20, lh + 20, 14);
    ctx.fillStyle = 'rgba(9, 9, 11, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.drawImage(logoEl, topX, topY, lw, lh);
    topX += lw + 34;
  }

  ctx.save();
  ctx.font = '800 26px "Barlow Condensed", "Inter", sans-serif';
  const pillText = eventTitle;
  const pillW = Math.min(920, ctx.measureText(pillText).width + 44);
  roundRectPath(ctx, topX, topY + 10, pillW, 52, 10);
  ctx.fillStyle = '#DC2626';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.fillText(pillText, topX + 22, topY + 37, pillW - 44);
  ctx.restore();

  // Bottom Highlight Card
  const cardX = 64;
  const cardW = W - 128;
  const cardH = 264;
  const cardY = H - cardH - 54;

  ctx.save();
  roundRectPath(ctx, cardX, cardY, cardW, cardH, 24);
  ctx.fillStyle = 'rgba(13, 15, 20, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Red motorsport accent bar on left edge
  roundRectPath(ctx, cardX, cardY, 14, cardH, 8);
  ctx.fillStyle = '#DC2626';
  ctx.fill();

  // Left section: Stage Name & Crew
  const textX = cardX + 46;
  const leftMaxW = 920;

  ctx.fillStyle = '#FACC15';
  ctx.font = '800 24px "Inter", sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(
    activePass ? `ONBOARD TELEMETRIA · ${activePass.name.toUpperCase()}` : 'ONBOARD TELEMETRIA',
    textX,
    cardY + 30,
    leftMaxW
  );

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 72px "Barlow Condensed", "Inter", sans-serif';
  ctx.fillText(stageName, textX, cardY + 66, leftMaxW);

  // Crew line
  const crewDisplay = [carNum, crewNames].filter(Boolean).join('  ');
  ctx.fillStyle = '#E4E4E7';
  ctx.font = '800 38px "Barlow Condensed", "Inter", sans-serif';
  ctx.fillText(
    crewDisplay || 'PITSTOP REELS STUDIO',
    textX,
    cardY + 154,
    leftMaxW
  );

  if (carModel) {
    ctx.fillStyle = '#A1A1AA';
    ctx.font = '600 22px "Inter", sans-serif';
    ctx.fillText(carModel, textX, cardY + 206, leftMaxW);
  }

  // Right section: Telemetry Highlight Stat Tiles (Tempo, Vel. Máx, Extensão)
  const stats: Array<{ label: string; value: string; accent: string }> = [];
  if (officialTime) {
    stats.push({ label: 'TEMPO', value: officialTime, accent: '#FACC15' });
  }
  if (maxSpeed > 5) {
    stats.push({ label: 'VEL. MÁXIMA', value: `${maxSpeed} km/h`, accent: '#EF4444' });
  }
  if (distKm > 0) {
    stats.push({
      label: 'EXTENSÃO',
      value: `${distKm.toFixed(1).replace('.', ',')} km`,
      accent: '#38BDF8',
    });
  }
  if (stats.length === 0) {
    stats.push({ label: 'QUALIDADE', value: '4K HDR', accent: '#FACC15' });
  }

  const tileW = 248;
  const tileGap = 18;
  const totalStatsW = stats.length * tileW + (stats.length - 1) * tileGap;
  let sx = cardX + cardW - 34 - totalStatsW;
  const sy = cardY + 36;
  const sh = cardH - 72;

  for (const st of stats) {
    roundRectPath(ctx, sx, sy, tileW, sh, 16);
    ctx.fillStyle = 'rgba(24, 24, 27, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Accent top stripe
    ctx.fillStyle = st.accent;
    roundRectPath(ctx, sx + 18, sy + 18, 52, 6, 3);
    ctx.fill();

    ctx.fillStyle = '#A1A1AA';
    ctx.font = '700 20px "Inter", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(st.label, sx + 18, sy + 38, tileW - 36);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 54px "Barlow Condensed", "JetBrains Mono", monospace';
    ctx.fillText(st.value, sx + 18, sy + 76, tileW - 36);

    sx += tileW + tileGap;
  }

  ctx.restore();

  // 4. Encode as 1920x1080 PNG (falling back to JPEG only if PNG exceeds YouTube 2 MB limit)
  const pngBlob = await canvasToBlobAsync(canvas, 'image/png');
  if (!pngBlob) {
    throw new Error('Falha ao codificar imagem PNG da capa.');
  }

  let finalBlob = pngBlob;
  let mimeType: 'image/png' | 'image/jpeg' = 'image/png';

  if (pngBlob.size > YOUTUBE_THUMB_MAX_BYTES) {
    const jpgBlob = await canvasToBlobAsync(canvas, 'image/jpeg', 0.92);
    if (jpgBlob && jpgBlob.size <= YOUTUBE_THUMB_MAX_BYTES) {
      finalBlob = jpgBlob;
      mimeType = 'image/jpeg';
    }
  }

  const buffer = await finalBlob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const previewDataUrl = canvas.toDataURL('image/jpeg', 0.84);

  return {
    bytes,
    mimeType,
    previewDataUrl,
    width: W,
    height: H,
  };
}

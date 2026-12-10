import { ArrayBufferTarget, Muxer, StreamTarget } from 'mp4-muxer';
import type {
  AspectRatioId,
  SoundtrackConfig,
  SplitMediaConfig,
  StudioState,
  TimelineClip,
} from '../types/studio';
import {
  createStaticExportLayerCache,
  getCanvasDimensions,
  renderStudioFrame,
  type RenderFrameOptions,
  type StaticExportLayerCache,
} from './canvasRenderer';
import { getClipSegments, getTotalTimelineDuration, resolveClipAtTime } from './timeline';

export interface ExportedMediaAsset {
  kind: 'image' | 'video';
  format: 'png' | 'mp4';
  mimeType: string;
  filename: string;
  blob: Blob;
  previewUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
  aspectRatio: AspectRatioId;
  isTransparent?: boolean;
  fps?: number;
  savedToDisk?: boolean;
  youtubeUrl?: string;
  youtubeWatchUrl?: string;
  youtubeVideoId?: string;
  youtubePrivacyStatus?: 'unlisted' | 'private' | 'public';
  deletedLocalTemp?: boolean;
  thumbnailSet?: boolean;
  thumbnailError?: string;
}

export type VideoQualityMode = 'original' | 'fast';

export interface VideoExportProgressMeta {
  elapsedSec: number;
  etaSec: number | null;
  diskStreaming?: boolean;
  is4K?: boolean;
  exportWidth?: number;
  exportHeight?: number;
  currentFrame?: number;
  totalFrames?: number;
  audioActive?: boolean;
  audioCodecLabel?: string;
  encoderLabel?: string;
  nativeFfmpeg?: boolean;
}

export interface DiskVideoStreamHandle {
  writable: FileSystemWritableFileStream;
  fileName: string;
  close: () => Promise<void>;
  abort: () => Promise<void>;
}

interface SaveFilePickerFn {
  (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }): Promise<FileSystemFileHandle>;
}

interface MediaStreamTrackProcessorLike {
  new (init: { track: MediaStreamTrack }): {
    readable: ReadableStream<AudioData>;
  };
}

const MAX_VIDEO_EXPORT_SEC = 1800; // 30 minutes
const DEFAULT_AUDIO_SAMPLE_RATE = 48000;
const DEFAULT_AUDIO_CHANNELS = 2;
const DEFAULT_AUDIO_BITRATE = 192_000;
const MAX_ARRAYBUFFER_DECODE_BYTES = 250 * 1024 * 1024; // 250 MB safety threshold before streaming video audio fallback
const WEB_AUDIO_EXTRACT_TIMEOUT_MS = 5000; // 5-second hard cap so Web audio extraction never hangs at 4%

function getElectronBridge() {
  if (typeof window === 'undefined') return null;
  return window.electronAPI || window.pitstopElectron || null;
}

function isElectronRuntime(): boolean {
  return Boolean(getElectronBridge()?.isElectron);
}

export function buildExportVideoFilename(
  state: StudioState,
  width: number,
  height: number,
  ext: 'mp4' = 'mp4'
): string {
  const activeStage = state.stages.find((s) => s.id === state.activeStageId);
  const slug = (activeStage?.customName || 'especial')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  const isTransparentMode = state.media.backgroundMode === 'transparent';
  const modeTag = isTransparentMode
    ? state.media.transparentVideoBg === 'chroma-green'
      ? 'chroma'
      : 'overlay'
    : 'reels';
  return `pitstop-${slug || modeTag}-${width}x${height}.${ext}`;
}

export type ExportFpsOption = 30 | 60;

export interface ExportResolutionPreset {
  id: string;
  aspectRatio: AspectRatioId;
  width: number;
  height: number;
  label: string;
  shortLabel: string;
  bitrateBps: number;
  recommended?: boolean;
  recommendedTag?: string;
}

export interface ExportConfigOverride {
  width?: number;
  height?: number;
  fps?: ExportFpsOption;
}

export const EXPORT_RESOLUTION_PRESETS: Record<AspectRatioId, ExportResolutionPreset[]> = {
  '16:9': [
    {
      id: '16:9-4k',
      aspectRatio: '16:9',
      width: 3840,
      height: 2160,
      label: '3840×2160 (4K UHD · Recomendado YouTube)',
      shortLabel: '4K · 3840×2160',
      bitrateBps: 35_000_000,
      recommended: true,
      recommendedTag: 'Recomendado YouTube',
    },
    {
      id: '16:9-2k',
      aspectRatio: '16:9',
      width: 2560,
      height: 1440,
      label: '2560×1440 (2K QHD)',
      shortLabel: '2K · 2560×1440',
      bitrateBps: 22_000_000,
    },
    {
      id: '16:9-1080p',
      aspectRatio: '16:9',
      width: 1920,
      height: 1080,
      label: '1920×1080 (Full HD · Rápido)',
      shortLabel: '1080p · 1920×1080',
      bitrateBps: 12_000_000,
    },
    {
      id: '16:9-720p',
      aspectRatio: '16:9',
      width: 1280,
      height: 720,
      label: '1280×720 (HD)',
      shortLabel: '720p · 1280×720',
      bitrateBps: 6_000_000,
    },
  ],
  '9:16': [
    {
      id: '9:16-720p',
      aspectRatio: '9:16',
      width: 720,
      height: 1280,
      label: '720×1280 (HD Vertical · Recomendado Rápido)',
      shortLabel: '720×1280',
      bitrateBps: 6_000_000,
      recommended: true,
      recommendedTag: 'Recomendado Rápido',
    },
    {
      id: '9:16-1080p',
      aspectRatio: '9:16',
      width: 1080,
      height: 1920,
      label: '1080×1920 (Full HD Vertical)',
      shortLabel: '1080×1920',
      bitrateBps: 8_000_000,
    },
    {
      id: '9:16-4k',
      aspectRatio: '9:16',
      width: 2160,
      height: 3840,
      label: '2160×3840 (4K Vertical)',
      shortLabel: '4K · 2160×3840',
      bitrateBps: 28_000_000,
    },
  ],
  '4:5': [
    {
      id: '4:5-720p',
      aspectRatio: '4:5',
      width: 720,
      height: 900,
      label: '720×900 (Feed Rápido · Recomendado)',
      shortLabel: '720×900',
      bitrateBps: 6_000_000,
      recommended: true,
      recommendedTag: 'Recomendado',
    },
    {
      id: '4:5-1080p',
      aspectRatio: '4:5',
      width: 1080,
      height: 1350,
      label: '1080×1350 (Feed Full HD)',
      shortLabel: '1080×1350',
      bitrateBps: 8_000_000,
    },
  ],
  '1:1': [
    {
      id: '1:1-720p',
      aspectRatio: '1:1',
      width: 720,
      height: 720,
      label: '720×720 (Quadrado Rápido · Recomendado)',
      shortLabel: '720×720',
      bitrateBps: 5_000_000,
      recommended: true,
      recommendedTag: 'Recomendado',
    },
    {
      id: '1:1-1080p',
      aspectRatio: '1:1',
      width: 1080,
      height: 1080,
      label: '1080×1080 (Quadrado Full HD)',
      shortLabel: '1080×1080',
      bitrateBps: 7_500_000,
    },
  ],
};

export function getExportResolutionPresets(aspectRatio: AspectRatioId = '9:16'): ExportResolutionPreset[] {
  return EXPORT_RESOLUTION_PRESETS[aspectRatio] || EXPORT_RESOLUTION_PRESETS['9:16'];
}

export function getRecommendedResolutionPreset(aspectRatio: AspectRatioId = '9:16'): ExportResolutionPreset {
  const list = getExportResolutionPresets(aspectRatio);
  return list.find((p) => p.recommended) || list[0];
}

/**
 * Computes deterministic offline export resolution & safe stable bitrate
 * honoring user-selected Resolution & FPS presets without downscaling 4K GoPro footage.
 */
export function resolveVideoExportQuality(
  state: StudioState,
  _liveMediaMap?: Map<string, HTMLImageElement | HTMLVideoElement>,
  qualityMode: VideoQualityMode = 'original',
  instagramHighRes = false,
  exportOverride?: ExportConfigOverride
): {
  dims: ReturnType<typeof getCanvasDimensions>;
  exportScale: number;
  exportWidth: number;
  exportHeight: number;
  targetFps: ExportFpsOption;
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
  is4K: boolean;
} {
  const dims = getCanvasDimensions(state.aspectRatio);
  const targetFps: ExportFpsOption = exportOverride?.fps === 60 ? 60 : 30;
  let exportWidth = dims.width;
  let exportHeight = dims.height;
  let videoBitsPerSecond = 15_000_000;
  let is4K = false;

  if (exportOverride?.width && exportOverride?.height) {
    exportWidth = exportOverride.width;
    exportHeight = exportOverride.height;
    const presets = getExportResolutionPresets(dims.id);
    const matched = presets.find(
      (p) => p.width === exportWidth && p.height === exportHeight
    );
    if (matched) {
      videoBitsPerSecond = matched.bitrateBps;
    } else {
      const pixels = exportWidth * exportHeight;
      videoBitsPerSecond =
        pixels >= 3840 * 2160
          ? 35_000_000
          : pixels >= 2560 * 1440
          ? 22_000_000
          : pixels >= 1920 * 1080
          ? 12_000_000
          : 6_000_000;
    }
    is4K = Math.max(exportWidth, exportHeight) >= 3840;
  } else if (dims.id === '9:16') {
    exportWidth = instagramHighRes ? 1080 : 720;
    exportHeight = instagramHighRes ? 1920 : 1280;
    videoBitsPerSecond = instagramHighRes ? 8_000_000 : 6_000_000;
    is4K = false;
  } else if (dims.id === '4:5') {
    exportWidth = 720;
    exportHeight = 900;
    videoBitsPerSecond = 6_000_000;
    is4K = false;
  } else if (dims.id === '1:1') {
    exportWidth = 720;
    exportHeight = 720;
    videoBitsPerSecond = 5_000_000;
    is4K = false;
  } else if (qualityMode === 'original') {
    exportWidth = 3840;
    exportHeight = 2160;
    videoBitsPerSecond = 35_000_000;
    is4K = true;
  } else {
    exportWidth = 1920;
    exportHeight = 1080;
    videoBitsPerSecond = 12_000_000;
    is4K = false;
  }

  if (targetFps === 60) {
    videoBitsPerSecond = Math.round(videoBitsPerSecond * 1.25);
  }

  // Video encoders require even pixel dimensions
  exportWidth = Math.round(exportWidth / 2) * 2;
  exportHeight = Math.round(exportHeight / 2) * 2;

  return {
    dims,
    exportScale: exportWidth / dims.width,
    exportWidth,
    exportHeight,
    targetFps,
    videoBitsPerSecond,
    audioBitsPerSecond: DEFAULT_AUDIO_BITRATE,
    is4K,
  };
}

/**
 * Prompts the user to pick a destination MP4 file on disk so large 4K / multi-minute exports
 * stream directly to disk via StreamTarget + FileSystemWritableFileStream without RAM buildup.
 * Returns null if unsupported or blocked by iframe sandbox (falls back cleanly to ArrayBufferTarget).
 * Rethrows AbortError if the user explicitly cancelled the save dialog.
 */
export async function openDiskStreamForVideo(
  suggestedName: string,
  _ext: 'mp4' = 'mp4'
): Promise<DiskVideoStreamHandle | null> {
  if (typeof window === 'undefined') return null;
  const picker = (window as unknown as { showSaveFilePicker?: SaveFilePickerFn }).showSaveFilePicker;
  if (typeof picker !== 'function') return null;

  try {
    const handle = await picker({
      suggestedName,
      types: [{ description: 'Vídeo MP4 (H.264/AAC)', accept: { 'video/mp4': ['.mp4'] } }],
    });
    const writable = await handle.createWritable();
    let closed = false;
    return {
      writable,
      fileName: handle.name || suggestedName,
      close: async () => {
        if (closed) return;
        closed = true;
        await writable.close();
      },
      abort: async () => {
        if (closed) return;
        closed = true;
        try {
          await writable.abort();
        } catch {
          // ignore
        }
      },
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    // SecurityError inside cross-origin preview iframe or unsupported picker -> fallback cleanly
    return null;
  }
}

export function triggerFileDownload(blob: Blob, filename: string) {
  if (blob.size === 0) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 8000);
}

export async function saveExportedMediaWithPickerOrDownload(
  asset: ExportedMediaAsset
): Promise<'saved-picker' | 'downloaded' | 'cancelled'> {
  if (asset.savedToDisk || asset.blob.size === 0) return 'downloaded';

  if (typeof window !== 'undefined') {
    const picker = (window as unknown as { showSaveFilePicker?: SaveFilePickerFn }).showSaveFilePicker;
    if (typeof picker === 'function') {
      try {
        const accept: Record<string, string[]> =
          asset.kind === 'image'
            ? { 'image/png': ['.png'] }
            : { 'video/mp4': ['.mp4'] };
        const handle = await picker({
          suggestedName: asset.filename,
          types: [
            {
              description: asset.kind === 'image' ? 'Imagem PNG' : 'Vídeo MP4',
              accept,
            },
          ],
        });
        const writable = await handle.createWritable();
        await writable.write(asset.blob);
        await writable.close();
        return 'saved-picker';
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Iframe security fallback to direct download
      }
    }
  }

  triggerFileDownload(asset.blob, asset.filename);
  return 'downloaded';
}

export function saveExportedMediaToDevice(asset: ExportedMediaAsset): void {
  if (asset.savedToDisk || asset.blob.size === 0) return;
  triggerFileDownload(asset.blob, asset.filename);
}

export async function shareExportedMedia(
  asset: ExportedMediaAsset
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (asset.savedToDisk || asset.blob.size === 0) {
    return 'downloaded';
  }
  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof File !== 'undefined'
    ) {
      const cleanMimeType = asset.kind === 'video' ? 'video/mp4' : 'image/png';
      const file = new File([asset.blob], asset.filename, {
        type: cleanMimeType,
        lastModified: Date.now(),
      });
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : true;

      if (canShareFiles) {
        try {
          await navigator.share({
            files: [file],
            title: asset.filename,
          });
          return 'shared';
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return 'cancelled';
          }
        }
      }
    }
  } catch {
    // Fall through to direct download fallback
  }

  triggerFileDownload(asset.blob, asset.filename);
  return 'downloaded';
}

export async function exportPng1080x1920(
  state: StudioState,
  currentTimeSec: number,
  mediaMap: Map<string, HTMLImageElement | HTMLVideoElement>,
  logoEl: HTMLImageElement | null,
  watermarkEl: HTMLCanvasElement | HTMLImageElement | null = null,
  sponsorCanvases?: Map<string, HTMLCanvasElement | HTMLImageElement>,
  qualityMode: VideoQualityMode = 'original'
): Promise<ExportedMediaAsset> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const dims = getCanvasDimensions(state.aspectRatio);
  const pngScale = dims.id === '16:9' && qualityMode === 'original' ? 2 : 1;
  const outW = dims.width * pngScale;
  const outH = dims.height * pngScale;
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível para exportar PNG.');
  if (pngScale !== 1) {
    ctx.setTransform(pngScale, 0, 0, pngScale, 0, 0);
  }

  const isTransparent = state.media.backgroundMode === 'transparent';
  const renderOpts: RenderFrameOptions = isTransparent
    ? {
        backgroundOverride: 'transparent',
        watermarkCanvas: watermarkEl,
        sponsorCanvases,
        disableBgCache: true,
        exportScale: pngScale,
      }
    : {
        mediaMap,
        watermarkCanvas: watermarkEl,
        sponsorCanvases,
        disableBgCache: true,
        exportScale: pngScale,
      };

  renderStudioFrame(ctx, state, currentTimeSec, null, logoEl, renderOpts);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png', 1.0)
  );
  if (!blob) throw new Error('Falha ao gerar imagem PNG.');

  const activeStage = state.stages.find((s) => s.id === state.activeStageId);
  const slug = (activeStage?.customName || 'especial')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  const dimTag = `${outW}x${outH}`;
  const suffix = isTransparent ? `overlay-transparente-${dimTag}` : dimTag;
  const filename = `pitstop-${slug || 'rally'}-${suffix}.png`;
  return {
    kind: 'image',
    format: 'png',
    mimeType: 'image/png',
    filename,
    blob,
    previewUrl: URL.createObjectURL(blob),
    sizeBytes: blob.size,
    width: outW,
    height: outH,
    aspectRatio: dims.id,
    isTransparent,
  };
}

/**
 * Deterministic seek for offline frame-by-frame extraction.
 * Guarantees source video stays paused and awaits 'seeked' so the exact GoPro frame is decoded.
 */
function seekVideoElement(
  video: HTMLVideoElement,
  targetSec: number,
  abortSignal?: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (abortSignal?.aborted) {
      reject(new Error('Exportação cancelada.'));
      return;
    }

    if (!video.paused) {
      video.pause();
    }

    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
    const clamped = Math.max(0, Math.min(targetSec, Math.max(0.005, dur - 0.015)));

    if (Math.abs(video.currentTime - clamped) < 0.006 && video.readyState >= 2) {
      resolve();
      return;
    }

    let settled = false;
    let timerId = 0;

    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      abortSignal?.removeEventListener('abort', onAbort);
      window.clearTimeout(timerId);
    };

    const onSeeked = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Exportação cancelada.'));
    };

    video.addEventListener('seeked', onSeeked, { once: true });
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    video.currentTime = clamped;
    timerId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    }, 1500);
  });
}

interface OfflineVideoEncoderSpec {
  codec: string;
  muxerCodec: 'avc' | 'vp9';
  hardwareAcceleration: 'prefer-hardware' | 'no-preference';
}

/**
 * Picks supported WebCodecs configuration prioritizing GPU hardware acceleration
 * ('prefer-hardware', throughput mode for NVENC/QuickSync/AMF) with automatic
 * 'no-preference' fallback, starting with H.264/AVC for universal MP4 playback.
 */
async function pickOfflineEncoderSpecs(
  width: number,
  height: number,
  bitrate: number,
  framerate: number
): Promise<OfflineVideoEncoderSpec[]> {
  if (typeof VideoEncoder === 'undefined') return [];

  const highRes = width * height > 2_500_000;
  const codecCandidates: Array<{ codec: string; muxerCodec: 'avc' | 'vp9' }> = highRes
    ? [
        { codec: 'avc1.640033', muxerCodec: 'avc' }, // H.264 High Level 5.1 (4K)
        { codec: 'avc1.4d0033', muxerCodec: 'avc' }, // H.264 Main Level 5.1
        { codec: 'avc1.4d0032', muxerCodec: 'avc' }, // H.264 Main Level 5.0
        { codec: 'avc1.640032', muxerCodec: 'avc' }, // H.264 High Level 5.0
        { codec: 'avc1.64002a', muxerCodec: 'avc' },
        { codec: 'avc1.4d002a', muxerCodec: 'avc' },
        { codec: 'vp09.00.51.08', muxerCodec: 'vp9' },
        { codec: 'vp09.00.50.08', muxerCodec: 'vp9' },
        { codec: 'vp09.00.41.08', muxerCodec: 'vp9' },
      ]
    : [
        { codec: 'avc1.4d0032', muxerCodec: 'avc' },
        { codec: 'avc1.64002a', muxerCodec: 'avc' },
        { codec: 'avc1.4d002a', muxerCodec: 'avc' },
        { codec: 'avc1.42E028', muxerCodec: 'avc' },
        { codec: 'avc1.42E01E', muxerCodec: 'avc' },
        { codec: 'vp09.00.41.08', muxerCodec: 'vp9' },
        { codec: 'vp09.00.10.08', muxerCodec: 'vp9' },
      ];

  const supported: OfflineVideoEncoderSpec[] = [];
  const hwModes: Array<'prefer-hardware' | 'no-preference'> = [
    'prefer-hardware',
    'no-preference',
  ];

  for (const hw of hwModes) {
    for (const cand of codecCandidates) {
      try {
        const check = await VideoEncoder.isConfigSupported({
          codec: cand.codec,
          width,
          height,
          bitrate,
          framerate,
          hardwareAcceleration: hw,
          latencyMode: 'quality',
        });
        if (check.supported) {
          supported.push({
            codec: cand.codec,
            muxerCodec: cand.muxerCodec,
            hardwareAcceleration: hw,
          });
        }
      } catch {
        // try next candidate
      }
    }
  }
  return supported;
}

async function waitForEncoderDrain(
  encoder: VideoEncoder,
  maxAllowedQueue: number,
  abortSignal: AbortSignal | undefined,
  getError: () => Error | null
): Promise<void> {
  while (encoder.encodeQueueSize > maxAllowedQueue) {
    if (abortSignal?.aborted) {
      throw new Error('Exportação cancelada.');
    }
    const err = getError();
    if (err) throw err;
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        encoder.removeEventListener('dequeue', finish);
        resolve();
      };
      encoder.addEventListener('dequeue', finish, { once: true });
      window.setTimeout(finish, 8);
    });
  }
}

async function preloadClipMediaElements(
  clips: TimelineClip[],
  secondarySplit?: SplitMediaConfig | null
): Promise<{
  mediaMap: Map<string, HTMLImageElement | HTMLVideoElement>;
  dispose: () => void;
}> {
  const mediaMap = new Map<string, HTMLImageElement | HTMLVideoElement>();
  const createdVideos: HTMLVideoElement[] = [];

  const loadSingle = (key: string, type: 'image' | 'video', src: string) =>
    new Promise<void>((resolve) => {
      if (type === 'image') {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          mediaMap.set(key, img);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = src;
      } else {
        const vid = document.createElement('video');
        vid.crossOrigin = 'anonymous';
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = 'auto';
        createdVideos.push(vid);
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          vid.pause();
          mediaMap.set(key, vid);
          resolve();
        };
        vid.onloadeddata = finish;
        vid.oncanplay = finish;
        vid.onerror = finish;
        vid.src = src;
        window.setTimeout(finish, 12000);
      }
    });

  const tasks = clips.map((c) => loadSingle(c.id, c.type, c.src));
  if (secondarySplit?.src) {
    tasks.push(loadSingle('split-secondary', secondarySplit.type, secondarySplit.src));
  }
  await Promise.all(tasks);

  return {
    mediaMap,
    dispose: () => {
      createdVideos.forEach((v) => {
        v.pause();
        v.removeAttribute('src');
        v.load();
      });
    },
  };
}

/**
 * Fallback audio extraction for huge 4K GoPro files where decodeAudioData fails or exceeds RAM:
 * captures audio stream from a hidden <video> element via captureStream().getAudioTracks()
 * and MediaStreamTrackProcessor, returning an AudioBuffer ready for OfflineAudioContext resampling.
 */
async function captureVideoAudioViaTrackProcessor(
  src: string,
  trimStartSec: number,
  trimEndSec: number,
  abortSignal?: AbortSignal
): Promise<AudioBuffer | null> {
  const ProcessorCtor = (
    window as unknown as { MediaStreamTrackProcessor?: MediaStreamTrackProcessorLike }
  ).MediaStreamTrackProcessor;
  if (typeof ProcessorCtor !== 'function') return null;

  const vid = document.createElement('video') as HTMLVideoElement & {
    captureStream?: () => MediaStream;
    mozCaptureStream?: () => MediaStream;
  };
  vid.crossOrigin = 'anonymous';
  vid.playsInline = true;
  vid.muted = false;
  vid.volume = 1;
  vid.preload = 'auto';

  let audioCtx: AudioContext | null = null;
  let reader: ReadableStreamDefaultReader<AudioData> | null = null;
  let audioTrack: MediaStreamTrack | null = null;

  try {
    await new Promise<void>((resolve, reject) => {
      if (abortSignal?.aborted) {
        reject(new Error('Exportação cancelada.'));
        return;
      }
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('Falha ao abrir vídeo para captura de áudio.'));
      };
      const onAbort = () => {
        cleanup();
        reject(new Error('Exportação cancelada.'));
      };
      const cleanup = () => {
        vid.removeEventListener('loadeddata', onLoaded);
        vid.removeEventListener('canplay', onLoaded);
        vid.removeEventListener('error', onError);
        abortSignal?.removeEventListener('abort', onAbort);
      };
      vid.addEventListener('loadeddata', onLoaded, { once: true });
      vid.addEventListener('canplay', onLoaded, { once: true });
      vid.addEventListener('error', onError, { once: true });
      abortSignal?.addEventListener('abort', onAbort, { once: true });
      vid.src = src;
      window.setTimeout(() => {
        cleanup();
        resolve();
      }, 10000);
    });

    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : trimEndSec;
    const safeStart = Math.max(0, Math.min(trimStartSec, Math.max(0, dur - 0.1)));
    const safeEnd = Math.max(safeStart + 0.1, Math.min(trimEndSec, dur));
    const spanSec = Math.max(0.1, safeEnd - safeStart);

    if (safeStart > 0.05) {
      await seekVideoElement(vid, safeStart, abortSignal);
    }

    // Route through silent MediaStreamAudioDestinationNode if available so speakers stay silent,
    // or use vid.captureStream().getAudioTracks() directly.
    const rawStream =
      typeof vid.captureStream === 'function'
        ? vid.captureStream()
        : typeof vid.mozCaptureStream === 'function'
        ? vid.mozCaptureStream()
        : null;

    try {
      await vid.play();
    } catch {
      return null;
    }

    // Allow browser a brief moment to populate audio tracks on stream after play() starts
    audioTrack = rawStream?.getAudioTracks()[0] || null;
    if (!audioTrack && rawStream) {
      await new Promise((r) => window.setTimeout(r, 80));
      audioTrack = rawStream.getAudioTracks()[0] || null;
    }

    if (!audioTrack) {
      try {
        audioCtx = new AudioContext({ sampleRate: DEFAULT_AUDIO_SAMPLE_RATE });
        const source = audioCtx.createMediaElementSource(vid);
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(dest);
        audioTrack = dest.stream.getAudioTracks()[0] || null;
      } catch {
        audioTrack = null;
      }
    }

    if (!audioTrack) return null;

    const processor = new ProcessorCtor({ track: audioTrack });
    reader = processor.readable.getReader();

    const chunksL: Float32Array[] = [];
    const chunksR: Float32Array[] = [];
    let capturedSampleRate = DEFAULT_AUDIO_SAMPLE_RATE;
    let totalCapturedFrames = 0;

    const readDeadlineMs = performance.now() + Math.min(spanSec * 1000 + 1500, 4200);

    while (!abortSignal?.aborted && performance.now() < readDeadlineMs) {
      if (vid.ended || vid.currentTime >= safeEnd - 0.02) {
        break;
      }
      const { value, done } = await Promise.race([
        reader.read(),
        new Promise<{ value: undefined; done: boolean }>((resolve) =>
          window.setTimeout(() => resolve({ value: undefined, done: true }), 450)
        ),
      ]);
      if (done || !value) break;

      try {
        capturedSampleRate = value.sampleRate || DEFAULT_AUDIO_SAMPLE_RATE;
        const nFrames = value.numberOfFrames;
        const nCh = Math.max(1, value.numberOfChannels);
        const left = new Float32Array(nFrames);
        const right = new Float32Array(nFrames);

        if (value.format === 'f32-planar' || value.format === 's16-planar' || value.format === 's32-planar') {
          value.copyTo(left, { planeIndex: 0, format: 'f32-planar' });
          if (nCh >= 2) {
            value.copyTo(right, { planeIndex: 1, format: 'f32-planar' });
          } else {
            right.set(left);
          }
        } else {
          const interleaved = new Float32Array(nFrames * nCh);
          value.copyTo(interleaved, { planeIndex: 0, format: 'f32' });
          for (let f = 0; f < nFrames; f++) {
            const lVal = interleaved[f * nCh];
            const rVal = nCh >= 2 ? interleaved[f * nCh + 1] : lVal;
            left[f] = lVal;
            right[f] = rVal;
          }
        }

        chunksL.push(left);
        chunksR.push(right);
        totalCapturedFrames += nFrames;
      } finally {
        value.close();
      }
    }

    if (totalCapturedFrames <= 0) return null;

    const outCtx = new OfflineAudioContext(
      DEFAULT_AUDIO_CHANNELS,
      totalCapturedFrames,
      capturedSampleRate
    );
    const rawBuf = outCtx.createBuffer(
      DEFAULT_AUDIO_CHANNELS,
      totalCapturedFrames,
      capturedSampleRate
    );
    const outL = rawBuf.getChannelData(0);
    const outR = rawBuf.getChannelData(1);

    let writePos = 0;
    for (let i = 0; i < chunksL.length; i++) {
      outL.set(chunksL[i], writePos);
      outR.set(chunksR[i], writePos);
      writePos += chunksL[i].length;
    }

    return rawBuf;
  } catch (err) {
    if (abortSignal?.aborted) throw err;
    return null;
  } finally {
    if (reader) {
      await reader.cancel().catch(() => undefined);
    }
    if (audioTrack) {
      try {
        audioTrack.stop();
      } catch {
        // ignore
      }
    }
    vid.pause();
    vid.removeAttribute('src');
    vid.load();
    if (audioCtx) {
      await audioCtx.close().catch(() => undefined);
    }
  }
}

/**
 * Extracts and mixes all audio tracks, strictly resampling via OfflineAudioContext(2, N, 48000)
 * to guarantee exact 48000 Hz Stereo output compatible with MP4 AAC ('mp4a.40.2').
 */
async function extractMultiClipAudioBuffer(
  clips: TimelineClip[],
  totalDurationSec: number,
  soundtrack?: SoundtrackConfig,
  secondarySplit?: SplitMediaConfig | null,
  abortSignal?: AbortSignal,
  masterAudioGain = 1
): Promise<AudioBuffer | null> {
  // Strictly forbidden inside Electron desktop (.exe): never run arrayBuffer() or decodeAudioData() on video files
  if (isElectronRuntime()) {
    return null;
  }

  const segments = getClipSegments(clips);
  const videoSegs = segments.filter(
    (seg) => seg.clip.type === 'video' && seg.clip.volume > 0.005 && Boolean(seg.clip.src)
  );
  const hasSecondaryAudio = Boolean(
    secondarySplit &&
      secondarySplit.type === 'video' &&
      secondarySplit.src &&
      (secondarySplit.volume ?? 0) > 0.005
  );
  const hasSoundtrack = Boolean(
    soundtrack?.enabled && soundtrack.src && soundtrack.volume > 0.005
  );
  if (videoSegs.length === 0 && !hasSoundtrack && !hasSecondaryAudio) {
    return null;
  }

  const runExtraction = async (): Promise<AudioBuffer | null> => {
    const decodedBySrc = new Map<string, { buffer: AudioBuffer; trimAdjusted: boolean } | null>();
    let soundtrackBuffer: AudioBuffer | null = null;
    let secondaryBuffer: AudioBuffer | null = null;
    let tempCtx: AudioContext | null = null;

    const decodeAudioFromUrl = async (src: string, ctx: AudioContext): Promise<AudioBuffer | null> => {
      if (isElectronRuntime()) return null;
      const res = await fetch(src);
      const blob = await res.blob();
      if (blob.size > MAX_ARRAYBUFFER_DECODE_BYTES) {
        return null; // Trigger MediaStreamTrackProcessor fallback without exhausting RAM
      }
      const raw = await blob.arrayBuffer();
      return await ctx.decodeAudioData(raw);
    };

    try {
      tempCtx = new AudioContext({ sampleRate: DEFAULT_AUDIO_SAMPLE_RATE });
      for (const seg of videoSegs) {
        if (abortSignal?.aborted) throw new Error('Exportação cancelada.');
        if (decodedBySrc.has(seg.clip.src)) continue;

        let decoded: AudioBuffer | null = null;
        let trimAdjusted = false;
        try {
          decoded = await decodeAudioFromUrl(seg.clip.src, tempCtx);
        } catch {
          decoded = null;
        }

        if (!decoded) {
          decoded = await captureVideoAudioViaTrackProcessor(
            seg.clip.src,
            seg.clip.trimStart,
            seg.clip.trimEnd,
            abortSignal
          );
          trimAdjusted = Boolean(decoded);
        }

        decodedBySrc.set(seg.clip.src, decoded ? { buffer: decoded, trimAdjusted } : null);
      }

      if (hasSecondaryAudio && secondarySplit?.src) {
        try {
          secondaryBuffer = await decodeAudioFromUrl(secondarySplit.src, tempCtx);
        } catch {
          secondaryBuffer = null;
        }
        if (!secondaryBuffer) {
          secondaryBuffer = await captureVideoAudioViaTrackProcessor(
            secondarySplit.src,
            0,
            totalDurationSec,
            abortSignal
          );
        }
      }

      if (hasSoundtrack && soundtrack?.src) {
        try {
          soundtrackBuffer = await decodeAudioFromUrl(soundtrack.src, tempCtx);
        } catch {
          soundtrackBuffer = null;
        }
      }
    } finally {
      if (tempCtx) {
        await tempCtx.close().catch(() => undefined);
      }
    }

    const hasAnyDecoded =
      Array.from(decodedBySrc.values()).some(Boolean) ||
      Boolean(soundtrackBuffer) ||
      Boolean(secondaryBuffer);
    if (!hasAnyDecoded) return null;

    // Resample & mix strictly to 48000 Hz Stereo via OfflineAudioContext
    const sampleRate = DEFAULT_AUDIO_SAMPLE_RATE;
    const totalSamples = Math.max(1, Math.ceil(totalDurationSec * sampleRate));
    const offline = new OfflineAudioContext(DEFAULT_AUDIO_CHANNELS, totalSamples, sampleRate);

    for (const seg of videoSegs) {
      const entry = decodedBySrc.get(seg.clip.src);
      if (!entry) continue;

      const { buffer: decoded, trimAdjusted } = entry;
      const srcNode = offline.createBufferSource();
      srcNode.buffer = decoded;
      srcNode.playbackRate.setValueAtTime(seg.clip.speed || 1, seg.startSec);

      const gain = offline.createGain();
      const effVol = Math.max(0, Math.min(2.5, (seg.clip.volume ?? 1) * masterAudioGain));
      gain.gain.setValueAtTime(effVol, seg.startSec);

      srcNode.connect(gain);
      gain.connect(offline.destination);

      if (trimAdjusted) {
        const span = Math.max(0.05, Math.min(seg.durationSec * (seg.clip.speed || 1), decoded.duration));
        srcNode.start(seg.startSec, 0, span);
      } else {
        const trimOffset = Math.max(
          0,
          Math.min(seg.clip.trimStart, Math.max(0, decoded.duration - 0.05))
        );
        const sourceSpan = Math.max(
          0.05,
          Math.min(seg.clip.trimEnd - trimOffset, decoded.duration - trimOffset)
        );
        srcNode.start(seg.startSec, trimOffset, sourceSpan);
      }
    }

    decodedBySrc.clear();

    if (secondaryBuffer && secondarySplit) {
      const secNode = offline.createBufferSource();
      secNode.buffer = secondaryBuffer;
      secNode.loop = true;

      const secGain = offline.createGain();
      secGain.gain.setValueAtTime(Math.max(0, Math.min(1, secondarySplit.volume ?? 0.5)), 0);

      secNode.connect(secGain);
      secGain.connect(offline.destination);
      secNode.start(0, 0, totalDurationSec);
    }

    if (soundtrackBuffer && soundtrack) {
      const stNode = offline.createBufferSource();
      stNode.buffer = soundtrackBuffer;
      stNode.loop = true;

      const stGain = offline.createGain();
      stGain.gain.setValueAtTime(Math.max(0, Math.min(1, soundtrack.volume)), 0);

      stNode.connect(stGain);
      stGain.connect(offline.destination);

      const offset = Math.max(
        0,
        Math.min(soundtrack.offsetSec || 0, Math.max(0, soundtrackBuffer.duration - 0.1))
      );
      stNode.start(0, offset, totalDurationSec);
    }

    return await offline.startRendering();
  };

  let timeoutId = 0;
  try {
    return await Promise.race([
      runExtraction(),
      new Promise<null>((resolve) => {
        timeoutId = window.setTimeout(() => resolve(null), WEB_AUDIO_EXTRACT_TIMEOUT_MS);
      }),
    ]);
  } catch (err) {
    if (abortSignal?.aborted) throw err;
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

  // (Resampling block moved inside runExtraction with 5s Web safety timeout)

async function pickSupportedMuxerAudioCodec(
  sampleRate = DEFAULT_AUDIO_SAMPLE_RATE,
  numberOfChannels = DEFAULT_AUDIO_CHANNELS,
  bitrate = DEFAULT_AUDIO_BITRATE
): Promise<{ webCodec: 'mp4a.40.2' | 'opus'; muxerCodec: 'aac' | 'opus' } | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  const candidates: Array<{ webCodec: 'mp4a.40.2' | 'opus'; muxerCodec: 'aac' | 'opus' }> = [
    { webCodec: 'mp4a.40.2', muxerCodec: 'aac' },
    { webCodec: 'opus', muxerCodec: 'opus' },
  ];

  for (const cand of candidates) {
    try {
      const sup = await AudioEncoder.isConfigSupported({
        codec: cand.webCodec,
        sampleRate,
        numberOfChannels,
        bitrate,
      });
      if (sup.supported) return cand;
    } catch {
      // try next
    }
  }
  return null;
}

async function encodeAudioBufferToMuxer(
  audioBuffer: AudioBuffer,
  muxer: Muxer<ArrayBufferTarget | StreamTarget>,
  codec: 'mp4a.40.2' | 'opus',
  bitrate = DEFAULT_AUDIO_BITRATE,
  abortSignal?: AbortSignal
): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false;
  try {
    const sampleRate = DEFAULT_AUDIO_SAMPLE_RATE;
    const numberOfChannels = DEFAULT_AUDIO_CHANNELS;
    const support = await AudioEncoder.isConfigSupported({
      codec,
      sampleRate,
      numberOfChannels,
      bitrate,
    });
    if (!support.supported) return false;

    let encodeError: Error | null = null;
    const encoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
      },
    });

    encoder.configure({
      codec,
      sampleRate,
      numberOfChannels,
      bitrate,
    });

    const totalFrames = audioBuffer.length;
    const chunkSize = codec === 'opus' ? 960 : 1024; // 1024 frames = standard AAC-LC frame

    for (let offset = 0; offset < totalFrames; offset += chunkSize) {
      if (abortSignal?.aborted) {
        encoder.close();
        throw new Error('Exportação cancelada.');
      }
      if (encodeError) break;

      const frames = Math.min(chunkSize, totalFrames - offset);
      const planar = new Float32Array(frames * numberOfChannels);

      for (let ch = 0; ch < numberOfChannels; ch++) {
        const srcCh = Math.min(ch, Math.max(0, audioBuffer.numberOfChannels - 1));
        const chData = audioBuffer.getChannelData(srcCh);
        const destOffset = ch * frames;
        planar.set(chData.subarray(offset, offset + frames), destOffset);
      }

      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: frames,
        numberOfChannels,
        timestamp: Math.round((offset / sampleRate) * 1_000_000),
        data: planar,
      });

      encoder.encode(audioData);
      audioData.close();

      if (encoder.encodeQueueSize > 16) {
        await new Promise((r) => window.setTimeout(r, 2));
      }
    }

    await encoder.flush();
    encoder.close();
    return !encodeError;
  } catch (err) {
    if (abortSignal?.aborted) throw err;
    return false;
  }
}

export type VideoExportResult = ExportedMediaAsset;

/**
 * Checks whether the current project can use the ultra-fast native Electron FFmpeg RGBA HUD pipe
 * (reads original 4K file directly from disk + composites transparent 1080p HUD + GPU H.264 + intact audio).
 */
export function canUseElectronFfmpegPipe(state: StudioState): boolean {
  const bridge = getElectronBridge();
  if (!bridge?.isElectron) {
    return false;
  }
  if (state.media.backgroundMode === 'transparent') {
    return false;
  }
  if (state.splitScreen?.mode && state.splitScreen.mode !== 'none') {
    return false;
  }
  if (state.clips.length !== 1) {
    return false;
  }
  const clip = state.clips[0];
  if (clip.type !== 'video' || !clip.localFilePath) {
    return false;
  }
  return true;
}

function computeLightweightHudDimensions(
  aspectRatio: AspectRatioId | undefined,
  outW: number,
  outH: number
): {
  dims: ReturnType<typeof getCanvasDimensions>;
  hudW: number;
  hudH: number;
  hudScale: number;
} {
  const dims = getCanvasDimensions(aspectRatio);
  if (outW <= 1920 && outH <= 1920) {
    return {
      dims,
      hudW: outW,
      hudH: outH,
      hudScale: outW / dims.width,
    };
  }
  // 4K (3840x2160): render lightweight 1080p HUD and let FFmpeg composite on GPU
  return { dims, hudW: 1920, hudH: 1080, hudScale: 1 };
}

async function exportViaElectronFfmpegPipe(
  state: StudioState,
  outputPath: string,
  logoEl: HTMLImageElement | null,
  onProgress: (percent: number, label: string, meta?: VideoExportProgressMeta) => void,
  abortSignal?: AbortSignal,
  watermarkEl: HTMLCanvasElement | HTMLImageElement | null = null,
  sponsorCanvases?: Map<string, HTMLCanvasElement | HTMLImageElement>,
  qualityMode: VideoQualityMode = 'original',
  instagramHighRes = false,
  exportOverride?: ExportConfigOverride
): Promise<ExportedMediaAsset | null> {
  const bridge = getElectronBridge();
  if (!bridge || !canUseElectronFfmpegPipe(state)) return null;

  const ready = await bridge.checkFfmpegReady();
  if (!ready?.available) {
    throw new Error('Binário FFmpeg nativo não encontrado no pacote Desktop.');
  }

  const clip = state.clips[0];
  const inputPath = clip.localFilePath!;
  const exportStartMs = performance.now();
  const getElapsedSec = () => (performance.now() - exportStartMs) / 1000;

  onProgress(2, 'Analisando vídeo original no disco (FFmpeg)...', {
    elapsedSec: getElapsedSec(),
    etaSec: null,
    diskStreaming: true,
    nativeFfmpeg: true,
  });

  const probe = await bridge.probeVideoInfo(inputPath);
  const srcW = probe?.width || clip.sourceWidth || 0;
  const srcH = probe?.height || clip.sourceHeight || 0;
  const srcFps = probe?.fps || 30;
  const hasAudio = probe ? probe.hasAudio : true;
  const srcAudioCodec = probe?.audioCodec || '';

  const quality = resolveVideoExportQuality(
    state,
    undefined,
    qualityMode,
    instagramHighRes,
    exportOverride
  );
  const outW = quality.exportWidth;
  const outH = quality.exportHeight;
  const is4K = quality.is4K;
  const targetBitrateBps = quality.videoBitsPerSecond;

  const { dims, hudW, hudH, hudScale } = computeLightweightHudDimensions(
    state.aspectRatio,
    outW,
    outH
  );

  let needsCoverCrop = true;
  if (srcW > 0 && srcH > 0) {
    const srcRatio = srcW / srcH;
    const dstRatio = outW / outH;
    needsCoverCrop = Math.abs(srcRatio - dstRatio) >= 0.03 || srcW !== outW || srcH !== outH;
  }

  const hudFps = quality.targetFps;
  const clipSpeed = clip.speed || 1;
  const durationSec = Math.max(
    0.5,
    Math.min(MAX_VIDEO_EXPORT_SEC, Math.max(0.2, (clip.trimEnd - clip.trimStart) / clipSpeed))
  );
  const totalFrames = Math.max(1, Math.ceil(durationSec * hudFps));

  const useSoundtrack = Boolean(
    state.soundtrack?.enabled &&
      state.soundtrack.localFilePath &&
      (state.soundtrack.volume ?? 0) > 0.005
  );
  const voiceFilter = state.media.voiceFilter || 'original';
  const masterGain = Math.max(0.5, Math.min(2, state.media.audioGain ?? 1));
  const effectiveClipVolume = Math.max(0, Math.min(2.5, (clip.volume ?? 1) * masterGain));
  const useClipAudio = hasAudio && effectiveClipVolume >= 0.01;
  const audioActive = useSoundtrack || useClipAudio;
  const audioCodecLabel = useSoundtrack
    ? 'Áudio AAC Mix Ativo'
    : voiceFilter === 'voice-focus'
    ? 'Foco Máximo na Voz (FFmpeg)'
    : voiceFilter === 'balanced'
    ? 'Voz Nítida + Motor Equilibrado'
    : useClipAudio &&
      srcAudioCodec.toLowerCase() === 'aac' &&
      Math.abs(effectiveClipVolume - 1) < 0.02 &&
      Math.abs(clipSpeed - 1) < 0.01
    ? 'Áudio Original Intacto (Copy)'
    : useClipAudio
    ? 'Áudio AAC 48 kHz Estéreo'
    : undefined;

  const startFn = bridge.exportVideoNative || bridge.startFfmpegExport;
  const startRes = await startFn({
    inputPath,
    outputPath,
    trimStartSec: Math.max(0, clip.trimStart || 0),
    durationSec,
    hudWidth: hudW,
    hudHeight: hudH,
    hudFps,
    outputFps: hudFps,
    outputWidth: outW,
    outputHeight: outH,
    needsCoverCrop,
    sourceWidth: srcW,
    sourceHeight: srcH,
    clipVolume: effectiveClipVolume,
    clipSpeed,
    zoom: clip.zoom ?? 1,
    panX: clip.panX ?? 0,
    panY: clip.panY ?? 0,
    brightness: state.media.brightness ?? 1,
    contrast: state.media.contrast ?? 1,
    saturation: state.media.saturation ?? 1,
    temperature: state.media.temperature ?? 0,
    visualFilter: state.media.visualFilter || 'original',
    filterIntensity: state.media.filterIntensity ?? 1,
    voiceFilter,
    hasAudio,
    audioCodec: srcAudioCodec,
    targetBitrateBps,
    pipeOnly: false,
    soundtrackPath: useSoundtrack ? state.soundtrack?.localFilePath : null,
    soundtrackVolume: state.soundtrack?.volume ?? 0.65,
    soundtrackOffsetSec: state.soundtrack?.offsetSec ?? 0,
  });

  if (!startRes.ok) {
    throw new Error(startRes.error || 'Falha ao iniciar o motor FFmpeg nativo.');
  }

  const buildMeta = (
    etaSec: number | null,
    currentFrame?: number,
    total?: number
  ): VideoExportProgressMeta => ({
    elapsedSec: getElapsedSec(),
    etaSec,
    diskStreaming: true,
    is4K,
    exportWidth: outW,
    exportHeight: outH,
    currentFrame,
    totalFrames: total,
    audioActive,
    audioCodecLabel,
    encoderLabel: startRes.encoderLabel,
    nativeFfmpeg: true,
  });

  const hudCanvas = document.createElement('canvas');
  hudCanvas.width = hudW;
  hudCanvas.height = hudH;
  const hudCtx = hudCanvas.getContext('2d', { willReadFrequently: true });
  if (!hudCtx) {
    await bridge.abortFfmpegExport();
    throw new Error('Contexto 2D indisponível para gerar HUD transparente.');
  }

  let staticExportCache: StaticExportLayerCache | null = null;
  const vignetteStrength = state.media.vignette ?? 0;

  try {
    const cacheScale = Math.max(1, hudScale);
    staticExportCache = createStaticExportLayerCache(state, logoEl, {
      watermarkCanvas: watermarkEl,
      sponsorCanvases,
      exportScale: cacheScale,
    });

    const renderOpts: RenderFrameOptions = {
      backgroundOverride: 'transparent',
      watermarkCanvas: watermarkEl,
      sponsorCanvases,
      disableBgCache: true,
      exportScale: cacheScale,
      staticExportCache,
    };

    const loopStartMs = performance.now();

    // Send 1 extra tail frame so overlay=shortest=1 never trims the final video frame
    for (let i = 0; i <= totalFrames; i++) {
      if (abortSignal?.aborted) {
        await bridge.abortFfmpegExport();
        throw new Error('Exportação cancelada.');
      }

      const tSec = Math.min(durationSec, i / hudFps);

      hudCtx.setTransform(1, 0, 0, 1, 0, 0);
      hudCtx.clearRect(0, 0, hudW, hudH);
      hudCtx.setTransform(hudW / dims.width, 0, 0, hudH / dims.height, 0, 0);

      renderStudioFrame(hudCtx, state, tSec, null, logoEl, renderOpts);

      if (vignetteStrength > 0.01) {
        hudCtx.save();
        hudCtx.globalCompositeOperation = 'destination-over';
        const vigGrad = hudCtx.createRadialGradient(
          dims.width / 2,
          dims.height / 2,
          dims.width * 0.26,
          dims.width / 2,
          dims.height / 2,
          Math.max(dims.width, dims.height) * 0.72
        );
        vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vigGrad.addColorStop(1, `rgba(0, 0, 0, ${(vignetteStrength * 0.88).toFixed(3)})`);
        hudCtx.fillStyle = vigGrad;
        hudCtx.fillRect(0, 0, dims.width, dims.height);
        hudCtx.restore();
      }

      const imgData = hudCtx.getImageData(0, 0, hudW, hudH);
      const bytes = new Uint8Array(
        imgData.data.buffer,
        imgData.data.byteOffset,
        imgData.data.byteLength
      );
      const ok = await bridge.writeFfmpegFrame(bytes);
      if (!ok) {
        break;
      }

      const processed = Math.min(i + 1, totalFrames);
      const frac = Math.min(1, processed / totalFrames);
      const loopElapsed = (performance.now() - loopStartMs) / 1000;
      const etaSec = frac > 0.01 ? Math.max(0, (loopElapsed / frac) * (1 - frac)) : null;
      const pct = Math.max(4, Math.min(96, Math.round(4 + frac * 92)));
      const resTag = is4K
        ? `4K Nativo · ${startRes.encoderLabel}`
        : `${outW}×${outH} · ${startRes.encoderLabel}`;

      onProgress(
        pct,
        `Compondo HUD sobre vídeo · Quadro ${processed}/${totalFrames} (${resTag})`,
        buildMeta(etaSec, processed, totalFrames)
      );

      if (i % 4 === 0 || i === totalFrames) {
        await new Promise((r) => window.setTimeout(r, 0));
      }
    }

    if (abortSignal?.aborted) {
      await bridge.abortFfmpegExport();
      throw new Error('Exportação cancelada.');
    }

    onProgress(
      98,
      `Finalizando arquivo MP4 (${startRes.encoderLabel})...`,
      buildMeta(1, totalFrames, totalFrames)
    );

    const finishRes = await bridge.finishFfmpegExport();
    if (!finishRes.ok) {
      throw new Error(finishRes.error || 'FFmpeg falhou ao finalizar o MP4.');
    }

    onProgress(
      100,
      `MP4 salvo direto no disco (${startRes.encoderLabel})!`,
      buildMeta(0, totalFrames, totalFrames)
    );

    return {
      kind: 'video',
      format: 'mp4',
      mimeType: 'video/mp4',
      filename: finishRes.outputPath || outputPath,
      blob: new Blob([], { type: 'video/mp4' }),
      previewUrl: '',
      sizeBytes: finishRes.sizeBytes,
      width: outW,
      height: outH,
      aspectRatio: dims.id,
      fps: Math.round(srcFps || hudFps),
      savedToDisk: true,
    };
  } catch (err) {
    await bridge.abortFfmpegExport().catch(() => undefined);
    throw err;
  } finally {
    staticExportCache?.dispose();
    hudCtx.clearRect(0, 0, hudW, hudH);
    hudCanvas.width = 0;
    hudCanvas.height = 0;
  }
}

/**
 * Full-canvas native Electron FFmpeg pipe for multi-clip timelines, split-screen,
 * image-only projects or transparent overlays — guarantees zero WebCodecs/decodeAudioData usage
 * inside the Windows .exe and preserves GoPro AAC audio cleanly via FFmpeg.
 */
async function exportViaElectronFullCanvasPipe(
  state: StudioState,
  outputPath: string,
  liveMediaMap: Map<string, HTMLImageElement | HTMLVideoElement>,
  logoEl: HTMLImageElement | null,
  onProgress: (percent: number, label: string, meta?: VideoExportProgressMeta) => void,
  abortSignal?: AbortSignal,
  watermarkEl: HTMLCanvasElement | HTMLImageElement | null = null,
  sponsorCanvases?: Map<string, HTMLCanvasElement | HTMLImageElement>,
  qualityMode: VideoQualityMode = 'original',
  instagramHighRes = false,
  exportOverride?: ExportConfigOverride
): Promise<ExportedMediaAsset> {
  const bridge = getElectronBridge();
  if (!bridge?.isElectron) {
    throw new Error('Ponte Electron indisponível para renderização nativa.');
  }

  const ready = await bridge.checkFfmpegReady();
  if (!ready?.available) {
    throw new Error('Binário FFmpeg nativo não encontrado no pacote Desktop.');
  }

  const exportStartMs = performance.now();
  const getElapsedSec = () => (performance.now() - exportStartMs) / 1000;

  const isTransparentMode = state.media.backgroundMode === 'transparent';
  const backgroundOverride = isTransparentMode
    ? state.media.transparentVideoBg === 'chroma-green'
      ? '#00B140'
      : '#000000'
    : undefined;

  const activeSecondarySplit =
    !isTransparentMode && state.splitScreen?.mode && state.splitScreen.mode !== 'none'
      ? state.splitScreen.secondaryMedia
      : null;

  const quality = resolveVideoExportQuality(
    state,
    liveMediaMap,
    qualityMode,
    instagramHighRes,
    exportOverride
  );
  const outW = quality.exportWidth;
  const outH = quality.exportHeight;
  const targetFps = quality.targetFps;
  const is4K = quality.is4K;
  const durationSec = Math.max(
    1,
    Math.min(MAX_VIDEO_EXPORT_SEC, getTotalTimelineDuration(state))
  );
  const totalFrames = Math.max(1, Math.ceil(durationSec * targetFps));

  // Locate primary disk video path for guaranteed FFmpeg audio extraction (without decodeAudioData)
  const primaryVideoClip = isTransparentMode
    ? undefined
    : state.clips.find((c) => c.type === 'video' && Boolean(c.localFilePath));
  const splitVideoPath =
    !primaryVideoClip && activeSecondarySplit?.type === 'video' && activeSecondarySplit.localFilePath
      ? activeSecondarySplit.localFilePath
      : undefined;
  const audioInputPath = primaryVideoClip?.localFilePath || splitVideoPath || '';

  let hasAudio = false;
  let srcAudioCodec = '';
  if (audioInputPath) {
    const probe = await bridge.probeVideoInfo(audioInputPath);
    hasAudio = probe ? probe.hasAudio : true;
    srcAudioCodec = probe?.audioCodec || '';
  }

  const useSoundtrack = Boolean(
    state.soundtrack?.enabled &&
      state.soundtrack.localFilePath &&
      (state.soundtrack.volume ?? 0) > 0.005
  );
  const voiceFilter = state.media.voiceFilter || 'original';
  const masterGain = Math.max(0.5, Math.min(2, state.media.audioGain ?? 1));
  const clipVolume = Math.max(
    0,
    Math.min(2.5, (primaryVideoClip ? primaryVideoClip.volume : 1) * masterGain)
  );
  const clipSpeed = primaryVideoClip ? primaryVideoClip.speed || 1 : 1;
  const useClipAudio = Boolean(audioInputPath) && hasAudio && clipVolume >= 0.01;
  const audioActive = useSoundtrack || useClipAudio;
  const audioCodecLabel = useSoundtrack
    ? 'Áudio AAC Mix Ativo'
    : voiceFilter === 'voice-focus'
    ? 'Foco Máximo na Voz (FFmpeg)'
    : voiceFilter === 'balanced'
    ? 'Voz Nítida + Motor Equilibrado'
    : useClipAudio
    ? 'Áudio AAC 48 kHz Estéreo'
    : undefined;

  onProgress(2, 'Preparando renderização nativa via FFmpeg (GPU)...', {
    elapsedSec: getElapsedSec(),
    etaSec: null,
    diskStreaming: true,
    is4K,
    exportWidth: outW,
    exportHeight: outH,
    nativeFfmpeg: true,
  });

  const preloaded = isTransparentMode
    ? { mediaMap: new Map<string, HTMLImageElement | HTMLVideoElement>(), dispose: () => undefined }
    : await preloadClipMediaElements(state.clips, activeSecondarySplit);
  const exportMediaMap = preloaded.mediaMap.size > 0 ? preloaded.mediaMap : liveMediaMap;

  exportMediaMap.forEach((el) => {
    if (el instanceof HTMLVideoElement && !el.paused) {
      el.pause();
    }
  });

  const pipeW = outW <= 1920 && outH <= 1920 ? outW : Math.round((1920 * outW) / Math.max(outW, outH) / 2) * 2;
  const pipeH = outW <= 1920 && outH <= 1920 ? outH : Math.round((1920 * outH) / Math.max(outW, outH) / 2) * 2;
  const pipeScale = pipeW / quality.dims.width;

  const startFn = bridge.exportVideoNative || bridge.startFfmpegExport;
  const startRes = await startFn({
    inputPath: audioInputPath,
    outputPath,
    trimStartSec: primaryVideoClip ? Math.max(0, primaryVideoClip.trimStart || 0) : 0,
    durationSec,
    hudWidth: pipeW,
    hudHeight: pipeH,
    hudFps: targetFps,
    outputFps: targetFps,
    outputWidth: outW,
    outputHeight: outH,
    needsCoverCrop: false,
    sourceWidth: pipeW,
    sourceHeight: pipeH,
    clipVolume,
    clipSpeed,
    voiceFilter,
    hasAudio,
    audioCodec: srcAudioCodec,
    targetBitrateBps: quality.videoBitsPerSecond,
    pipeOnly: true,
    soundtrackPath: useSoundtrack ? state.soundtrack?.localFilePath : null,
    soundtrackVolume: state.soundtrack?.volume ?? 0.65,
    soundtrackOffsetSec: state.soundtrack?.offsetSec ?? 0,
  });

  if (!startRes.ok) {
    preloaded.dispose();
    throw new Error(startRes.error || 'Falha ao iniciar o motor FFmpeg nativo.');
  }

  const buildMeta = (
    etaSec: number | null,
    currentFrame?: number,
    total?: number
  ): VideoExportProgressMeta => ({
    elapsedSec: getElapsedSec(),
    etaSec,
    diskStreaming: true,
    is4K,
    exportWidth: outW,
    exportHeight: outH,
    currentFrame,
    totalFrames: total,
    audioActive,
    audioCodecLabel,
    encoderLabel: startRes.encoderLabel,
    nativeFfmpeg: true,
  });

  const pipeCanvas = document.createElement('canvas');
  pipeCanvas.width = pipeW;
  pipeCanvas.height = pipeH;
  const pipeCtx = pipeCanvas.getContext('2d', { willReadFrequently: true });
  if (!pipeCtx) {
    await bridge.abortFfmpegExport().catch(() => undefined);
    preloaded.dispose();
    throw new Error('Contexto 2D indisponível para renderização nativa.');
  }

  let staticExportCache: StaticExportLayerCache | null = null;

  try {
    staticExportCache = createStaticExportLayerCache(state, logoEl, {
      watermarkCanvas: watermarkEl,
      sponsorCanvases,
      exportScale: pipeScale,
    });

    const renderOpts: RenderFrameOptions = {
      backgroundOverride,
      mediaMap: exportMediaMap,
      watermarkCanvas: watermarkEl,
      sponsorCanvases,
      disableBgCache: true,
      exportScale: pipeScale,
      staticExportCache,
    };

    const loopStartMs = performance.now();

    for (let i = 0; i < totalFrames; i++) {
      if (abortSignal?.aborted) {
        await bridge.abortFfmpegExport();
        throw new Error('Exportação cancelada.');
      }

      const tSec = i / targetFps;

      if (!isTransparentMode) {
        const resolved = resolveClipAtTime(state.clips, tSec);
        if (resolved) {
          const curMedia = exportMediaMap.get(resolved.segment.clip.id);
          if (curMedia instanceof HTMLVideoElement) {
            await seekVideoElement(curMedia, resolved.sourceTime, abortSignal);
          }
          if (
            resolved.transitionType !== 'cut' &&
            resolved.transitionType !== 'flash' &&
            resolved.prevSegment &&
            resolved.prevSourceTime !== null
          ) {
            const prevMedia = exportMediaMap.get(resolved.prevSegment.clip.id);
            if (prevMedia instanceof HTMLVideoElement) {
              await seekVideoElement(prevMedia, resolved.prevSourceTime, abortSignal);
            }
          }
        }

        if (activeSecondarySplit) {
          const secMedia = exportMediaMap.get('split-secondary');
          if (secMedia instanceof HTMLVideoElement) {
            const secDur =
              Number.isFinite(secMedia.duration) && secMedia.duration > 0.2
                ? secMedia.duration
                : 10;
            await seekVideoElement(secMedia, tSec % secDur, abortSignal);
          }
        }
      }

      pipeCtx.setTransform(1, 0, 0, 1, 0, 0);
      pipeCtx.clearRect(0, 0, pipeW, pipeH);
      pipeCtx.setTransform(pipeScale, 0, 0, pipeScale, 0, 0);
      renderStudioFrame(pipeCtx, state, tSec, null, logoEl, renderOpts);

      const imgData = pipeCtx.getImageData(0, 0, pipeW, pipeH);
      const bytes = new Uint8Array(
        imgData.data.buffer,
        imgData.data.byteOffset,
        imgData.data.byteLength
      );
      const ok = await bridge.writeFfmpegFrame(bytes);
      if (!ok) {
        break;
      }

      const processed = i + 1;
      const frac = Math.min(1, processed / totalFrames);
      const loopElapsed = (performance.now() - loopStartMs) / 1000;
      const etaSec = frac > 0.01 ? Math.max(0, (loopElapsed / frac) * (1 - frac)) : null;
      const pct = Math.max(4, Math.min(96, Math.round(4 + frac * 92)));

      onProgress(
        pct,
        `Renderizando FFmpeg (${outW}×${outH}) · Quadro ${processed}/${totalFrames} (${startRes.encoderLabel})`,
        buildMeta(etaSec, processed, totalFrames)
      );

      if (i % 4 === 0 || i === totalFrames - 1) {
        await new Promise((r) => window.setTimeout(r, 0));
      }
    }

    if (abortSignal?.aborted) {
      await bridge.abortFfmpegExport();
      throw new Error('Exportação cancelada.');
    }

    onProgress(
      98,
      `Finalizando arquivo MP4 (${startRes.encoderLabel})...`,
      buildMeta(1, totalFrames, totalFrames)
    );

    const finishRes = await bridge.finishFfmpegExport();
    if (!finishRes.ok) {
      throw new Error(finishRes.error || 'FFmpeg falhou ao finalizar o MP4.');
    }

    onProgress(
      100,
      `MP4 salvo direto no disco (${startRes.encoderLabel})!`,
      buildMeta(0, totalFrames, totalFrames)
    );

    return {
      kind: 'video',
      format: 'mp4',
      mimeType: 'video/mp4',
      filename: finishRes.outputPath || outputPath,
      blob: new Blob([], { type: 'video/mp4' }),
      previewUrl: '',
      sizeBytes: finishRes.sizeBytes,
      width: outW,
      height: outH,
      aspectRatio: quality.dims.id,
      fps: targetFps,
      savedToDisk: true,
    };
  } catch (err) {
    await bridge.abortFfmpegExport().catch(() => undefined);
    throw err;
  } finally {
    staticExportCache?.dispose();
    preloaded.dispose();
    pipeCtx.clearRect(0, 0, pipeW, pipeH);
    pipeCanvas.width = 0;
    pipeCanvas.height = 0;
  }
}

/**
 * Deterministic Offline Frame-by-Frame MP4 Renderer (mp4-muxer + WebCodecs VideoEncoder & AudioEncoder).
 * Inside the Windows Desktop (.exe), 100% of exports run strictly via native FFmpeg (WebCodecs / decodeAudioData are forbidden).
 */
export async function exportVerticalVideo(
  state: StudioState,
  liveMediaMap: Map<string, HTMLImageElement | HTMLVideoElement>,
  logoEl: HTMLImageElement | null,
  onProgress: (percent: number, label: string, meta?: VideoExportProgressMeta) => void,
  abortSignal?: AbortSignal,
  watermarkEl: HTMLCanvasElement | HTMLImageElement | null = null,
  sponsorCanvases?: Map<string, HTMLCanvasElement | HTMLImageElement>,
  diskStream: DiskVideoStreamHandle | null = null,
  qualityMode: VideoQualityMode = 'original',
  electronOutputPath: string | null = null,
  instagramHighRes = false,
  exportOverride?: ExportConfigOverride
): Promise<ExportedMediaAsset> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  if (isElectronRuntime()) {
    const bridge = getElectronBridge();
    let resolvedOutputPath = electronOutputPath;
    if (!resolvedOutputPath && bridge?.getTempVideoPath) {
      const q = resolveVideoExportQuality(
        state,
        liveMediaMap,
        qualityMode,
        instagramHighRes,
        exportOverride
      );
      resolvedOutputPath = await bridge.getTempVideoPath(
        buildExportVideoFilename(state, q.exportWidth, q.exportHeight, 'mp4')
      );
    }
    if (!resolvedOutputPath) {
      throw new Error('Caminho de saída MP4 indisponível para o motor FFmpeg nativo.');
    }

    if (canUseElectronFfmpegPipe(state)) {
      const ffmpegAsset = await exportViaElectronFfmpegPipe(
        state,
        resolvedOutputPath,
        logoEl,
        onProgress,
        abortSignal,
        watermarkEl,
        sponsorCanvases,
        qualityMode,
        instagramHighRes,
        exportOverride
      );
      if (ffmpegAsset) {
        return ffmpegAsset;
      }
    }

    return await exportViaElectronFullCanvasPipe(
      state,
      resolvedOutputPath,
      liveMediaMap,
      logoEl,
      onProgress,
      abortSignal,
      watermarkEl,
      sponsorCanvases,
      qualityMode,
      instagramHighRes,
      exportOverride
    );
  }

  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error(
      'Este navegador não suporta WebCodecs (VideoEncoder) para renderização MP4 quadro a quadro. Use Chrome ou Edge atualizado.'
    );
  }

  const exportStartMs = performance.now();
  const getElapsedSec = () => (performance.now() - exportStartMs) / 1000;

  const durationSec = Math.max(
    1,
    Math.min(MAX_VIDEO_EXPORT_SEC, getTotalTimelineDuration(state))
  );

  const isTransparentMode = state.media.backgroundMode === 'transparent';
  const backgroundOverride = isTransparentMode
    ? state.media.transparentVideoBg === 'chroma-green'
      ? '#00B140'
      : '#000000'
    : undefined;

  const activeSecondarySplit =
    !isTransparentMode && state.splitScreen?.mode && state.splitScreen.mode !== 'none'
      ? state.splitScreen.secondaryMedia
      : null;

  onProgress(2, 'Preparando clipes e resolução nativa...', {
    elapsedSec: getElapsedSec(),
    etaSec: null,
    diskStreaming: Boolean(diskStream),
  });

  const preloaded = isTransparentMode
    ? { mediaMap: new Map<string, HTMLImageElement | HTMLVideoElement>(), dispose: () => undefined }
    : await preloadClipMediaElements(state.clips, activeSecondarySplit);

  const exportMediaMap =
    preloaded.mediaMap.size > 0 ? preloaded.mediaMap : liveMediaMap;

  // Guarantee all video sources remain paused during deterministic frame-by-frame seek rendering
  exportMediaMap.forEach((el) => {
    if (el instanceof HTMLVideoElement && !el.paused) {
      el.pause();
    }
  });

  const quality = resolveVideoExportQuality(
    state,
    exportMediaMap,
    qualityMode,
    instagramHighRes,
    exportOverride
  );
  const {
    dims,
    exportScale,
    exportWidth,
    exportHeight,
    targetFps,
    videoBitsPerSecond,
    is4K,
  } = quality;
  const audioBitsPerSecond = DEFAULT_AUDIO_BITRATE;

  let staticExportCache: StaticExportLayerCache | null = null;

  try {
    const encoderSpecs = await pickOfflineEncoderSpecs(
      exportWidth,
      exportHeight,
      videoBitsPerSecond,
      targetFps
    );
    if (encoderSpecs.length === 0) {
      throw new Error(
        `Nenhum codec WebCodecs compatível foi encontrado para ${exportWidth}×${exportHeight} (${targetFps}fps).`
      );
    }

    const totalFrames = Math.max(1, Math.floor(durationSec * targetFps));
    const frameDurationUs = Math.round(1_000_000 / targetFps);

    // 1. Extract and mix original audio track strictly at 48000 Hz Stereo (AAC 192 kbps)
    let multiAudioBuffer: AudioBuffer | null = null;
    let audioCodecChoice: {
      webCodec: 'mp4a.40.2' | 'opus';
      muxerCodec: 'aac' | 'opus';
    } | null = null;

    if (typeof AudioEncoder !== 'undefined') {
      onProgress(4, 'Extraindo e reamostrando áudio 48000 Hz Estéreo (AAC)...', {
        elapsedSec: getElapsedSec(),
        etaSec: null,
        diskStreaming: Boolean(diskStream),
        is4K,
        exportWidth,
        exportHeight,
        currentFrame: 0,
        totalFrames,
      });

      audioCodecChoice = await pickSupportedMuxerAudioCodec(
        DEFAULT_AUDIO_SAMPLE_RATE,
        DEFAULT_AUDIO_CHANNELS,
        audioBitsPerSecond
      );

      if (audioCodecChoice) {
        multiAudioBuffer = await extractMultiClipAudioBuffer(
          isTransparentMode ? [] : state.clips,
          durationSec,
          state.soundtrack,
          activeSecondarySplit,
          abortSignal,
          state.media.audioGain ?? 1
        );
      }
    }

    const includeAudio = Boolean(multiAudioBuffer && audioCodecChoice);
    const audioCodecLabel = includeAudio
      ? audioCodecChoice?.muxerCodec === 'aac'
        ? 'Áudio AAC Ativo'
        : 'Áudio Opus Ativo'
      : undefined;

    const buildMeta = (
      etaSec: number | null,
      currentFrame?: number,
      total?: number
    ): VideoExportProgressMeta => ({
      elapsedSec: getElapsedSec(),
      etaSec,
      diskStreaming: Boolean(diskStream),
      is4K,
      exportWidth,
      exportHeight,
      currentFrame,
      totalFrames: total,
      audioActive: includeAudio,
      audioCodecLabel,
    });

    const audioWeight = includeAudio ? 8 : 0;
    const videoWeight = 98 - audioWeight;

    // Pre-render all static overlays/backgrounds/tracks once onto OffscreenCanvas layers
    staticExportCache = createStaticExportLayerCache(state, logoEl, {
      watermarkCanvas: watermarkEl,
      sponsorCanvases,
      exportScale,
    });

    let finalMp4Blob: Blob | null = null;
    let finalBytesWritten = 0;
    let chosenSpec: OfflineVideoEncoderSpec = encoderSpecs[0];
    let lastError: unknown = null;

    for (let specIdx = 0; specIdx < encoderSpecs.length; specIdx++) {
      const spec = encoderSpecs[specIdx];
      chosenSpec = spec;
      let offscreen: HTMLCanvasElement | null = null;
      let videoEncoder: VideoEncoder | null = null;
      let bytesWritten = 0;
      let writeErr: Error | null = null;
      let writeQueue: Promise<void> = Promise.resolve();

      try {
        const target = diskStream
          ? new StreamTarget({
              chunked: true,
              chunkSize: 8 * 1024 * 1024,
              onData: (data, position) => {
                const copy = data.slice();
                bytesWritten = Math.max(bytesWritten, position + copy.byteLength);
                writeQueue = writeQueue
                  .then(() =>
                    diskStream.writable.write({ type: 'write', data: copy, position })
                  )
                  .catch((err) => {
                    if (!writeErr) {
                      writeErr = err instanceof Error ? err : new Error(String(err));
                    }
                  });
              },
            })
          : new ArrayBufferTarget();

        const muxer = new Muxer({
          target,
          video: {
            codec: spec.muxerCodec,
            width: exportWidth,
            height: exportHeight,
            frameRate: targetFps,
          },
          ...(includeAudio && audioCodecChoice
            ? {
                audio: {
                  codec: audioCodecChoice.muxerCodec,
                  sampleRate: DEFAULT_AUDIO_SAMPLE_RATE,
                  numberOfChannels: DEFAULT_AUDIO_CHANNELS,
                },
              }
            : {}),
          fastStart: diskStream ? false : 'in-memory',
          firstTimestampBehavior: 'offset',
        });

        offscreen = document.createElement('canvas');
        offscreen.width = exportWidth;
        offscreen.height = exportHeight;
        const ctx = offscreen.getContext('2d');
        if (!ctx) throw new Error('Contexto 2D indisponível.');
        ctx.setTransform(exportScale, 0, 0, exportScale, 0, 0);

        let encoderErr: Error | null = null;
        videoEncoder = new VideoEncoder({
          output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
          error: (err) => {
            encoderErr = err instanceof Error ? err : new Error(String(err));
          },
        });

        videoEncoder.configure({
          codec: spec.codec,
          width: exportWidth,
          height: exportHeight,
          bitrate: videoBitsPerSecond,
          framerate: targetFps,
          hardwareAcceleration: spec.hardwareAcceleration,
          latencyMode: 'quality',
        });

        const renderOpts: RenderFrameOptions = {
          backgroundOverride,
          mediaMap: exportMediaMap,
          watermarkCanvas: watermarkEl,
          sponsorCanvases,
          disableBgCache: true,
          exportScale,
          staticExportCache,
        };

        const renderLoopStartMs = performance.now();

        // 2. Deterministic Frame-by-Frame Offline Render Loop (GPU queue <= 16)
        for (let i = 0; i < totalFrames; i++) {
          if (abortSignal?.aborted) {
            throw new Error('Exportação cancelada.');
          }
          if (encoderErr) {
            throw encoderErr;
          }
          if (writeErr) {
            throw writeErr;
          }

          // Parallel GPU pipeline: allow up to 16 frames queued concurrently on NVENC/QuickSync/AMF
          await waitForEncoderDrain(videoEncoder, 16, abortSignal, () => encoderErr);

          const tSec = i / targetFps;

          if (!isTransparentMode) {
            const resolved = resolveClipAtTime(state.clips, tSec);
            if (resolved) {
              const curMedia = exportMediaMap.get(resolved.segment.clip.id);
              if (curMedia instanceof HTMLVideoElement) {
                await seekVideoElement(curMedia, resolved.sourceTime, abortSignal);
              }
              if (
                resolved.transitionType !== 'cut' &&
                resolved.transitionType !== 'flash' &&
                resolved.prevSegment &&
                resolved.prevSourceTime !== null
              ) {
                const prevMedia = exportMediaMap.get(resolved.prevSegment.clip.id);
                if (prevMedia instanceof HTMLVideoElement) {
                  await seekVideoElement(prevMedia, resolved.prevSourceTime, abortSignal);
                }
              }
            }

            if (activeSecondarySplit) {
              const secMedia = exportMediaMap.get('split-secondary');
              if (secMedia instanceof HTMLVideoElement) {
                const secDur =
                  Number.isFinite(secMedia.duration) && secMedia.duration > 0.2
                    ? secMedia.duration
                    : 10;
                await seekVideoElement(secMedia, tSec % secDur, abortSignal);
              }
            }
          }

          // Composite video frame + cached static layers + dynamic telemetry numbers/cursors
          renderStudioFrame(ctx, state, tSec, null, logoEl, renderOpts);

          const vf = new VideoFrame(offscreen, {
            timestamp: Math.round(tSec * 1_000_000),
            duration: frameDurationUs,
          });

          try {
            const keyFrame = i % (targetFps * 2) === 0;
            videoEncoder.encode(vf, { keyFrame });
          } finally {
            vf.close();
          }

          await waitForEncoderDrain(videoEncoder, 16, abortSignal, () => encoderErr);

          // Periodically sync pending disk writes so 4K multi-minute exports stay flat in RAM
          if (diskStream && i > 0 && i % 120 === 0) {
            await writeQueue;
            if (writeErr) throw writeErr;
          }

          if (i % 2 === 0 || i === totalFrames - 1) {
            const frac = (i + 1) / totalFrames;
            const loopElapsed = (performance.now() - renderLoopStartMs) / 1000;
            const etaSec =
              frac > 0.01 ? Math.max(0, (loopElapsed / frac) * (1 - frac)) : null;
            const pct = Math.max(5, Math.min(98, Math.round(5 + frac * (videoWeight - 5))));
            const resTag = is4K ? '4K MP4 Fluido' : `${exportWidth}×${exportHeight} MP4 Fluido`;

            onProgress(
              pct,
              `Renderizando Quadro ${i + 1} de ${totalFrames} (${pct}%) · ${resTag}`,
              buildMeta(etaSec, i + 1, totalFrames)
            );
            await new Promise((r) => window.setTimeout(r, 0));
          }
        }

        await videoEncoder.flush();
        videoEncoder.close();
        videoEncoder = null;

        // 3. Encode synchronized 48000 Hz Stereo AAC audio track (192 kbps) into same Mp4Muxer
        if (includeAudio && multiAudioBuffer && audioCodecChoice) {
          onProgress(
            Math.max(videoWeight, 90),
            `Codificando áudio sincronizado (${audioCodecChoice.muxerCodec.toUpperCase()} 48 kHz · 192 kbps)...`,
            buildMeta(2, totalFrames, totalFrames)
          );
          await encodeAudioBufferToMuxer(
            multiAudioBuffer,
            muxer,
            audioCodecChoice.webCodec,
            audioBitsPerSecond,
            abortSignal
          );
          multiAudioBuffer = null;
        }

        onProgress(99, 'Finalizando arquivo MP4...', buildMeta(1, totalFrames, totalFrames));
        muxer.finalize();

        if (diskStream) {
          await writeQueue;
          await diskStream.close();
          finalBytesWritten = bytesWritten;
        } else if (target instanceof ArrayBufferTarget) {
          finalMp4Blob = new Blob([target.buffer], { type: 'video/mp4' });
          finalBytesWritten = finalMp4Blob.size;
        }

        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        if (videoEncoder && videoEncoder.state !== 'closed') {
          try {
            videoEncoder.close();
          } catch {
            // ignore
          }
        }
        const canRetrySpec = bytesWritten === 0 && specIdx < encoderSpecs.length - 1;
        if (abortSignal?.aborted || !canRetrySpec) {
          if (diskStream) {
            await diskStream.abort();
          }
          throw err;
        }
      } finally {
        if (offscreen) {
          const c = offscreen.getContext('2d');
          c?.clearRect(0, 0, offscreen.width, offscreen.height);
          offscreen.width = 0;
          offscreen.height = 0;
        }
      }
    }

    if (lastError) {
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    }

    const filename =
      diskStream?.fileName || buildExportVideoFilename(state, exportWidth, exportHeight, 'mp4');
    const mimeType = chosenSpec.muxerCodec === 'vp9' ? 'video/mp4;codecs=vp9' : 'video/mp4';

    if (diskStream) {
      onProgress(
        100,
        'Salvo direto no disco com sucesso!',
        buildMeta(0, totalFrames, totalFrames)
      );
      return {
        kind: 'video',
        format: 'mp4',
        mimeType,
        filename,
        blob: new Blob([], { type: mimeType }),
        previewUrl: '',
        sizeBytes: finalBytesWritten,
        width: exportWidth,
        height: exportHeight,
        aspectRatio: dims.id,
        fps: targetFps,
        savedToDisk: true,
      };
    }

    const blob = finalMp4Blob || new Blob([], { type: mimeType });
    onProgress(100, 'MP4 concluído!', buildMeta(0, totalFrames, totalFrames));
    return {
      kind: 'video',
      format: 'mp4',
      mimeType,
      filename,
      blob,
      previewUrl: URL.createObjectURL(blob),
      sizeBytes: blob.size,
      width: exportWidth,
      height: exportHeight,
      aspectRatio: dims.id,
      fps: targetFps,
    };
  } finally {
    staticExportCache?.dispose();
    preloaded.dispose();
  }
}

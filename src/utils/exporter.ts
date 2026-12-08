import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type {
  AspectRatioId,
  SoundtrackConfig,
  SplitMediaConfig,
  StudioState,
  TimelineClip,
} from '../types/studio';
import {
  getCanvasDimensions,
  renderStudioFrame,
  type RenderFrameOptions,
} from './canvasRenderer';
import { getClipSegments, getTotalTimelineDuration, resolveClipAtTime } from './timeline';

export interface ExportedMediaAsset {
  kind: 'image' | 'video';
  format: 'png' | 'mp4' | 'webm';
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
}

export type VideoQualityMode = 'original' | 'fast';

export interface VideoExportProgressMeta {
  elapsedSec: number;
  etaSec: number | null;
  diskStreaming?: boolean;
  is4K?: boolean;
  exportWidth?: number;
  exportHeight?: number;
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

const STREAMING_DURATION_THRESHOLD_SEC = 45;
const MAX_VIDEO_EXPORT_SEC = 1800; // 30 minutes
const MAX_AUDIO_DECODE_BLOB_BYTES = 250 * 1024 * 1024; // Avoid reading multi-GB GoPro files into RAM

// Safe codec order tested via MediaRecorder.isTypeSupported (never forces crashing avc1 at 4K)
const MEDIA_RECORDER_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp8',
  'video/webm',
  'video/mp4',
];

export function pickPreferredRecorderMime(): {
  mimeType: string;
  ext: 'mp4' | 'webm';
} {
  const chosenMime =
    typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? MEDIA_RECORDER_MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) || ''
      : '';
  const isMp4 = chosenMime.includes('mp4');
  return {
    mimeType: chosenMime,
    ext: isMp4 ? 'mp4' : 'webm',
  };
}

export function buildExportVideoFilename(
  state: StudioState,
  width: number,
  height: number,
  ext: 'mp4' | 'webm'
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

/**
 * Computes native export resolution & safe stable bitrate without downscaling 4K GoPro footage.
 */
export function resolveVideoExportQuality(
  state: StudioState,
  liveMediaMap?: Map<string, HTMLImageElement | HTMLVideoElement>,
  qualityMode: VideoQualityMode = 'original'
): {
  dims: ReturnType<typeof getCanvasDimensions>;
  exportScale: number;
  exportWidth: number;
  exportHeight: number;
  targetFps: number;
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
  is4K: boolean;
} {
  const dims = getCanvasDimensions(state.aspectRatio);
  let maxSourceW = 0;
  let maxSourceH = 0;

  if (state.media.backgroundMode !== 'transparent') {
    for (const clip of state.clips) {
      if (clip.sourceWidth && clip.sourceHeight) {
        maxSourceW = Math.max(maxSourceW, clip.sourceWidth);
        maxSourceH = Math.max(maxSourceH, clip.sourceHeight);
      }
      const el = liveMediaMap?.get(clip.id);
      if (el instanceof HTMLVideoElement && el.videoWidth > 0 && el.videoHeight > 0) {
        maxSourceW = Math.max(maxSourceW, el.videoWidth);
        maxSourceH = Math.max(maxSourceH, el.videoHeight);
      } else if (el instanceof HTMLImageElement && el.naturalWidth > 0 && el.naturalHeight > 0) {
        maxSourceW = Math.max(maxSourceW, el.naturalWidth);
        maxSourceH = Math.max(maxSourceH, el.naturalHeight);
      }
    }
  }

  const maxSide = Math.max(maxSourceW, maxSourceH);
  const minSide = Math.min(maxSourceW, maxSourceH);

  let exportScale = 1;
  let videoBitsPerSecond = 15_000_000; // 15 Mbps for 1080p
  let is4K = false;
  // Stable 30fps prioritizes clean completion without saturating GPU drivers at 4K
  const targetFps = 30;

  if (qualityMode === 'fast') {
    exportScale = 1; // 1920x1080 for 16:9, 1080x... for vertical/square
    videoBitsPerSecond = 15_000_000;
    is4K = false;
  } else if (dims.id === '16:9' || maxSide >= 3840 || minSide >= 2160) {
    exportScale = 2; // 3840x2160 (4K UHD) in 16:9 or 2160x3840 for 4K 9:16 — never reduced to 1080p
    videoBitsPerSecond = 35_000_000; // Safe 35 Mbps for 4K
    is4K = true;
  } else if (maxSide >= 2560 || minSide >= 1440) {
    exportScale = 1.5; // Preserves 2.7K / 1440p detail
    videoBitsPerSecond = 24_000_000;
  }

  // Video encoders require even pixel dimensions
  const exportWidth = Math.round((dims.width * exportScale) / 2) * 2;
  const exportHeight = Math.round((dims.height * exportScale) / 2) * 2;

  return {
    dims,
    exportScale: exportWidth / dims.width,
    exportWidth,
    exportHeight,
    targetFps,
    videoBitsPerSecond,
    audioBitsPerSecond: 192_000,
    is4K,
  };
}

/**
 * Prompts the user to pick a destination file on disk so 15–30 min exports stream continuously
 * via FileSystemWritableFileStream without accumulating gigabytes in browser RAM.
 * Returns null if unsupported or blocked by iframe sandbox (falls back cleanly to Blob).
 * Rethrows AbortError if the user explicitly cancelled the save dialog.
 */
export async function openDiskStreamForVideo(
  suggestedName: string,
  ext: 'mp4' | 'webm'
): Promise<DiskVideoStreamHandle | null> {
  if (typeof window === 'undefined') return null;
  const picker = (window as unknown as { showSaveFilePicker?: SaveFilePickerFn }).showSaveFilePicker;
  if (typeof picker !== 'function') return null;

  try {
    const accept: Record<string, string[]> =
      ext === 'mp4'
        ? { 'video/mp4': ['.mp4'], 'video/webm': ['.webm'] }
        : { 'video/webm': ['.webm'], 'video/mp4': ['.mp4'] };
    const handle = await picker({
      suggestedName,
      types: [{ description: 'Vídeo Exportado', accept }],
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
      const cleanMimeType =
        asset.kind === 'video'
          ? asset.format === 'mp4'
            ? 'video/mp4'
            : asset.mimeType.split(';')[0] || 'video/mp4'
          : 'image/png';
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

function seekVideoElement(video: HTMLVideoElement, targetSec: number): Promise<void> {
  return new Promise((resolve) => {
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
    const clamped = Math.max(0, Math.min(targetSec, Math.max(0.01, dur - 0.02)));
    if (Math.abs(video.currentTime - clamped) < 0.012) {
      resolve();
      return;
    }

    let settled = false;
    const onDone = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', onDone);
      resolve();
    };
    video.addEventListener('seeked', onDone, { once: true });
    video.currentTime = clamped;
    window.setTimeout(onDone, 350);
  });
}

interface SafeVideoEncoderSpec {
  codec: string;
  muxerCodec: 'vp9' | 'avc';
}

/**
 * Selects a crash-free WebCodecs configuration with hardwareAcceleration: 'no-preference'
 * so the CPU cleanly handles encoding if the GPU saturates (eliminating STATUS_ILLEGAL_INSTRUCTION).
 * Never uses avc1 at 4K resolution.
 */
async function pickSafeVideoEncoderSpec(
  width: number,
  height: number,
  bitrate: number,
  framerate: number,
  is4K: boolean
): Promise<SafeVideoEncoderSpec | null> {
  if (typeof VideoEncoder === 'undefined') return null;

  const highRes = is4K || width * height > 2_500_000;
  const candidates: SafeVideoEncoderSpec[] = highRes
    ? [
        // 4K: strictly VP9 with no-preference (CPU/safe fallback, zero forced avc1 hardware crash)
        { codec: 'vp09.00.51.08', muxerCodec: 'vp9' },
        { codec: 'vp09.00.50.08', muxerCodec: 'vp9' },
        { codec: 'vp09.00.41.08', muxerCodec: 'vp9' },
        { codec: 'vp09.00.10.08', muxerCodec: 'vp9' },
      ]
    : [
        { codec: 'vp09.00.41.08', muxerCodec: 'vp9' },
        { codec: 'vp09.00.10.08', muxerCodec: 'vp9' },
        { codec: 'avc1.64002a', muxerCodec: 'avc' },
        { codec: 'avc1.42E028', muxerCodec: 'avc' },
        { codec: 'avc1.4d002a', muxerCodec: 'avc' },
        { codec: 'avc1.42E01E', muxerCodec: 'avc' },
      ];

  for (const spec of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec: spec.codec,
        width,
        height,
        bitrate,
        framerate,
        hardwareAcceleration: 'no-preference',
      });
      if (support.supported) return spec;
    } catch {
      // try next
    }
  }
  return null;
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
          mediaMap.set(key, vid);
          resolve();
        };
        vid.onloadeddata = finish;
        vid.oncanplay = finish;
        vid.onerror = finish;
        vid.src = src;
        window.setTimeout(finish, 10000);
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

async function extractMultiClipAudioBuffer(
  clips: TimelineClip[],
  totalDurationSec: number,
  soundtrack?: SoundtrackConfig,
  secondarySplit?: SplitMediaConfig | null
): Promise<{ audioBuffer: AudioBuffer | null; skippedLargeBlob: boolean }> {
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
    return { audioBuffer: null, skippedLargeBlob: false };
  }

  const decodedBySrc = new Map<string, AudioBuffer | null>();
  let soundtrackBuffer: AudioBuffer | null = null;
  let secondaryBuffer: AudioBuffer | null = null;
  let tempCtx: AudioContext | null = null;
  let skippedLargeBlob = false;

  const decodeSafe = async (src: string, ctx: AudioContext): Promise<AudioBuffer | null> => {
    const res = await fetch(src);
    const blob = await res.blob();
    if (blob.size > MAX_AUDIO_DECODE_BLOB_BYTES) {
      skippedLargeBlob = true;
      return null;
    }
    const raw = await blob.arrayBuffer();
    return await ctx.decodeAudioData(raw);
  };

  try {
    tempCtx = new AudioContext();
    for (const seg of videoSegs) {
      if (decodedBySrc.has(seg.clip.src)) continue;
      try {
        const decoded = await decodeSafe(seg.clip.src, tempCtx);
        decodedBySrc.set(seg.clip.src, decoded);
        if (skippedLargeBlob) break;
      } catch {
        decodedBySrc.set(seg.clip.src, null);
      }
    }

    if (!skippedLargeBlob && hasSecondaryAudio && secondarySplit?.src) {
      try {
        secondaryBuffer = await decodeSafe(secondarySplit.src, tempCtx);
      } catch {
        secondaryBuffer = null;
      }
    }

    if (!skippedLargeBlob && hasSoundtrack && soundtrack?.src) {
      try {
        soundtrackBuffer = await decodeSafe(soundtrack.src, tempCtx);
      } catch {
        soundtrackBuffer = null;
      }
    }
  } finally {
    if (tempCtx) {
      await tempCtx.close().catch(() => undefined);
    }
  }

  if (skippedLargeBlob) {
    return { audioBuffer: null, skippedLargeBlob: true };
  }

  const hasAnyDecoded =
    Array.from(decodedBySrc.values()).some(Boolean) ||
    Boolean(soundtrackBuffer) ||
    Boolean(secondaryBuffer);
  if (!hasAnyDecoded) return { audioBuffer: null, skippedLargeBlob: false };

  // 48 kHz supports both Opus and AAC cleanly
  const sampleRate = 48000;
  const totalSamples = Math.max(1, Math.ceil(totalDurationSec * sampleRate));
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate);

  for (const seg of videoSegs) {
    const decoded = decodedBySrc.get(seg.clip.src);
    if (!decoded) continue;

    const srcNode = offline.createBufferSource();
    srcNode.buffer = decoded;
    srcNode.playbackRate.setValueAtTime(seg.clip.speed || 1, seg.startSec);

    const gain = offline.createGain();
    gain.gain.setValueAtTime(Math.max(0, Math.min(1, seg.clip.volume)), seg.startSec);

    srcNode.connect(gain);
    gain.connect(offline.destination);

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

  const audioBuffer = await offline.startRendering();
  return { audioBuffer, skippedLargeBlob: false };
}

async function pickSupportedMuxerAudioCodec(
  sampleRate: number,
  numberOfChannels: number,
  bitrate: number,
  preferOpus: boolean
): Promise<{ webCodec: 'opus' | 'mp4a.40.2'; muxerCodec: 'opus' | 'aac' } | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  const order: Array<{ webCodec: 'opus' | 'mp4a.40.2'; muxerCodec: 'opus' | 'aac' }> = preferOpus
    ? [
        { webCodec: 'opus', muxerCodec: 'opus' },
        { webCodec: 'mp4a.40.2', muxerCodec: 'aac' },
      ]
    : [
        { webCodec: 'mp4a.40.2', muxerCodec: 'aac' },
        { webCodec: 'opus', muxerCodec: 'opus' },
      ];

  for (const cand of order) {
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
  muxer: Muxer<ArrayBufferTarget>,
  codec: 'opus' | 'mp4a.40.2',
  bitrate = 192_000
): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false;
  try {
    const sampleRate = audioBuffer.sampleRate;
    const numberOfChannels = Math.min(2, audioBuffer.numberOfChannels);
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
    const chunkSize = codec === 'opus' ? 960 : 4096;

    for (let offset = 0; offset < totalFrames; offset += chunkSize) {
      if (encodeError) break;
      const frames = Math.min(chunkSize, totalFrames - offset);
      const planar = new Float32Array(frames * numberOfChannels);

      for (let ch = 0; ch < numberOfChannels; ch++) {
        const chData = audioBuffer.getChannelData(ch);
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
    }

    await encoder.flush();
    encoder.close();
    return !encodeError;
  } catch {
    return false;
  }
}

export type VideoExportResult = ExportedMediaAsset;

export async function exportVerticalVideo(
  state: StudioState,
  liveMediaMap: Map<string, HTMLImageElement | HTMLVideoElement>,
  logoEl: HTMLImageElement | null,
  onProgress: (percent: number, label: string, meta?: VideoExportProgressMeta) => void,
  abortSignal?: AbortSignal,
  watermarkEl: HTMLCanvasElement | HTMLImageElement | null = null,
  sponsorCanvases?: Map<string, HTMLCanvasElement | HTMLImageElement>,
  diskStream: DiskVideoStreamHandle | null = null,
  qualityMode: VideoQualityMode = 'original'
): Promise<ExportedMediaAsset> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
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

  const quality = resolveVideoExportQuality(state, exportMediaMap, qualityMode);
  const {
    dims,
    exportScale,
    exportWidth,
    exportHeight,
    targetFps,
    videoBitsPerSecond,
    audioBitsPerSecond,
    is4K,
  } = quality;

  const resLabel = is4K
    ? '4K Original (3840×2160)'
    : exportScale > 1
    ? '2.7K HD'
    : `${exportWidth}×${exportHeight}`;

  const buildMeta = (
    etaSec: number | null,
    isStreaming: boolean
  ): VideoExportProgressMeta => ({
    elapsedSec: getElapsedSec(),
    etaSec,
    diskStreaming: isStreaming,
    is4K,
    exportWidth,
    exportHeight,
  });

  const fourKWaitNotice =
    'Renderizando em 4K Original... Isso pode levar alguns minutos conforme o tamanho do vídeo. Não feche esta janela.';

  try {
    // Path A (in-memory WebCodecs MP4 + decoded AudioBuffer) for short clips <= 45s without disk stream
    const canUseInMemoryWebCodecs =
      durationSec <= STREAMING_DURATION_THRESHOLD_SEC &&
      !diskStream &&
      typeof VideoFrame !== 'undefined';

    if (canUseInMemoryWebCodecs) {
      const chosenFps = targetFps;
      const encoderSpec = await pickSafeVideoEncoderSpec(
        exportWidth,
        exportHeight,
        videoBitsPerSecond,
        chosenFps,
        is4K
      );

      if (encoderSpec) {
        let offscreen: HTMLCanvasElement | null = null;
        let videoEncoder: VideoEncoder | null = null;
        try {
          const totalFrames = Math.round(durationSec * chosenFps);
          let multiAudioBuffer: AudioBuffer | null = null;
          let audioCodecChoice: {
            webCodec: 'opus' | 'mp4a.40.2';
            muxerCodec: 'opus' | 'aac';
          } | null = null;

          if (typeof AudioEncoder !== 'undefined') {
            onProgress(4, 'Mixando áudio dos clipes e trilha sonora...', buildMeta(null, false));
            const audioRes = await extractMultiClipAudioBuffer(
              isTransparentMode ? [] : state.clips,
              durationSec,
              state.soundtrack,
              activeSecondarySplit
            );
            if (audioRes.skippedLargeBlob) {
              // Giant source video trimmed short: skip in-memory ArrayBuffer audio read and stream cleanly via Path B
              throw new Error('LARGE_BLOB_STREAM_FALLBACK');
            }
            multiAudioBuffer = audioRes.audioBuffer;

            if (multiAudioBuffer) {
              audioCodecChoice = await pickSupportedMuxerAudioCodec(
                multiAudioBuffer.sampleRate,
                Math.min(2, multiAudioBuffer.numberOfChannels),
                audioBitsPerSecond,
                encoderSpec.muxerCodec === 'vp9'
              );
            }
          }

          const includeAudio = Boolean(multiAudioBuffer && audioCodecChoice);

          const target = new ArrayBufferTarget();
          const muxer = new Muxer({
            target,
            video: {
              codec: encoderSpec.muxerCodec,
              width: exportWidth,
              height: exportHeight,
            },
            ...(includeAudio && multiAudioBuffer && audioCodecChoice
              ? {
                  audio: {
                    codec: audioCodecChoice.muxerCodec,
                    sampleRate: multiAudioBuffer.sampleRate,
                    numberOfChannels: Math.min(2, multiAudioBuffer.numberOfChannels),
                  },
                }
              : {}),
            fastStart: 'in-memory',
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

          // Explicit hardwareAcceleration: 'no-preference' allows CPU takeover without GPU crash
          videoEncoder.configure({
            codec: encoderSpec.codec,
            width: exportWidth,
            height: exportHeight,
            bitrate: videoBitsPerSecond,
            framerate: chosenFps,
            hardwareAcceleration: 'no-preference',
          });

          const audioWeight = includeAudio ? 10 : 0;
          const videoWeight = 100 - audioWeight;

          const renderOpts: RenderFrameOptions = {
            backgroundOverride,
            mediaMap: exportMediaMap,
            watermarkCanvas: watermarkEl,
            sponsorCanvases,
            disableBgCache: true,
            exportScale,
          };

          const renderLoopStartMs = performance.now();

          for (let frame = 0; frame < totalFrames; frame++) {
            if (abortSignal?.aborted) {
              throw new Error('Exportação cancelada.');
            }
            if (encoderErr) {
              throw encoderErr;
            }

            // Cadenced backpressure: wait for previous frame(s) to clear encoder buffer before creating next VideoFrame
            await waitForEncoderDrain(videoEncoder, 0, abortSignal, () => encoderErr);

            const tSec = frame / chosenFps;
            if (!isTransparentMode) {
              const resolved = resolveClipAtTime(state.clips, tSec);
              if (resolved) {
                const curMedia = exportMediaMap.get(resolved.segment.clip.id);
                if (curMedia instanceof HTMLVideoElement) {
                  await seekVideoElement(curMedia, resolved.sourceTime);
                }
                if (
                  resolved.transitionType !== 'cut' &&
                  resolved.transitionType !== 'flash' &&
                  resolved.prevSegment &&
                  resolved.prevSourceTime !== null
                ) {
                  const prevMedia = exportMediaMap.get(resolved.prevSegment.clip.id);
                  if (prevMedia instanceof HTMLVideoElement) {
                    await seekVideoElement(prevMedia, resolved.prevSourceTime);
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
                  await seekVideoElement(secMedia, tSec % secDur);
                }
              }
            }

            renderStudioFrame(ctx, state, tSec, null, logoEl, renderOpts);

            const timestampUs = Math.round((frame / chosenFps) * 1_000_000);
            const vf = new VideoFrame(offscreen, {
              timestamp: timestampUs,
              duration: Math.round(1_000_000 / chosenFps),
            });

            try {
              const keyFrame = frame % (chosenFps * 2) === 0;
              videoEncoder.encode(vf, { keyFrame });
            } finally {
              vf.close();
            }

            // Wait for queue drain & yield cleanly so memory buffers do not accumulate at 4K
            await waitForEncoderDrain(videoEncoder, 0, abortSignal, () => encoderErr);

            if (frame % (is4K ? 2 : 4) === 0 || frame === totalFrames - 1) {
              const frac = (frame + 1) / totalFrames;
              const loopElapsed = (performance.now() - renderLoopStartMs) / 1000;
              const etaSec =
                frac > 0.03 ? Math.max(0, (loopElapsed / frac) * (1 - frac)) : null;
              const pct = Math.max(5, Math.round(frac * videoWeight));
              onProgress(
                pct,
                is4K
                  ? `${fourKWaitNotice} (Quadro ${frame + 1}/${totalFrames})`
                  : `Renderizando ${resLabel} (${chosenFps}fps) · quadro ${frame + 1}/${totalFrames}...`,
                buildMeta(etaSec, false)
              );
              await new Promise((r) => window.setTimeout(r, is4K ? 4 : 0));
            }
          }

          await videoEncoder.flush();
          videoEncoder.close();
          videoEncoder = null;

          if (includeAudio && multiAudioBuffer && audioCodecChoice) {
            onProgress(
              videoWeight + 5,
              `Codificando áudio (${audioCodecChoice.muxerCodec.toUpperCase()} 192 kbps)...`,
              buildMeta(2, false)
            );
            await encodeAudioBufferToMuxer(
              multiAudioBuffer,
              muxer,
              audioCodecChoice.webCodec,
              audioBitsPerSecond
            );
          }

          onProgress(98, 'Empacotando vídeo final...', buildMeta(1, false));
          muxer.finalize();

          const mp4Blob = new Blob([target.buffer], { type: 'video/mp4' });
          const filename = buildExportVideoFilename(state, exportWidth, exportHeight, 'mp4');
          onProgress(100, 'Concluído!', buildMeta(0, false));
          return {
            kind: 'video',
            format: 'mp4',
            mimeType: encoderSpec.muxerCodec === 'vp9' ? 'video/mp4;codecs=vp9' : 'video/mp4',
            filename,
            blob: mp4Blob,
            previewUrl: URL.createObjectURL(mp4Blob),
            sizeBytes: mp4Blob.size,
            width: exportWidth,
            height: exportHeight,
            aspectRatio: dims.id,
            fps: chosenFps,
          };
        } catch (webCodecsErr) {
          if (videoEncoder && videoEncoder.state !== 'closed') {
            try {
              videoEncoder.close();
            } catch {
              // ignore
            }
          }
          if (abortSignal?.aborted) {
            throw webCodecsErr;
          }
          // Fall through smoothly to streaming MediaRecorder (VP9 / VP8 / WebM)
        } finally {
          if (offscreen) {
            const c = offscreen.getContext('2d');
            c?.clearRect(0, 0, offscreen.width, offscreen.height);
            offscreen.width = 0;
            offscreen.height = 0;
          }
        }
      }
    }

    // === PATH B: Zero-RAM Continuous Disk-Streaming MediaRecorder (VP9/VP8/WebM up to 30 min / 4K) ===
    onProgress(
      5,
      is4K
        ? fourKWaitNotice
        : diskStream
        ? `Gravando direto no disco (${resLabel} · ${targetFps}fps)...`
        : `Iniciando gravação em ${resLabel} (${targetFps}fps)...`,
      buildMeta(durationSec, Boolean(diskStream))
    );

    const offscreen = document.createElement('canvas');
    offscreen.width = exportWidth;
    offscreen.height = exportHeight;
    const ctx = offscreen.getContext('2d');
    if (!ctx) throw new Error('Contexto 2D indisponível.');
    ctx.setTransform(exportScale, 0, 0, exportScale, 0, 0);

    const { mimeType: chosenMime, ext } = pickPreferredRecorderMime();
    const videoStream = offscreen.captureStream(targetFps);

    // Build live Web Audio mixing stream WITHOUT loading whole video into RAM
    let liveAudioCtx: AudioContext | null = null;
    let soundtrackAudioEl: HTMLAudioElement | null = null;
    const clipAudioGains = new Map<string, GainNode>();
    let combinedStream: MediaStream = videoStream;

    const hasAnyAudioSource =
      (!isTransparentMode &&
        (state.clips.some((c) => c.type === 'video' && c.volume > 0.005) ||
          Boolean(
            activeSecondarySplit &&
              activeSecondarySplit.type === 'video' &&
              (activeSecondarySplit.volume ?? 0) > 0.005
          ))) ||
      Boolean(state.soundtrack?.enabled && state.soundtrack.src && state.soundtrack.volume > 0.005);

    if (hasAnyAudioSource && typeof AudioContext !== 'undefined') {
      try {
        liveAudioCtx = new AudioContext();
        if (liveAudioCtx.state === 'suspended') {
          await liveAudioCtx.resume().catch(() => undefined);
        }
        const dest = liveAudioCtx.createMediaStreamDestination();

        if (!isTransparentMode) {
          for (const clip of state.clips) {
            if (clip.type !== 'video') continue;
            const mediaEl = exportMediaMap.get(clip.id);
            if (!(mediaEl instanceof HTMLVideoElement)) continue;
            try {
              mediaEl.muted = false;
              mediaEl.volume = 1;
              const srcNode = liveAudioCtx.createMediaElementSource(mediaEl);
              const gainNode = liveAudioCtx.createGain();
              gainNode.gain.value = 0;
              srcNode.connect(gainNode);
              gainNode.connect(dest);
              clipAudioGains.set(clip.id, gainNode);
            } catch {
              // ignore if media element cannot bind audio source
            }
          }

          if (activeSecondarySplit?.type === 'video') {
            const secEl = exportMediaMap.get('split-secondary');
            if (secEl instanceof HTMLVideoElement) {
              try {
                secEl.muted = false;
                secEl.volume = 1;
                const srcNode = liveAudioCtx.createMediaElementSource(secEl);
                const gainNode = liveAudioCtx.createGain();
                gainNode.gain.value = Math.max(0, Math.min(1, activeSecondarySplit.volume ?? 0.5));
                srcNode.connect(gainNode);
                gainNode.connect(dest);
                clipAudioGains.set('split-secondary', gainNode);
              } catch {
                // ignore
              }
            }
          }
        }

        if (state.soundtrack?.enabled && state.soundtrack.src && state.soundtrack.volume > 0.005) {
          try {
            soundtrackAudioEl = new Audio();
            soundtrackAudioEl.crossOrigin = 'anonymous';
            soundtrackAudioEl.src = state.soundtrack.src;
            soundtrackAudioEl.loop = true;
            soundtrackAudioEl.currentTime = Math.max(0, state.soundtrack.offsetSec || 0);
            const stNode = liveAudioCtx.createMediaElementSource(soundtrackAudioEl);
            const stGain = liveAudioCtx.createGain();
            stGain.gain.value = Math.max(0, Math.min(1, state.soundtrack.volume));
            stNode.connect(stGain);
            stGain.connect(dest);
            await soundtrackAudioEl.play().catch(() => undefined);
          } catch {
            // ignore soundtrack failure
          }
        }

        const audioTracks = dest.stream.getAudioTracks();
        if (audioTracks.length > 0) {
          combinedStream = new MediaStream([
            ...videoStream.getVideoTracks(),
            ...audioTracks,
          ]);
        }
      } catch {
        // Fallback to video-only stream if audio graph fails
        combinedStream = videoStream;
      }
    }

    const chunks: BlobPart[] = [];
    let bytesWritten = 0;
    let writeQueue: Promise<void> = Promise.resolve();

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combinedStream, {
        ...(chosenMime ? { mimeType: chosenMime } : {}),
        videoBitsPerSecond,
        audioBitsPerSecond,
      });
    } catch {
      recorder = new MediaRecorder(combinedStream, {
        ...(chosenMime ? { mimeType: chosenMime } : {}),
        videoBitsPerSecond: Math.min(videoBitsPerSecond, 20_000_000),
      });
    }

    recorder.ondataavailable = (ev) => {
      if (!ev.data || ev.data.size === 0) return;
      if (diskStream) {
        bytesWritten += ev.data.size;
        const chunkBlob = ev.data;
        writeQueue = writeQueue.then(() => diskStream.writable.write(chunkBlob));
      } else {
        chunks.push(ev.data);
      }
    };

    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });

    // Timeslice 1000ms writes chunks smoothly to disk without keeping GBs in RAM
    recorder.start(1000);
    const startPerf = performance.now();
    const frameIntervalMs = 1000 / targetFps;
    let lastFrameRenderMs = -Infinity;
    let lastProgressUiMs = 0;
    let activeClipPlayedId = '';
    const renderOpts: RenderFrameOptions = {
      backgroundOverride,
      mediaMap: exportMediaMap,
      watermarkCanvas: watermarkEl,
      sponsorCanvases,
      disableBgCache: true,
      exportScale,
    };

    try {
      await new Promise<void>((resolve, reject) => {
        let timerId = 0;
        const tick = () => {
          if (abortSignal?.aborted) {
            window.clearTimeout(timerId);
            try {
              if (recorder.state !== 'inactive') recorder.stop();
            } catch {
              // ignore
            }
            reject(new Error('Exportação cancelada.'));
            return;
          }

          const nowMs = performance.now();
          const streamElapsedSec = (nowMs - startPerf) / 1000;
          const clampedSec = Math.min(streamElapsedSec, durationSec);

          // Cadence frame rendering strictly to targetFps (avoids 120/144Hz GPU overload in 4K)
          if (nowMs - lastFrameRenderMs >= frameIntervalMs * 0.85 || streamElapsedSec >= durationSec) {
            lastFrameRenderMs = nowMs;

            if (!isTransparentMode) {
              const resolved = resolveClipAtTime(state.clips, clampedSec);
              if (resolved) {
                const curClip = resolved.segment.clip;
                if (curClip.id !== activeClipPlayedId) {
                  for (const c of state.clips) {
                    if (c.id === curClip.id) continue;
                    const g = clipAudioGains.get(c.id);
                    if (g && liveAudioCtx) {
                      g.gain.setValueAtTime(0, liveAudioCtx.currentTime);
                    }
                    const el = exportMediaMap.get(c.id);
                    if (el instanceof HTMLVideoElement && !el.paused) {
                      el.pause();
                    }
                  }
                  activeClipPlayedId = curClip.id;
                }

                const curMedia = exportMediaMap.get(curClip.id);
                if (curMedia instanceof HTMLVideoElement) {
                  const g = clipAudioGains.get(curClip.id);
                  if (g && liveAudioCtx) {
                    g.gain.setValueAtTime(
                      Math.max(0, Math.min(1, curClip.volume)),
                      liveAudioCtx.currentTime
                    );
                  }
                  const targetRate = curClip.speed || 1;
                  if (Math.abs(curMedia.playbackRate - targetRate) > 0.01) {
                    curMedia.playbackRate = targetRate;
                  }
                  if (!curMedia.seeking && Math.abs(curMedia.currentTime - resolved.sourceTime) > 0.35) {
                    curMedia.currentTime = resolved.sourceTime;
                  }
                  if (curMedia.paused && !curMedia.ended) {
                    void curMedia.play().catch(() => undefined);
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
                  const targetSec = clampedSec % secDur;
                  if (!secMedia.seeking && Math.abs(secMedia.currentTime - targetSec) > 0.35) {
                    secMedia.currentTime = targetSec;
                  }
                  if (secMedia.paused && !secMedia.ended) {
                    void secMedia.play().catch(() => undefined);
                  }
                }
              }
            }

            renderStudioFrame(ctx, state, clampedSec, null, logoEl, renderOpts);
          }

          if (nowMs - lastProgressUiMs >= 250 || streamElapsedSec >= durationSec) {
            lastProgressUiMs = nowMs;
            const remainingSec = Math.max(0, durationSec - clampedSec);
            const pct = Math.min(98, Math.max(1, Math.round((clampedSec / durationSec) * 98)));
            onProgress(
              pct,
              is4K
                ? fourKWaitNotice
                : diskStream
                ? `Salvando direto no disco (${resLabel} · ${targetFps}fps)...`
                : `Gravando vídeo ${resLabel} (${targetFps}fps)...`,
              buildMeta(remainingSec, Boolean(diskStream))
            );
          }

          if (streamElapsedSec >= durationSec) {
            if (recorder.state !== 'inactive') recorder.stop();
            resolve();
          } else {
            const nextDelay = Math.max(8, Math.round(frameIntervalMs - (performance.now() - nowMs)));
            timerId = window.setTimeout(() => requestAnimationFrame(tick), nextDelay);
          }
        };
        requestAnimationFrame(tick);
      });
    } catch (err) {
      await stopped.catch(() => undefined);
      await diskStream?.abort();
      throw err;
    } finally {
      if (soundtrackAudioEl) {
        soundtrackAudioEl.pause();
        soundtrackAudioEl.removeAttribute('src');
        soundtrackAudioEl.load();
      }
      if (liveAudioCtx) {
        await liveAudioCtx.close().catch(() => undefined);
      }
      videoStream.getTracks().forEach((t) => t.stop());
      combinedStream.getTracks().forEach((t) => t.stop());
      ctx.clearRect(0, 0, offscreen.width, offscreen.height);
      offscreen.width = 0;
      offscreen.height = 0;
    }

    await stopped;
    await writeQueue;

    const mimeType = ext === 'mp4' ? 'video/mp4' : chosenMime.split(';')[0] || 'video/webm';
    const filename = diskStream?.fileName || buildExportVideoFilename(state, exportWidth, exportHeight, ext);

    if (diskStream) {
      await diskStream.close();
      onProgress(100, 'Salvo direto no disco com sucesso!', buildMeta(0, true));
      return {
        kind: 'video',
        format: ext,
        mimeType,
        filename,
        blob: new Blob([], { type: mimeType }),
        previewUrl: '',
        sizeBytes: bytesWritten,
        width: exportWidth,
        height: exportHeight,
        aspectRatio: dims.id,
        fps: targetFps,
        savedToDisk: true,
      };
    }

    const blob = new Blob(chunks, { type: mimeType });
    onProgress(100, 'Concluído!', buildMeta(0, false));
    return {
      kind: 'video',
      format: ext,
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
    preloaded.dispose();
  }
}

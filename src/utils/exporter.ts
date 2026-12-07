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
}

export function triggerFileDownload(blob: Blob, filename: string) {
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
  triggerFileDownload(asset.blob, asset.filename);
}

export async function shareExportedMedia(
  asset: ExportedMediaAsset
): Promise<'shared' | 'downloaded' | 'cancelled'> {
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
          // Fall through to direct download fallback when share sheet is blocked or unsupported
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
  sponsorCanvases?: Map<string, HTMLCanvasElement | HTMLImageElement>
): Promise<ExportedMediaAsset> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const dims = getCanvasDimensions(state.aspectRatio);
  const canvas = document.createElement('canvas');
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível para exportar PNG.');

  const isTransparent = state.media.backgroundMode === 'transparent';
  const renderOpts: RenderFrameOptions = isTransparent
    ? {
        backgroundOverride: 'transparent',
        watermarkCanvas: watermarkEl,
        sponsorCanvases,
        disableBgCache: true,
      }
    : { mediaMap, watermarkCanvas: watermarkEl, sponsorCanvases, disableBgCache: true };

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

  const dimTag = `${dims.width}x${dims.height}`;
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
    width: dims.width,
    height: dims.height,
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

async function pickSupportedAvcCodec(width: number, height: number): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  const candidates = [
    'avc1.42E028',
    'avc1.4d002a',
    'avc1.64002a',
    'avc1.42002a',
    'avc1.42E01E',
  ];
  for (const hw of ['prefer-hardware', 'no-preference'] as const) {
    for (const codec of candidates) {
      try {
        const support = await VideoEncoder.isConfigSupported({
          codec,
          width,
          height,
          bitrate: 8_000_000,
          framerate: 30,
          hardwareAcceleration: hw,
        });
        if (support.supported) return codec;
      } catch {
        // try next
      }
    }
  }
  return null;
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
        vid.onerror = finish;
        vid.src = src;
        window.setTimeout(finish, 6000);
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
): Promise<AudioBuffer | null> {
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
  if (videoSegs.length === 0 && !hasSoundtrack && !hasSecondaryAudio) return null;

  const decodedBySrc = new Map<string, AudioBuffer | null>();
  let soundtrackBuffer: AudioBuffer | null = null;
  let secondaryBuffer: AudioBuffer | null = null;
  let tempCtx: AudioContext | null = null;

  try {
    tempCtx = new AudioContext();
    for (const seg of videoSegs) {
      if (decodedBySrc.has(seg.clip.src)) continue;
      try {
        const res = await fetch(seg.clip.src);
        const raw = await res.arrayBuffer();
        const decoded = await tempCtx.decodeAudioData(raw);
        decodedBySrc.set(seg.clip.src, decoded);
      } catch {
        decodedBySrc.set(seg.clip.src, null);
      }
    }

    if (hasSecondaryAudio && secondarySplit?.src) {
      try {
        const res = await fetch(secondarySplit.src);
        const raw = await res.arrayBuffer();
        secondaryBuffer = await tempCtx.decodeAudioData(raw);
      } catch {
        secondaryBuffer = null;
      }
    }

    if (hasSoundtrack && soundtrack?.src) {
      try {
        const res = await fetch(soundtrack.src);
        const raw = await res.arrayBuffer();
        soundtrackBuffer = await tempCtx.decodeAudioData(raw);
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

  const sampleRate = 44100;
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

  return await offline.startRendering();
}

async function encodeAudioBufferToAac(
  audioBuffer: AudioBuffer,
  muxer: Muxer<ArrayBufferTarget>
): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false;
  try {
    const sampleRate = audioBuffer.sampleRate;
    const numberOfChannels = Math.min(2, audioBuffer.numberOfChannels);
    const support = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels,
      bitrate: 160_000,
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
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels,
      bitrate: 160_000,
    });

    const totalFrames = audioBuffer.length;
    const chunkSize = 4096;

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
  onProgress: (percent: number, label: string) => void,
  abortSignal?: AbortSignal,
  watermarkEl: HTMLCanvasElement | HTMLImageElement | null = null,
  sponsorCanvases?: Map<string, HTMLCanvasElement | HTMLImageElement>
): Promise<ExportedMediaAsset> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const dims = getCanvasDimensions(state.aspectRatio);
  const fps = 30;
  const durationSec = Math.max(1, Math.min(120, getTotalTimelineDuration(state)));
  const totalFrames = Math.round(durationSec * fps);

  const isTransparentMode = state.media.backgroundMode === 'transparent';
  const backgroundOverride = isTransparentMode
    ? state.media.transparentVideoBg === 'chroma-green'
      ? '#00B140'
      : '#000000'
    : undefined;

  const activeStage = state.stages.find((s) => s.id === state.activeStageId);
  const slug = (activeStage?.customName || 'especial')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  const activeSecondarySplit =
    !isTransparentMode && state.splitScreen?.mode && state.splitScreen.mode !== 'none'
      ? state.splitScreen.secondaryMedia
      : null;

  onProgress(2, 'Carregando clipes para renderização...');
  const preloaded = isTransparentMode
    ? { mediaMap: new Map<string, HTMLImageElement | HTMLVideoElement>(), dispose: () => undefined }
    : await preloadClipMediaElements(state.clips, activeSecondarySplit);

  const exportMediaMap =
    preloaded.mediaMap.size > 0 ? preloaded.mediaMap : liveMediaMap;
  const dimTag = `${dims.width}x${dims.height}`;

  try {
    const avcCodec = await pickSupportedAvcCodec(dims.width, dims.height);

    // === PATH A: WebCodecs MP4 (H.264 + Multi-Clip Original Audio) ===
    if (avcCodec && typeof VideoFrame !== 'undefined') {
      try {
        let multiAudioBuffer: AudioBuffer | null = null;
        let aacSupported = false;

        if (typeof AudioEncoder !== 'undefined') {
          onProgress(4, 'Mixando áudio dos clipes e trilha sonora...');
          multiAudioBuffer = await extractMultiClipAudioBuffer(
            isTransparentMode ? [] : state.clips,
            durationSec,
            state.soundtrack,
            activeSecondarySplit
          );

          if (multiAudioBuffer) {
            try {
              const aSup = await AudioEncoder.isConfigSupported({
                codec: 'mp4a.40.2',
                sampleRate: multiAudioBuffer.sampleRate,
                numberOfChannels: Math.min(2, multiAudioBuffer.numberOfChannels),
                bitrate: 160_000,
              });
              aacSupported = Boolean(aSup.supported);
            } catch {
              aacSupported = false;
            }
          }
        }

        const includeAudio = Boolean(multiAudioBuffer && aacSupported);

        const target = new ArrayBufferTarget();
        const muxer = new Muxer({
          target,
          video: {
            codec: 'avc',
            width: dims.width,
            height: dims.height,
          },
          ...(includeAudio && multiAudioBuffer
            ? {
                audio: {
                  codec: 'aac',
                  sampleRate: multiAudioBuffer.sampleRate,
                  numberOfChannels: Math.min(2, multiAudioBuffer.numberOfChannels),
                },
              }
            : {}),
          fastStart: 'in-memory',
          firstTimestampBehavior: 'offset',
        });

        const offscreen = document.createElement('canvas');
        offscreen.width = dims.width;
        offscreen.height = dims.height;
        const ctx = offscreen.getContext('2d');
        if (!ctx) throw new Error('Contexto 2D indisponível.');

        let encoderErr: Error | null = null;
        const videoEncoder = new VideoEncoder({
          output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
          error: (err) => {
            encoderErr = err instanceof Error ? err : new Error(String(err));
          },
        });

        videoEncoder.configure({
          codec: avcCodec,
          width: dims.width,
          height: dims.height,
          bitrate: 8_000_000,
          framerate: fps,
        });

        const audioWeight = includeAudio ? 10 : 0;
        const videoWeight = 100 - audioWeight;

        const renderOpts: RenderFrameOptions = {
          backgroundOverride,
          mediaMap: exportMediaMap,
          watermarkCanvas: watermarkEl,
          sponsorCanvases,
          disableBgCache: true,
        };

        for (let frame = 0; frame < totalFrames; frame++) {
          if (abortSignal?.aborted) {
            videoEncoder.close();
            throw new Error('Exportação cancelada.');
          }
          if (encoderErr) {
            throw encoderErr;
          }

          const tSec = frame / fps;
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

          const timestampUs = Math.round((frame / fps) * 1_000_000);
          const vf = new VideoFrame(offscreen, {
            timestamp: timestampUs,
            duration: Math.round(1_000_000 / fps),
          });

          const keyFrame = frame % (fps * 2) === 0;
          videoEncoder.encode(vf, { keyFrame });
          vf.close();

          while (videoEncoder.encodeQueueSize > 8) {
            await new Promise((r) => window.setTimeout(r, 4));
          }

          if (frame % 3 === 0 || frame === totalFrames - 1) {
            const pct = Math.max(5, Math.round(((frame + 1) / totalFrames) * videoWeight));
            onProgress(pct, `Renderizando quadro ${frame + 1} de ${totalFrames}...`);
            await new Promise((r) => window.setTimeout(r, 0));
          }
        }

        await videoEncoder.flush();
        videoEncoder.close();

        if (includeAudio && multiAudioBuffer) {
          onProgress(videoWeight + 5, 'Codificando áudio dos clipes...');
          await encodeAudioBufferToAac(multiAudioBuffer, muxer);
        }

        onProgress(98, 'Empacotando MP4 compatível com Instagram...');
        muxer.finalize();

        const mp4Blob = new Blob([target.buffer], { type: 'video/mp4' });
        const modeTag = isTransparentMode
          ? state.media.transparentVideoBg === 'chroma-green'
            ? 'chroma'
            : 'overlay'
          : 'reels';
        const filename = `pitstop-${slug || modeTag}-${dimTag}.mp4`;
        onProgress(100, 'Concluído!');
        return {
          kind: 'video',
          format: 'mp4',
          mimeType: 'video/mp4',
          filename,
          blob: mp4Blob,
          previewUrl: URL.createObjectURL(mp4Blob),
          sizeBytes: mp4Blob.size,
          width: dims.width,
          height: dims.height,
          aspectRatio: dims.id,
        };
      } catch (webCodecsErr) {
        if (abortSignal?.aborted) {
          throw webCodecsErr;
        }
        // Fallback smoothly to MediaRecorder (MP4 prioritized for iOS/Android)
      }
    }

    // === PATH B: MediaRecorder Fallback (Prioritizing MP4 H.264/AAC for iOS & Android) ===
    onProgress(5, 'Iniciando gravação em MP4...');
    const offscreen = document.createElement('canvas');
    offscreen.width = dims.width;
    offscreen.height = dims.height;
    const ctx = offscreen.getContext('2d');
    if (!ctx) throw new Error('Contexto 2D indisponível.');

    const mimeCandidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=h264,aac',
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4;codecs=h264',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const chosenMime =
      typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
        ? mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || ''
        : '';
    const isMp4 = chosenMime.includes('mp4') || chosenMime === '';

    const stream = offscreen.captureStream(fps);
    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(stream, {
      ...(chosenMime ? { mimeType: chosenMime } : {}),
      videoBitsPerSecond: 8_000_000,
    });

    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });

    recorder.start(250);
    const startPerf = performance.now();
    const renderOpts: RenderFrameOptions = {
      backgroundOverride,
      mediaMap: exportMediaMap,
      watermarkCanvas: watermarkEl,
      sponsorCanvases,
      disableBgCache: true,
    };

    await new Promise<void>((resolve, reject) => {
      const tick = async () => {
        if (abortSignal?.aborted) {
          recorder.stop();
          reject(new Error('Exportação cancelada.'));
          return;
        }
        const elapsedSec = (performance.now() - startPerf) / 1000;
        const clampedSec = Math.min(elapsedSec, durationSec);

        if (!isTransparentMode) {
          const resolved = resolveClipAtTime(state.clips, clampedSec);
          if (resolved) {
            const curMedia = exportMediaMap.get(resolved.segment.clip.id);
            if (curMedia instanceof HTMLVideoElement) {
              if (Math.abs(curMedia.currentTime - resolved.sourceTime) > 0.15) {
                curMedia.currentTime = resolved.sourceTime;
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
              if (Math.abs(secMedia.currentTime - targetSec) > 0.15) {
                secMedia.currentTime = targetSec;
              }
            }
          }
        }

        renderStudioFrame(ctx, state, clampedSec, null, logoEl, renderOpts);
        onProgress(
          Math.min(97, Math.round((clampedSec / durationSec) * 97)),
          `Gravando vídeo ${dims.shortLabel} (${clampedSec.toFixed(1)}s / ${durationSec.toFixed(1)}s)...`
        );
        if (elapsedSec >= durationSec) {
          recorder.stop();
          resolve();
        } else {
          requestAnimationFrame(() => void tick());
        }
      };
      requestAnimationFrame(() => void tick());
    });

    await stopped;

    const ext: 'mp4' | 'webm' = isMp4 ? 'mp4' : 'webm';
    const mimeType = isMp4 ? 'video/mp4' : chosenMime.split(';')[0] || 'video/webm';
    const blob = new Blob(chunks, { type: mimeType });
    const filename = `pitstop-${slug || 'reels'}-${dimTag}.${ext}`;
    onProgress(100, 'Concluído!');
    return {
      kind: 'video',
      format: ext,
      mimeType,
      filename,
      blob,
      previewUrl: URL.createObjectURL(blob),
      sizeBytes: blob.size,
      width: dims.width,
      height: dims.height,
      aspectRatio: dims.id,
    };
  } finally {
    preloaded.dispose();
  }
}

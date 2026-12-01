import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { StudioState } from '../types/studio';
import { renderMixedAudioBuffer, scheduleStudioAudioGraph } from './audioEngine';
import { CANVAS_H, CANVAS_W, renderStudioFrame } from './canvasRenderer';

export function triggerFileDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportPng1080x1920(
  state: StudioState,
  currentTimeSec: number,
  mediaEl: HTMLImageElement | HTMLVideoElement | null,
  logoEl: HTMLImageElement | null
): Promise<void> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível para exportar PNG.');

  renderStudioFrame(ctx, state, currentTimeSec, mediaEl, logoEl);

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

  triggerFileDownload(blob, `pitstop-${slug || 'rally'}-1080x1920.png`);
}

function seekVideoElement(video: HTMLVideoElement, targetSec: number): Promise<void> {
  return new Promise((resolve) => {
    const clamped = Math.max(0, Math.min(targetSec, Math.max(0.01, video.duration - 0.02)));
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

async function pickSupportedAvcCodec(): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  const candidates = ['avc1.4d002a', 'avc1.42002a', 'avc1.64002a', 'avc1.42E01E'];
  for (const codec of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width: CANVAS_W,
        height: CANVAS_H,
        bitrate: 8_000_000,
        framerate: 30,
      });
      if (support.supported) return codec;
    } catch {
      // try next
    }
  }
  return null;
}

async function encodeMixedBufferToAac(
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

export interface VideoExportResult {
  format: 'mp4' | 'webm';
  filename: string;
}

export async function exportVerticalVideo(
  state: StudioState,
  mediaEl: HTMLImageElement | HTMLVideoElement | null,
  logoEl: HTMLImageElement | null,
  onProgress: (percent: number, label: string) => void,
  abortSignal?: AbortSignal
): Promise<VideoExportResult> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const fps = 30;
  const durationSec = Math.max(3, Math.min(120, state.durationSec));
  const totalFrames = Math.round(durationSec * fps);

  const activeStage = state.stages.find((s) => s.id === state.activeStageId);
  const slug = (activeStage?.customName || 'especial')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  // Prepare isolated offscreen video clone if background is video
  let exportVideoEl: HTMLVideoElement | null = null;
  if (state.media.type === 'video' && state.media.src) {
    exportVideoEl = document.createElement('video');
    exportVideoEl.src = state.media.src;
    exportVideoEl.muted = true;
    exportVideoEl.playsInline = true;
    exportVideoEl.preload = 'auto';
    await new Promise<void>((resolve, reject) => {
      if (!exportVideoEl) return resolve();
      if (exportVideoEl.readyState >= 2) return resolve();
      exportVideoEl.onloadeddata = () => resolve();
      exportVideoEl.onerror = () => reject(new Error('Erro ao carregar vídeo para exportação.'));
    });
  }

  const exportMediaEl = exportVideoEl || mediaEl;
  const avcCodec = await pickSupportedAvcCodec();

  // === PATH A: WebCodecs MP4 (H.264 + Mixed AAC Audio) ===
  if (avcCodec && typeof VideoFrame !== 'undefined') {
    onProgress(2, 'Mixando trilha sonora, efeitos e áudio...');

    let mixedAudioBuffer: AudioBuffer | null = null;
    let aacSupported = false;

    if (typeof AudioEncoder !== 'undefined') {
      mixedAudioBuffer = await renderMixedAudioBuffer(
        state.audio,
        durationSec,
        state.media.src,
        state.media.type === 'video'
      );

      if (mixedAudioBuffer) {
        try {
          const aSup = await AudioEncoder.isConfigSupported({
            codec: 'mp4a.40.2',
            sampleRate: mixedAudioBuffer.sampleRate,
            numberOfChannels: Math.min(2, mixedAudioBuffer.numberOfChannels),
            bitrate: 160_000,
          });
          aacSupported = Boolean(aSup.supported);
        } catch {
          aacSupported = false;
        }
      }
    }

    const includeAudio = Boolean(mixedAudioBuffer && aacSupported);

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width: CANVAS_W,
        height: CANVAS_H,
      },
      ...(includeAudio && mixedAudioBuffer
        ? {
            audio: {
              codec: 'aac',
              sampleRate: mixedAudioBuffer.sampleRate,
              numberOfChannels: Math.min(2, mixedAudioBuffer.numberOfChannels),
            },
          }
        : {}),
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    const offscreen = document.createElement('canvas');
    offscreen.width = CANVAS_W;
    offscreen.height = CANVAS_H;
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
      width: CANVAS_W,
      height: CANVAS_H,
      bitrate: 8_000_000,
      framerate: fps,
    });

    const audioWeight = includeAudio ? 12 : 0;
    const videoWeight = 100 - audioWeight;

    for (let frame = 0; frame < totalFrames; frame++) {
      if (abortSignal?.aborted) {
        videoEncoder.close();
        throw new Error('Exportação cancelada.');
      }
      if (encoderErr) {
        throw encoderErr;
      }

      const tSec = frame / fps;
      if (exportVideoEl && exportVideoEl.duration > 0) {
        await seekVideoElement(exportVideoEl, tSec % exportVideoEl.duration);
      }

      renderStudioFrame(ctx, state, tSec, exportMediaEl, logoEl);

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
        const pct = Math.max(4, Math.round(((frame + 1) / totalFrames) * videoWeight));
        onProgress(pct, `Renderizando quadro ${frame + 1} de ${totalFrames}...`);
        await new Promise((r) => window.setTimeout(r, 0));
      }
    }

    await videoEncoder.flush();
    videoEncoder.close();

    if (includeAudio && mixedAudioBuffer) {
      onProgress(videoWeight + 5, 'Codificando trilha e efeitos de rally...');
      await encodeMixedBufferToAac(mixedAudioBuffer, muxer);
    }

    onProgress(98, 'Empacotando MP4 compatível com Reels...');
    muxer.finalize();

    const mp4Blob = new Blob([target.buffer], { type: 'video/mp4' });
    const filename = `pitstop-${slug || 'reels'}-1080x1920.mp4`;
    triggerFileDownload(mp4Blob, filename);
    onProgress(100, 'Concluído!');
    return { format: 'mp4', filename };
  }

  // === PATH B: MediaRecorder Fallback with Live Web Audio Mixer ===
  onProgress(2, 'Iniciando gravação em tempo real com mixagem de áudio...');
  const offscreen = document.createElement('canvas');
  offscreen.width = CANVAS_W;
  offscreen.height = CANVAS_H;
  const ctx = offscreen.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível.');

  const mimeCandidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const isMp4 = chosenMime.includes('mp4');

  const stream = offscreen.captureStream(fps);

  // Mix original video audio + built-in music/SFX into a MediaStreamAudioDestinationNode
  let mixCtx: AudioContext | null = null;
  const needsAudioMix =
    (state.media.type === 'video' && state.audio.videoVolume > 0.005) ||
    (state.audio.musicVolume > 0.005 &&
      (state.audio.trackId !== 'none' || state.audio.countdownSfx || state.audio.engineTurboSfx));

  if (needsAudioMix) {
    try {
      mixCtx = new AudioContext();
      const destNode = mixCtx.createMediaStreamDestination();

      if (exportVideoEl && state.audio.videoVolume > 0.005) {
        exportVideoEl.muted = false;
        exportVideoEl.volume = 1;
        exportVideoEl.loop = true;
        exportVideoEl.currentTime = 0;

        try {
          const vStream = (
            exportVideoEl as HTMLVideoElement & { captureStream?: () => MediaStream }
          ).captureStream?.();
          if (vStream && vStream.getAudioTracks().length > 0) {
            const vidSrc = mixCtx.createMediaStreamSource(vStream);
            const vGain = mixCtx.createGain();
            vGain.gain.setValueAtTime(state.audio.videoVolume, mixCtx.currentTime);
            vidSrc.connect(vGain);
            vGain.connect(destNode);
          }
        } catch {
          // Ignore captureStream audio issue
        }
      }

      if (
        state.audio.musicVolume > 0.005 &&
        (state.audio.trackId !== 'none' || state.audio.countdownSfx || state.audio.engineTurboSfx)
      ) {
        scheduleStudioAudioGraph(
          mixCtx,
          destNode,
          state.audio,
          0,
          durationSec,
          mixCtx.currentTime + 0.03
        );
      }

      destNode.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
    } catch {
      // Proceed silently if audio context fails
    }
  }

  if (exportVideoEl) {
    exportVideoEl.loop = true;
    exportVideoEl.currentTime = 0;
    await exportVideoEl.play().catch(() => undefined);
  }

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

  await new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (abortSignal?.aborted) {
        recorder.stop();
        reject(new Error('Exportação cancelada.'));
        return;
      }
      const elapsedSec = (performance.now() - startPerf) / 1000;
      const clampedSec = Math.min(elapsedSec, durationSec);
      renderStudioFrame(ctx, state, clampedSec, exportMediaEl, logoEl);
      onProgress(
        Math.min(97, Math.round((clampedSec / durationSec) * 97)),
        `Gravando vídeo vertical (${clampedSec.toFixed(1)}s / ${durationSec}s)...`
      );
      if (elapsedSec >= durationSec) {
        recorder.stop();
        resolve();
      } else {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  });

  await stopped;
  if (exportVideoEl) {
    exportVideoEl.pause();
  }
  if (mixCtx) {
    await mixCtx.close().catch(() => undefined);
  }

  const blob = new Blob(chunks, { type: chosenMime || (isMp4 ? 'video/mp4' : 'video/webm') });
  const ext = isMp4 ? 'mp4' : 'webm';
  const filename = `pitstop-${slug || 'reels'}-1080x1920.${ext}`;
  triggerFileDownload(blob, filename);
  onProgress(100, 'Concluído!');
  return { format: ext, filename };
}

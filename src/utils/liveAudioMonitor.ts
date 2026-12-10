import { getVoicePreviewVuLevel } from './voicePreviewAudio';

interface VideoAudioNodeGraph {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  analyser: AnalyserNode;
  sampleBuf: Uint8Array<ArrayBuffer>;
}

const videoGraphMap = new WeakMap<HTMLVideoElement, VideoAudioNodeGraph>();
let currentActiveVideo: HTMLVideoElement | null = null;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

/**
 * Lazily attaches a Web Audio GainNode (50%..200%+) + AnalyserNode to a preview <video>
 * without breaking autoplay or throwing InvalidStateError on repeated calls.
 */
export function syncLiveVideoAudioGain(
  video: HTMLVideoElement | null | undefined,
  effectiveGain: number,
  isMuted: boolean,
  allowCreateGraph = false
): void {
  if (!video) return;
  currentActiveVideo = video;

  const clampedGain = isMuted ? 0 : Math.max(0, Math.min(2.2, effectiveGain));
  let graph = videoGraphMap.get(video);

  if (!graph && allowCreateGraph) {
    const AudioCtx = getAudioContextCtor();
    if (AudioCtx) {
      try {
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(video);
        const gain = ctx.createGain();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.65;
        const sampleBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

        source.connect(gain);
        gain.connect(analyser);
        analyser.connect(ctx.destination);

        graph = { ctx, source, gain, analyser, sampleBuf };
        videoGraphMap.set(video, graph);
      } catch {
        graph = undefined;
      }
    }
  }

  if (graph) {
    if (graph.ctx.state === 'suspended' && allowCreateGraph) {
      void graph.ctx.resume().catch(() => undefined);
    }
    // Keep underlying HTMLVideoElement unmuted at 1.0 so GainNode handles 0..200% cleanly
    if (video.muted) video.muted = false;
    if (Math.abs(video.volume - 1) > 0.01) video.volume = 1;
    graph.gain.gain.setTargetAtTime(clampedGain, graph.ctx.currentTime, 0.02);
  } else {
    // Before playback gesture creates Web Audio graph, mirror <=100% safely on HTMLVideoElement
    const htmlVol = Math.max(0, Math.min(1, clampedGain));
    if (Math.abs(video.volume - htmlVol) > 0.01) {
      video.volume = htmlVol;
    }
    const shouldMute = isMuted || clampedGain <= 0.005;
    if (video.muted !== shouldMute) {
      video.muted = shouldMute;
    }
  }
}

export function setActivePreviewVideoElement(video: HTMLVideoElement | null): void {
  currentActiveVideo = video;
}

/**
 * Samples live normalized audio level (0..1) from either the 5-second voice preview
 * or the currently playing timeline preview video.
 */
export function sampleLiveVuLevel(): number {
  const voiceTestLevel = getVoicePreviewVuLevel();
  if (voiceTestLevel !== null) {
    return voiceTestLevel;
  }

  const video = currentActiveVideo;
  if (!video || video.paused || video.ended) {
    return 0;
  }

  const graph = videoGraphMap.get(video);
  if (!graph) {
    return 0;
  }

  if (graph.gain.gain.value <= 0.005) {
    return 0;
  }

  graph.analyser.getByteTimeDomainData(graph.sampleBuf);
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < graph.sampleBuf.length; i++) {
    const sample = (graph.sampleBuf[i] - 128) / 128;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
    sumSq += sample * sample;
  }
  const rms = Math.sqrt(sumSq / graph.sampleBuf.length);
  return Math.min(1, Math.max(rms * 2.4, peak * 0.92));
}

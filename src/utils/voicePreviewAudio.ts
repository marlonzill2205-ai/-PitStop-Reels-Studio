import type { AudioVoiceFilterId } from '../types/studio';

interface ActiveVoicePreviewSession {
  ctx: AudioContext;
  video: HTMLVideoElement;
  highpass: BiquadFilterNode;
  lowpass: BiquadFilterNode;
  mudCut: BiquadFilterNode;
  voiceBoost: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  gain: GainNode;
  analyser: AnalyserNode;
  sampleBuf: Uint8Array<ArrayBuffer>;
  stopTimer: number;
  countdownInterval: number;
  stopped: boolean;
  onEnded: () => void;
}

let activeSession: ActiveVoicePreviewSession | null = null;

export function getVoicePreviewVuLevel(): number | null {
  if (!activeSession || activeSession.stopped) return null;
  const { analyser, sampleBuf } = activeSession;
  analyser.getByteTimeDomainData(sampleBuf);
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < sampleBuf.length; i++) {
    const v = (sampleBuf[i] - 128) / 128;
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / sampleBuf.length);
  return Math.min(1, Math.max(rms * 2.2, peak * 0.9));
}

function applyVoiceFilterParams(session: ActiveVoicePreviewSession, mode: AudioVoiceFilterId) {
  const now = session.ctx.currentTime;
  const { highpass, lowpass, mudCut, voiceBoost, compressor } = session;

  if (mode === 'voice-focus') {
    highpass.frequency.setTargetAtTime(300, now, 0.02);
    lowpass.frequency.setTargetAtTime(4800, now, 0.02);
    mudCut.frequency.setTargetAtTime(450, now, 0.02);
    mudCut.Q.setTargetAtTime(1.0, now, 0.02);
    mudCut.gain.setTargetAtTime(-8, now, 0.02);
    voiceBoost.frequency.setTargetAtTime(2200, now, 0.02);
    voiceBoost.Q.setTargetAtTime(1.0, now, 0.02);
    voiceBoost.gain.setTargetAtTime(8, now, 0.02);
    compressor.threshold.setTargetAtTime(-24, now, 0.02);
    compressor.knee.setTargetAtTime(12, now, 0.02);
    compressor.ratio.setTargetAtTime(4, now, 0.02);
    compressor.attack.setTargetAtTime(0.005, now, 0.02);
    compressor.release.setTargetAtTime(0.1, now, 0.02);
  } else if (mode === 'balanced') {
    highpass.frequency.setTargetAtTime(180, now, 0.02);
    lowpass.frequency.setTargetAtTime(14000, now, 0.02);
    mudCut.frequency.setTargetAtTime(320, now, 0.02);
    mudCut.Q.setTargetAtTime(1.2, now, 0.02);
    mudCut.gain.setTargetAtTime(-4, now, 0.02);
    voiceBoost.frequency.setTargetAtTime(2400, now, 0.02);
    voiceBoost.Q.setTargetAtTime(1.1, now, 0.02);
    voiceBoost.gain.setTargetAtTime(5, now, 0.02);
    compressor.threshold.setTargetAtTime(-20, now, 0.02);
    compressor.knee.setTargetAtTime(16, now, 0.02);
    compressor.ratio.setTargetAtTime(3, now, 0.02);
    compressor.attack.setTargetAtTime(0.01, now, 0.02);
    compressor.release.setTargetAtTime(0.12, now, 0.02);
  } else {
    highpass.frequency.setTargetAtTime(20, now, 0.02);
    lowpass.frequency.setTargetAtTime(20000, now, 0.02);
    mudCut.gain.setTargetAtTime(0, now, 0.02);
    voiceBoost.gain.setTargetAtTime(0, now, 0.02);
    compressor.threshold.setTargetAtTime(0, now, 0.02);
    compressor.ratio.setTargetAtTime(1, now, 0.02);
  }
}

export function stopVoiceFilterPreview5s(): void {
  const s = activeSession;
  if (!s) return;
  activeSession = null;
  if (s.stopped) return;
  s.stopped = true;
  window.clearTimeout(s.stopTimer);
  window.clearInterval(s.countdownInterval);
  try {
    s.video.pause();
    s.video.removeAttribute('src');
    s.video.load();
  } catch {
    // ignore
  }
  try {
    void s.ctx.close();
  } catch {
    // ignore
  }
  s.onEnded();
}

export function updateActiveVoicePreviewFilter(mode: AudioVoiceFilterId): void {
  if (!activeSession || activeSession.stopped) return;
  applyVoiceFilterParams(activeSession, mode);
}

export async function startVoiceFilterPreview5s(params: {
  videoSrc: string;
  sourceTimeSec: number;
  playbackRate: number;
  volume: number;
  voiceFilter: AudioVoiceFilterId;
  onTickSecondsLeft: (secondsLeft: number) => void;
  onEnded: () => void;
  onError: (message: string) => void;
}): Promise<void> {
  stopVoiceFilterPreview5s();

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtx) {
    params.onError('Web Audio API indisponível neste navegador.');
    return;
  }

  const video = document.createElement('video');
  video.playsInline = true;
  video.muted = false;
  video.volume = 1;
  if (/^https?:\/\//i.test(params.videoSrc)) {
    video.crossOrigin = 'anonymous';
  }
  video.preload = 'auto';
  video.src = params.videoSrc;

  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }

  const source = ctx.createMediaElementSource(video);
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  const mudCut = ctx.createBiquadFilter();
  mudCut.type = 'peaking';
  const voiceBoost = ctx.createBiquadFilter();
  voiceBoost.type = 'peaking';
  const compressor = ctx.createDynamicsCompressor();
  const gain = ctx.createGain();
  gain.gain.value = Math.max(0.05, Math.min(2, params.volume || 1));
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  const sampleBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

  source.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(mudCut);
  mudCut.connect(voiceBoost);
  voiceBoost.connect(compressor);
  compressor.connect(gain);
  gain.connect(analyser);
  analyser.connect(ctx.destination);

  const session: ActiveVoicePreviewSession = {
    ctx,
    video,
    highpass,
    lowpass,
    mudCut,
    voiceBoost,
    compressor,
    gain,
    analyser,
    sampleBuf,
    stopTimer: 0,
    countdownInterval: 0,
    stopped: false,
    onEnded: params.onEnded,
  };
  activeSession = session;
  applyVoiceFilterParams(session, params.voiceFilter);

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        resolve();
      }, 4500);

      const onCanPlay = () => {
        window.clearTimeout(timer);
        resolve();
      };
      const onErr = () => {
        window.clearTimeout(timer);
        reject(new Error('Não foi possível carregar o áudio deste vídeo para prévia.'));
      };
      video.addEventListener('canplay', onCanPlay, { once: true });
      video.addEventListener('error', onErr, { once: true });
      video.load();
    });

    if (session.stopped || activeSession !== session) return;

    const maxDur = Number.isFinite(video.duration) && video.duration > 0.5 ? video.duration : 99999;
    const seekTarget = Math.max(0, Math.min(maxDur - 0.5, params.sourceTimeSec));
    if (seekTarget > 0.02) {
      await new Promise<void>((resolve) => {
        const t = window.setTimeout(resolve, 700);
        video.addEventListener(
          'seeked',
          () => {
            window.clearTimeout(t);
            resolve();
          },
          { once: true }
        );
        video.currentTime = seekTarget;
      });
    }

    if (session.stopped || activeSession !== session) return;

    video.playbackRate = Math.max(0.5, Math.min(2, params.playbackRate || 1));
    await video.play();

    const startedAt = Date.now();
    params.onTickSecondsLeft(5);

    session.countdownInterval = window.setInterval(() => {
      if (session.stopped) return;
      const left = Math.max(1, Math.ceil((5000 - (Date.now() - startedAt)) / 1000));
      params.onTickSecondsLeft(left);
    }, 250);

    session.stopTimer = window.setTimeout(() => {
      stopVoiceFilterPreview5s();
    }, 5000);
  } catch (err) {
    stopVoiceFilterPreview5s();
    params.onError(
      err instanceof Error ? err.message : 'Falha ao iniciar prévia de 5 segundos do áudio.'
    );
  }
}

import type { AudioConfig, AudioTrackId } from '../types/studio';

export interface AudioTrackMeta {
  id: AudioTrackId;
  name: string;
  subtitle: string;
  bpm: number;
}

export const BUILTIN_AUDIO_TRACKS: AudioTrackMeta[] = [
  {
    id: 'none',
    name: 'Sem Música (Apenas Som do Vídeo)',
    subtitle: 'Mantém apenas áudio original ou efeitos',
    bpm: 0,
  },
  {
    id: 'adrenaline',
    name: '1. Adrenaline Beat (Eletrônica Rápida)',
    subtitle: '132 BPM · Synth Bass & Beat Energético',
    bpm: 132,
  },
  {
    id: 'synthwave',
    name: '2. Turbo Synthwave (Ritmo Noturno)',
    subtitle: '114 BPM · Pads Retrô & Baixo Pulsante',
    bpm: 114,
  },
  {
    id: 'percussion',
    name: '3. Rally Percussion (Batida Intensa)',
    subtitle: '126 BPM · Tambores, Caixa & Tensão',
    bpm: 126,
  },
  {
    id: 'podium',
    name: '4. Podium Victory (Épica / Conquista)',
    subtitle: '96 BPM · Acordes Triunfantes & Melodia',
    bpm: 96,
  },
  {
    id: 'apex',
    name: '5. Apex Drive (Lo-Fi Esportivo)',
    subtitle: '92 BPM · Rhodes Groove & Beat Suave',
    bpm: 92,
  },
];

function createNoiseBuffer(ctx: BaseAudioContext, seconds = 1.5): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function createSoftClipCurve(): Float32Array<ArrayBuffer> {
  const n = 256;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((Math.PI + 8) * x) / (Math.PI + 8 * Math.abs(x));
  }
  return curve;
}

function triggerKick(
  ctx: BaseAudioContext,
  dest: AudioNode,
  when: number,
  gainAmount = 0.65,
  startFreq = 135,
  endFreq = 42
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(startFreq, when);
  osc.frequency.exponentialRampToValueAtTime(endFreq, when + 0.12);

  gain.gain.setValueAtTime(0.001, when);
  gain.gain.linearRampToValueAtTime(gainAmount, when + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.001, when + 0.24);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(when);
  osc.stop(when + 0.26);
}

function triggerSnare(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  when: number,
  gainAmount = 0.34,
  toneFreq = 185
) {
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(1100, when);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(gainAmount, when);
  nGain.gain.exponentialRampToValueAtTime(0.001, when + 0.18);

  noise.connect(filter);
  filter.connect(nGain);
  nGain.connect(dest);
  noise.start(when);
  noise.stop(when + 0.2);

  const osc = ctx.createOscillator();
  const oGain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(toneFreq, when);
  osc.frequency.exponentialRampToValueAtTime(95, when + 0.09);
  oGain.gain.setValueAtTime(gainAmount * 0.7, when);
  oGain.gain.exponentialRampToValueAtTime(0.001, when + 0.11);
  osc.connect(oGain);
  oGain.connect(dest);
  osc.start(when);
  osc.stop(when + 0.12);
}

function triggerHat(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  when: number,
  gainAmount = 0.16,
  dur = 0.055
) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(6500, when);

  const g = ctx.createGain();
  g.gain.setValueAtTime(gainAmount, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + dur);

  src.connect(hp);
  hp.connect(g);
  g.connect(dest);
  src.start(when);
  src.stop(when + dur + 0.01);
}

function triggerTom(
  ctx: BaseAudioContext,
  dest: AudioNode,
  when: number,
  freq = 110,
  gainAmount = 0.48
) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq * 1.4, when);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.7, when + 0.18);

  g.gain.setValueAtTime(gainAmount, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.22);

  osc.connect(g);
  g.connect(dest);
  osc.start(when);
  osc.stop(when + 0.24);
}

function triggerSynthNote(
  ctx: BaseAudioContext,
  dest: AudioNode,
  when: number,
  freq: number,
  dur: number,
  type: OscillatorType,
  gainAmount: number,
  cutoff = 1800
) {
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, when);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoff, when);
  filter.frequency.exponentialRampToValueAtTime(Math.max(260, cutoff * 0.45), when + dur);

  gain.gain.setValueAtTime(0.001, when);
  gain.gain.linearRampToValueAtTime(gainAmount, when + Math.min(0.025, dur * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.001, when + dur);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(dest);

  osc.start(when);
  osc.stop(when + dur + 0.02);
}

function scheduleMusicTrack(
  ctx: BaseAudioContext,
  dest: AudioNode,
  trackId: AudioTrackId,
  noiseBuf: AudioBuffer,
  timelineStartSec: number,
  timelineEndSec: number,
  ctxZeroTime: number
) {
  if (trackId === 'none') return;

  const meta = BUILTIN_AUDIO_TRACKS.find((t) => t.id === trackId);
  const bpm = meta?.bpm || 120;
  const stepDur = 60 / bpm / 4; // 16th note duration in seconds

  const firstStep = Math.max(0, Math.floor(timelineStartSec / stepDur));
  const lastStep = Math.ceil(timelineEndSec / stepDur);

  for (let step = firstStep; step < lastStep; step++) {
    const stepTimeOnTimeline = step * stepDur;
    if (stepTimeOnTimeline < timelineStartSec - 0.005 || stepTimeOnTimeline >= timelineEndSec) {
      continue;
    }
    const when = ctxZeroTime + (stepTimeOnTimeline - timelineStartSec);
    const barStep = step % 16;
    const barIndex = Math.floor(step / 16) % 4;

    if (trackId === 'adrenaline') {
      // 132 BPM driving EDM/Motorsport
      if (barStep % 4 === 0) triggerKick(ctx, dest, when, 0.58);
      if (barStep === 4 || barStep === 12) triggerSnare(ctx, dest, noiseBuf, when, 0.28);
      if (barStep % 4 === 2) triggerHat(ctx, dest, noiseBuf, when, 0.16, 0.08);
      else if (barStep % 2 === 1) triggerHat(ctx, dest, noiseBuf, when, 0.07, 0.04);

      const bassRoot = [82.41, 98.0, 110.0, 123.47][barIndex]; // E2, G2, A2, B2
      if (barStep % 2 === 0) {
        triggerSynthNote(ctx, dest, when, bassRoot, stepDur * 1.6, 'sawtooth', 0.22, 950);
      }
      const arpNotes = [329.63, 392.0, 493.88, 659.25];
      if (barStep % 2 === 1) {
        triggerSynthNote(
          ctx,
          dest,
          when,
          arpNotes[(step + barIndex) % arpNotes.length],
          stepDur * 1.4,
          'triangle',
          0.13,
          2600
        );
      }
    } else if (trackId === 'synthwave') {
      // 114 BPM night synthwave
      if (barStep === 0 || barStep === 8 || barStep === 10) triggerKick(ctx, dest, when, 0.62);
      if (barStep === 4 || barStep === 12) triggerSnare(ctx, dest, noiseBuf, when, 0.36, 165);
      if (barStep % 2 === 0) triggerHat(ctx, dest, noiseBuf, when, 0.11, 0.05);

      const root = [110.0, 87.31, 130.81, 98.0][barIndex]; // A2, F2, C3, G2
      if (barStep % 2 === 0) {
        triggerSynthNote(ctx, dest, when, root, stepDur * 1.8, 'sawtooth', 0.21, 1100);
      }
      if (barStep === 0) {
        const chord = [root * 2, root * 2.5, root * 3];
        chord.forEach((f) =>
          triggerSynthNote(ctx, dest, when, f, stepDur * 14, 'sawtooth', 0.08, 1450)
        );
      }
    } else if (trackId === 'percussion') {
      // 126 BPM intense rally percussion
      if (barStep === 0 || barStep === 6 || barStep === 10) {
        triggerKick(ctx, dest, when, 0.65, 125, 44);
      }
      if (barStep === 2 || barStep === 8 || barStep === 14) {
        triggerTom(ctx, dest, when, barStep === 8 ? 95 : 120, 0.44);
      }
      if (barStep === 4 || barStep === 12 || barStep === 15) {
        triggerSnare(ctx, dest, noiseBuf, when, barStep === 15 ? 0.2 : 0.36, 210);
      }
      triggerHat(ctx, dest, noiseBuf, when, barStep % 2 === 0 ? 0.12 : 0.06, 0.04);

      if (barStep === 0 || barStep === 8) {
        const sub = [73.42, 73.42, 87.31, 65.41][barIndex];
        triggerSynthNote(ctx, dest, when, sub, stepDur * 5, 'triangle', 0.25, 420);
      }
    } else if (trackId === 'podium') {
      // 96 BPM uplifting epic victory
      if (barStep === 0 || barStep === 6 || barStep === 10) {
        triggerKick(ctx, dest, when, 0.56, 110, 46);
      }
      if (barStep === 4 || barStep === 12) {
        triggerSnare(ctx, dest, noiseBuf, when, 0.25, 175);
      }
      if (barStep % 4 === 2) triggerHat(ctx, dest, noiseBuf, when, 0.1, 0.06);

      const prog = [
        [130.81, 261.63, 329.63, 392.0], // C
        [98.0, 246.94, 293.66, 392.0], // G
        [110.0, 261.63, 329.63, 440.0], // Am
        [87.31, 220.0, 261.63, 349.23], // F
      ][barIndex];

      if (barStep === 0) {
        triggerSynthNote(ctx, dest, when, prog[0] * 0.5, stepDur * 14, 'triangle', 0.26, 520);
        prog.slice(1).forEach((f) =>
          triggerSynthNote(ctx, dest, when, f, stepDur * 14, 'sawtooth', 0.09, 1700)
        );
      }
      if (barStep === 0 || barStep === 6 || barStep === 12) {
        const lead = prog[1 + ((step / 2) % 3)];
        triggerSynthNote(ctx, dest, when, lead * 2, stepDur * 3.5, 'sine', 0.14, 3200);
      }
    } else if (trackId === 'apex') {
      // 92 BPM chill sporty lo-fi
      if (barStep === 0 || barStep === 7 || barStep === 10) {
        triggerKick(ctx, dest, when, 0.52, 105, 48);
      }
      if (barStep === 4 || barStep === 12) {
        triggerSnare(ctx, dest, noiseBuf, when, 0.2, 160);
      }
      if (barStep % 2 === 0) {
        triggerHat(ctx, dest, noiseBuf, when, 0.07, 0.035);
      }
      const chords = [
        [146.83, 261.63, 329.63, 349.23], // Dm7
        [98.0, 246.94, 293.66, 349.23], // G7
        [130.81, 246.94, 293.66, 392.0], // Cmaj7
        [110.0, 220.0, 277.18, 329.63], // A7
      ][barIndex];

      if (barStep === 0 || barStep === 10) {
        const dur = barStep === 0 ? stepDur * 9 : stepDur * 5.5;
        triggerSynthNote(ctx, dest, when, chords[0] * 0.5, dur, 'sine', 0.24, 480);
        chords.slice(1).forEach((f) =>
          triggerSynthNote(ctx, dest, when, f, dur, 'triangle', 0.085, 1150)
        );
      }
    }
  }
}

function scheduleCountdownSfx(
  ctx: BaseAudioContext,
  dest: AudioNode,
  timelineStartSec: number,
  timelineEndSec: number,
  ctxZeroTime: number
) {
  const beeps = [
    { t: 0.15, freq: 880, dur: 0.17, gain: 0.34 },
    { t: 0.75, freq: 880, dur: 0.17, gain: 0.34 },
    { t: 1.35, freq: 880, dur: 0.17, gain: 0.34 },
    { t: 1.95, freq: 1760, dur: 0.42, gain: 0.42 },
  ];

  for (const b of beeps) {
    if (b.t < timelineStartSec - 0.05 || b.t >= timelineEndSec) continue;
    const when = ctxZeroTime + Math.max(0, b.t - timelineStartSec);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(b.freq, when);

    g.gain.setValueAtTime(0.001, when);
    g.gain.linearRampToValueAtTime(b.gain, when + 0.01);
    g.gain.setValueAtTime(b.gain, when + b.dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.001, when + b.dur);

    osc.connect(g);
    g.connect(dest);
    osc.start(when);
    osc.stop(when + b.dur + 0.02);
  }
}

function scheduleEngineTurboSfx(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  hasCountdown: boolean,
  timelineStartSec: number,
  timelineEndSec: number,
  ctxZeroTime: number
) {
  const launchAnchor = hasCountdown ? 1.5 : 0.2;
  const totalLen = 3.6;
  if (timelineStartSec > launchAnchor + totalLen || timelineEndSec < launchAnchor) {
    return;
  }

  const startOffset = Math.max(0, timelineStartSec - launchAnchor);
  const when = ctxZeroTime + Math.max(0, launchAnchor - timelineStartSec);
  const remaining = Math.min(totalLen - startOffset, timelineEndSec - Math.max(timelineStartSec, launchAnchor));
  if (remaining <= 0.1) return;

  // Multi-oscillator rally engine growl
  const shaper = ctx.createWaveShaper();
  shaper.curve = createSoftClipCurve();

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.setValueAtTime(2.6, when);

  const engGain = ctx.createGain();

  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const oscSub = ctx.createOscillator();
  osc1.type = 'sawtooth';
  osc2.type = 'sawtooth';
  oscSub.type = 'triangle';

  // Pitch automation relative to launchAnchor
  const tAbs = (rel: number) => ctxZeroTime + (launchAnchor + rel - timelineStartSec);
  const setFreqCurve = (osc: OscillatorNode, mult: number) => {
    const points: Array<[number, number]> = [
      [0.0, 62],
      [0.45, 148],
      [0.65, 118],
      [1.55, 245],
      [1.72, 152],
      [3.15, 275],
      [3.6, 210],
    ];
    const firstValid = points.find(([r]) => r >= startOffset) || points[points.length - 1];
    osc.frequency.setValueAtTime(firstValid[1] * mult, when);
    for (const [r, hz] of points) {
      if (r > startOffset && r < startOffset + remaining) {
        osc.frequency.linearRampToValueAtTime(hz * mult, tAbs(r));
      }
    }
  };

  setFreqCurve(osc1, 1);
  setFreqCurve(osc2, 1.505);
  setFreqCurve(oscSub, 0.5);

  lp.frequency.setValueAtTime(520, when);
  if (startOffset < 1.55) {
    lp.frequency.linearRampToValueAtTime(1650, tAbs(Math.min(1.55, startOffset + remaining)));
  }

  engGain.gain.setValueAtTime(0.001, when);
  engGain.gain.linearRampToValueAtTime(0.32, when + 0.18);
  engGain.gain.setValueAtTime(0.34, when + Math.max(0.2, remaining - 0.6));
  engGain.gain.exponentialRampToValueAtTime(0.001, when + remaining);

  osc1.connect(shaper);
  osc2.connect(shaper);
  oscSub.connect(shaper);
  shaper.connect(lp);
  lp.connect(engGain);
  engGain.connect(dest);

  osc1.start(when);
  osc2.start(when);
  oscSub.start(when);
  osc1.stop(when + remaining + 0.03);
  osc2.stop(when + remaining + 0.03);
  oscSub.stop(when + remaining + 0.03);

  // Turbocharger whistle + blow-off valve flutter at gear shift (rel ~ 1.58s)
  if (startOffset < 1.6) {
    const spoolStart = Math.max(when, tAbs(0.55));
    const spoolEnd = Math.min(when + remaining, tAbs(1.62));
    if (spoolEnd > spoolStart + 0.1) {
      const turboOsc = ctx.createOscillator();
      const tGain = ctx.createGain();
      turboOsc.type = 'sine';
      turboOsc.frequency.setValueAtTime(1950, spoolStart);
      turboOsc.frequency.exponentialRampToValueAtTime(4600, spoolEnd);

      tGain.gain.setValueAtTime(0.001, spoolStart);
      tGain.gain.linearRampToValueAtTime(0.08, spoolEnd - 0.05);
      tGain.gain.exponentialRampToValueAtTime(0.001, spoolEnd);

      turboOsc.connect(tGain);
      tGain.connect(dest);
      turboOsc.start(spoolStart);
      turboOsc.stop(spoolEnd + 0.02);
    }

    // Blow-off flutter bursts
    [1.56, 1.63, 1.70].forEach((rel, idx) => {
      if (rel >= startOffset && rel < startOffset + remaining) {
        const bw = tAbs(rel);
        const src = ctx.createBufferSource();
        src.buffer = noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(3200 - idx * 450, bw);
        bp.Q.setValueAtTime(3.5, bw);

        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.24 * Math.pow(0.7, idx), bw);
        bg.gain.exponentialRampToValueAtTime(0.001, bw + 0.08);

        src.connect(bp);
        bp.connect(bg);
        bg.connect(dest);
        src.start(bw);
        src.stop(bw + 0.09);
      }
    });
  }
}

export function scheduleStudioAudioGraph(
  ctx: BaseAudioContext,
  dest: AudioNode,
  config: Pick<AudioConfig, 'trackId' | 'countdownSfx' | 'engineTurboSfx' | 'musicVolume'>,
  timelineStartSec: number,
  timelineEndSec: number,
  ctxZeroTime: number
) {
  const vol = Math.max(0, Math.min(1, config.musicVolume));
  if (vol <= 0.005) return;

  const master = ctx.createGain();
  master.gain.setValueAtTime(vol, ctxZeroTime);
  master.connect(dest);

  const noiseBuf = createNoiseBuffer(ctx, 1.5);

  if (config.trackId !== 'none') {
    scheduleMusicTrack(ctx, master, config.trackId, noiseBuf, timelineStartSec, timelineEndSec, ctxZeroTime);
  }
  if (config.countdownSfx) {
    scheduleCountdownSfx(ctx, master, timelineStartSec, timelineEndSec, ctxZeroTime);
  }
  if (config.engineTurboSfx) {
    scheduleEngineTurboSfx(
      ctx,
      master,
      noiseBuf,
      config.countdownSfx,
      timelineStartSec,
      timelineEndSec,
      ctxZeroTime
    );
  }
}

export async function renderMixedAudioBuffer(
  audioConfig: AudioConfig,
  durationSec: number,
  videoSrc: string | null,
  hasVideoMedia: boolean
): Promise<AudioBuffer | null> {
  const needsSynth =
    audioConfig.musicVolume > 0.005 &&
    (audioConfig.trackId !== 'none' || audioConfig.countdownSfx || audioConfig.engineTurboSfx);

  let decodedVideoBuffer: AudioBuffer | null = null;
  if (hasVideoMedia && videoSrc && audioConfig.videoVolume > 0.005) {
    let tempCtx: AudioContext | null = null;
    try {
      const res = await fetch(videoSrc);
      const raw = await res.arrayBuffer();
      tempCtx = new AudioContext();
      decodedVideoBuffer = await tempCtx.decodeAudioData(raw);
    } catch {
      decodedVideoBuffer = null;
    } finally {
      if (tempCtx) {
        await tempCtx.close().catch(() => undefined);
      }
    }
  }

  if (!needsSynth && !decodedVideoBuffer) {
    return null;
  }

  const sampleRate = decodedVideoBuffer?.sampleRate || 44100;
  const totalSamples = Math.max(1, Math.ceil(durationSec * sampleRate));
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate);

  const compressor = offline.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-6, 0);
  compressor.ratio.setValueAtTime(4, 0);
  compressor.connect(offline.destination);

  // 1. Original video audio looped to cover durationSec
  if (decodedVideoBuffer && audioConfig.videoVolume > 0.005) {
    const vGain = offline.createGain();
    vGain.gain.setValueAtTime(audioConfig.videoVolume, 0);
    vGain.connect(compressor);

    const clipDur = Math.max(0.1, decodedVideoBuffer.duration);
    for (let t = 0; t < durationSec; t += clipDur) {
      const src = offline.createBufferSource();
      src.buffer = decodedVideoBuffer;
      src.connect(vGain);
      src.start(t);
    }
  }

  // 2. Synthesized soundtrack + rally SFX
  if (needsSynth) {
    scheduleStudioAudioGraph(offline, compressor, audioConfig, 0, durationSec, 0);
  }

  return await offline.startRendering();
}

// Live preview & timeline playback controller
export class LiveAudioController {
  private ctx: AudioContext | null = null;
  private activeGain: GainNode | null = null;
  private previewTimer: number | null = null;

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  stop() {
    if (this.previewTimer !== null) {
      window.clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    if (this.activeGain && this.ctx) {
      try {
        this.activeGain.disconnect();
      } catch {
        // ignore
      }
      this.activeGain = null;
    }
    // Recreating context cleanly cancels all scheduled Web Audio nodes
    if (this.ctx && this.ctx.state !== 'closed') {
      const old = this.ctx;
      this.ctx = null;
      old.close().catch(() => undefined);
    }
  }

  startTimeline(
    config: AudioConfig,
    startTimeSec: number,
    durationSec: number,
    muted: boolean
  ) {
    this.stop();
    if (muted || config.musicVolume <= 0.005) return;
    if (config.trackId === 'none' && !config.countdownSfx && !config.engineTurboSfx) return;

    const ctx = this.ensureContext();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(1, ctx.currentTime);
    gain.connect(ctx.destination);
    this.activeGain = gain;

    scheduleStudioAudioGraph(
      ctx,
      gain,
      config,
      startTimeSec,
      durationSec,
      ctx.currentTime + 0.02
    );
  }

  previewTrack(trackId: AudioTrackId, volume: number, onEnded?: () => void) {
    this.stop();
    if (trackId === 'none') {
      onEnded?.();
      return;
    }
    const ctx = this.ensureContext();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(1, ctx.currentTime);
    gain.connect(ctx.destination);
    this.activeGain = gain;

    const previewDur = 8;
    scheduleStudioAudioGraph(
      ctx,
      gain,
      {
        trackId,
        countdownSfx: false,
        engineTurboSfx: false,
        musicVolume: Math.max(0.25, volume),
      },
      0,
      previewDur,
      ctx.currentTime + 0.02
    );

    this.previewTimer = window.setTimeout(() => {
      this.stop();
      onEnded?.();
    }, previewDur * 1000);
  }

  previewSfx(type: 'countdown' | 'engine', volume: number) {
    this.stop();
    const ctx = this.ensureContext();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(1, ctx.currentTime);
    gain.connect(ctx.destination);
    this.activeGain = gain;

    scheduleStudioAudioGraph(
      ctx,
      gain,
      {
        trackId: 'none',
        countdownSfx: type === 'countdown',
        engineTurboSfx: type === 'engine',
        musicVolume: Math.max(0.35, volume),
      },
      0,
      5.5,
      ctx.currentTime + 0.02
    );

    this.previewTimer = window.setTimeout(() => {
      this.stop();
    }, 5600);
  }
}

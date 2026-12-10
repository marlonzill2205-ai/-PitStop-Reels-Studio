const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');

// Force full GPU hardware acceleration & keep Canvas/WebGL pipeline active at 100% speed
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

let mainWindow = null;
let cachedFfmpegPath;
let cachedHardwareEncoder = null;
let activeFfmpegJob = null;
let activeYoutubeOAuthServer = null;
let activeYoutubeUploadState = null;

function resolveFfmpegPath() {
  if (cachedFfmpegPath !== undefined) return cachedFfmpegPath;

  const binName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const candidates = [];

  try {
    const raw = require('ffmpeg-static');
    if (typeof raw === 'string' && raw.length > 0) {
      candidates.push(raw.replace(/app\.asar([\\/])/g, 'app.asar.unpacked$1'));
      candidates.push(raw);
    }
  } catch {
    // ffmpeg-static not resolved via require
  }

  if (process.resourcesPath) {
    candidates.push(
      path.join(
        process.resourcesPath,
        'app.asar.unpacked',
        'node_modules',
        'ffmpeg-static',
        binName
      )
    );
    candidates.push(path.join(process.resourcesPath, 'ffmpeg-static', binName));
  }

  candidates.push(path.join(__dirname, '..', 'node_modules', 'ffmpeg-static', binName));

  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) {
        cachedFfmpegPath = candidate;
        return cachedFfmpegPath;
      }
    } catch {
      // continue checking next candidate
    }
  }

  cachedFfmpegPath = null;
  return null;
}

function testEncoderAvailable(ffmpegPath, codecName) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    try {
      const child = spawn(
        ffmpegPath,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          'color=c=black:s=256x256:d=0.04',
          '-frames:v',
          '1',
          '-c:v',
          codecName,
          '-f',
          'null',
          '-',
        ],
        { shell: false, windowsHide: true }
      );

      const timer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        finish(false);
      }, 4500);

      child.on('error', () => {
        clearTimeout(timer);
        finish(false);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        finish(code === 0);
      });
    } catch {
      finish(false);
    }
  });
}

async function detectHardwareVideoEncoder(ffmpegPath) {
  if (cachedHardwareEncoder) return cachedHardwareEncoder;

  const candidates = [
    {
      codec: 'h264_nvenc',
      label: 'NVIDIA NVENC (GPU)',
      args: ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '20', '-pix_fmt', 'yuv420p'],
    },
    {
      codec: 'h264_qsv',
      label: 'Intel QuickSync (GPU)',
      args: ['-c:v', 'h264_qsv', '-preset', 'faster', '-global_quality', '20', '-pix_fmt', 'yuv420p'],
    },
    {
      codec: 'h264_amf',
      label: 'AMD AMF (GPU)',
      args: [
        '-c:v',
        'h264_amf',
        '-quality',
        'balanced',
        '-rc',
        'cqp',
        '-qp_i',
        '20',
        '-qp_p',
        '20',
        '-pix_fmt',
        'yuv420p',
      ],
    },
  ];

  for (const cand of candidates) {
    const ok = await testEncoderAvailable(ffmpegPath, cand.codec);
    if (ok) {
      cachedHardwareEncoder = cand;
      return cachedHardwareEncoder;
    }
  }

  cachedHardwareEncoder = {
    codec: 'libx264',
    label: 'x264 Rápido (CPU)',
    args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p'],
  };
  return cachedHardwareEncoder;
}

function probeVideoWithFfmpeg(ffmpegPath, filePath) {
  return new Promise((resolve) => {
    let stderr = '';
    let settled = false;
    const finish = (info) => {
      if (settled) return;
      settled = true;
      resolve(info);
    };

    try {
      const child = spawn(ffmpegPath, ['-hide_banner', '-i', filePath], {
        shell: false,
        windowsHide: true,
      });

      const timer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        finish(null);
      }, 8000);

      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
      });

      child.on('error', () => {
        clearTimeout(timer);
        finish(null);
      });

      child.on('close', () => {
        clearTimeout(timer);
        const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
        const durationSec = durMatch
          ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
          : 0;

        const vidMatch = stderr.match(
          /Stream\s+#\d+:\d+[^:]*:\s*Video:[^\r\n]*?\b(\d{3,5})x(\d{3,5})\b([^\r\n]*)/i
        );
        if (!vidMatch) {
          finish(null);
          return;
        }
        const width = Number(vidMatch[1]);
        const height = Number(vidMatch[2]);
        const rest = vidMatch[3] || '';
        const fpsMatch = rest.match(/(\d+(?:\.\d+)?)\s*(?:fps|tbr)/i);
        const fps = fpsMatch ? Number(fpsMatch[1]) : 30;
        const audioMatch = stderr.match(/Stream\s+#\d+:\d+[^:]*:\s*Audio:\s*([a-zA-Z0-9_]+)/i);
        const hasAudio = Boolean(audioMatch);
        const audioCodec = audioMatch ? audioMatch[1].toLowerCase() : '';

        finish({
          width,
          height,
          fps: Number.isFinite(fps) && fps > 0 ? fps : 30,
          durationSec: Number.isFinite(durationSec) ? durationSec : 0,
          hasAudio,
          audioCodec,
        });
      });
    } catch {
      finish(null);
    }
  });
}

function cleanupActiveJob(unlinkOutput) {
  const job = activeFfmpegJob;
  if (!job) return;
  activeFfmpegJob = null;

  try {
    if (job.proc && !job.proc.killed) {
      try {
        job.proc.stdin.destroy();
      } catch {
        // ignore
      }
      job.proc.kill('SIGKILL');
    }
  } catch {
    // ignore
  }

  if (unlinkOutput && job.outputPath) {
    try {
      if (fs.existsSync(job.outputPath)) {
        fs.unlinkSync(job.outputPath);
      }
    } catch {
      // ignore
    }
  }
}

function buildVoiceAudioFilterChain(voiceFilter) {
  if (voiceFilter === 'balanced') {
    return 'highpass=f=180,equalizer=f=320:t=q:w=1.2:g=-4,equalizer=f=2400:t=q:w=1.1:g=5,acompressor=threshold=-20dB:ratio=3:attack=10:release=120,alimiter=limit=0.95';
  }
  if (voiceFilter === 'voice-focus') {
    return 'highpass=f=300,lowpass=f=4800,equalizer=f=450:t=q:w=1.0:g=-8,equalizer=f=2200:t=q:w=1.0:g=8,afftdn=nf=-22,acompressor=threshold=-24dB:ratio=4:attack=5:release=100,alimiter=limit=0.95';
  }
  return '';
}

function buildVisualFilterSteps(
  visualFilter,
  filterIntensity,
  brightness,
  contrast,
  saturation = 1,
  temperature = 0
) {
  const steps = [];
  const i = Math.max(0, Math.min(1, Number(filterIntensity ?? 1)));
  let b = brightness;
  let c = contrast;
  let sat = 1;

  if (i > 0.005) {
    switch (visualFilter) {
      case 'hdr-parabrisa': {
        // Recover bright windshield highlights while lifting dark interior shadows
        const y0 = (0.06 * i).toFixed(3);
        const y1 = (0.22 + 0.10 * i).toFixed(3);
        const y2 = (0.50 + 0.04 * i).toFixed(3);
        const y3 = (0.78 - 0.03 * i).toFixed(3);
        const y4 = (1.0 - 0.06 * i).toFixed(3);
        steps.push(`curves=all='0/${y0} 0.22/${y1} 0.50/${y2} 0.78/${y3} 1/${y4}'`);
        b += 0.04 * i;
        c -= 0.04 * i;
        sat += 0.22 * i;
        break;
      }
      case 'wrc-dust':
        c += 0.18 * i;
        sat += 0.28 * i;
        break;
      case 'asfalto-noturno':
        b -= 0.08 * i;
        c += 0.22 * i;
        sat -= 0.14 * i;
        break;
      case 'grupo-b-80s':
        b += 0.04 * i;
        c -= 0.06 * i;
        sat -= 0.15 * i;
        break;
      case 'color-splash':
      case 'noir':
        sat = Math.max(0, 1 - i);
        c += (visualFilter === 'noir' ? 0.45 : 0.30) * i;
        break;
      case 'hdr-adrenalina':
        c += 0.28 * i;
        sat += 0.52 * i;
        b += 0.03 * i;
        break;
      case 'golden-hour':
        sat += 0.25 * i;
        c += 0.08 * i;
        break;
      case 'teal-orange':
        c += 0.22 * i;
        sat += 0.25 * i;
        break;
      case 'serra-neblina':
        sat -= 0.26 * i;
        c -= 0.10 * i;
        b += 0.06 * i;
        break;
      default:
        break;
    }
  }

  const userSat = Math.max(0.2, Math.min(2, Number(saturation ?? 1)));
  sat = sat * userSat;

  if (Math.abs(b - 1) >= 0.01 || Math.abs(c - 1) >= 0.01 || Math.abs(sat - 1) >= 0.01) {
    const bVal = ((b - 1) * 0.35).toFixed(3);
    steps.push(
      `eq=brightness=${bVal}:contrast=${Math.max(0.2, c).toFixed(3)}:saturation=${Math.max(
        0,
        sat
      ).toFixed(3)}`
    );
  }

  const tempVal = Math.max(-1, Math.min(1, Number(temperature ?? 0) / 100));
  if (Math.abs(tempVal) >= 0.02) {
    const rShift = (tempVal * 0.14).toFixed(3);
    const bShift = (-tempVal * 0.14).toFixed(3);
    steps.push(`colorbalance=rm=${rShift}:bm=${bShift}:rh=${rShift}:bh=${bShift}`);
  }
  return steps;
}

ipcMain.handle('pitstop:check-ffmpeg', async () => {
  const ffmpegPath = resolveFfmpegPath();
  return {
    available: Boolean(ffmpegPath),
    ffmpegPath,
  };
});

ipcMain.handle('pitstop:choose-save-video', async (_event, defaultName) => {
  const res = await dialog.showSaveDialog(mainWindow || undefined, {
    title: 'Salvar Vídeo Exportado (MP4)',
    defaultPath: typeof defaultName === 'string' && defaultName ? defaultName : 'pitstop-video.mp4',
    filters: [{ name: 'Vídeo MP4 (H.264/AAC)', extensions: ['mp4'] }],
  });
  if (res.canceled || !res.filePath) {
    return null;
  }
  return res.filePath;
});

ipcMain.handle('pitstop:get-temp-video-path', async (_event, defaultName) => {
  const safeBase =
    typeof defaultName === 'string' && defaultName
      ? path.basename(defaultName).replace(/[^a-zA-Z0-9._-]/g, '_')
      : `pitstop-yt-${Date.now()}.mp4`;
  const dir = app.getPath('temp') || os.tmpdir();
  return path.join(dir, `pitstop-${Date.now()}-${safeBase}`);
});

ipcMain.handle('pitstop:open-external', async (_event, targetUrl) => {
  if (
    typeof targetUrl === 'string' &&
    (targetUrl.startsWith('https://') || targetUrl.startsWith('http://'))
  ) {
    await shell.openExternal(targetUrl);
    return true;
  }
  return false;
});

ipcMain.handle('pitstop:probe-video', async (_event, filePath) => {
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath || typeof filePath !== 'string' || !fs.existsSync(filePath)) {
    return null;
  }
  return await probeVideoWithFfmpeg(ffmpegPath, filePath);
});

function buildEncoderBitrateArgs(encoder, targetBitrateBps) {
  const bps = Number(targetBitrateBps);
  if (!Number.isFinite(bps) || bps <= 0) {
    return encoder.args;
  }
  const kbps = Math.max(800, Math.round(bps / 1000));
  const maxrate = `${Math.round(kbps * 1.25)}k`;
  const bufsize = `${Math.round(kbps * 2)}k`;

  if (encoder.codec === 'h264_nvenc') {
    return [
      '-c:v',
      'h264_nvenc',
      '-preset',
      'p4',
      '-rc',
      'vbr',
      '-cq',
      bps <= 8_000_000 ? '21' : '19',
      '-b:v',
      `${kbps}k`,
      '-maxrate',
      maxrate,
      '-bufsize',
      bufsize,
      '-pix_fmt',
      'yuv420p',
    ];
  }
  if (encoder.codec === 'h264_qsv') {
    return [
      '-c:v',
      'h264_qsv',
      '-preset',
      'faster',
      '-global_quality',
      bps <= 8_000_000 ? '21' : '19',
      '-b:v',
      `${kbps}k`,
      '-maxrate',
      maxrate,
      '-bufsize',
      bufsize,
      '-pix_fmt',
      'yuv420p',
    ];
  }
  if (encoder.codec === 'h264_amf') {
    return [
      '-c:v',
      'h264_amf',
      '-quality',
      'balanced',
      '-rc',
      'vbr_peak',
      '-b:v',
      `${kbps}k`,
      '-maxrate',
      maxrate,
      '-bufsize',
      bufsize,
      '-pix_fmt',
      'yuv420p',
    ];
  }
  return [
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    bps <= 8_000_000 ? '22' : '19',
    '-b:v',
    `${kbps}k`,
    '-maxrate',
    maxrate,
    '-bufsize',
    bufsize,
    '-pix_fmt',
    'yuv420p',
  ];
}

async function handleExportVideoNative(_event, config) {
  cleanupActiveJob(false);

  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath) {
    return {
      ok: false,
      encoder: 'none',
      encoderLabel: 'Indisponível',
      error: 'Binário FFmpeg não encontrado no pacote.',
    };
  }

  const pipeOnly = Boolean(config && config.pipeOnly);
  const hasDiskInput = Boolean(
    config &&
      typeof config.inputPath === 'string' &&
      config.inputPath.length > 0 &&
      fs.existsSync(config.inputPath)
  );

  if (!pipeOnly && !hasDiskInput) {
    return {
      ok: false,
      encoder: 'none',
      encoderLabel: 'Indisponível',
      error: 'Arquivo de vídeo original não encontrado no disco.',
    };
  }

  if (typeof config.outputPath !== 'string' || config.outputPath.length === 0) {
    return {
      ok: false,
      encoder: 'none',
      encoderLabel: 'Indisponível',
      error: 'Caminho de destino inválido.',
    };
  }

  const encoder = await detectHardwareVideoEncoder(ffmpegPath);
  const hudW = Math.max(2, Math.round(config.hudWidth || 1920));
  const hudH = Math.max(2, Math.round(config.hudHeight || 1080));
  const hudFps = Math.max(1, Math.min(60, Math.round(config.hudFps || 30)));
  const outFps = Math.max(24, Math.min(60, Math.round(config.outputFps || hudFps)));
  const outW = Math.max(2, Math.round((config.outputWidth || 1920) / 2) * 2);
  const outH = Math.max(2, Math.round((config.outputHeight || 1080) / 2) * 2);
  const trimStartSec = Math.max(0, Number(config.trimStartSec || 0));
  const durationSec = Math.max(0.2, Number(config.durationSec || 1));
  const clipVolume = Math.max(0, Math.min(2.5, Number(config.clipVolume ?? 1)));
  const clipSpeed = Math.max(0.5, Math.min(2, Number(config.clipSpeed ?? 1)));
  const hasSpeedChange = Math.abs(clipSpeed - 1) >= 0.01;
  const zoom = Math.max(1, Math.min(3, Number(config.zoom ?? 1)));
  const panX = Math.max(-1.25, Math.min(1.25, Number(config.panX ?? 0)));
  const panY = Math.max(-1.25, Math.min(1.25, Number(config.panY ?? 0)));
  const brightness = Math.max(0.5, Math.min(1.5, Number(config.brightness ?? 1)));
  const contrast = Math.max(0.5, Math.min(1.5, Number(config.contrast ?? 1)));
  const saturation = Math.max(0.5, Math.min(1.5, Number(config.saturation ?? 1)));
  const temperature = Math.max(-100, Math.min(100, Number(config.temperature ?? 0)));
  const voiceFilter = config.voiceFilter || 'original';
  const hasAudio = Boolean(config.hasAudio);
  const srcAudioCodec = String(config.audioCodec || '').toLowerCase();
  const soundtrackPath =
    typeof config.soundtrackPath === 'string' &&
    config.soundtrackPath.length > 0 &&
    fs.existsSync(config.soundtrackPath)
      ? config.soundtrackPath
      : null;
  const soundtrackVol = Math.max(0, Math.min(1, Number(config.soundtrackVolume ?? 0.65)));
  const soundtrackOffset = Math.max(0, Number(config.soundtrackOffsetSec || 0));

  const useSoundtrack = Boolean(soundtrackPath && soundtrackVol > 0.005);
  const useClipAudio = hasDiskInput && hasAudio && clipVolume >= 0.01;
  const voiceAf = buildVoiceAudioFilterChain(voiceFilter);

  const clipAudioSteps = [];
  if (hasSpeedChange) {
    clipAudioSteps.push(`atempo=${clipSpeed.toFixed(3)}`);
  }
  if (voiceAf) {
    clipAudioSteps.push(voiceAf);
  }
  if (Math.abs(clipVolume - 1) >= 0.02) {
    clipAudioSteps.push(`volume=${clipVolume.toFixed(3)}`);
    if (clipVolume > 1.02) {
      clipAudioSteps.push('alimiter=limit=0.98');
    }
  }

  const args = ['-y', '-hide_banner', '-loglevel', 'error'];
  if (!pipeOnly) {
    args.push('-hwaccel', 'auto');
  }

  let clipAudioInputIdx = -1;
  let soundtrackInputIdx = -1;
  let videoFilter = '';

  if (pipeOnly) {
    args.push(
      '-f',
      'rawvideo',
      '-pixel_format',
      'rgba',
      '-video_size',
      `${hudW}x${hudH}`,
      '-framerate',
      String(hudFps),
      '-i',
      'pipe:0'
    );
    let nextIdx = 1;
    if (useClipAudio) {
      if (trimStartSec > 0.01) {
        args.push('-ss', trimStartSec.toFixed(3));
      }
      args.push('-i', config.inputPath);
      clipAudioInputIdx = nextIdx++;
    }
    if (useSoundtrack) {
      if (soundtrackOffset > 0.01) {
        args.push('-ss', soundtrackOffset.toFixed(3));
      }
      args.push('-stream_loop', '-1', '-i', soundtrackPath);
      soundtrackInputIdx = nextIdx++;
    }
    if (hudW !== outW || hudH !== outH) {
      videoFilter = `[0:v]scale=${outW}:${outH}:flags=lanczos[vout]`;
    } else {
      videoFilter = `[0:v]null[vout]`;
    }
  } else {
    if (trimStartSec > 0.01) {
      args.push('-ss', trimStartSec.toFixed(3));
    }
    args.push('-i', config.inputPath);
    clipAudioInputIdx = 0;

    args.push(
      '-f',
      'rawvideo',
      '-pixel_format',
      'rgba',
      '-video_size',
      `${hudW}x${hudH}`,
      '-framerate',
      String(hudFps),
      '-i',
      'pipe:0'
    );

    if (useSoundtrack) {
      if (soundtrackOffset > 0.01) {
        args.push('-ss', soundtrackOffset.toFixed(3));
      }
      args.push('-stream_loop', '-1', '-i', soundtrackPath);
      soundtrackInputIdx = 2;
    }

    // Build [0:v] filter chain cleanly (cover crop / zoom / pan / brightness-contrast / speed)
    const srcW = Math.round(config.sourceWidth || outW);
    const srcH = Math.round(config.sourceHeight || outH);
    const hasZoomOrPan = zoom > 1.005 || Math.abs(panX) > 0.01 || Math.abs(panY) > 0.01;
    const needsRescale =
      config.needsCoverCrop ||
      hasZoomOrPan ||
      (srcW > 0 && srcH > 0 && (srcW !== outW || srcH !== outH));

    const bgSteps = [];
    if (hasZoomOrPan) {
      const baseScale = Math.max(outW / Math.max(1, srcW), outH / Math.max(1, srcH));
      const drawW = Math.max(outW, Math.round((srcW * baseScale * zoom) / 2) * 2);
      const drawH = Math.max(outH, Math.round((srcH * baseScale * zoom) / 2) * 2);
      const extraW = Math.max(0, (drawW - outW) / 2);
      const extraH = Math.max(0, (drawH - outH) / 2);
      const maxPanX = Math.max(extraW, outW * 0.25 * (zoom - 1 + 0.25));
      const maxPanY = Math.max(extraH, outH * 0.25 * (zoom - 1 + 0.25));
      const rawCropX = Math.round((drawW - outW) / 2 - panX * maxPanX);
      const rawCropY = Math.round((drawH - outH) / 2 - panY * maxPanY);
      const cropX = Math.max(0, Math.min(drawW - outW, rawCropX));
      const cropY = Math.max(0, Math.min(drawH - outH, rawCropY));
      bgSteps.push(`scale=${drawW}:${drawH}:flags=lanczos`);
      bgSteps.push(`crop=${outW}:${outH}:${cropX}:${cropY}`);
    } else if (needsRescale) {
      bgSteps.push(`scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos`);
      bgSteps.push(`crop=${outW}:${outH}`);
    }

    const visualFilterSteps = buildVisualFilterSteps(
      config.visualFilter || 'original',
      config.filterIntensity ?? 1,
      brightness,
      contrast,
      saturation,
      temperature
    );
    if (visualFilterSteps.length > 0) {
      bgSteps.push(...visualFilterSteps);
    }

    if (hasSpeedChange) {
      bgSteps.push(`setpts=${(1 / clipSpeed).toFixed(5)}*PTS`);
    }

    const hudInputLabel =
      hudW !== outW || hudH !== outH
        ? `[1:v]scale=${outW}:${outH}:flags=lanczos[hud];`
        : '';
    const hudOverlayInput = hudInputLabel ? '[hud]' : '[1:v]';

    if (bgSteps.length > 0) {
      videoFilter = `[0:v]${bgSteps.join(',')}[bg];${hudInputLabel}[bg]${hudOverlayInput}overlay=0:0:shortest=1:format=auto[vout]`;
    } else {
      videoFilter = `${hudInputLabel}[0:v]${hudOverlayInput}overlay=0:0:shortest=1:format=auto[vout]`;
    }
  }

  if (useSoundtrack && useClipAudio && clipAudioInputIdx >= 0 && soundtrackInputIdx >= 0) {
    const a0Chain = clipAudioSteps.length > 0 ? clipAudioSteps.join(',') : 'anull';
    args.push(
      '-filter_complex',
      `${videoFilter};[${clipAudioInputIdx}:a]${a0Chain}[a0];[${soundtrackInputIdx}:a]volume=${soundtrackVol.toFixed(
        3
      )}[a2];[a0][a2]amix=inputs=2:duration=first:dropout_transition=0[aout]`,
      '-map',
      '[vout]',
      '-map',
      '[aout]',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2'
    );
  } else if (useSoundtrack && soundtrackInputIdx >= 0) {
    args.push(
      '-filter_complex',
      videoFilter,
      '-map',
      '[vout]',
      '-map',
      `${soundtrackInputIdx}:a`,
      '-af',
      `volume=${soundtrackVol.toFixed(3)}`,
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-shortest'
    );
  } else if (useClipAudio && clipAudioInputIdx >= 0) {
    const canCopyAac = srcAudioCodec === 'aac' && clipAudioSteps.length === 0 && !pipeOnly;
    if (canCopyAac) {
      args.push(
        '-filter_complex',
        videoFilter,
        '-map',
        '[vout]',
        '-map',
        `${clipAudioInputIdx}:a?`,
        '-c:a',
        'copy'
      );
    } else {
      args.push('-filter_complex', videoFilter, '-map', '[vout]', '-map', `${clipAudioInputIdx}:a?`);
      if (clipAudioSteps.length > 0) {
        args.push('-af', clipAudioSteps.join(','));
      }
      args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
    }
  } else {
    args.push('-filter_complex', videoFilter, '-map', '[vout]', '-an');
  }

  args.push(
    ...buildEncoderBitrateArgs(encoder, config.targetBitrateBps),
    '-r',
    String(outFps),
    '-t',
    durationSec.toFixed(3),
    '-movflags',
    '+faststart',
    config.outputPath
  );

  try {
    const proc = spawn(ffmpegPath, args, {
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'pipe'],
    });

    const job = {
      proc,
      outputPath: config.outputPath,
      stderr: '',
      closed: false,
      exitCode: null,
      closePromise: null,
      spawnError: null,
    };

    job.closePromise = new Promise((resolve) => {
      proc.on('close', (code) => {
        job.closed = true;
        job.exitCode = code;
        resolve(code);
      });
    });

    proc.stderr.on('data', (chunk) => {
      job.stderr = (job.stderr + chunk.toString('utf8')).slice(-4000);
    });

    proc.on('error', (err) => {
      job.spawnError = err;
    });

    proc.stdin.on('error', () => {
      // Ignore EPIPE when ffmpeg exits early; closePromise / exitCode reports status
    });

    activeFfmpegJob = job;

    return {
      ok: true,
      encoder: encoder.codec,
      encoderLabel: encoder.label,
    };
  } catch (err) {
    return {
      ok: false,
      encoder: encoder.codec,
      encoderLabel: encoder.label,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

ipcMain.handle('export-video-native', handleExportVideoNative);
ipcMain.handle('pitstop:ffmpeg-start', handleExportVideoNative);

ipcMain.handle('pitstop:ffmpeg-frame', async (_event, rgbaBytes) => {
  const job = activeFfmpegJob;
  if (!job || job.closed || job.spawnError || !job.proc.stdin.writable) {
    return false;
  }

  const buf = Buffer.isBuffer(rgbaBytes)
    ? rgbaBytes
    : Buffer.from(rgbaBytes.buffer, rgbaBytes.byteOffset, rgbaBytes.byteLength);

  const ok = job.proc.stdin.write(buf);
  if (ok) {
    return true;
  }

  return await new Promise((resolve) => {
    const cleanup = () => {
      job.proc.stdin.removeListener('drain', onDrain);
      job.proc.stdin.removeListener('close', onFail);
      job.proc.stdin.removeListener('error', onFail);
      job.proc.removeListener('close', onFail);
    };
    const onDrain = () => {
      cleanup();
      resolve(true);
    };
    const onFail = () => {
      cleanup();
      resolve(false);
    };
    job.proc.stdin.once('drain', onDrain);
    job.proc.stdin.once('close', onFail);
    job.proc.stdin.once('error', onFail);
    job.proc.once('close', onFail);
  });
});

ipcMain.handle('pitstop:ffmpeg-finish', async () => {
  const job = activeFfmpegJob;
  if (!job) {
    return { ok: false, sizeBytes: 0, outputPath: '', error: 'Nenhum processo FFmpeg ativo.' };
  }

  try {
    if (job.proc.stdin.writable) {
      job.proc.stdin.end();
    }
    const code = await job.closePromise;
    activeFfmpegJob = null;

    if (job.spawnError || code !== 0) {
      return {
        ok: false,
        sizeBytes: 0,
        outputPath: job.outputPath,
        error:
          job.stderr.trim() ||
          (job.spawnError ? job.spawnError.message : `FFmpeg encerrou com código ${code}.`),
      };
    }

    let sizeBytes = 0;
    try {
      sizeBytes = fs.statSync(job.outputPath).size;
    } catch {
      sizeBytes = 0;
    }

    return {
      ok: sizeBytes > 0,
      sizeBytes,
      outputPath: job.outputPath,
      error: sizeBytes > 0 ? undefined : 'Arquivo MP4 gerado vazio.',
    };
  } catch (err) {
    activeFfmpegJob = null;
    return {
      ok: false,
      sizeBytes: 0,
      outputPath: job.outputPath,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

ipcMain.handle('pitstop:ffmpeg-abort', async () => {
  cleanupActiveJob(true);
});

// === YOUTUBE DATA API v3: NATIVE DESKTOP OAUTH 2.0 (LOOPBACK) + 8MB RESUMABLE UPLOAD ===
function httpsRequestAsync(urlString, options, bodyBufferOrString) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlString);
    const req = https.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: options.method || 'GET',
        headers: options.headers || {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const rawBody = Buffer.concat(chunks).toString('utf8');
          resolve({
            statusCode: res.statusCode || 0,
            headers: res.headers,
            body: rawBody,
          });
        });
      }
    );

    if (options.signal) {
      if (options.signal.aborted) {
        req.destroy(new Error('Operação cancelada.'));
        return;
      }
      const onAbort = () => req.destroy(new Error('Operação cancelada.'));
      options.signal.addEventListener('abort', onAbort, { once: true });
      req.on('close', () => options.signal.removeEventListener('abort', onAbort));
    }

    req.on('error', (err) => reject(err));
    if (bodyBufferOrString) {
      req.write(bodyBufferOrString);
    }
    req.end();
  });
}

async function exchangeCodeForYoutubeTokens({ clientId, clientSecret, code, redirectUri }) {
  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  }).toString();

  const res = await httpsRequestAsync(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(form),
      },
    },
    form
  );

  let parsed = {};
  try {
    parsed = JSON.parse(res.body);
  } catch {
    parsed = {};
  }

  if (res.statusCode < 200 || res.statusCode >= 300 || !parsed.access_token) {
    throw new Error(
      parsed.error_description || parsed.error || `Falha ao trocar código OAuth (HTTP ${res.statusCode}).`
    );
  }

  return {
    access_token: parsed.access_token,
    refresh_token: parsed.refresh_token || '',
    expires_at: Date.now() + Number(parsed.expires_in || 3600) * 1000,
  };
}

async function refreshYoutubeAccessToken({ clientId, clientSecret, tokens }) {
  if (tokens && tokens.access_token && Number(tokens.expires_at || 0) > Date.now() + 60_000) {
    return tokens;
  }
  if (!tokens?.refresh_token) {
    throw new Error('Refresh token ausente. Reconecte sua conta do YouTube.');
  }

  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: tokens.refresh_token,
    grant_type: 'refresh_token',
  }).toString();

  const res = await httpsRequestAsync(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(form),
      },
    },
    form
  );

  let parsed = {};
  try {
    parsed = JSON.parse(res.body);
  } catch {
    parsed = {};
  }

  if (res.statusCode < 200 || res.statusCode >= 300 || !parsed.access_token) {
    throw new Error(
      parsed.error_description ||
        parsed.error ||
        'Token do YouTube expirado. Reconecte sua conta.'
    );
  }

  return {
    access_token: parsed.access_token,
    refresh_token: parsed.refresh_token || tokens.refresh_token,
    expires_at: Date.now() + Number(parsed.expires_in || 3600) * 1000,
  };
}

async function fetchYoutubeChannelSummary(accessToken) {
  const res = await httpsRequestAsync(
    'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  if (res.statusCode < 200 || res.statusCode >= 300) {
    return { channelTitle: 'Canal Conectado', channelId: '' };
  }
  try {
    const parsed = JSON.parse(res.body);
    const first = Array.isArray(parsed.items) ? parsed.items[0] : null;
    return {
      channelTitle: first?.snippet?.title || 'Canal Conectado',
      channelId: first?.id || '',
    };
  } catch {
    return { channelTitle: 'Canal Conectado', channelId: '' };
  }
}

function buildOAuthCallbackHtml(success, message) {
  const color = success ? '#10B981' : '#DC2626';
  const title = success ? 'YouTube Conectado!' : 'Falha na Autorização';
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>PitStop Reels Studio · OAuth</title>
<style>
  body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:#080B10; color:#fff; display:flex; align-items:center; justify-content:center; min-height:100vh; }
  .card { max-width:440px; width:90%; background:#11151D; border:1px solid rgba(255,255,255,0.14); border-radius:16px; padding:28px; text-align:center; box-shadow:0 24px 60px rgba(0,0,0,0.6); }
  .badge { display:inline-block; padding:6px 14px; border-radius:999px; font-size:12px; font-weight:700; letter-spacing:0.06em; text-transform:uppercase; background:${color}22; color:${color}; border:1px solid ${color}55; margin-bottom:14px; }
  h1 { margin:0 0 10px; font-size:22px; }
  p { margin:0; font-size:14px; color:#CBD5E1; line-height:1.5; }
</style>
</head>
<body>
  <div class="card">
    <div class="badge">PitStop Reels Studio</div>
    <h1>${title}</h1>
    <p>${message}</p>
  </div>
</body>
</html>`;
}

ipcMain.handle('pitstop:youtube-oauth', async (_event, creds) => {
  const clientId = typeof creds?.clientId === 'string' ? creds.clientId.trim() : '';
  const clientSecret = typeof creds?.clientSecret === 'string' ? creds.clientSecret.trim() : '';
  if (!clientId || !clientSecret) {
    return { ok: false, error: 'Preencha o Client ID e o Client Secret antes de conectar.' };
  }

  if (activeYoutubeOAuthServer) {
    try {
      activeYoutubeOAuthServer.close();
    } catch {
      // ignore
    }
    activeYoutubeOAuthServer = null;
  }

  const stateToken = crypto.randomBytes(16).toString('hex');

  return await new Promise((resolve) => {
    let settled = false;
    let timeoutId = null;

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      if (timeoutId) clearTimeout(timeoutId);
      if (activeYoutubeOAuthServer) {
        try {
          activeYoutubeOAuthServer.close();
        } catch {
          // ignore
        }
        activeYoutubeOAuthServer = null;
      }
      resolve(payload);
    };

    const server = http.createServer(async (req, res) => {
      try {
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${port}`);

        if (reqUrl.pathname === '/favicon.ico') {
          res.writeHead(204);
          res.end();
          return;
        }

        const errParam = reqUrl.searchParams.get('error');
        const code = reqUrl.searchParams.get('code');
        const retState = reqUrl.searchParams.get('state');

        if (errParam) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            buildOAuthCallbackHtml(
              false,
              'Autorização negada ou cancelada no Google. Você pode fechar esta aba.'
            )
          );
          finish({ ok: false, error: `Autorização recusada (${errParam}).` });
          return;
        }

        if (!code || retState !== stateToken) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(buildOAuthCallbackHtml(false, 'Parâmetros OAuth inválidos. Tente novamente no app.'));
          return;
        }

        const redirectUri = `http://127.0.0.1:${port}`;
        const tokens = await exchangeCodeForYoutubeTokens({
          clientId,
          clientSecret,
          code,
          redirectUri,
        });
        const channel = await fetchYoutubeChannelSummary(tokens.access_token);

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          buildOAuthCallbackHtml(
            true,
            `Conta autorizada (${channel.channelTitle}). Você já pode fechar esta janela e voltar ao PitStop Reels Studio.`
          )
        );

        finish({
          ok: true,
          tokens,
          channelTitle: channel.channelTitle,
          channelId: channel.channelId,
        });
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          buildOAuthCallbackHtml(
            false,
            'Erro ao concluir a troca de token com o Google. Verifique seu Client ID e Client Secret.'
          )
        );
        finish({
          ok: false,
          error: err instanceof Error ? err.message : 'Falha na autenticação com o YouTube.',
        });
      }
    });

    activeYoutubeOAuthServer = server;

    server.on('error', (err) => {
      finish({ ok: false, error: err.message });
    });

    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      if (!port) {
        finish({ ok: false, error: 'Não foi possível abrir porta local para OAuth.' });
        return;
      }

      const redirectUri = `http://127.0.0.1:${port}`;
      const authParams = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope:
          'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
        access_type: 'offline',
        prompt: 'consent',
        state: stateToken,
      });

      const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${authParams.toString()}`;
      shell.openExternal(authUrl);

      timeoutId = setTimeout(() => {
        finish({
          ok: false,
          error: 'Tempo esgotado aguardando autorização no navegador (3 minutos).',
        });
      }, 180_000);
    });
  });
});

ipcMain.handle('pitstop:youtube-upload', async (_event, params) => {
  const filePath = typeof params?.filePath === 'string' ? params.filePath : '';
  const clientId = typeof params?.clientId === 'string' ? params.clientId.trim() : '';
  const clientSecret = typeof params?.clientSecret === 'string' ? params.clientSecret.trim() : '';

  if (!filePath || !fs.existsSync(filePath)) {
    return { ok: false, error: 'Arquivo MP4 exportado não encontrado no disco.' };
  }
  if (!clientId || !clientSecret || !params?.tokens) {
    return { ok: false, error: 'Conta do YouTube não configurada ou desconectada.' };
  }

  const controller = new AbortController();
  activeYoutubeUploadState = { controller };
  let fd = null;

  try {
    const updatedTokens = await refreshYoutubeAccessToken({
      clientId,
      clientSecret,
      tokens: params.tokens,
    });

    const totalBytes = fs.statSync(filePath).size;
    if (totalBytes <= 0) {
      throw new Error('O arquivo MP4 gerado está vazio.');
    }

    const privacyStatus =
      params.privacyStatus === 'public' || params.privacyStatus === 'private'
        ? params.privacyStatus
        : 'unlisted';

    const metadataBody = JSON.stringify({
      snippet: {
        title: String(params.title || 'PitStop Reels Studio Onboard').slice(0, 100),
        description: String(params.description || '').slice(0, 5000),
        categoryId: '17',
      },
      status: {
        privacyStatus,
        selfDeclaredMadeForKids: false,
      },
    });

    const initRes = await httpsRequestAsync(
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${updatedTokens.access_token}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'Content-Length': Buffer.byteLength(metadataBody),
          'X-Upload-Content-Length': String(totalBytes),
          'X-Upload-Content-Type': 'video/mp4',
        },
      },
      metadataBody
    );

    const uploadUrl = initRes.headers?.location;
    if (initRes.statusCode < 200 || initRes.statusCode >= 300 || !uploadUrl) {
      let errMsg = `Erro ao iniciar upload no YouTube (HTTP ${initRes.statusCode}).`;
      try {
        const parsed = JSON.parse(initRes.body);
        errMsg = parsed?.error?.message || errMsg;
      } catch {
        // ignore
      }
      throw new Error(errMsg);
    }

    const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MB chunks (256 KB aligned as required by YouTube Resumable API)
    const chunkBuffer = Buffer.allocUnsafe(CHUNK_SIZE);
    fd = fs.openSync(filePath, 'r');

    let offset = 0;
    let videoId = '';

    while (offset < totalBytes) {
      if (controller.signal.aborted) {
        throw new Error('Envio para o YouTube cancelado.');
      }

      const toRead = Math.min(CHUNK_SIZE, totalBytes - offset);
      const bytesRead = fs.readSync(fd, chunkBuffer, 0, toRead, offset);
      if (bytesRead <= 0) break;

      const payload = bytesRead === CHUNK_SIZE ? chunkBuffer : chunkBuffer.subarray(0, bytesRead);
      const endByte = offset + bytesRead - 1;

      let chunkRes = null;
      let lastErr = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          chunkRes = await httpsRequestAsync(
            uploadUrl,
            {
              method: 'PUT',
              signal: controller.signal,
              headers: {
                'Content-Length': String(bytesRead),
                'Content-Range': `bytes ${offset}-${endByte}/${totalBytes}`,
                'Content-Type': 'video/mp4',
              },
            },
            payload
          );

          if (
            chunkRes.statusCode === 308 ||
            chunkRes.statusCode === 200 ||
            chunkRes.statusCode === 201
          ) {
            lastErr = null;
            break;
          }
          if (chunkRes.statusCode >= 500 && attempt < 2) {
            await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
            continue;
          }
          let apiMsg = `YouTube recusou bloco (${chunkRes.statusCode}).`;
          try {
            const p = JSON.parse(chunkRes.body);
            apiMsg = p?.error?.message || apiMsg;
          } catch {
            // ignore
          }
          throw new Error(apiMsg);
        } catch (err) {
          lastErr = err;
          if (controller.signal.aborted || attempt >= 2) throw err;
          await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
        }
      }

      if (lastErr) throw lastErr;
      if (!chunkRes) throw new Error('Resposta vazia do YouTube.');

      offset += bytesRead;

      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pitstop:youtube-upload-progress', {
          uploadedBytes: offset,
          totalBytes,
          percent: Math.min(100, Math.round((offset / totalBytes) * 100)),
        });
      }

      if (chunkRes.statusCode === 200 || chunkRes.statusCode === 201) {
        try {
          const doneJson = JSON.parse(chunkRes.body);
          videoId = doneJson?.id || '';
        } catch {
          videoId = '';
        }
        break;
      }
    }

    fs.closeSync(fd);
    fd = null;

    if (!videoId) {
      throw new Error('Upload concluído, porém o ID do vídeo não foi retornado pelo YouTube.');
    }

    let thumbnailSet = false;
    let thumbnailError = '';
    const rawThumb = params.thumbnailBytes;
    const thumbBuf = rawThumb && rawThumb.length > 0 ? Buffer.from(rawThumb) : null;

    if (thumbBuf && thumbBuf.length > 0) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pitstop:youtube-upload-progress', {
          uploadedBytes: totalBytes,
          totalBytes,
          percent: 99,
          stageLabel: 'Enviando capa (Thumbnail) 16:9 automática para o YouTube...',
        });
      }

      try {
        if (tokens.expires_at && tokens.expires_at - 60000 < Date.now() && tokens.refresh_token) {
          tokens = await refreshYoutubeAccessToken(
            params.clientId,
            params.clientSecret,
            tokens.refresh_token
          );
          updatedTokens = tokens;
        }

        const thumbMime =
          typeof params.thumbnailMimeType === 'string' && params.thumbnailMimeType.startsWith('image/')
            ? params.thumbnailMimeType
            : 'image/png';

        const thumbRes = await httpsRequestAsync(
          `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(
            videoId
          )}`,
          {
            method: 'POST',
            signal: controller.signal,
            headers: {
              Authorization: `Bearer ${tokens.access_token}`,
              'Content-Type': thumbMime,
              'Content-Length': String(thumbBuf.length),
            },
          },
          thumbBuf
        );

        if (thumbRes.statusCode >= 200 && thumbRes.statusCode < 300) {
          thumbnailSet = true;
        } else {
          let errMsg = `Capa recusada pelo YouTube (${thumbRes.statusCode}).`;
          try {
            const p = JSON.parse(thumbRes.body);
            errMsg = p?.error?.message || errMsg;
          } catch {
            // ignore
          }
          thumbnailError = errMsg;
        }
      } catch (thumbErr) {
        thumbnailError =
          thumbErr instanceof Error ? thumbErr.message : 'Falha ao enviar capa (Thumbnail).';
      }
    }

    let deletedTempFile = false;
    if (params.deleteAfterUpload) {
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
          deletedTempFile = true;
        }
      } catch {
        deletedTempFile = false;
      }
    }

    return {
      ok: true,
      videoId,
      videoUrl: `https://youtu.be/${videoId}`,
      watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
      updatedTokens,
      deletedTempFile,
      thumbnailSet,
      thumbnailError: thumbnailError || undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
    if (activeYoutubeUploadState?.controller === controller) {
      activeYoutubeUploadState = null;
    }
  }
});

ipcMain.handle('pitstop:youtube-upload-abort', async () => {
  if (activeYoutubeUploadState?.controller) {
    activeYoutubeUploadState.controller.abort();
  }
});

function createMainWindow() {
  Menu.setApplicationMenu(null);

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    title: 'PitStop Reels Studio',
    backgroundColor: '#080B10',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '../public/icon-512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWindow = win;
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  win.maximize();

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('before-quit', () => {
  cleanupActiveJob(false);
  if (activeYoutubeOAuthServer) {
    try {
      activeYoutubeOAuthServer.close();
    } catch {
      // ignore
    }
  }
  if (activeYoutubeUploadState?.controller) {
    activeYoutubeUploadState.controller.abort();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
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
      }, 6000);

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
        const hasAudio = /Stream\s+#\d+:\d+[^:]*:\s*Audio:/i.test(stderr);

        finish({
          width,
          height,
          fps: Number.isFinite(fps) && fps > 0 ? fps : 30,
          durationSec: Number.isFinite(durationSec) ? durationSec : 0,
          hasAudio,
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

ipcMain.handle('pitstop:probe-video', async (_event, filePath) => {
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath || typeof filePath !== 'string' || !fs.existsSync(filePath)) {
    return null;
  }
  return await probeVideoWithFfmpeg(ffmpegPath, filePath);
});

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

  if (!config || typeof config.inputPath !== 'string' || !fs.existsSync(config.inputPath)) {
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
  const outW = Math.max(2, Math.round((config.outputWidth || 1920) / 2) * 2);
  const outH = Math.max(2, Math.round((config.outputHeight || 1080) / 2) * 2);
  const trimStartSec = Math.max(0, Number(config.trimStartSec || 0));
  const durationSec = Math.max(0.2, Number(config.durationSec || 1));
  const clipVolume = Math.max(0, Math.min(1, Number(config.clipVolume ?? 1)));
  const clipSpeed = Math.max(0.5, Math.min(2, Number(config.clipSpeed ?? 1)));
  const hasSpeedChange = Math.abs(clipSpeed - 1) >= 0.01;
  const zoom = Math.max(1, Math.min(3, Number(config.zoom ?? 1)));
  const panX = Math.max(-1.25, Math.min(1.25, Number(config.panX ?? 0)));
  const panY = Math.max(-1.25, Math.min(1.25, Number(config.panY ?? 0)));
  const brightness = Math.max(0.5, Math.min(1.5, Number(config.brightness ?? 1)));
  const contrast = Math.max(0.5, Math.min(1.5, Number(config.contrast ?? 1)));
  const voiceFilter = config.voiceFilter || 'original';
  const hasAudio = Boolean(config.hasAudio);
  const soundtrackPath =
    typeof config.soundtrackPath === 'string' &&
    config.soundtrackPath.length > 0 &&
    fs.existsSync(config.soundtrackPath)
      ? config.soundtrackPath
      : null;
  const soundtrackVol = Math.max(0, Math.min(1, Number(config.soundtrackVolume ?? 0.65)));
  const soundtrackOffset = Math.max(0, Number(config.soundtrackOffsetSec || 0));

  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-hwaccel', 'auto'];

  if (trimStartSec > 0.01) {
    args.push('-ss', trimStartSec.toFixed(3));
  }
  args.push('-i', config.inputPath);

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

  if (soundtrackPath && soundtrackVol > 0.005) {
    if (soundtrackOffset > 0.01) {
      args.push('-ss', soundtrackOffset.toFixed(3));
    }
    args.push('-stream_loop', '-1', '-i', soundtrackPath);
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

  if (Math.abs(brightness - 1) >= 0.01 || Math.abs(contrast - 1) >= 0.01) {
    const bVal = ((brightness - 1) * 0.35).toFixed(3);
    bgSteps.push(`eq=brightness=${bVal}:contrast=${contrast.toFixed(3)}`);
  }

  if (hasSpeedChange) {
    bgSteps.push(`setpts=${(1 / clipSpeed).toFixed(5)}*PTS`);
  }

  let videoFilter = '';
  if (bgSteps.length > 0) {
    videoFilter = `[0:v]${bgSteps.join(',')}[bg];[1:v]scale=${outW}:${outH}:flags=lanczos[hud];[bg][hud]overlay=0:0:shortest=1:format=auto[vout]`;
  } else {
    videoFilter = `[1:v]scale=${outW}:${outH}:flags=lanczos[hud];[0:v][hud]overlay=0:0:shortest=1:format=auto[vout]`;
  }

  const useSoundtrack = Boolean(soundtrackPath && soundtrackVol > 0.005);
  const useClipAudio = hasAudio && clipVolume >= 0.01;
  const voiceAf = buildVoiceAudioFilterChain(voiceFilter);

  const clipAudioSteps = [];
  if (hasSpeedChange) {
    clipAudioSteps.push(`atempo=${clipSpeed.toFixed(3)}`);
  }
  if (voiceAf) {
    clipAudioSteps.push(voiceAf);
  }
  if (clipVolume < 0.97) {
    clipAudioSteps.push(`volume=${clipVolume.toFixed(3)}`);
  }

  if (useSoundtrack && useClipAudio) {
    const a0Chain = clipAudioSteps.length > 0 ? clipAudioSteps.join(',') : 'anull';
    args.push(
      '-filter_complex',
      `${videoFilter};[0:a]${a0Chain}[a0];[2:a]volume=${soundtrackVol.toFixed(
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
  } else if (useSoundtrack) {
    args.push(
      '-filter_complex',
      videoFilter,
      '-map',
      '[vout]',
      '-map',
      '2:a',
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
  } else if (useClipAudio) {
    if (clipAudioSteps.length === 0) {
      args.push('-filter_complex', videoFilter, '-map', '[vout]', '-map', '0:a?', '-c:a', 'copy');
    } else {
      args.push(
        '-filter_complex',
        videoFilter,
        '-map',
        '[vout]',
        '-map',
        '0:a?',
        '-af',
        clipAudioSteps.join(','),
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-ac',
        '2'
      );
    }
  } else {
    args.push('-filter_complex', videoFilter, '-map', '[vout]', '-an');
  }

  args.push(...encoder.args, '-t', durationSec.toFixed(3), '-movflags', '+faststart', config.outputPath);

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
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

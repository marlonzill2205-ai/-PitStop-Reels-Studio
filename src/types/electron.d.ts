export interface ElectronVideoProbeInfo {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  hasAudio: boolean;
}

export interface ElectronFfmpegStartConfig {
  inputPath: string;
  outputPath: string;
  trimStartSec: number;
  durationSec: number;
  hudWidth: number;
  hudHeight: number;
  hudFps: number;
  outputWidth: number;
  outputHeight: number;
  needsCoverCrop: boolean;
  sourceWidth: number;
  sourceHeight: number;
  clipVolume: number;
  clipSpeed: number;
  hasAudio: boolean;
  soundtrackPath?: string | null;
  soundtrackVolume?: number;
  soundtrackOffsetSec?: number;
}

export interface ElectronFfmpegStartResult {
  ok: boolean;
  encoder: string;
  encoderLabel: string;
  error?: string;
}

export interface ElectronFfmpegFinishResult {
  ok: boolean;
  sizeBytes: number;
  outputPath: string;
  error?: string;
}

export interface PitstopElectronBridge {
  isElectron: boolean;
  getFilePath: (file: File) => string | null;
  checkFfmpegReady: () => Promise<{ available: boolean; ffmpegPath: string | null }>;
  chooseSaveVideoPath: (defaultName: string) => Promise<string | null>;
  probeVideoInfo: (filePath: string) => Promise<ElectronVideoProbeInfo | null>;
  startFfmpegExport: (config: ElectronFfmpegStartConfig) => Promise<ElectronFfmpegStartResult>;
  writeFfmpegFrame: (rgbaBytes: Uint8Array) => Promise<boolean>;
  finishFfmpegExport: () => Promise<ElectronFfmpegFinishResult>;
  abortFfmpegExport: () => Promise<void>;
}

declare global {
  interface Window {
    pitstopElectron?: PitstopElectronBridge;
  }
}

import type { VisualFilterId } from './studio';

export interface ElectronVideoProbeInfo {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  hasAudio: boolean;
  audioCodec?: string;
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
  zoom?: number;
  panX?: number;
  panY?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  temperature?: number;
  outputFps?: number;
  visualFilter?: VisualFilterId;
  filterIntensity?: number;
  voiceFilter?: 'original' | 'balanced' | 'voice-focus';
  hasAudio: boolean;
  audioCodec?: string;
  targetBitrateBps?: number;
  pipeOnly?: boolean;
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

export interface YoutubeOAuthTokens {
  access_token: string;
  refresh_token: string;
  expires_at: number;
}

export interface YoutubeOAuthResult {
  ok: boolean;
  tokens?: YoutubeOAuthTokens;
  channelTitle?: string;
  channelId?: string;
  error?: string;
}

export type YoutubePrivacyStatus = 'unlisted' | 'private' | 'public';

export interface YoutubeUploadParams {
  filePath: string;
  clientId: string;
  clientSecret: string;
  tokens: YoutubeOAuthTokens;
  title: string;
  description: string;
  privacyStatus: YoutubePrivacyStatus;
  deleteAfterUpload?: boolean;
  thumbnailBytes?: Uint8Array;
  thumbnailMimeType?: string;
}

export interface YoutubeUploadProgressData {
  uploadedBytes: number;
  totalBytes: number;
  percent: number;
  stageLabel?: string;
}

export interface YoutubeUploadResult {
  ok: boolean;
  videoId?: string;
  videoUrl?: string;
  watchUrl?: string;
  updatedTokens?: YoutubeOAuthTokens;
  deletedTempFile?: boolean;
  thumbnailSet?: boolean;
  thumbnailError?: string;
  error?: string;
}

export interface PitstopElectronBridge {
  isElectron: boolean;
  getFilePath: (file: File) => string | null;
  checkFfmpegReady: () => Promise<{ available: boolean; ffmpegPath: string | null }>;
  chooseSaveVideoPath: (defaultName: string) => Promise<string | null>;
  getTempVideoPath: (defaultName: string) => Promise<string>;
  openExternalUrl: (url: string) => Promise<boolean>;
  probeVideoInfo: (filePath: string) => Promise<ElectronVideoProbeInfo | null>;
  exportVideoNative: (config: ElectronFfmpegStartConfig) => Promise<ElectronFfmpegStartResult>;
  startFfmpegExport: (config: ElectronFfmpegStartConfig) => Promise<ElectronFfmpegStartResult>;
  writeFfmpegFrame: (rgbaBytes: Uint8Array) => Promise<boolean>;
  finishFfmpegExport: () => Promise<ElectronFfmpegFinishResult>;
  abortFfmpegExport: () => Promise<void>;
  connectYoutubeOAuth: (creds: {
    clientId: string;
    clientSecret: string;
  }) => Promise<YoutubeOAuthResult>;
  uploadYoutubeVideo: (params: YoutubeUploadParams) => Promise<YoutubeUploadResult>;
  abortYoutubeUpload: () => Promise<void>;
  onYoutubeUploadProgress: (callback: (data: YoutubeUploadProgressData) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: PitstopElectronBridge;
    pitstopElectron?: PitstopElectronBridge;
  }
}

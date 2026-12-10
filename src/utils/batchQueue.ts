import type { YoutubePrivacyStatus } from '../types/electron';
import type { StudioState } from '../types/studio';
import type { DiskVideoStreamHandle, ExportConfigOverride } from './exporter';
import type { YoutubeConnectionState } from './youtubeStorage';

export type BatchQueueItemStatus =
  | 'pending'
  | 'rendering'
  | 'uploading'
  | 'done'
  | 'error'
  | 'cancelled';

export interface BatchQueueYoutubeConfig {
  clientId: string;
  clientSecret: string;
  connection: YoutubeConnectionState;
  title: string;
  description: string;
  privacyStatus: YoutubePrivacyStatus;
  deleteAfterUpload: boolean;
  generateThumbnail: boolean;
  thumbnailBytes?: Uint8Array;
  thumbnailMimeType?: 'image/png' | 'image/jpeg';
  thumbnailPreviewUrl?: string;
}

export interface BatchQueueItem {
  id: string;
  addedAt: number;
  label: string;
  stageName: string;
  passLabel: string;
  target: 'local' | 'youtube';
  stateSnapshot: StudioState;
  sourceFilePath: string | null;
  instagramHighRes?: boolean;
  exportOverride?: ExportConfigOverride;
  capturedTimeSec: number;
  plannedOutputPath: string | null;
  plannedDiskStream: DiskVideoStreamHandle | null;
  status: BatchQueueItemStatus;
  progressPercent: number;
  statusText: string;
  youtube?: BatchQueueYoutubeConfig;
  resultVideoUrl?: string;
  resultWatchUrl?: string;
  resultFilename?: string;
  thumbnailSet?: boolean;
  errorMessage?: string;
}

export function cloneStudioStateForBatch(state: StudioState): StudioState {
  if (typeof structuredClone === 'function') {
    return structuredClone(state);
  }
  return JSON.parse(JSON.stringify(state)) as StudioState;
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function loadVideoElement(src: string): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.playsInline = true;
    video.muted = true;
    video.preload = 'auto';
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok ? video : null);
    };
    const timer = window.setTimeout(() => finish(video.readyState >= 1), 6000);
    video.onloadeddata = () => {
      window.clearTimeout(timer);
      finish(true);
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      finish(false);
    };
    video.src = src;
    video.load();
  });
}

/**
 * Ensures every clip / secondary / logo / sponsor image referenced by a queued
 * StudioState snapshot is available in a MediaMap even if the user switched videos
 * in the main editor after adding this item to the queue.
 */
export async function resolveBatchMediaResources(
  snapshot: StudioState,
  liveMediaMap: Map<string, HTMLImageElement | HTMLVideoElement>,
  liveLogoEl: HTMLImageElement | null,
  liveWatermarkEl: HTMLCanvasElement | HTMLImageElement | null,
  liveSponsorCanvases: Map<string, HTMLCanvasElement | HTMLImageElement>
): Promise<{
  mediaMap: Map<string, HTMLImageElement | HTMLVideoElement>;
  logoEl: HTMLImageElement | null;
  watermarkEl: HTMLCanvasElement | HTMLImageElement | null;
  sponsorCanvases: Map<string, HTMLCanvasElement | HTMLImageElement>;
  dispose: () => void;
}> {
  const mediaMap = new Map(liveMediaMap);
  const createdVideos: HTMLVideoElement[] = [];

  for (const clip of snapshot.clips) {
    const existing = mediaMap.get(clip.id) || mediaMap.get(clip.src);
    if (existing) {
      mediaMap.set(clip.id, existing);
      mediaMap.set(clip.src, existing);
      continue;
    }
    if (!clip.src) continue;
    if (clip.type === 'video') {
      const vid = await loadVideoElement(clip.src);
      if (vid) {
        createdVideos.push(vid);
        mediaMap.set(clip.id, vid);
        mediaMap.set(clip.src, vid);
      }
    } else {
      const img = await loadImageElement(clip.src);
      if (img) {
        mediaMap.set(clip.id, img);
        mediaMap.set(clip.src, img);
      }
    }
  }

  if (snapshot.splitScreen?.mode && snapshot.splitScreen.mode !== 'none' && snapshot.splitScreen.secondaryMedia?.src) {
    const sec = snapshot.splitScreen.secondaryMedia;
    if (!mediaMap.has('split-secondary')) {
      if (sec.type === 'video') {
        const vid = await loadVideoElement(sec.src);
        if (vid) {
          createdVideos.push(vid);
          mediaMap.set('split-secondary', vid);
        }
      } else {
        const img = await loadImageElement(sec.src);
        if (img) {
          mediaMap.set('split-secondary', img);
        }
      }
    }
  }

  let logoEl = liveLogoEl;
  if (snapshot.eventHeader.logoSrc && (!logoEl || logoEl.src !== snapshot.eventHeader.logoSrc)) {
    logoEl = (await loadImageElement(snapshot.eventHeader.logoSrc)) || liveLogoEl;
  }

  const sponsorCanvases = new Map(liveSponsorCanvases);
  for (const item of snapshot.sponsorBar?.logos || []) {
    if (item.src && !sponsorCanvases.has(item.id)) {
      const img = await loadImageElement(item.src);
      if (img) sponsorCanvases.set(item.id, img);
    }
  }

  const dispose = () => {
    for (const v of createdVideos) {
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch {
        // ignore
      }
    }
  };

  return {
    mediaMap,
    logoEl,
    watermarkEl: liveWatermarkEl,
    sponsorCanvases,
    dispose,
  };
}

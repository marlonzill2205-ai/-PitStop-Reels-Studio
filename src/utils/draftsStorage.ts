import type { OverlayId, OverlayTransform, StudioState, TimelineClip } from '../types/studio';
import { DEFAULT_TELEMETRY_SYNC, normalizeCrewBadge } from './storage';

const DB_NAME = 'pitstop_reels_offline_v1';
const STORE_NAME = 'drafts';
const FALLBACK_STORAGE_KEY = 'pitstop_reels_drafts_fallback_v1';
const MAX_DRAFTS = 10;
export const RECOVERABLE_SESSION_DRAFT_ID = 'recoverable-last-session';

export interface OfflineDraftItem {
  id: string;
  title: string;
  stageName: string;
  crewSummary: string;
  savedAt: number;
  state: StudioState;
}

function openDraftsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Erro ao abrir banco offline.'));
  });
}

async function urlToDataUrl(url: string, maxBytes = 42 * 1024 * 1024): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:')) return url;
  if (!url.startsWith('blob:') && !url.startsWith('/') && !url.startsWith('http')) return url;
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    if (blob.size > maxBytes) {
      return null;
    }
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('Falha ao ler mídia.'));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function dataUrlToObjectUrl(dataUrl: string): string {
  try {
    const [header, base64] = dataUrl.split(',');
    const mimeMatch = header.match(/data:([^;]+)/);
    const mime = mimeMatch?.[1] || 'application/octet-stream';
    const bin = atob(base64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: mime });
    return URL.createObjectURL(blob);
  } catch {
    return dataUrl;
  }
}

export async function serializeStudioStateForOffline(state: StudioState): Promise<StudioState> {
  const safeLogo = state.eventHeader.logoSrc?.startsWith('blob:')
    ? await urlToDataUrl(state.eventHeader.logoSrc, 5 * 1024 * 1024)
    : state.eventHeader.logoSrc;

  const safeWatermark = state.eventWatermark.src?.startsWith('blob:')
    ? await urlToDataUrl(state.eventWatermark.src, 5 * 1024 * 1024)
    : state.eventWatermark.src;

  const serializedClips: TimelineClip[] = [];
  for (const clip of state.clips) {
    if (clip.src.startsWith('blob:')) {
      const dataUrl = await urlToDataUrl(clip.src, 42 * 1024 * 1024);
      if (dataUrl) {
        serializedClips.push({ ...clip, src: dataUrl });
      }
    } else {
      serializedClips.push({ ...clip });
    }
  }

  let safeSplitScreen = state.splitScreen;
  if (safeSplitScreen?.secondaryMedia?.src?.startsWith('blob:')) {
    const secDataUrl = await urlToDataUrl(safeSplitScreen.secondaryMedia.src, 42 * 1024 * 1024);
    safeSplitScreen = {
      ...safeSplitScreen,
      secondaryMedia: secDataUrl
        ? { ...safeSplitScreen.secondaryMedia, src: secDataUrl }
        : null,
    };
  }

  let safeSoundtrack = state.soundtrack;
  if (safeSoundtrack?.src?.startsWith('blob:')) {
    const audioDataUrl = await urlToDataUrl(safeSoundtrack.src, 18 * 1024 * 1024);
    safeSoundtrack = audioDataUrl
      ? { ...safeSoundtrack, src: audioDataUrl }
      : { ...safeSoundtrack, enabled: false, src: null };
  }

  return {
    ...state,
    clips:
      serializedClips.length > 0
        ? serializedClips
        : state.clips.filter((c) => !c.src.startsWith('blob:')),
    splitScreen: safeSplitScreen,
    eventHeader: {
      ...state.eventHeader,
      logoSrc: safeLogo,
    },
    eventWatermark: {
      ...state.eventWatermark,
      src: safeWatermark,
    },
    soundtrack: safeSoundtrack,
  };
}

export function hydrateStudioStateFromOffline(
  rawState: Partial<StudioState>,
  baseFallback: StudioState
): { state: StudioState; createdUrls: string[] } {
  const createdUrls: string[] = [];

  const mergedClips: TimelineClip[] =
    Array.isArray(rawState.clips) && rawState.clips.length > 0
      ? rawState.clips.map((c) => {
          let src = c.src;
          if (src && src.startsWith('data:video/')) {
            src = dataUrlToObjectUrl(src);
            createdUrls.push(src);
          }
          return {
            ...baseFallback.clips[0],
            ...c,
            src,
          };
        })
      : baseFallback.clips;

  const mergedOverlays = { ...baseFallback.overlays };
  if (rawState.overlays) {
    (Object.keys(baseFallback.overlays) as OverlayId[]).forEach((key) => {
      const ov = rawState.overlays?.[key] as Partial<OverlayTransform> | undefined;
      if (ov) {
        mergedOverlays[key] = { ...baseFallback.overlays[key], ...ov };
      }
    });
  }

  const mergedSplitScreen = (() => {
    const baseSplit = baseFallback.splitScreen || {
      mode: 'none' as const,
      dividerGap: 6,
      secondaryMedia: null,
    };
    if (!rawState.splitScreen) return baseSplit;
    let sec = rawState.splitScreen.secondaryMedia || null;
    if (sec?.src?.startsWith('data:video/')) {
      const objUrl = dataUrlToObjectUrl(sec.src);
      createdUrls.push(objUrl);
      sec = { ...sec, src: objUrl };
    }
    return {
      ...baseSplit,
      ...rawState.splitScreen,
      secondaryMedia: sec,
    };
  })();

  const state: StudioState = {
    ...baseFallback,
    ...rawState,
    aspectRatio: rawState.aspectRatio || baseFallback.aspectRatio || '9:16',
    stages:
      Array.isArray(rawState.stages) && rawState.stages.length > 0
        ? rawState.stages
        : baseFallback.stages,
    clips: mergedClips,
    activeClipId: rawState.activeClipId || mergedClips[0]?.id || baseFallback.activeClipId,
    media: { ...baseFallback.media, ...(rawState.media || {}) },
    splitScreen: mergedSplitScreen,
    overlays: mergedOverlays,
    minimap: { ...baseFallback.minimap, ...(rawState.minimap || {}) },
    stageStats: { ...baseFallback.stageStats, ...(rawState.stageStats || {}) },
    crewBadge: normalizeCrewBadge(rawState.crewBadge || baseFallback.crewBadge),
    eventHeader: { ...baseFallback.eventHeader, ...(rawState.eventHeader || {}) },
    eventWatermark: { ...baseFallback.eventWatermark, ...(rawState.eventWatermark || {}) },
    sponsorBar: {
      ...(baseFallback.sponsorBar || {
        enabled: false,
        logos: [],
        position: 'bottom' as const,
        mode: 'cutout' as const,
        size: 1,
        opacity: 0.9,
        showBackdrop: true,
      }),
      ...(rawState.sponsorBar || {}),
    },
    gpsLocation: { ...baseFallback.gpsLocation, ...(rawState.gpsLocation || {}) },
    stageSchedule: { ...baseFallback.stageSchedule, ...(rawState.stageSchedule || {}) },
    stageIntro: { ...baseFallback.stageIntro, ...(rawState.stageIntro || {}) },
    broadcastBar: { ...baseFallback.broadcastBar, ...(rawState.broadcastBar || {}) },
    interviewHeadline: {
      ...baseFallback.interviewHeadline,
      ...(rawState.interviewHeadline || {}),
    },
    eventSummary: {
      ...baseFallback.eventSummary,
      ...(rawState.eventSummary || {}),
    },
    freeTexts: Array.isArray(rawState.freeTexts) ? rawState.freeTexts : [],
    soundtrack: (() => {
      const merged = rawState.soundtrack
        ? {
            ...(baseFallback.soundtrack || {
              enabled: false,
              src: null,
              fileName: '',
              volume: 0.65,
              offsetSec: 0,
            }),
            ...rawState.soundtrack,
          }
        : baseFallback.soundtrack;
      if (merged?.src?.startsWith('data:audio/')) {
        const audioUrl = dataUrlToObjectUrl(merged.src);
        createdUrls.push(audioUrl);
        return { ...merged, src: audioUrl };
      }
      return merged;
    })(),
    telemetrySync: rawState.telemetrySync
      ? {
          ...(baseFallback.telemetrySync || DEFAULT_TELEMETRY_SYNC),
          ...rawState.telemetrySync,
        }
      : baseFallback.telemetrySync,
  };

  return { state, createdUrls };
}

function buildDraftMetadata(state: StudioState): {
  title: string;
  stageName: string;
  crewSummary: string;
} {
  const activeStage =
    state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];
  const stageName = activeStage?.customName || 'Especial';
  const title = state.eventHeader.title?.trim() || stageName;
  const crewSummary = `#${state.crewBadge.carNumber || '00'} · ${state.crewBadge.driver || 'Piloto'} / ${state.crewBadge.coDriver || 'Navegador'}`;
  return { title, stageName, crewSummary };
}

async function readFallbackList(): Promise<OfflineDraftItem[]> {
  try {
    const raw = localStorage.getItem(FALLBACK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OfflineDraftItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallbackList(list: OfflineDraftItem[]): void {
  try {
    localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_DRAFTS)));
  } catch {
    // Ignore quota errors
  }
}

export async function listOfflineDrafts(): Promise<OfflineDraftItem[]> {
  try {
    const db = await openDraftsDb();
    const items = await new Promise<OfflineDraftItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as OfflineDraftItem[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => b.savedAt - a.savedAt).slice(0, MAX_DRAFTS);
  } catch {
    const list = await readFallbackList();
    return list.sort((a, b) => b.savedAt - a.savedAt).slice(0, MAX_DRAFTS);
  }
}

export async function saveOfflineDraft(
  state: StudioState,
  existingDraftId?: string
): Promise<{ draft: OfflineDraftItem; list: OfflineDraftItem[] }> {
  const serialized = await serializeStudioStateForOffline(state);
  const meta = buildDraftMetadata(serialized);
  const id =
    existingDraftId ||
    `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const draft: OfflineDraftItem = {
    id,
    title: meta.title,
    stageName: meta.stageName,
    crewSummary: meta.crewSummary,
    savedAt: Date.now(),
    state: serialized,
  };

  try {
    const current = await listOfflineDrafts();
    const filtered = current.filter((d) => d.id !== id);
    const trimmed = [draft, ...filtered].slice(0, MAX_DRAFTS);

    const db = await openDraftsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const item of trimmed) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return { draft, list: trimmed };
  } catch {
    const current = await readFallbackList();
    const trimmed = [draft, ...current.filter((d) => d.id !== id)].slice(0, MAX_DRAFTS);
    writeFallbackList(trimmed);
    return { draft, list: trimmed };
  }
}

export async function saveRecoverableSessionDraft(
  state: StudioState
): Promise<OfflineDraftItem[]> {
  const serialized = await serializeStudioStateForOffline(state);
  const meta = buildDraftMetadata(serialized);
  const recoverableDraft: OfflineDraftItem = {
    id: RECOVERABLE_SESSION_DRAFT_ID,
    title: `Última Sessão Recuperável · ${meta.stageName}`,
    stageName: meta.stageName,
    crewSummary: meta.crewSummary,
    savedAt: Date.now(),
    state: serialized,
  };

  try {
    const current = await listOfflineDrafts();
    const others = current.filter((d) => d.id !== RECOVERABLE_SESSION_DRAFT_ID);
    const trimmed = [recoverableDraft, ...others].slice(0, MAX_DRAFTS);

    const db = await openDraftsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const item of trimmed) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return trimmed;
  } catch {
    const current = await readFallbackList();
    const trimmed = [
      recoverableDraft,
      ...current.filter((d) => d.id !== RECOVERABLE_SESSION_DRAFT_ID),
    ].slice(0, MAX_DRAFTS);
    writeFallbackList(trimmed);
    return trimmed;
  }
}

export async function duplicateOfflineDraft(id: string): Promise<OfflineDraftItem[]> {
  const current = await listOfflineDrafts();
  const target = current.find((d) => d.id === id);
  if (!target) return current;
  const copyId = `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const copy: OfflineDraftItem = {
    ...target,
    id: copyId,
    title: `${target.title} (Cópia)`,
    savedAt: Date.now(),
  };
  const next = [copy, ...current].slice(0, MAX_DRAFTS);
  try {
    const db = await openDraftsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const item of next) store.put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    writeFallbackList(next);
  }
  return next;
}

export async function deleteOfflineDraft(id: string): Promise<OfflineDraftItem[]> {
  const current = await listOfflineDrafts();
  const next = current.filter((d) => d.id !== id);
  try {
    const db = await openDraftsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    writeFallbackList(next);
  }
  return next;
}

export async function exportPitstopBackupFile(
  stateOrDraft: StudioState | OfflineDraftItem
): Promise<string> {
  const isDraftObj = 'state' in stateOrDraft && 'savedAt' in stateOrDraft;
  const rawState = isDraftObj ? stateOrDraft.state : stateOrDraft;
  const serialized = await serializeStudioStateForOffline(rawState);
  const meta = buildDraftMetadata(serialized);

  const payload = {
    format: 'pitstop-reels-backup',
    version: 2,
    exportedAt: Date.now(),
    title: isDraftObj ? stateOrDraft.title : meta.title,
    stageName: meta.stageName,
    crewSummary: meta.crewSummary,
    state: serialized,
  };

  const jsonStr = JSON.stringify(payload);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const slug = (meta.stageName || meta.title || 'projeto')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  const filename = `pitstop-${slug || 'rascunho'}.pitstop`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return filename;
}

export async function parsePitstopBackupFile(file: File): Promise<{
  title: string;
  rawState: Partial<StudioState>;
}> {
  const text = await file.text();
  const parsed = JSON.parse(text) as {
    format?: string;
    title?: string;
    state?: Partial<StudioState>;
  } & Partial<StudioState>;

  const rawState = parsed.state && typeof parsed.state === 'object' ? parsed.state : parsed;
  if (!rawState || (!rawState.stages && !rawState.crewBadge && !rawState.overlays)) {
    throw new Error('Arquivo .pitstop inválido ou incompatível.');
  }

  return {
    title: parsed.title || rawState.eventHeader?.title || 'Backup Importado',
    rawState,
  };
}

import type {
  CrewBadgeConfig,
  CrewFlagId,
  EventWatermarkConfig,
  SavedCrewProfile,
  SponsorBarConfig,
  SplitScreenConfig,
  StudioState,
  TelemetrySyncConfig,
  TelemetryTrack,
  TimelineClip,
} from '../types/studio';

const CREW_CACHE_KEY = 'pitstop_reels_crew_profile_v1';
const CREW_PROFILES_KEY = 'pitstop_reels_crew_profiles_v2';
const ACTIVE_CREW_PROFILE_ID_KEY = 'pitstop_reels_active_crew_id_v2';
const SESSION_CACHE_KEY = 'pitstop_reels_session_v1';
const RECOVERABLE_SESSION_CACHE_KEY = 'pitstop_reels_recoverable_session_v1';
const EVENT_WATERMARK_CACHE_KEY = 'pitstop_reels_event_watermark_v1';

function buildCompactSessionPayload(state: StudioState) {
  const safeLogoSrc =
    state.eventHeader.logoSrc && state.eventHeader.logoSrc.startsWith('blob:')
      ? null
      : state.eventHeader.logoSrc;
  const safeWatermarkSrc =
    state.eventWatermark.src && state.eventWatermark.src.startsWith('blob:')
      ? null
      : state.eventWatermark.src;

  // Keep only persistent (non-blob) clips in localStorage
  const safeClips: TimelineClip[] = state.clips
    .filter((c) => !c.src.startsWith('blob:'))
    .map((c) => ({ ...c }));

  const safeSplitSecondary =
    state.splitScreen?.secondaryMedia &&
    !state.splitScreen.secondaryMedia.src.startsWith('blob:')
      ? state.splitScreen.secondaryMedia
      : null;

  const downsampleTrace = <T,>(arr: T[], maxPts = 900): T[] => {
    if (arr.length <= maxPts) return arr;
    const step = Math.ceil(arr.length / maxPts);
    const sampled = arr.filter((_, idx) => idx % step === 0);
    const last = arr[arr.length - 1];
    if (sampled[sampled.length - 1] !== last) sampled.push(last);
    return sampled;
  };

  const compactTracks: TelemetryTrack[] = (state.telemetrySync?.tracks || [])
    .slice(0, 6)
    .map((tr) => ({
      ...tr,
      baseTrace: downsampleTrace(tr.baseTrace, 900),
      passes: tr.passes?.slice(0, 12).map((p) => ({
        ...p,
        trace: downsampleTrace(p.trace, 600),
      })),
    }));

  return {
    savedAt: Date.now(),
    aspectRatio: state.aspectRatio || '9:16',
    stages: state.stages,
    activeStageId: state.activeStageId,
    ignoreTransit: state.ignoreTransit,
    durationSec: state.durationSec,
    clips: safeClips,
    activeClipId: safeClips[0]?.id || '',
    media: state.media,
    splitScreen: state.splitScreen
      ? {
          ...state.splitScreen,
          secondaryMedia: safeSplitSecondary,
        }
      : DEFAULT_SPLIT_SCREEN,
    overlays: state.overlays,
    minimap: state.minimap,
    stageStats: state.stageStats,
    crewBadge: state.crewBadge,
    eventHeader: {
      ...state.eventHeader,
      logoSrc: safeLogoSrc,
    },
    eventWatermark: {
      ...state.eventWatermark,
      src: safeWatermarkSrc,
    },
    sponsorBar: state.sponsorBar
      ? {
          ...state.sponsorBar,
          logos: state.sponsorBar.logos.filter((l) => !l.src.startsWith('blob:')),
        }
      : DEFAULT_SPONSOR_BAR,
    gpsLocation: state.gpsLocation,
    stageSchedule: state.stageSchedule,
    stageIntro: state.stageIntro,
    broadcastBar: state.broadcastBar,
    interviewHeadline: state.interviewHeadline,
    eventSummary: state.eventSummary,
    freeTexts: state.freeTexts,
    soundtrack:
      state.soundtrack && !state.soundtrack.src?.startsWith('blob:')
        ? state.soundtrack
        : undefined,
    telemetrySync: state.telemetrySync
      ? {
          ...state.telemetrySync,
          tracks: compactTracks,
        }
      : DEFAULT_TELEMETRY_SYNC,
  };
}

export const DEFAULT_CREW_BADGE: CrewBadgeConfig = {
  carNumber: '46',
  driver: 'Anderson Graeff',
  coDriver: 'Marlon Zill',
  team: '',
  instagram: '',
  placement: '1º',
  podiumLabel: 'PÓDIO',
  category: 'RC5/L',
  flag: 'rs',
  coDriverFlag: 'rs',
  carBrand: 'fiat',
  carModel: 'Fiat Palio',
  displayMode: 'both',
  visualStyle: 'classic',
};

export const DEFAULT_EVENT_WATERMARK: EventWatermarkConfig = {
  enabled: false,
  src: null,
  mode: 'cutout',
  opacity: 0.45,
};

export const DEFAULT_SPONSOR_BAR: SponsorBarConfig = {
  enabled: false,
  logos: [],
  position: 'bottom',
  mode: 'cutout',
  size: 1,
  opacity: 0.9,
  showBackdrop: true,
};

export const DEFAULT_SPLIT_SCREEN: SplitScreenConfig = {
  mode: 'none',
  dividerGap: 6,
  secondaryMedia: null,
};

export const DEFAULT_TELEMETRY_SYNC: TelemetrySyncConfig = {
  appName: 'PitStop-Sports',
  fileName: '',
  tracks: [],
  activeTrackId: null,
  videoAnchorSec: 0,
  telemetryAnchorSec: 0,
  isLocked: false,
  previewTelemetrySec: 0,
};

export const CREW_FLAG_OPTIONS: Array<{ id: CrewFlagId; label: string }> = [
  { id: 'rs', label: 'Rio Grande do Sul (RS)' },
  { id: 'br', label: 'Brasil' },
  { id: 'ar', label: 'Argentina' },
  { id: 'uy', label: 'Uruguai' },
  { id: 'py', label: 'Paraguai' },
  { id: 'cl', label: 'Chile' },
  { id: 'pt', label: 'Portugal' },
  { id: 'it', label: 'Itália' },
  { id: 'none', label: 'Sem Bandeira' },
];

export function normalizeCrewBadge(raw?: Partial<CrewBadgeConfig> | null): CrewBadgeConfig {
  if (raw?.driver === 'Lucas Martins' && raw?.coDriver === 'Rafael Souza') {
    return { ...DEFAULT_CREW_BADGE };
  }
  const flag = raw?.flag || DEFAULT_CREW_BADGE.flag;
  return {
    ...DEFAULT_CREW_BADGE,
    ...(raw || {}),
    flag,
    coDriverFlag: raw?.coDriverFlag || flag,
    carBrand: raw?.carBrand || DEFAULT_CREW_BADGE.carBrand,
    podiumLabel: raw?.podiumLabel ?? DEFAULT_CREW_BADGE.podiumLabel,
    displayMode: raw?.displayMode || 'both',
    visualStyle: raw?.visualStyle || 'classic',
  };
}

export function saveCrewProfileCache(crew: CrewBadgeConfig): void {
  try {
    localStorage.setItem(CREW_CACHE_KEY, JSON.stringify(crew));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function loadCrewProfileCache(): Partial<CrewBadgeConfig> | null {
  try {
    const raw = localStorage.getItem(CREW_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CrewBadgeConfig>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function loadCrewProfiles(): SavedCrewProfile[] {
  try {
    const raw = localStorage.getItem(CREW_PROFILES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedCrewProfile[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((p) => ({
          ...p,
          crew: normalizeCrewBadge(p.crew),
        }));
      }
    }
  } catch {
    // Fallback to default seed
  }

  const cachedSingle = loadCrewProfileCache();
  const initialCrew = cachedSingle ? normalizeCrewBadge(cachedSingle) : { ...DEFAULT_CREW_BADGE };
  const seed: SavedCrewProfile[] = [
    {
      id: 'crew-default-46',
      crew: initialCrew,
      updatedAt: Date.now(),
    },
  ];
  saveCrewProfiles(seed);
  saveActiveCrewProfileId(seed[0].id);
  return seed;
}

export function saveCrewProfiles(profiles: SavedCrewProfile[]): void {
  try {
    localStorage.setItem(CREW_PROFILES_KEY, JSON.stringify(profiles.slice(0, 12)));
  } catch {
    // Ignore storage errors
  }
}

export function loadActiveCrewProfileId(): string {
  try {
    return localStorage.getItem(ACTIVE_CREW_PROFILE_ID_KEY) || 'crew-default-46';
  } catch {
    return 'crew-default-46';
  }
}

export function saveActiveCrewProfileId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_CREW_PROFILE_ID_KEY, id);
  } catch {
    // Ignore storage errors
  }
}

export function saveEventWatermarkCache(cfg: EventWatermarkConfig): void {
  try {
    const safeSrc = cfg.src && cfg.src.startsWith('blob:') ? null : cfg.src;
    localStorage.setItem(
      EVENT_WATERMARK_CACHE_KEY,
      JSON.stringify({ ...cfg, src: safeSrc })
    );
  } catch {
    // Ignore quota errors
  }
}

export function loadEventWatermarkCache(): EventWatermarkConfig | null {
  try {
    const raw = localStorage.getItem(EVENT_WATERMARK_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EventWatermarkConfig>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      ...DEFAULT_EVENT_WATERMARK,
      ...parsed,
      opacity: Math.max(0.15, Math.min(1, parsed.opacity ?? DEFAULT_EVENT_WATERMARK.opacity)),
    };
  } catch {
    return null;
  }
}

export function saveStudioSessionCache(state: StudioState): void {
  try {
    const payload = buildCompactSessionPayload(state);
    localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota errors
  }
}

export function saveRecoverableSessionCache(state: StudioState): void {
  try {
    const payload = buildCompactSessionPayload(state);
    const json = JSON.stringify(payload);
    localStorage.setItem(SESSION_CACHE_KEY, json);
    localStorage.setItem(RECOVERABLE_SESSION_CACHE_KEY, json);
  } catch {
    // Ignore quota errors
  }
}

export function hasSavedStudioSession(): boolean {
  try {
    return Boolean(
      localStorage.getItem(SESSION_CACHE_KEY) ||
        localStorage.getItem(RECOVERABLE_SESSION_CACHE_KEY)
    );
  } catch {
    return false;
  }
}

export function loadStudioSessionCache(): Partial<StudioState> | null {
  try {
    const rawMain = localStorage.getItem(SESSION_CACHE_KEY);
    const rawRec = localStorage.getItem(RECOVERABLE_SESSION_CACHE_KEY);
    const main = rawMain ? (JSON.parse(rawMain) as Partial<StudioState> & { savedAt?: number }) : null;
    const rec = rawRec ? (JSON.parse(rawRec) as Partial<StudioState> & { savedAt?: number }) : null;

    if (main && rec) {
      return (rec.savedAt ?? 0) > (main.savedAt ?? 0) ? rec : main;
    }
    const chosen = main || rec;
    return chosen && typeof chosen === 'object' ? chosen : null;
  } catch {
    return null;
  }
}

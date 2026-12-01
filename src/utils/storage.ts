import type { CrewBadgeConfig, CrewFlagId, StudioState } from '../types/studio';

const CREW_CACHE_KEY = 'pitstop_reels_crew_profile_v1';
const SESSION_CACHE_KEY = 'pitstop_reels_session_v1';

export const CREW_FLAG_OPTIONS: Array<{ id: CrewFlagId; label: string; emoji: string }> = [
  { id: 'br', label: '🇧🇷 Brasil', emoji: '🇧🇷' },
  { id: 'rs', label: '🏁 Rio Grande do Sul', emoji: '🏁' },
  { id: 'ar', label: '🇦🇷 Argentina', emoji: '🇦🇷' },
  { id: 'uy', label: '🇺🇾 Uruguai', emoji: '🇺🇾' },
  { id: 'py', label: '🇵🇾 Paraguai', emoji: '🇵🇾' },
  { id: 'cl', label: '🇨🇱 Chile', emoji: '🇨🇱' },
  { id: 'pt', label: '🇵🇹 Portugal', emoji: '🇵🇹' },
  { id: 'it', label: '🇮🇹 Itália', emoji: '🇮🇹' },
  { id: 'none', label: 'Sem Bandeira', emoji: '' },
];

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

export function saveStudioSessionCache(state: StudioState): void {
  try {
    const safeMediaSrc = state.media.src.startsWith('blob:') ? null : state.media.src;
    const safeLogoSrc =
      state.eventHeader.logoSrc && state.eventHeader.logoSrc.startsWith('blob:')
        ? null
        : state.eventHeader.logoSrc;

    const payload = {
      stages: state.stages,
      activeStageId: state.activeStageId,
      ignoreTransit: state.ignoreTransit,
      durationSec: state.durationSec,
      media: {
        ...state.media,
        src: safeMediaSrc,
        type: safeMediaSrc ? state.media.type : 'image',
        originalVideoDuration: safeMediaSrc ? state.media.originalVideoDuration : null,
      },
      audio: state.audio,
      overlays: state.overlays,
      minimap: state.minimap,
      stageStats: state.stageStats,
      crewBadge: state.crewBadge,
      eventHeader: {
        ...state.eventHeader,
        logoSrc: safeLogoSrc,
      },
    };
    localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota errors
  }
}

export function hasSavedStudioSession(): boolean {
  try {
    return Boolean(localStorage.getItem(SESSION_CACHE_KEY));
  } catch {
    return false;
  }
}

export function loadStudioSessionCache(): Partial<StudioState> | null {
  try {
    const raw = localStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StudioState>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

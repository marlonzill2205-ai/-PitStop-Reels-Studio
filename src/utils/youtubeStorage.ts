import type { StudioState } from '../types/studio';
import type { YoutubeOAuthTokens } from '../types/electron';
import { resolveActiveTelemetryTrack } from './telemetryParser';

const YT_CLIENT_ID_KEY = 'pitstop_youtube_oauth_client_id_v1';
const YT_CLIENT_SECRET_KEY = 'pitstop_youtube_oauth_client_secret_v1';
const YT_CONNECTION_KEY = 'pitstop_youtube_connection_v1';

export interface YoutubeConnectionState {
  tokens: YoutubeOAuthTokens;
  channelTitle: string;
  channelId: string;
  connectedAt: number;
}

export function loadYoutubeCredentials(): { clientId: string; clientSecret: string } {
  try {
    return {
      clientId: localStorage.getItem(YT_CLIENT_ID_KEY) || '',
      clientSecret: localStorage.getItem(YT_CLIENT_SECRET_KEY) || '',
    };
  } catch {
    return { clientId: '', clientSecret: '' };
  }
}

export function saveYoutubeCredentials(clientId: string, clientSecret: string): void {
  try {
    localStorage.setItem(YT_CLIENT_ID_KEY, clientId.trim());
    localStorage.setItem(YT_CLIENT_SECRET_KEY, clientSecret.trim());
  } catch {
    // ignore storage quota errors
  }
}

export function loadYoutubeConnection(): YoutubeConnectionState | null {
  try {
    const raw = localStorage.getItem(YT_CONNECTION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as YoutubeConnectionState;
    if (!parsed?.tokens?.access_token && !parsed?.tokens?.refresh_token) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveYoutubeConnection(conn: YoutubeConnectionState | null): void {
  try {
    if (!conn) {
      localStorage.removeItem(YT_CONNECTION_KEY);
      return;
    }
    localStorage.setItem(YT_CONNECTION_KEY, JSON.stringify(conn));
  } catch {
    // ignore
  }
}

export function buildDefaultYoutubeMetadata(
  state: StudioState,
  is4K: boolean
): { title: string; description: string } {
  const activeStage =
    state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];
  const stageName = (activeStage?.customName || activeStage?.name || 'Especial Rally').trim();
  const crew = state.crewBadge;
  const carNum = crew.carNumber?.trim() ? `#${crew.carNumber.trim()}` : '';
  const crewNames = [crew.driver?.trim(), crew.coDriver?.trim()].filter(Boolean).join(' / ');
  const crewPart = [carNum, crewNames].filter(Boolean).join(' ');
  const resTag = is4K ? '4K' : 'HD';

  const rawTitle = crewPart
    ? `${stageName} - ${crewPart} | Rally Onboard ${resTag}`
    : `${stageName} | Rally Onboard ${resTag}`;
  const title = rawTitle.slice(0, 100);

  const track = resolveActiveTelemetryTrack(state.telemetrySync, activeStage?.id);
  const activePass =
    track?.passes?.find((p) => p.id === track.activePassId) || track?.passes?.[0] || null;
  const distKm =
    activeStage && activeStage.distanceKm > 0
      ? activeStage.distanceKm
      : track?.referenceDistanceKm || 0;
  const maxSpeed = activePass?.maxSpeedKmh || track?.maxSpeedKmh || 0;
  const maxG = Math.max(activePass?.maxGLat || 0, activePass?.maxGLon || 0, track?.maxGLat || 0);

  const lines: string[] = [];
  if (state.eventHeader.title?.trim()) {
    lines.push(
      `${state.eventHeader.title.trim()}${
        state.eventHeader.subtitle?.trim() ? ` · ${state.eventHeader.subtitle.trim()}` : ''
      }`
    );
  }
  lines.push(`Especial / Pista: ${stageName}`);
  if (distKm > 0) {
    lines.push(`Extensão Oficial: ${distKm.toFixed(1).replace('.', ',')} km`);
  }
  if (state.stageStats.showTime && state.stageStats.officialTime?.trim()) {
    lines.push(`Tempo da Especial: ${state.stageStats.officialTime.trim()}`);
  }
  if (maxSpeed > 5) {
    lines.push(`Velocidade Máxima (Telemetria): ${Math.round(maxSpeed)} km/h`);
  }
  if (maxG > 0.2) {
    lines.push(`Pico Força G: ${maxG.toFixed(1)} G`);
  }
  if (crewPart) {
    const carInfo = [crew.carModel?.trim(), crew.category?.trim()].filter(Boolean).join(' · ');
    lines.push(`Dupla: ${crewPart}${carInfo ? ` (${carInfo})` : ''}`);
  }
  if (crew.instagram?.trim()) {
    lines.push(`Instagram: ${crew.instagram.trim()}`);
  }
  lines.push('');
  lines.push('Editado e sincronizado com telemetria GPS no PitStop Reels Studio · PitStop-Sports.');

  return {
    title,
    description: lines.join('\n').slice(0, 5000),
  };
}

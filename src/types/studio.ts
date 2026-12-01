export type OverlayId =
  | 'eventHeader'
  | 'minimap'
  | 'stageStats'
  | 'crewBadge'
  | 'elevationChart';

export type OverlayStyle = 'clean' | 'card';

export type VisualFilterId =
  | 'original'
  | 'wrc-dust'
  | 'asfalto-noturno'
  | 'grupo-b-80s'
  | 'color-splash'
  | 'hdr-adrenalina'
  | 'golden-hour'
  | 'teal-orange'
  | 'noir'
  | 'serra-neblina';

export type AudioTrackId =
  | 'none'
  | 'adrenaline'
  | 'synthwave'
  | 'percussion'
  | 'podium'
  | 'apex';

export type LayoutPresetId =
  | 'resultado'
  | 'tracado'
  | 'minimalista'
  | 'dupla'
  | 'capa';

export interface TrackPoint {
  lat: number;
  lon: number;
  ele?: number;
  distKm: number;
}

export interface RallyStage {
  id: string;
  name: string;
  customName: string;
  description: string;
  officialLengthLine: string;
  scheduleLine: string;
  isIgnoredByDefault: boolean;
  points: TrackPoint[];
  distanceKm: number;
  minElevation: number | null;
  maxElevation: number | null;
  elevationGain: number | null;
  elevationSource: 'open-meteo' | 'kml' | 'fallback' | 'loading';
}

export interface OverlayTransform {
  x: number; // Normalized 0..1 center X on 1080x1920
  y: number; // Normalized 0..1 center Y on 1080x1920
  scale: number; // 0.6..1.8
  visible: boolean;
  bgStyle: OverlayStyle;
}

export type OverlayMap = Record<OverlayId, OverlayTransform>;

export interface MediaState {
  type: 'image' | 'video';
  src: string;
  fileName: string;
  panX: number; // -1..1
  panY: number; // -1..1
  zoom: number; // 1.0..3.0
  kenBurns: boolean;
  brightness: number; // 0.5..1.5
  contrast: number; // 0.5..1.5
  vignette: number; // 0..1
  visualFilter: VisualFilterId;
  filterIntensity: number; // 0..1
  originalVideoDuration: number | null;
}

export interface AudioConfig {
  trackId: AudioTrackId;
  countdownSfx: boolean;
  engineTurboSfx: boolean;
  musicVolume: number; // 0..1
  videoVolume: number; // 0..1
}

export interface MinimapConfig {
  color: string;
  thickness: number;
  neonGlow: number;
  showOtherStages: boolean;
}

export interface StageStatsConfig {
  officialTime: string; // MM:SS or MM:SS.d
  showTime: boolean;
  showAvgSpeed: boolean;
}

export type CrewFlagId =
  | 'none'
  | 'br'
  | 'rs'
  | 'ar'
  | 'uy'
  | 'py'
  | 'cl'
  | 'pt'
  | 'it';

export interface CrewBadgeConfig {
  carNumber: string;
  driver: string;
  coDriver: string;
  team: string;
  instagram: string;
  placement: string; // '' | '1º' | '2º' | '3º' | custom
  category: string;
  flag: CrewFlagId;
  carModel: string;
}

export interface EventHeaderConfig {
  title: string;
  subtitle: string;
  logoSrc: string | null;
  showLogo: boolean;
}

export interface StudioState {
  stages: RallyStage[];
  activeStageId: string;
  ignoreTransit: boolean;
  durationSec: number;
  media: MediaState;
  audio: AudioConfig;
  overlays: OverlayMap;
  minimap: MinimapConfig;
  stageStats: StageStatsConfig;
  crewBadge: CrewBadgeConfig;
  eventHeader: EventHeaderConfig;
}

export interface OverlayRect {
  id: OverlayId;
  x: number; // 1080px space
  y: number; // 1920px space
  width: number;
  height: number;
}

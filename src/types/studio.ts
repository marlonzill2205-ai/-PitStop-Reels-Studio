export type OverlayId =
  | 'eventHeader'
  | 'minimap'
  | 'stageStats'
  | 'crewBadge'
  | 'podiumSeal'
  | 'elevationChart'
  | 'gpsLocation'
  | 'stageSchedule'
  | 'stageIntro'
  | 'broadcastBar'
  | 'interviewHeadline'
  | 'eventWatermark'
  | 'eventSummary';

export type EditorMode = 'quick' | 'timeline';
export type MainMenuStep = 'home' | 'video' | 'dados';
export type OverlayStyle = 'clean' | 'card';

export type EnterAnimationType =
  | 'none'
  | 'neon-flash'
  | 'slide'
  | 'split-slide'
  | 'shake-hit'
  | 'wipe-curtain'
  | 'glitch'
  | 'bounce'
  | 'spin'
  | 'zoom-in'
  | 'typewriter';

export type LoopAnimationType = 'none' | 'neon-pulse' | 'pulse';

export type ExitAnimationType =
  | 'none'
  | 'slide-out'
  | 'split-slide-out'
  | 'wipe-close'
  | 'glitch-out'
  | 'shake-out'
  | 'flicker-off'
  | 'shrink'
  | 'fade-out';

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

export type LayoutPresetId =
  | 'reels-seguro'
  | 'resultado'
  | 'tracado'
  | 'minimalista'
  | 'dupla'
  | 'capa'
  | 'transmissao';

export type BackgroundMode = 'media' | 'transparent';
export type TransparentVideoBg = 'chroma-green' | 'blend-black';

export type ClipSpeed = 0.5 | 1 | 1.5;
export type ClipTransitionType =
  | 'cut'
  | 'whip-pan'
  | 'zoom-through'
  | 'racing-wipe'
  | 'flash'
  | 'fade';

export interface SoundtrackConfig {
  enabled: boolean;
  src: string | null;
  fileName: string;
  volume: number; // 0..1
  offsetSec: number;
}

export interface TimelineClip {
  id: string;
  type: 'image' | 'video';
  src: string;
  fileName: string;
  rawDuration: number; // Max duration of source (video length or 60s for image)
  trimStart: number; // Source start sec
  trimEnd: number; // Source end sec
  speed: ClipSpeed;
  transitionIn: ClipTransitionType;
  volume: number; // 0..1 original clip audio
  panX: number; // -1.25..1.25
  panY: number; // -1.25..1.25
  zoom: number; // 1..3
  kenBurns: boolean;
}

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
  startTime: number; // Timeline In (seconds)
  endTime: number | null; // Timeline Out (seconds, null = end of timeline)
  enterAnimation: EnterAnimationType;
  loopAnimation: LoopAnimationType;
  exitAnimation: ExitAnimationType;
}

export type OverlayMap = Record<OverlayId, OverlayTransform>;

export interface MediaState {
  brightness: number; // 0.5..1.5
  contrast: number; // 0.5..1.5
  vignette: number; // 0..1
  visualFilter: VisualFilterId;
  filterIntensity: number; // 0..1
  backgroundMode: BackgroundMode;
  transparentVideoBg: TransparentVideoBg;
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
  showAltitude?: boolean;
}

export type CrewFlagId =
  | 'none'
  | 'rs'
  | 'br'
  | 'ar'
  | 'uy'
  | 'py'
  | 'cl'
  | 'pt'
  | 'it';

export type CarBrandId =
  | 'none'
  | 'fiat'
  | 'peugeot'
  | 'volkswagen'
  | 'hyundai'
  | 'renault'
  | 'ford'
  | 'mitsubishi'
  | 'subaru'
  | 'toyota'
  | 'citroen';

export type CrewDisplayMode = 'both' | 'driver' | 'coDriver';

export type CrewBadgeVisualStyle =
  | 'classic'
  | 'wrc-strip'
  | 'footer-bar'
  | 'vertical-sport';

export interface CrewBadgeConfig {
  carNumber: string;
  driver: string;
  coDriver: string;
  team: string;
  instagram: string;
  placement: string; // '1º' | '2º' | '3º' | custom
  podiumLabel?: string; // e.g. 'PÓDIO' | 'GERAL'
  category: string;
  flag: CrewFlagId;
  coDriverFlag: CrewFlagId;
  carBrand: CarBrandId;
  carModel: string;
  displayMode?: CrewDisplayMode;
  visualStyle?: CrewBadgeVisualStyle;
}

export interface SavedCrewProfile {
  id: string;
  crew: CrewBadgeConfig;
  updatedAt: number;
}

export type WatermarkMode = 'cutout' | 'badge' | 'original';

export interface EventWatermarkConfig {
  enabled: boolean;
  src: string | null;
  mode: WatermarkMode;
  opacity: number; // 0.15..1.0
}

export interface EventHeaderConfig {
  title: string;
  subtitle: string;
  logoSrc: string | null;
  showLogo: boolean;
}

export interface GpsLocationConfig {
  title: string;
  coordsOrCity: string;
  dayShift: string;
}

export interface StageScheduleConfig {
  headerLabel: string;
  maxItems: number;
}

export interface StageIntroConfig {
  topBannerText: string;
  passCountText: string;
  lengthBadgeText: string;
}

export interface BroadcastBarConfig {
  rightBlockColor: string;
  rightMetricMode: 'time' | 'distance';
}

export interface InterviewHeadlineConfig {
  tag: string;
  tagColor: string;
  headline: string;
}

export interface EventSummaryStageItem {
  id: string;
  stageId?: string;
  codeLabel: string;
  name: string;
  distanceKm: number;
  timesText: string;
  passCount: number;
}

export interface EventSummaryConfig {
  eventName: string;
  badgeLabel: string;
  showMiniTracks: boolean;
  stages: EventSummaryStageItem[];
  totalStagesCount: number;
  totalTimedKm: number;
}

export type FreeTextStyle = 'clean-outline' | 'red-banner' | 'dark-box';
export type FreeTextFont = 'condensed' | 'impact' | 'modern';
export type FreeTextLayoutMode = 'single' | 'two-line';
export type FreeTextAlign = 'left' | 'center' | 'right';

export interface FreeTextItem {
  id: string;
  layoutMode?: FreeTextLayoutMode;
  align?: FreeTextAlign;
  text: string;
  color: string;
  line1Scale?: number; // 1.0..1.5 (100%..150%)
  subtitleText?: string;
  subtitleColor?: string;
  line2Scale?: number; // 0.5..0.85 (50%..85%)
  style: FreeTextStyle;
  font: FreeTextFont;
  startTime: number;
  endTime: number | null;
  enterAnimation: EnterAnimationType;
  loopAnimation: LoopAnimationType;
  exitAnimation: ExitAnimationType;
  x: number;
  y: number;
  scale: number;
  visible: boolean;
}

export type SelectedElement =
  | { kind: 'overlay'; id: OverlayId }
  | { kind: 'text'; id: string }
  | null;

export interface StudioState {
  stages: RallyStage[];
  activeStageId: string;
  ignoreTransit: boolean;
  durationSec: number; // Used when backgroundMode === 'transparent', or mirrors sum of clips
  clips: TimelineClip[];
  activeClipId: string;
  media: MediaState;
  overlays: OverlayMap;
  minimap: MinimapConfig;
  stageStats: StageStatsConfig;
  crewBadge: CrewBadgeConfig;
  eventHeader: EventHeaderConfig;
  eventWatermark: EventWatermarkConfig;
  gpsLocation: GpsLocationConfig;
  stageSchedule: StageScheduleConfig;
  stageIntro: StageIntroConfig;
  broadcastBar: BroadcastBarConfig;
  interviewHeadline: InterviewHeadlineConfig;
  eventSummary: EventSummaryConfig;
  freeTexts: FreeTextItem[];
  soundtrack?: SoundtrackConfig;
}

export interface OverlayRect {
  kind: 'overlay' | 'text';
  id: string;
  x: number; // 1080px space
  y: number; // 1920px space
  width: number;
  height: number;
}

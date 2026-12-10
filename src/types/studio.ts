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
  | 'eventSummary'
  | 'hudFooter'
  | 'hudSpeedometer'
  | 'hudGForce'
  | 'hudTimeDelta';

export type EditorMode = 'quick' | 'timeline';
export type MainMenuStep = 'home' | 'video' | 'dados';
export type OverlayStyle = 'clean' | 'card';
export type AspectRatioId = '9:16' | '4:5' | '1:1' | '16:9';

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
  | 'hdr-parabrisa'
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
  | 'cross-dissolve'
  | 'whip-pan'
  | 'zoom-through'
  | 'racing-wipe'
  | 'flash'
  | 'fade';

export interface SoundtrackConfig {
  enabled: boolean;
  src: string | null;
  localFilePath?: string;
  fileName: string;
  volume: number; // 0..1
  offsetSec: number;
}

export interface TimelineClip {
  id: string;
  type: 'image' | 'video';
  src: string;
  localFilePath?: string;
  fileName: string;
  rawDuration: number; // Max duration of source (video length up to 1800s or image duration)
  trimStart: number; // Source start sec
  trimEnd: number; // Source end sec
  speed: ClipSpeed;
  transitionIn: ClipTransitionType;
  volume: number; // 0..1 original clip audio
  panX: number; // -1.25..1.25
  panY: number; // -1.25..1.25
  zoom: number; // 1..3
  kenBurns: boolean;
  sourceWidth?: number;
  sourceHeight?: number;
  metadataResolved?: boolean;
}

export interface TrackPoint {
  lat: number;
  lon: number;
  ele?: number;
  distKm: number;
}

export interface TelemetryTrap {
  id: string;
  name: string;
  kind: 'start' | 'split' | 'finish';
  stageElapsedMs: number;
  distKm: number;
  lat: number;
  lon: number;
  speedKmh: number;
}

export interface TelemetryPoint {
  lat: number;
  lon: number;
  speedKmh: number;
  headingDeg: number;
  altitudeM: number;
  stageElapsedMs: number;
  distKm: number;
  gLat: number;
  gLon: number;
  gTotal: number;
}

export interface TelemetryPass {
  id: string;
  name: string;
  subLabel?: string;
  passNumber: number;
  isBaseReference?: boolean;
  hasRealSpeeds: boolean;
  startTimeLabel?: string;
  durationMs: number;
  distanceKm: number;
  maxSpeedKmh: number;
  maxGLat: number;
  maxGLon: number;
  trace: TelemetryPoint[];
  traps: TelemetryTrap[];
}

export interface TelemetryTrack {
  id: string;
  stageId: string;
  name: string;
  referenceDistanceKm: number;
  durationMs: number;
  maxSpeedKmh: number;
  maxGLat: number;
  maxGLon: number;
  baseTrace: TelemetryPoint[];
  traps: TelemetryTrap[];
  passes?: TelemetryPass[];
  activePassId?: string | null;
  hasRecordedPasses?: boolean;
}

export interface TelemetrySample {
  hasRealTelemetry: boolean;
  telemetryTimeSec: number;
  durationSec: number;
  progress: number;
  speedKmh: number;
  gLat: number;
  gLon: number;
  gTotal: number;
  headingDeg: number;
  altitudeM: number;
  distKm: number;
  totalDistKm: number;
  lat: number;
  lon: number;
  elapsedMs: number;
  currentTrapLabel: string;
  deltaSec: number | null;
  deltaText: string;
}

export interface TelemetrySyncConfig {
  appName: string;
  fileName: string;
  tracks: TelemetryTrack[];
  activeTrackId: string | null;
  videoAnchorSec: number;
  telemetryAnchorSec: number;
  isLocked: boolean;
  previewTelemetrySec: number;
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

export type AudioVoiceFilterId = 'original' | 'balanced' | 'voice-focus';

export interface MediaState {
  brightness: number; // 0.5..1.5
  contrast: number; // 0.5..1.5
  saturation?: number; // 0.5..1.5 (default 1)
  temperature?: number; // -1..1 (-100 Frio .. +100 Quente, default 0)
  vignette: number; // 0..1
  visualFilter: VisualFilterId;
  filterIntensity: number; // 0..1
  backgroundMode: BackgroundMode;
  transparentVideoBg: TransparentVideoBg;
  voiceFilter?: AudioVoiceFilterId;
  audioGain?: number; // 0.5..2.0 (50%..200%, default 1)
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

export interface SponsorLogoItem {
  id: string;
  src: string;
  name: string;
}

export interface SponsorBarConfig {
  enabled: boolean;
  logos: SponsorLogoItem[];
  position: 'bottom' | 'top';
  mode: 'cutout' | 'original';
  size: number; // 0.7..1.4
  opacity: number; // 0.2..1.0
  showBackdrop: boolean;
}

export type SplitScreenMode = 'none' | 'top-bottom' | 'left-right';

export interface SplitMediaConfig {
  type: 'image' | 'video';
  src: string;
  localFilePath?: string;
  fileName: string;
  rawDuration: number;
  panX: number;
  panY: number;
  zoom: number;
  volume: number;
}

export interface SplitScreenConfig {
  mode: SplitScreenMode;
  dividerGap: number; // px in 1080px space
  secondaryMedia: SplitMediaConfig | null;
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
  aspectRatio?: AspectRatioId;
  stages: RallyStage[];
  activeStageId: string;
  ignoreTransit: boolean;
  durationSec: number; // Used when backgroundMode === 'transparent', or mirrors sum of clips
  clips: TimelineClip[];
  activeClipId: string;
  media: MediaState;
  splitScreen?: SplitScreenConfig;
  overlays: OverlayMap;
  minimap: MinimapConfig;
  stageStats: StageStatsConfig;
  crewBadge: CrewBadgeConfig;
  eventHeader: EventHeaderConfig;
  eventWatermark: EventWatermarkConfig;
  sponsorBar?: SponsorBarConfig;
  gpsLocation: GpsLocationConfig;
  stageSchedule: StageScheduleConfig;
  stageIntro: StageIntroConfig;
  broadcastBar: BroadcastBarConfig;
  interviewHeadline: InterviewHeadlineConfig;
  eventSummary: EventSummaryConfig;
  freeTexts: FreeTextItem[];
  soundtrack?: SoundtrackConfig;
  telemetrySync?: TelemetrySyncConfig;
}

export interface OverlayRect {
  kind: 'overlay' | 'text';
  id: string;
  x: number; // 1080px space
  y: number; // dynamic canvas height space
  width: number;
  height: number;
}

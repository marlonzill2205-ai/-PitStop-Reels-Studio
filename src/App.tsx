import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Film,
  Grid,
  HardDrive,
  Home,
  Loader2,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Route,
  Scissors,
  Share2,
  SlidersHorizontal,
  Type,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  X,
  Youtube,
} from 'lucide-react';
import { CanvasPreview, ELEMENT_LABELS } from './components/CanvasPreview';
import {
  EditorPanels,
  type FocusedAccordionRequest,
  type StudioTab,
} from './components/EditorPanels';
import { HomeScreen } from './components/HomeScreen';
import { TimelineStudio } from './components/TimelineStudio';
import { BatchQueueBar } from './components/BatchQueueBar';
import {
  YoutubeExportModal,
  type ExportLaunchOptions,
} from './components/YoutubeExportModal';
import type {
  AspectRatioId,
  BroadcastBarConfig,
  CrewBadgeConfig,
  EnterAnimationType,
  EventHeaderConfig,
  EventSummaryConfig,
  EventWatermarkConfig,
  ExitAnimationType,
  FreeTextItem,
  GpsLocationConfig,
  InterviewHeadlineConfig,
  LayoutPresetId,
  LoopAnimationType,
  MainMenuStep,
  MinimapConfig,
  OverlayId,
  OverlayTransform,
  RallyStage,
  SavedCrewProfile,
  SelectedElement,
  SoundtrackConfig,
  SplitMediaConfig,
  SplitScreenConfig,
  SponsorBarConfig,
  SponsorLogoItem,
  StageIntroConfig,
  StageScheduleConfig,
  StageStatsConfig,
  StudioState,
  TelemetrySyncConfig,
  TimelineClip,
} from './types/studio';
import {
  ASPECT_RATIO_OPTIONS,
  clampStudioElementsToAspectRatio,
  getCanvasDimensions,
} from './utils/canvasRenderer';
import {
  deleteOfflineDraft,
  duplicateOfflineDraft,
  exportPitstopBackupFile,
  hydrateStudioStateFromOffline,
  listOfflineDrafts,
  parsePitstopBackupFile,
  saveOfflineDraft,
  saveRecoverableSessionDraft,
  type OfflineDraftItem,
} from './utils/draftsStorage';
import { enrichStageElevation } from './utils/elevation';
import {
  buildExportVideoFilename,
  exportPng1080x1920,
  exportVerticalVideo,
  getExportResolutionPresets,
  getRecommendedResolutionPreset,
  openDiskStreamForVideo,
  resolveVideoExportQuality,
  saveExportedMediaWithPickerOrDownload,
  shareExportedMedia,
  type DiskVideoStreamHandle,
  type ExportConfigOverride,
  type ExportedMediaAsset,
  type ExportFpsOption,
  type ExportResolutionPreset,
  type VideoExportProgressMeta,
  type VideoQualityMode,
} from './utils/exporter';
import {
  setActivePreviewVideoElement,
  syncLiveVideoAudioGain,
} from './utils/liveAudioMonitor';
import {
  SAMPLE_RALLY_KML,
  buildEventSummaryFromStages,
  parseKmlDocument,
} from './utils/kmlParser';
import { applyLayoutPreset } from './utils/layoutPresets';
import {
  DEFAULT_CREW_BADGE,
  DEFAULT_EVENT_WATERMARK,
  DEFAULT_SPLIT_SCREEN,
  DEFAULT_SPONSOR_BAR,
  DEFAULT_TELEMETRY_SYNC,
  loadActiveCrewProfileId,
  loadCrewProfileCache,
  loadCrewProfiles,
  loadEventWatermarkCache,
  loadStudioSessionCache,
  normalizeCrewBadge,
  saveActiveCrewProfileId,
  saveCrewProfileCache,
  saveCrewProfiles,
  saveEventWatermarkCache,
  saveRecoverableSessionCache,
  saveStudioSessionCache,
} from './utils/storage';
import {
  loadYoutubeConnection,
  saveYoutubeConnection,
} from './utils/youtubeStorage';
import {
  cloneStudioStateForBatch,
  resolveBatchMediaResources,
  type BatchQueueItem,
} from './utils/batchQueue';
import { generateYoutubeThumbnail1920x1080 } from './utils/youtubeThumbnail';
import {
  applyPassToTelemetryTrack,
  buildTelemetryTracksFromKmlDocument,
  formatTelemetryClock,
  isPitstopTelemetryJson,
  parsePitstopTelemetryJson,
  resolveActiveTelemetryTrack,
  resolveTelemetryTimeSec,
} from './utils/telemetryParser';
import { getTotalTimelineDuration, resolveClipAtTime } from './utils/timeline';
import { fileToCompactDataUrl, generateProcessedWatermarkCanvas } from './utils/watermarkProcessor';

const DEFAULT_RALLY_IMAGE = './src/assets/images/rally_stage_default_1796150577751.jpg';
const DEFAULT_HEADER_TITLE = 'RALLY DA SERRA GAÚCHA';
const DEFAULT_HEADER_SUBTITLE = 'Bento Gonçalves · RS · Etapa Oficial';

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function extractLocalFilePath(file: File): string | undefined {
  if (typeof window !== 'undefined') {
    const api = window.electronAPI || window.pitstopElectron;
    if (api?.getFilePath) {
      const resolved = api.getFilePath(file);
      if (resolved) return resolved;
    }
  }
  const extra = file as File & { path?: string; localFilePath?: string };
  if (typeof extra.localFilePath === 'string' && extra.localFilePath.length > 0) {
    return extra.localFilePath;
  }
  return typeof extra.path === 'string' && extra.path.length > 0 ? extra.path : undefined;
}

function makeClip(
  partial: Partial<TimelineClip> & Pick<TimelineClip, 'type' | 'src' | 'fileName'>
): TimelineClip {
  const rawDur = partial.rawDuration ?? (partial.type === 'image' ? 5 : 10);
  return {
    id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: partial.type,
    src: partial.src,
    localFilePath: partial.localFilePath,
    fileName: partial.fileName,
    rawDuration: rawDur,
    trimStart: partial.trimStart ?? 0,
    trimEnd: partial.trimEnd ?? rawDur,
    speed: partial.speed ?? 1,
    transitionIn: partial.transitionIn ?? 'cut',
    volume: partial.volume ?? 1,
    panX: partial.panX ?? 0,
    panY: partial.panY ?? 0,
    zoom: partial.zoom ?? 1,
    kenBurns: partial.kenBurns ?? partial.type === 'image',
    sourceWidth: partial.sourceWidth,
    sourceHeight: partial.sourceHeight,
    metadataResolved: partial.metadataResolved ?? partial.type === 'image',
  };
}

function createDefaultFreeText(index: number): FreeTextItem {
  return {
    id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text:
      index === 0
        ? 'VAMOS PRA CIMA!'
        : index === 1
        ? 'PÉ EMBAIXO'
        : index === 2
        ? 'ESPECIAL COMPLETA'
        : index === 3
        ? 'FLAT OUT!'
        : 'ONBOARD RALLY',
    color: '#FFFFFF',
    style: 'red-banner',
    font: 'condensed',
    layoutMode: 'single',
    align: 'center',
    line1Scale: 1.2,
    subtitleText: 'SS2 • CURVA DE ALTA',
    subtitleColor: '#FACC15',
    line2Scale: 0.65,
    startTime: 0,
    endTime: null,
    enterAnimation: 'slide',
    loopAnimation: 'none',
    exitAnimation: 'none',
    x: 0.5,
    y: 0.3 + (index % 4) * 0.09,
    scale: 1,
    visible: true,
  };
}

function makeBaseOverlay(
  x: number,
  y: number,
  scale: number,
  visible: boolean,
  bgStyle: 'clean' | 'card',
  enterAnimation: EnterAnimationType = 'none',
  loopAnimation: LoopAnimationType = 'none',
  exitAnimation: ExitAnimationType = 'none'
): OverlayTransform {
  return {
    x,
    y,
    scale,
    visible,
    bgStyle,
    startTime: 0,
    endTime: null,
    enterAnimation,
    loopAnimation,
    exitAnimation,
  };
}

function buildBaseTemplateState(crewOverride?: CrewBadgeConfig): StudioState {
  const {
    documentName,
    supportLocationName,
    supportLocationCoordsDms,
    stages: initialStages,
    eventSummary: initialEventSummary,
  } = parseKmlDocument(SAMPLE_RALLY_KML);
  const firstVisible =
    initialStages.find((s) => !s.isIgnoredByDefault) || initialStages[0];

  const defaultClip = makeClip({
    id: 'clip-default',
    type: 'image',
    src: DEFAULT_RALLY_IMAGE,
    fileName: 'rally-serra-padrao.jpg',
    rawDuration: 15,
    trimStart: 0,
    trimEnd: 15,
    kenBurns: true,
  });

  const cachedWatermark = loadEventWatermarkCache();

  return {
    aspectRatio: '9:16',
    stages: initialStages,
    activeStageId: firstVisible?.id || '',
    ignoreTransit: true,
    durationSec: 15,
    clips: [defaultClip],
    activeClipId: defaultClip.id,
    splitScreen: { ...DEFAULT_SPLIT_SCREEN },
    media: {
      brightness: 1,
      contrast: 1,
      vignette: 0.35,
      visualFilter: 'original',
      filterIntensity: 1,
      backgroundMode: 'media',
      transparentVideoBg: 'chroma-green',
      voiceFilter: 'original',
    },
    overlays: {
      eventHeader: makeBaseOverlay(0.5, 0.095, 0.96, false, 'card'),
      minimap: makeBaseOverlay(0.74, 0.31, 0.95, false, 'clean'),
      stageStats: makeBaseOverlay(0.32, 0.59, 0.95, false, 'card'),
      crewBadge: makeBaseOverlay(0.35, 0.735, 0.96, false, 'card'),
      podiumSeal: makeBaseOverlay(0.83, 0.735, 0.96, false, 'card'),
      elevationChart: makeBaseOverlay(0.5, 0.875, 0.96, false, 'card'),
      gpsLocation: makeBaseOverlay(0.42, 0.22, 0.95, false, 'clean', 'slide'),
      stageSchedule: makeBaseOverlay(0.5, 0.49, 0.96, false, 'card', 'slide'),
      stageIntro: makeBaseOverlay(0.5, 0.46, 0.94, false, 'card', 'zoom-in'),
      broadcastBar: makeBaseOverlay(0.5, 0.88, 0.98, false, 'card', 'slide', 'none', 'slide-out'),
      interviewHeadline: makeBaseOverlay(0.5, 0.78, 0.96, false, 'card', 'typewriter', 'none', 'fade-out'),
      eventWatermark: makeBaseOverlay(0.8, 0.78, 0.9, false, 'clean'),
      eventSummary: makeBaseOverlay(0.5, 0.48, 0.94, false, 'card', 'slide'),
      hudFooter: makeBaseOverlay(0.5, 0.875, 0.96, true, 'clean'),
      hudSpeedometer: makeBaseOverlay(0.22, 0.72, 0.92, false, 'clean'),
      hudGForce: makeBaseOverlay(0.78, 0.72, 0.92, false, 'clean'),
      hudTimeDelta: makeBaseOverlay(0.5, 0.22, 0.95, false, 'card'),
    },
    minimap: {
      color: '#DC2626',
      thickness: 8,
      neonGlow: 16,
      showOtherStages: true,
    },
    stageStats: {
      officialTime: '06:48.4',
      showTime: true,
      showAvgSpeed: true,
      showAltitude: false,
    },
    crewBadge: crewOverride ? normalizeCrewBadge(crewOverride) : { ...DEFAULT_CREW_BADGE },
    eventHeader: {
      title: documentName || DEFAULT_HEADER_TITLE,
      subtitle: DEFAULT_HEADER_SUBTITLE,
      logoSrc: null,
      showLogo: true,
    },
    eventWatermark: cachedWatermark || { ...DEFAULT_EVENT_WATERMARK },
    gpsLocation: {
      title: supportLocationName || 'SHAKEDOWN',
      coordsOrCity: supportLocationCoordsDms || "29°08'40.2\"S 51°29'45.6\"W",
      dayShift: 'SEXTA-FEIRA',
    },
    stageSchedule: {
      headerLabel: 'CRONOGRAMA',
      maxItems: 6,
    },
    stageIntro: {
      topBannerText: documentName || DEFAULT_HEADER_TITLE,
      passCountText: '2 PASSAGENS',
      lengthBadgeText: '',
    },
    broadcastBar: {
      rightBlockColor: '#DC2626',
      rightMetricMode: 'time',
    },
    interviewHeadline: {
      tag: 'ENTREVISTA',
      tagColor: '#DC2626',
      headline: 'PILOTO ANDERSON GRAEFF PROJETA PRÓXIMA ESPECIAL',
    },
    eventSummary: initialEventSummary,
    freeTexts: [],
    soundtrack: {
      enabled: false,
      src: null,
      fileName: '',
      volume: 0.65,
      offsetSec: 0,
    },
    sponsorBar: { ...DEFAULT_SPONSOR_BAR, logos: [] },
    telemetrySync: { ...DEFAULT_TELEMETRY_SYNC },
  };
}

function buildInitialState(): StudioState {
  const baseState = buildBaseTemplateState();
  const fallbackClip = baseState.clips[0];
  const cachedSession = loadStudioSessionCache();
  const cachedCrew = loadCrewProfileCache();

  if (cachedSession) {
    const mergedStages =
      Array.isArray(cachedSession.stages) && cachedSession.stages.length > 0
        ? cachedSession.stages.map((st) => ({
            ...st,
            officialLengthLine:
              st.officialLengthLine ??
              (!st.isIgnoredByDefault
                ? `EXTENSÃO OFICIAL: ${(st.distanceKm || 0).toFixed(1).replace('.', ',')} km`
                : ''),
            scheduleLine: st.scheduleLine ?? '',
          }))
        : baseState.stages;

    const mergedOverlays = { ...baseState.overlays };
    if (cachedSession.overlays) {
      (Object.keys(baseState.overlays) as OverlayId[]).forEach((key) => {
        const oldOv = cachedSession.overlays?.[key] as
          | (Partial<OverlayTransform> & { animation?: string })
          | undefined;
        if (oldOv) {
          const legacyEnter: EnterAnimationType =
            oldOv.enterAnimation ||
            (oldOv.animation === 'dynamic' || oldOv.animation === 'lower-third'
              ? 'slide'
              : baseState.overlays[key].enterAnimation);
          const legacyExit: ExitAnimationType =
            oldOv.exitAnimation ||
            (oldOv.animation === 'lower-third'
              ? 'slide-out'
              : baseState.overlays[key].exitAnimation);
          mergedOverlays[key] = {
            ...baseState.overlays[key],
            ...oldOv,
            startTime: oldOv.startTime ?? 0,
            endTime: oldOv.endTime ?? null,
            enterAnimation: legacyEnter,
            loopAnimation: oldOv.loopAnimation ?? 'none',
            exitAnimation: legacyExit,
          };
        }
      });
    }

    const mergedClips: TimelineClip[] =
      Array.isArray(cachedSession.clips) && cachedSession.clips.length > 0
        ? cachedSession.clips.map((c) => ({
            ...fallbackClip,
            ...c,
          }))
        : baseState.clips;

    const mergedTexts: FreeTextItem[] = Array.isArray(cachedSession.freeTexts)
      ? cachedSession.freeTexts.map((t) => {
          const legacy = t as FreeTextItem & { animation?: string; exitMidway?: boolean };
          return {
            ...createDefaultFreeText(0),
            ...legacy,
            startTime: legacy.startTime ?? 0,
            endTime: legacy.endTime ?? null,
            enterAnimation:
              legacy.enterAnimation ||
              (legacy.animation === 'slide-wrc'
                ? 'slide'
                : legacy.animation === 'bounce-pop'
                ? 'bounce'
                : legacy.animation === 'spin-in'
                ? 'spin'
                : legacy.animation === 'neon-flash'
                ? 'neon-flash'
                : legacy.animation === 'typewriter'
                ? 'typewriter'
                : 'none'),
            loopAnimation: legacy.loopAnimation ?? 'none',
            exitAnimation:
              legacy.exitAnimation || (legacy.exitMidway ? 'fade-out' : 'none'),
          };
        })
      : [];

    return {
      ...baseState,
      ...cachedSession,
      aspectRatio:
        cachedSession.aspectRatio === '4:5' ||
        cachedSession.aspectRatio === '1:1' ||
        cachedSession.aspectRatio === '16:9'
          ? cachedSession.aspectRatio
          : '9:16',
      stages: mergedStages,
      clips: mergedClips,
      activeClipId: cachedSession.activeClipId || mergedClips[0]?.id || fallbackClip.id,
      splitScreen: cachedSession.splitScreen
        ? {
            ...DEFAULT_SPLIT_SCREEN,
            ...cachedSession.splitScreen,
          }
        : baseState.splitScreen,
      media: {
        ...baseState.media,
        ...(cachedSession.media || {}),
        backgroundMode: cachedSession.media?.backgroundMode || 'media',
        transparentVideoBg: cachedSession.media?.transparentVideoBg || 'chroma-green',
      },
      overlays: mergedOverlays,
      minimap: { ...baseState.minimap, ...(cachedSession.minimap || {}) },
      stageStats: { ...baseState.stageStats, ...(cachedSession.stageStats || {}) },
      crewBadge: normalizeCrewBadge({
        ...baseState.crewBadge,
        ...(cachedSession.crewBadge || {}),
        ...(cachedCrew || {}),
      }),
      eventHeader: { ...baseState.eventHeader, ...(cachedSession.eventHeader || {}) },
      eventWatermark: {
        ...baseState.eventWatermark,
        ...(cachedSession.eventWatermark || {}),
      },
      gpsLocation: { ...baseState.gpsLocation, ...(cachedSession.gpsLocation || {}) },
      stageSchedule: { ...baseState.stageSchedule, ...(cachedSession.stageSchedule || {}) },
      stageIntro: { ...baseState.stageIntro, ...(cachedSession.stageIntro || {}) },
      broadcastBar: { ...baseState.broadcastBar, ...(cachedSession.broadcastBar || {}) },
      interviewHeadline: {
        ...baseState.interviewHeadline,
        ...(cachedSession.interviewHeadline || {}),
      },
      eventSummary: {
        ...baseState.eventSummary,
        ...(cachedSession.eventSummary || {}),
      },
      freeTexts: mergedTexts,
      soundtrack: cachedSession.soundtrack
        ? { ...baseState.soundtrack!, ...cachedSession.soundtrack }
        : baseState.soundtrack,
      sponsorBar: cachedSession.sponsorBar
        ? {
            ...DEFAULT_SPONSOR_BAR,
            ...cachedSession.sponsorBar,
            logos: Array.isArray(cachedSession.sponsorBar.logos)
              ? cachedSession.sponsorBar.logos.slice(0, 5)
              : [],
          }
        : baseState.sponsorBar,
      telemetrySync: cachedSession.telemetrySync
        ? {
            ...DEFAULT_TELEMETRY_SYNC,
            ...cachedSession.telemetrySync,
            tracks: Array.isArray(cachedSession.telemetrySync.tracks)
              ? cachedSession.telemetrySync.tracks
              : [],
          }
        : baseState.telemetrySync,
    };
  }

  if (cachedCrew) {
    return {
      ...baseState,
      crewBadge: normalizeCrewBadge({
        ...baseState.crewBadge,
        ...cachedCrew,
      }),
    };
  }

  return baseState;
}

export default function App() {
  const [state, setState] = useState<StudioState>(() => buildInitialState());
  const [historyPast, setHistoryPast] = useState<StudioState[]>([]);
  const [historyFuture, setHistoryFuture] = useState<StudioState[]>([]);
  const lastCoalesceRef = useRef<{ key: string; ts: number } | null>(null);

  // Commit state change into Undo/Redo history stack (coalescing rapid slider/drag ticks)
  const commitState = useCallback(
    (updater: (prev: StudioState) => StudioState, coalesceKey?: string) => {
      setState((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;

        const now = performance.now();
        const lastCoalesce = lastCoalesceRef.current;
        const shouldCoalesce =
          Boolean(coalesceKey) &&
          lastCoalesce !== null &&
          lastCoalesce.key === coalesceKey &&
          now - lastCoalesce.ts < 550;

        if (coalesceKey) {
          lastCoalesceRef.current = { key: coalesceKey, ts: now };
        } else {
          lastCoalesceRef.current = null;
        }

        if (!shouldCoalesce) {
          setHistoryPast((past) => [...past.slice(-39), prev]);
          setHistoryFuture([]);
        }
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setState((cur) => {
        setHistoryFuture((fut) => [cur, ...fut.slice(0, 39)]);
        return previous;
      });
      return past.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryFuture((fut) => {
      if (fut.length === 0) return fut;
      const next = fut[0];
      setState((cur) => {
        setHistoryPast((past) => [...past.slice(-39), cur]);
        return next;
      });
      return fut.slice(1);
    });
  }, []);

  const [mainStep, setMainStep] = useState<MainMenuStep>('home');
  const [hasEnteredStudio, setHasEnteredStudio] = useState(false);
  const [crewProfiles, setCrewProfiles] = useState<SavedCrewProfile[]>(() => loadCrewProfiles());
  const [activeCrewProfileId, setActiveCrewProfileId] = useState<string>(() =>
    loadActiveCrewProfileId()
  );
  const [drafts, setDrafts] = useState<OfflineDraftItem[]>([]);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<StudioTab>('pista');
  const [mobileStep, setMobileStep] = useState<'edit' | 'preview'>('edit');
  const [mobileSubTab, setMobileSubTab] = useState<StudioTab>('pista');
  const [timelineCollapsed, setTimelineCollapsed] = useState(false);
  const [focusedSection, setFocusedSection] = useState<FocusedAccordionRequest | null>(null);

  const handleNavigateMenuStep = useCallback((step: MainMenuStep) => {
    setSelectedElement(null);
    if (step === 'home') {
      setIsPlaying(false);
    } else {
      setHasEnteredStudio(true);
      if (step === 'video') {
        setTimelineCollapsed(false);
        setMobileStep('edit');
      } else if (step === 'dados') {
        setActiveTab((cur) => (cur === 'midia' ? 'pista' : cur));
        setMobileSubTab((cur) => (cur === 'midia' ? 'pista' : cur));
      }
    }
    setMainStep(step);
  }, []);

  const [selectedElement, setSelectedElement] = useState<SelectedElement>(null);
  const [activeLayoutPreset, setActiveLayoutPreset] = useState<LayoutPresetId | null>(null);
  const [showInstagramGuides, setShowInstagramGuides] = useState(false);

  // Playback (imperative playheadRef drives 60 FPS canvas/needle; React state throttled to 250ms)
  const [currentTime, setCurrentTime] = useState<number>(3.5);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isTelemetryPlaying, setIsTelemetryPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const playheadRef = useRef<number>(3.5);
  const isPlayingRef = useRef<boolean>(false);
  isPlayingRef.current = isPlaying;
  const scrubberRef = useRef<HTMLInputElement | null>(null);
  const fullscreenScrubberRef = useRef<HTMLInputElement | null>(null);
  const frameSubscribersRef = useRef<Set<(timeSec: number) => void>>(new Set());

  const subscribePlaybackFrame = useCallback((cb: (timeSec: number) => void) => {
    frameSubscribersRef.current.add(cb);
    return () => {
      frameSubscribersRef.current.delete(cb);
    };
  }, []);

  const seekPlayhead = useCallback((tSec: number) => {
    playheadRef.current = tSec;
    if (scrubberRef.current) {
      scrubberRef.current.value = String(tSec);
    }
    if (fullscreenScrubberRef.current) {
      fullscreenScrubberRef.current.value = String(tSec);
    }
    setCurrentTime(tSec);
  }, []);

  // Fullscreen Studio Mode + Quick Text Edit overlay + quick add media ref
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);
  const [editingFullscreenEl, setEditingFullscreenEl] = useState<SelectedElement>(null);
  const quickAddMediaInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isFullscreenPreview) {
      setEditingFullscreenEl(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingFullscreenEl) {
          setEditingFullscreenEl(null);
        } else {
          setIsFullscreenPreview(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreenPreview, editingFullscreenEl]);

  // Multi-clip loaded HTML media elements pool
  const mediaMapRef = useRef<Map<string, HTMLImageElement | HTMLVideoElement>>(new Map());
  const loadedSrcRef = useRef<Map<string, string>>(new Map());
  const [mediaVersion, setMediaVersion] = useState(0);
  const [logoEl, setLogoEl] = useState<HTMLImageElement | null>(null);
  const [watermarkEl, setWatermarkEl] = useState<HTMLCanvasElement | null>(null);
  const [sponsorCanvases, setSponsorCanvases] = useState<Map<string, HTMLCanvasElement>>(
    () => new Map()
  );
  const objectUrlsRef = useRef<string[]>([]);
  const soundtrackAudioRef = useRef<HTMLAudioElement | null>(null);

  // Export, media loading overlay & notifications
  const [mediaLoadingState, setMediaLoadingState] = useState<{
    active: boolean;
    fileName: string;
  }>({ active: false, fileName: '' });
  const loadingClipIdsRef = useRef<Set<string>>(new Set());
  const markClipMediaReady = useCallback((clipId: string) => {
    if (loadingClipIdsRef.current.has(clipId)) {
      loadingClipIdsRef.current.delete(clipId);
      if (loadingClipIdsRef.current.size === 0) {
        setMediaLoadingState({ active: false, fileName: '' });
      }
    }
  }, []);

  const [exportQualityMode, setExportQualityMode] = useState<VideoQualityMode>('original');
  const [exportPresetByRatio, setExportPresetByRatio] = useState<
    Record<AspectRatioId, ExportResolutionPreset>
  >(() => ({
    '16:9': getRecommendedResolutionPreset('16:9'),
    '9:16': getRecommendedResolutionPreset('9:16'),
    '4:5': getRecommendedResolutionPreset('4:5'),
    '1:1': getRecommendedResolutionPreset('1:1'),
  }));
  const [exportFps, setExportFps] = useState<ExportFpsOption>(30);
  const [showResDropdown, setShowResDropdown] = useState(false);
  const resDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showResDropdown) return;
    const onPointerDown = (e: PointerEvent) => {
      if (resDropdownRef.current && !resDropdownRef.current.contains(e.target as Node)) {
        setShowResDropdown(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [showResDropdown]);

  const activeExportPreset = useMemo(() => {
    const ratio = state.aspectRatio ?? '9:16';
    return exportPresetByRatio[ratio] || getRecommendedResolutionPreset(ratio);
  }, [state.aspectRatio, exportPresetByRatio]);

  const activeExportOverride = useMemo<ExportConfigOverride>(
    () => ({
      width: activeExportPreset.width,
      height: activeExportPreset.height,
      fps: exportFps,
    }),
    [activeExportPreset.width, activeExportPreset.height, exportFps]
  );
  const [exportProgress, setExportProgress] = useState<{
    active: boolean;
    percent: number;
    label: string;
    elapsedSec: number;
    etaSec: number | null;
    diskStreaming?: boolean;
    is4K?: boolean;
    exportWidth?: number;
    exportHeight?: number;
    audioActive?: boolean;
    audioCodecLabel?: string;
    encoderLabel?: string;
    nativeFfmpeg?: boolean;
    isYoutubeUpload?: boolean;
    uploadedMb?: number;
    totalMb?: number;
  }>({
    active: false,
    percent: 0,
    label: '',
    elapsedSec: 0,
    etaSec: null,
    diskStreaming: false,
    is4K: false,
    audioActive: false,
    isYoutubeUpload: false,
  });
  const [showExportModal, setShowExportModal] = useState(false);
  const [batchQueue, setBatchQueue] = useState<BatchQueueItem[]>([]);
  const batchQueueRef = useRef<BatchQueueItem[]>([]);
  batchQueueRef.current = batchQueue;
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);
  const batchCancelRef = useRef(false);
  const exportAbortRef = useRef<AbortController | null>(null);
  const ytUploadAbortedRef = useRef(false);
  const [readyMediaAsset, setReadyMediaAsset] = useState<ExportedMediaAsset | null>(null);
  const readyMediaUrlRef = useRef<string | null>(null);
  const [isSharingMedia, setIsSharingMedia] = useState(false);
  const [toast, setToast] = useState<{ type: 'info' | 'error'; message: string } | null>(null);

  const showToast = useCallback((message: string, type: 'info' | 'error' = 'info') => {
    setToast({ message, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  }, []);

  const totalDuration = useMemo(() => getTotalTimelineDuration(state), [state]);

  // Clamp currentTime if clips are deleted/trimmed shorter
  useEffect(() => {
    const maxAllowed = Math.max(0, totalDuration - 0.01);
    if (playheadRef.current > maxAllowed) {
      playheadRef.current = maxAllowed;
    }
    setCurrentTime((t) => Math.min(t, maxAllowed));
  }, [totalDuration]);

  // Cleanup created Object URLs and media elements on unmount
  useEffect(() => {
    return () => {
      objectUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      mediaMapRef.current.forEach((el) => {
        if (el instanceof HTMLVideoElement) {
          el.pause();
          el.removeAttribute('src');
          el.load();
        }
      });
      mediaMapRef.current.clear();
      if (soundtrackAudioRef.current) {
        soundtrackAudioRef.current.pause();
        soundtrackAudioRef.current.removeAttribute('src');
        soundtrackAudioRef.current.load();
        soundtrackAudioRef.current = null;
      }
      if (readyMediaUrlRef.current) {
        URL.revokeObjectURL(readyMediaUrlRef.current);
        readyMediaUrlRef.current = null;
      }
    };
  }, []);

  const openReadyMediaModal = useCallback((asset: ExportedMediaAsset) => {
    if (readyMediaUrlRef.current) {
      URL.revokeObjectURL(readyMediaUrlRef.current);
    }
    readyMediaUrlRef.current = asset.previewUrl;
    setReadyMediaAsset(asset);
  }, []);

  const closeReadyMediaModal = useCallback(() => {
    if (readyMediaUrlRef.current) {
      URL.revokeObjectURL(readyMediaUrlRef.current);
      readyMediaUrlRef.current = null;
    }
    setReadyMediaAsset(null);
  }, []);

  // Keyboard shortcuts: Escape exits fullscreen / modals, Ctrl+Z / Ctrl+Y for Undo/Redo
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (readyMediaAsset) {
          closeReadyMediaModal();
          return;
        }
        if (isFullscreenPreview) {
          setIsFullscreenPreview(false);
          return;
        }
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreenPreview, readyMediaAsset, closeReadyMediaModal, handleUndo, handleRedo]);

  // Load offline drafts from IndexedDB on mount
  useEffect(() => {
    void listOfflineDrafts().then(setDrafts);
  }, []);

  // Auto-save Crew Profile, Event Watermark, and Studio Session to localStorage
  useEffect(() => {
    saveCrewProfileCache(state.crewBadge);
  }, [state.crewBadge]);

  useEffect(() => {
    saveEventWatermarkCache(state.eventWatermark);
  }, [state.eventWatermark]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveStudioSessionCache(state);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Debounced auto-save back into active IndexedDB draft if user opened an existing draft
  useEffect(() => {
    if (!activeDraftId) return;
    const timer = window.setTimeout(() => {
      void saveOfflineDraft(state, activeDraftId).then(({ list }) => {
        setDrafts(list);
      });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [state, activeDraftId]);

  // Sync loaded media elements for every clip in state.clips
  useEffect(() => {
    const validIds = new Set(state.clips.map((c) => c.id));
    if (state.splitScreen?.secondaryMedia) {
      validIds.add('split-secondary');
    }

    // Dispose removed clips
    for (const [id, el] of mediaMapRef.current.entries()) {
      if (!validIds.has(id)) {
        if (el instanceof HTMLVideoElement) {
          el.pause();
          el.removeAttribute('src');
          el.load();
        }
        mediaMapRef.current.delete(id);
        loadedSrcRef.current.delete(id);
      }
    }

    // Load new or changed clip sources
    for (const clip of state.clips) {
      const prevSrc = loadedSrcRef.current.get(clip.id);
      if (prevSrc === clip.src && mediaMapRef.current.has(clip.id)) {
        continue;
      }

      // Dispose old element if src changed
      const oldEl = mediaMapRef.current.get(clip.id);
      if (oldEl instanceof HTMLVideoElement) {
        oldEl.pause();
        oldEl.removeAttribute('src');
        oldEl.load();
      }

      loadedSrcRef.current.set(clip.id, clip.src);

      if (clip.type === 'image') {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          if (loadedSrcRef.current.get(clip.id) === clip.src) {
            mediaMapRef.current.set(clip.id, img);
            setMediaVersion((v) => v + 1);
          }
        };
        img.onerror = () => {
          if (loadedSrcRef.current.get(clip.id) === clip.src) {
            showToast(`Não foi possível carregar a imagem "${clip.fileName}".`, 'error');
          }
        };
        img.src = clip.src;
      } else {
        const vid = document.createElement('video');
        vid.crossOrigin = 'anonymous';
        vid.playsInline = true;
        vid.muted = true;
        vid.preload = 'auto';

        let initializedReady = false;
        const safetyTimer = window.setTimeout(() => {
          markClipMediaReady(clip.id);
        }, 15000);

        const finishVideoReady = () => {
          window.clearTimeout(safetyTimer);
          if (loadedSrcRef.current.get(clip.id) !== clip.src) return;
          if (!initializedReady) {
            initializedReady = true;
            mediaMapRef.current.set(clip.id, vid);
            vid.currentTime = Math.min(clip.trimStart, vid.duration || 0);
            setMediaVersion((v) => v + 1);
          }
          markClipMediaReady(clip.id);
        };

        vid.onloadedmetadata = () => {
          if (loadedSrcRef.current.get(clip.id) !== clip.src) return;
          const rawOrig = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : null;
          if (rawOrig && rawOrig > 1800) {
            showToast('Vídeo acima de 30 min: ajustado para os primeiros 30 minutos (1800s).');
          }
          const origDur = rawOrig ? Math.min(1800, Number(rawOrig.toFixed(2))) : null;
          const srcW = vid.videoWidth > 0 ? vid.videoWidth : undefined;
          const srcH = vid.videoHeight > 0 ? vid.videoHeight : undefined;
          if (origDur) {
            setState((prev) => ({
              ...prev,
              clips: prev.clips.map((c) => {
                if (c.id !== clip.id) return c;
                if (!c.metadataResolved) {
                  return {
                    ...c,
                    rawDuration: origDur,
                    trimStart: 0,
                    trimEnd: Math.max(0.5, origDur),
                    sourceWidth: srcW,
                    sourceHeight: srcH,
                    metadataResolved: true,
                  };
                }
                const needsDurUpdate = Math.abs(c.rawDuration - origDur) > 0.15;
                const needsDimUpdate = c.sourceWidth !== srcW || c.sourceHeight !== srcH;
                if (!needsDurUpdate && !needsDimUpdate) return c;
                const clampedEnd = Math.max(0.5, Math.min(origDur, c.trimEnd));
                return {
                  ...c,
                  rawDuration: origDur,
                  trimStart: Math.min(c.trimStart, Math.max(0, clampedEnd - 0.5)),
                  trimEnd: clampedEnd,
                  sourceWidth: srcW,
                  sourceHeight: srcH,
                  metadataResolved: true,
                };
              }),
            }));
          }
        };

        vid.onloadeddata = finishVideoReady;
        vid.oncanplay = finishVideoReady;

        vid.onseeked = () => {
          if (loadedSrcRef.current.get(clip.id) === clip.src && !isPlayingRef.current) {
            setMediaVersion((v) => v + 1);
          }
        };

        vid.onerror = () => {
          window.clearTimeout(safetyTimer);
          markClipMediaReady(clip.id);
          if (loadedSrcRef.current.get(clip.id) === clip.src) {
            showToast(`Formato de vídeo "${clip.fileName}" não suportado.`, 'error');
          }
        };

        vid.src = clip.src;
      }
    }
  }, [state.clips, showToast, markClipMediaReady]);

  // Sync loaded secondary media element for Split Screen ('split-secondary')
  useEffect(() => {
    const sec = state.splitScreen?.secondaryMedia;
    if (!sec) {
      const oldEl = mediaMapRef.current.get('split-secondary');
      if (oldEl instanceof HTMLVideoElement) {
        oldEl.pause();
        oldEl.removeAttribute('src');
        oldEl.load();
      }
      if (mediaMapRef.current.has('split-secondary')) {
        mediaMapRef.current.delete('split-secondary');
        loadedSrcRef.current.delete('split-secondary');
        setMediaVersion((v) => v + 1);
      }
      return;
    }

    const prevSrc = loadedSrcRef.current.get('split-secondary');
    if (prevSrc === sec.src && mediaMapRef.current.has('split-secondary')) {
      return;
    }

    const oldEl = mediaMapRef.current.get('split-secondary');
    if (oldEl instanceof HTMLVideoElement) {
      oldEl.pause();
      oldEl.removeAttribute('src');
      oldEl.load();
    }

    loadedSrcRef.current.set('split-secondary', sec.src);

    if (sec.type === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (loadedSrcRef.current.get('split-secondary') === sec.src) {
          mediaMapRef.current.set('split-secondary', img);
          setMediaVersion((v) => v + 1);
        }
      };
      img.onerror = () => {
        if (loadedSrcRef.current.get('split-secondary') === sec.src) {
          showToast(`Não foi possível carregar a 2ª imagem "${sec.fileName}".`, 'error');
        }
      };
      img.src = sec.src;
    } else {
      const vid = document.createElement('video');
      vid.crossOrigin = 'anonymous';
      vid.playsInline = true;
      vid.muted = true;
      vid.loop = true;
      vid.preload = 'auto';

      vid.onloadedmetadata = () => {
        if (loadedSrcRef.current.get('split-secondary') !== sec.src) return;
        const origDur =
          Number.isFinite(vid.duration) && vid.duration > 0
            ? Math.min(1800, Number(vid.duration.toFixed(2)))
            : null;
        if (origDur) {
          setState((prev) => {
            const cur = prev.splitScreen;
            if (!cur?.secondaryMedia) return prev;
            return {
              ...prev,
              splitScreen: {
                ...cur,
                secondaryMedia: {
                  ...cur.secondaryMedia,
                  rawDuration: origDur,
                },
              },
            };
          });
        }
      };

      const finishSplitReady = () => {
        if (loadedSrcRef.current.get('split-secondary') !== sec.src) return;
        if (!mediaMapRef.current.has('split-secondary')) {
          mediaMapRef.current.set('split-secondary', vid);
          vid.currentTime = 0;
          setMediaVersion((v) => v + 1);
        }
        markClipMediaReady('split-secondary');
      };

      vid.onloadeddata = finishSplitReady;
      vid.oncanplay = finishSplitReady;

      vid.onseeked = () => {
        if (loadedSrcRef.current.get('split-secondary') === sec.src && !isPlayingRef.current) {
          setMediaVersion((v) => v + 1);
        }
      };

      vid.onerror = () => {
        markClipMediaReady('split-secondary');
        if (loadedSrcRef.current.get('split-secondary') === sec.src) {
          showToast(`Formato da 2ª mídia "${sec.fileName}" não suportado.`, 'error');
        }
      };

      vid.src = sec.src;
    }
  }, [state.splitScreen?.secondaryMedia?.src, state.splitScreen?.secondaryMedia?.type, showToast, markClipMediaReady]);

  // Load header logo image whenever logoSrc changes
  useEffect(() => {
    if (!state.eventHeader.logoSrc) {
      setLogoEl(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) setLogoEl(img);
    };
    img.src = state.eventHeader.logoSrc;
    return () => {
      cancelled = true;
    };
  }, [state.eventHeader.logoSrc]);

  // Process automatic Event Watermark whenever src or mode changes
  useEffect(() => {
    const src = state.eventWatermark.src;
    if (!src) {
      setWatermarkEl(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const processed = generateProcessedWatermarkCanvas(img, state.eventWatermark.mode);
      setWatermarkEl(processed);
    };
    img.onerror = () => {
      if (!cancelled) setWatermarkEl(null);
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [state.eventWatermark.src, state.eventWatermark.mode]);

  // Process Sponsor Bar logos whenever logos list or cutout mode changes
  useEffect(() => {
    const logos = state.sponsorBar?.logos || [];
    const mode = state.sponsorBar?.mode || 'cutout';
    if (logos.length === 0) {
      setSponsorCanvases(new Map());
      return;
    }
    let cancelled = false;
    Promise.all(
      logos.map(
        (logo) =>
          new Promise<[string, HTMLCanvasElement | null]>((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
              resolve([logo.id, generateProcessedWatermarkCanvas(img, mode)]);
            };
            img.onerror = () => resolve([logo.id, null]);
            img.src = logo.src;
          })
      )
    ).then((entries) => {
      if (cancelled) return;
      const nextMap = new Map<string, HTMLCanvasElement>();
      for (const [id, canvas] of entries) {
        if (canvas) nextMap.set(id, canvas);
      }
      setSponsorCanvases(nextMap);
    });

    return () => {
      cancelled = true;
    };
  }, [state.sponsorBar?.logos, state.sponsorBar?.mode]);

  // Fetch real elevation for active stage if not yet loaded
  const fetchingElevationIdsRef = useRef<Set<string>>(new Set());
  const fetchElevationForStage = useCallback((stage: RallyStage, force = false) => {
    if (!force && fetchingElevationIdsRef.current.has(stage.id)) return;
    fetchingElevationIdsRef.current.add(stage.id);
    enrichStageElevation(stage)
      .then((enriched) => {
        setState((prev) => ({
          ...prev,
          stages: prev.stages.map((s) => (s.id === enriched.id ? enriched : s)),
        }));
      })
      .finally(() => {
        fetchingElevationIdsRef.current.delete(stage.id);
      });
  }, []);

  useEffect(() => {
    const active = state.stages.find((s) => s.id === state.activeStageId);
    if (active && active.elevationSource === 'loading') {
      fetchElevationForStage(active);
    }
  }, [state.activeStageId, state.stages, fetchElevationForStage]);

  // Sync multi-clip video elements during playback & scrubbing
  const clipsRef = useRef(state.clips);
  clipsRef.current = state.clips;
  const splitScreenRef = useRef(state.splitScreen);
  splitScreenRef.current = state.splitScreen;
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const masterAudioGainRef = useRef(state.media.audioGain ?? 1);
  masterAudioGainRef.current = state.media.audioGain ?? 1;
  const bgModeRef = useRef(state.media.backgroundMode);
  bgModeRef.current = state.media.backgroundMode;

  // Effect A: Paused scrubbing & frame seek
  useEffect(() => {
    if (isPlaying) return;
    for (const el of mediaMapRef.current.values()) {
      if (el instanceof HTMLVideoElement && !el.paused) {
        el.pause();
      }
    }
    if (state.media.backgroundMode !== 'transparent') {
      const resolved = resolveClipAtTime(state.clips, currentTime);
      if (resolved) {
        const curEl = mediaMapRef.current.get(resolved.segment.clip.id);
        if (curEl instanceof HTMLVideoElement && curEl.readyState >= 1) {
          setActivePreviewVideoElement(curEl);
          syncLiveVideoAudioGain(
            curEl,
            (resolved.segment.clip.volume ?? 1) * (state.media.audioGain ?? 1),
            isMuted,
            false
          );
          const target = Math.max(0, Math.min(resolved.sourceTime, (curEl.duration || 999) - 0.02));
          if (Math.abs(curEl.currentTime - target) > 0.01) {
            curEl.currentTime = target;
          }
        }
        if (
          resolved.transitionType !== 'cut' &&
          resolved.transitionType !== 'flash' &&
          resolved.prevSegment &&
          resolved.prevSourceTime !== null
        ) {
          const prevEl = mediaMapRef.current.get(resolved.prevSegment.clip.id);
          if (prevEl instanceof HTMLVideoElement && prevEl.readyState >= 1) {
            const prevTarget = Math.max(
              0,
              Math.min(resolved.prevSourceTime, (prevEl.duration || 999) - 0.02)
            );
            if (Math.abs(prevEl.currentTime - prevTarget) > 0.05) {
              prevEl.currentTime = prevTarget;
            }
          }
        }
      }

      if (
        state.splitScreen?.mode !== 'none' &&
        state.splitScreen?.secondaryMedia?.type === 'video'
      ) {
        const secEl = mediaMapRef.current.get('split-secondary');
        if (secEl instanceof HTMLVideoElement && secEl.readyState >= 1 && secEl.duration > 0) {
          const secTarget = Math.max(
            0,
            Math.min(currentTime % secEl.duration, secEl.duration - 0.02)
          );
          if (Math.abs(secEl.currentTime - secTarget) > 0.05) {
            secEl.currentTime = secTarget;
          }
        }
      }
    }
  }, [
    isPlaying,
    currentTime,
    isMuted,
    state.clips,
    state.media.audioGain,
    state.media.backgroundMode,
    state.splitScreen?.mode,
    state.splitScreen?.secondaryMedia?.src,
    mediaVersion,
  ]);

  // Effect B: Active 60 FPS playback loop — native video.play() with ZERO forced seeking and 250ms React state throttling
  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSyncTs = lastTs;
    let activeClipId: string | null = null;
    let secSynced = false;

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      const dur = Math.max(0.1, totalDuration);
      let next = playheadRef.current;

      const secCfg = splitScreenRef.current;
      const hasActiveSecVideo = Boolean(
        bgModeRef.current !== 'transparent' &&
          secCfg &&
          secCfg.mode !== 'none' &&
          secCfg.secondaryMedia?.type === 'video'
      );

      if (bgModeRef.current !== 'transparent') {
        const resolved = resolveClipAtTime(clipsRef.current, playheadRef.current);
        const curClip = resolved?.segment.clip;
        const activeId = curClip?.id ?? null;

        for (const [id, el] of mediaMapRef.current.entries()) {
          if (
            el instanceof HTMLVideoElement &&
            id !== activeId &&
            !(hasActiveSecVideo && id === 'split-secondary') &&
            !el.paused
          ) {
            el.pause();
          }
        }

        if (hasActiveSecVideo && secCfg?.secondaryMedia) {
          const secEl = mediaMapRef.current.get('split-secondary');
          if (secEl instanceof HTMLVideoElement) {
            const secVol = secCfg.secondaryMedia.volume ?? 0.5;
            if (Math.abs(secEl.volume - secVol) > 0.01) {
              secEl.volume = secVol;
            }
            const shouldMuteSec = isMutedRef.current || secVol <= 0.005;
            if (secEl.muted !== shouldMuteSec) {
              secEl.muted = shouldMuteSec;
            }
            secEl.loop = true;
            if (!secSynced && secEl.readyState >= 1 && secEl.duration > 0) {
              secSynced = true;
              const secTarget = playheadRef.current % secEl.duration;
              if (Math.abs(secEl.currentTime - secTarget) > 0.14) {
                secEl.currentTime = Math.max(0, Math.min(secTarget, secEl.duration - 0.02));
              }
            }
            if (secEl.paused && secEl.readyState >= 2) {
              secEl.play().catch(() => undefined);
            }
          }
        }

        const curEl = activeId ? mediaMapRef.current.get(activeId) : undefined;
        if (curClip && curClip.type === 'video' && curEl instanceof HTMLVideoElement && resolved) {
          const targetRate = curClip.speed || 1;
          if (Math.abs(curEl.playbackRate - targetRate) > 0.01) {
            curEl.playbackRate = targetRate;
          }
          setActivePreviewVideoElement(curEl);
          syncLiveVideoAudioGain(
            curEl,
            (curClip.volume ?? 1) * (masterAudioGainRef.current ?? 1),
            isMutedRef.current,
            true
          );

          // Seek ONCE only when entering a clip or starting playback from a different position
          if (activeClipId !== curClip.id) {
            activeClipId = curClip.id;
            if (Math.abs(curEl.currentTime - resolved.sourceTime) > 0.14) {
              curEl.currentTime = Math.max(
                0,
                Math.min(resolved.sourceTime, (curEl.duration || 999) - 0.02)
              );
            }
          }

          if (curEl.paused && curEl.readyState >= 2) {
            curEl.play().catch(() => undefined);
          }

          // Read native video.currentTime to drive playhead — never overwrite video.currentTime during playback
          if (!curEl.paused && !curEl.seeking && curEl.readyState >= 2) {
            const rawPos = curEl.currentTime;
            if (rawPos >= curClip.trimEnd - 0.03 || curEl.ended) {
              const segEnd = resolved.segment.endSec;
              next = segEnd >= dur - 0.03 ? 0 : Math.min(dur, segEnd + 0.01);
              activeClipId = null;
              if (!curEl.paused) {
                curEl.pause();
              }
            } else {
              const elapsed = Math.max(0, (rawPos - curClip.trimStart) / targetRate);
              next = Math.min(dur, resolved.segment.startSec + elapsed);
            }
          }
        } else {
          activeClipId = activeId;
          next = playheadRef.current + dt >= dur ? 0 : playheadRef.current + dt;
        }
      } else {
        for (const el of mediaMapRef.current.values()) {
          if (el instanceof HTMLVideoElement && !el.paused) {
            el.pause();
          }
        }
        activeClipId = null;
        next = playheadRef.current + dt >= dur ? 0 : playheadRef.current + dt;
      }

      playheadRef.current = next;
      if (scrubberRef.current) {
        scrubberRef.current.value = String(next);
      }
      if (fullscreenScrubberRef.current) {
        fullscreenScrubberRef.current.value = String(next);
      }
      frameSubscribersRef.current.forEach((cb) => cb(next));

      // Throttle React numeric clock updates to 4x/sec (250ms)
      if (now - lastUiSyncTs >= 250) {
        lastUiSyncTs = now;
        setCurrentTime(next);
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      setCurrentTime(playheadRef.current);
    };
  }, [isPlaying, totalDuration]);

  // Sync optional external soundtrack audio with playback & playhead
  useEffect(() => {
    const src = state.soundtrack?.src;
    if (!src) {
      if (soundtrackAudioRef.current) {
        soundtrackAudioRef.current.pause();
        soundtrackAudioRef.current.removeAttribute('src');
        soundtrackAudioRef.current.load();
        soundtrackAudioRef.current = null;
      }
      return;
    }

    const audio = new Audio(src);
    audio.preload = 'auto';
    audio.loop = true;
    soundtrackAudioRef.current = audio;

    return () => {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      if (soundtrackAudioRef.current === audio) {
        soundtrackAudioRef.current = null;
      }
    };
  }, [state.soundtrack?.src]);

  useEffect(() => {
    const audio = soundtrackAudioRef.current;
    const cfg = state.soundtrack;
    if (!audio || !cfg?.src || !cfg.enabled) {
      if (audio && !audio.paused) audio.pause();
      return;
    }

    audio.volume = Math.max(0, Math.min(1, cfg.volume));
    audio.muted = isMuted || cfg.volume <= 0.005;

    const audioDuration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null;
    const rawTarget = (cfg.offsetSec || 0) + currentTime;
    const targetTime = audioDuration ? rawTarget % audioDuration : rawTarget;

    if (isPlaying) {
      if (Math.abs(audio.currentTime - targetTime) > 0.65) {
        try {
          audio.currentTime = targetTime;
        } catch {
          // wait for metadata
        }
      }
      if (audio.paused) {
        audio.play().catch(() => undefined);
      }
    } else {
      if (!audio.paused) audio.pause();
      if (audio.readyState >= 1 && Math.abs(audio.currentTime - targetTime) > 0.15) {
        try {
          audio.currentTime = targetTime;
        } catch {
          // ignore
        }
      }
    }
  }, [
    isPlaying,
    currentTime,
    isMuted,
    state.soundtrack?.src,
    state.soundtrack?.enabled,
    state.soundtrack?.volume,
    state.soundtrack?.offsetSec,
  ]);

  // Independent Telemetry Playback Loop (active only when not locked and user clicks Telemetry Play)
  useEffect(() => {
    if (!isTelemetryPlaying) return;
    if (state.telemetrySync?.isLocked) {
      setIsTelemetryPlaying(false);
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      setState((prev) => {
        const curSync = prev.telemetrySync ?? DEFAULT_TELEMETRY_SYNC;
        if (curSync.isLocked) return prev;
        const activeTrack = resolveActiveTelemetryTrack(curSync, prev.activeStageId);
        const maxDur =
          activeTrack && activeTrack.durationMs > 0
            ? activeTrack.durationMs / 1000
            : Math.max(10, totalDuration);
        const nextSec = curSync.previewTelemetrySec + dt;
        const wrapped = nextSec >= maxDur ? 0 : Number(nextSec.toFixed(2));
        return {
          ...prev,
          telemetrySync: {
            ...curSync,
            previewTelemetrySec: wrapped,
          },
        };
      });

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isTelemetryPlaying, state.telemetrySync?.isLocked, totalDuration]);

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((p) => {
      if (!p) {
        setIsTelemetryPlaying(false);
        if (playheadRef.current >= totalDuration - 0.05) {
          seekPlayhead(0);
        }
      }
      return !p;
    });
  }, [totalDuration, seekPlayhead]);

  const handleToggleTelemetryPlay = useCallback(() => {
    setIsTelemetryPlaying((p) => {
      if (!p) setIsPlaying(false);
      return !p;
    });
  }, []);

  const handleStepVideo = useCallback(
    (deltaSec: number) => {
      setIsPlaying(false);
      const next = Math.max(
        0,
        Math.min(totalDuration, Number((playheadRef.current + deltaSec).toFixed(3)))
      );
      seekPlayhead(next);
    },
    [totalDuration, seekPlayhead]
  );

  // === TELEMETRY (.JSON) & KML HANDLERS ===
  const handleImportTelemetryJson = useCallback(
    (rawText: string, fileName: string, enterEditor = false) => {
      const parsed = parsePitstopTelemetryJson(rawText, fileName);
      const firstTrack = parsed.tracks[0];
      const firstStage = parsed.stages[0];

      setIsTelemetryPlaying(false);
      const firstPassHasRealSpeed = Boolean(
        firstTrack?.hasRecordedPasses &&
          firstTrack?.passes?.[0]?.hasRealSpeeds &&
          firstTrack.durationMs > 0
      );
      commitState((prev) => {
        const existingTracks = prev.telemetrySync?.tracks || [];
        const hasSameStages = existingTracks.length === 0 && prev.stages.length > 0;
        const mergedStages = parsed.stages;
        return {
          ...prev,
          stages: mergedStages,
          activeStageId: firstStage?.id || prev.activeStageId,
          stageStats: firstPassHasRealSpeed
            ? {
                ...prev.stageStats,
                officialTime: formatTelemetryClock(firstTrack.durationMs, true),
              }
            : prev.stageStats,
          eventHeader: {
            ...prev.eventHeader,
            title: parsed.appName || prev.eventHeader.title,
            subtitle: firstTrack?.name || prev.eventHeader.subtitle,
          },
          eventSummary: parsed.eventSummary,
          telemetrySync: {
            appName: parsed.appName,
            fileName,
            tracks: parsed.tracks,
            activeTrackId: firstTrack?.id || null,
            videoAnchorSec: 0,
            telemetryAnchorSec: 0,
            isLocked: false,
            previewTelemetrySec: 0,
          },
          overlays: {
            ...prev.overlays,
            hudFooter: { ...prev.overlays.hudFooter, visible: true },
            // Keep existing card layout intact unless user only had placeholder track
            stageStats: hasSameStages
              ? { ...prev.overlays.stageStats, visible: false }
              : prev.overlays.stageStats,
            elevationChart: { ...prev.overlays.elevationChart, visible: false },
          },
        };
      });

      if (enterEditor) {
        setHasEnteredStudio(true);
        setActiveTab('pista');
        setMobileSubTab('pista');
        setFocusedSection({ tab: 'pista', sectionId: 'sync', nonce: Date.now() });
        setMobileStep('preview');
        setMainStep('dados');
      }

      showToast(
        `Telemetria "${fileName}" carregada (${parsed.tracks.length} ${
          parsed.tracks.length === 1 ? 'pista' : 'pistas'
        })! Escolha a passada e alinhe vídeo e GPS.`
      );
    },
    [commitState, showToast]
  );

  const handleUpdateTelemetrySync = useCallback(
    (patch: Partial<TelemetrySyncConfig>, coalesceKey?: string) => {
      commitState(
        (prev) => ({
          ...prev,
          telemetrySync: {
            ...(prev.telemetrySync ?? DEFAULT_TELEMETRY_SYNC),
            ...patch,
          },
        }),
        coalesceKey
      );
    },
    [commitState]
  );

  const handleSelectTelemetryTrack = useCallback(
    (trackId: string) => {
      setIsTelemetryPlaying(false);
      commitState((prev) => {
        const curSync = prev.telemetrySync ?? DEFAULT_TELEMETRY_SYNC;
        const found = curSync.tracks.find((t) => t.id === trackId);
        if (!found) return prev;
        const matchingStage = prev.stages.find((s) => s.id === found.stageId);
        const activePass =
          found.passes?.find((p) => p.id === found.activePassId) || found.passes?.[0];
        const hasRealPassTime = Boolean(
          activePass?.hasRealSpeeds && found.durationMs > 0
        );
        return {
          ...prev,
          activeStageId: matchingStage ? matchingStage.id : prev.activeStageId,
          stageStats: hasRealPassTime
            ? {
                ...prev.stageStats,
                officialTime: formatTelemetryClock(found.durationMs, true),
              }
            : prev.stageStats,
          telemetrySync: {
            ...curSync,
            activeTrackId: found.id,
            previewTelemetrySec: 0,
            telemetryAnchorSec: 0,
            isLocked: false,
          },
        };
      });
      showToast('Pista selecionada. Escolha a passada desejada abaixo.');
    },
    [commitState, showToast]
  );

  const handleSelectTelemetryPass = useCallback(
    (trackId: string, passId: string) => {
      setIsTelemetryPlaying(false);
      let toastMessage = 'Passada carregada na telemetria e minimapa!';
      commitState((prev) => {
        const curSync = prev.telemetrySync ?? DEFAULT_TELEMETRY_SYNC;
        const targetTrack = curSync.tracks.find((t) => t.id === trackId);
        if (!targetTrack) return prev;
        const updatedTrack = applyPassToTelemetryTrack(targetTrack, passId);
        const selectedPass = updatedTrack.passes?.find((p) => p.id === passId);
        if (!selectedPass) return prev;

        const nextTracks = curSync.tracks.map((t) =>
          t.id === trackId ? updatedTrack : t
        );

        const nextStages = prev.stages.map((st) => {
          if (st.id !== updatedTrack.stageId) return st;
          return {
            ...st,
            points: selectedPass.trace.map((p) => ({
              lat: p.lat,
              lon: p.lon,
              ele: Math.round(p.altitudeM),
              distKm: p.distKm,
            })),
            distanceKm: selectedPass.distanceKm > 0 ? selectedPass.distanceKm : st.distanceKm,
            scheduleLine:
              selectedPass.traps.length > 0
                ? selectedPass.traps.map((tr) => tr.name).slice(0, 6).join(' • ')
                : st.scheduleLine,
            description: selectedPass.hasRealSpeeds
              ? `${curSync.appName || 'Telemetria'} · ${selectedPass.name} · Vmáx ${selectedPass.maxSpeedKmh} km/h`
              : st.description,
          };
        });

        const matchingStage = nextStages.find((s) => s.id === updatedTrack.stageId);
        const hasRealDuration = selectedPass.hasRealSpeeds && selectedPass.durationMs > 0;

        if (selectedPass.hasRealSpeeds) {
          toastMessage = `${selectedPass.name} ativa: Vmáx ${selectedPass.maxSpeedKmh} km/h · Tempo ${formatTelemetryClock(
            selectedPass.durationMs,
            true
          )}`;
        } else {
          toastMessage = `${selectedPass.name} selecionada no minimapa e sincronia.`;
        }

        return {
          ...prev,
          stages: nextStages,
          activeStageId: matchingStage ? matchingStage.id : prev.activeStageId,
          stageStats: hasRealDuration
            ? {
                ...prev.stageStats,
                officialTime: formatTelemetryClock(selectedPass.durationMs, true),
              }
            : prev.stageStats,
          telemetrySync: {
            ...curSync,
            tracks: nextTracks,
            activeTrackId: updatedTrack.id,
            previewTelemetrySec: 0,
            telemetryAnchorSec: 0,
            isLocked: false,
          },
        };
      });
      showToast(toastMessage);
    },
    [commitState, showToast]
  );

  const handleDeleteTelemetryTrack = useCallback(
    (trackId: string) => {
      setIsTelemetryPlaying(false);
      commitState((prev) => {
        const curSync = prev.telemetrySync ?? DEFAULT_TELEMETRY_SYNC;
        const removedTrack = curSync.tracks.find((t) => t.id === trackId);
        const nextTracks = curSync.tracks.filter((t) => t.id !== trackId);
        const removedWasActive = curSync.activeTrackId === trackId;
        const nextActiveTrack = removedWasActive
          ? nextTracks[0] || null
          : nextTracks.find((t) => t.id === curSync.activeTrackId) || nextTracks[0] || null;
        const nextStages =
          removedTrack && prev.stages.length > 1
            ? prev.stages.filter((s) => s.id !== removedTrack.stageId)
            : prev.stages;
        const nextActiveStageId =
          removedTrack && prev.activeStageId === removedTrack.stageId
            ? (nextActiveTrack?.stageId || nextStages[0]?.id || prev.activeStageId)
            : prev.activeStageId;
        return {
          ...prev,
          stages: nextStages,
          activeStageId: nextActiveStageId,
          telemetrySync: {
            ...curSync,
            tracks: nextTracks,
            fileName: nextTracks.length > 0 ? curSync.fileName : '',
            appName: nextTracks.length > 0 ? curSync.appName : '',
            activeTrackId: nextActiveTrack ? nextActiveTrack.id : '',
            previewTelemetrySec: removedWasActive ? 0 : curSync.previewTelemetrySec,
            telemetryAnchorSec: removedWasActive ? 0 : curSync.telemetryAnchorSec,
            isLocked: removedWasActive ? false : curSync.isLocked,
          },
        };
      });
      showToast('Pista de telemetria excluída.');
    },
    [commitState, showToast]
  );

  const handleDeleteStage = useCallback(
    (stageId: string) => {
      commitState((prev) => {
        const nextStages = prev.stages.filter((s) => s.id !== stageId);
        const visible = prev.ignoreTransit
          ? nextStages.filter((s) => !s.isIgnoredByDefault)
          : nextStages;
        const nextActiveId =
          prev.activeStageId === stageId
            ? (visible[0] || nextStages[0])?.id || ''
            : prev.activeStageId;
        return {
          ...prev,
          stages: nextStages,
          activeStageId: nextActiveId,
          eventSummary: buildEventSummaryFromStages(
            prev.eventHeader.title || prev.eventSummary.eventName,
            nextStages
          ),
        };
      });
      showToast('Pista removida da lista.');
    },
    [commitState, showToast]
  );

  const handleSyncStartHere = useCallback(() => {
    setIsPlaying(false);
    setIsTelemetryPlaying(false);
    const curVideoSec = Number(playheadRef.current.toFixed(2));
    commitState((prev) => {
      const curSync = prev.telemetrySync ?? DEFAULT_TELEMETRY_SYNC;
      return {
        ...prev,
        telemetrySync: {
          ...curSync,
          videoAnchorSec: curVideoSec,
          telemetryAnchorSec: 0,
          previewTelemetrySec: 0,
          isLocked: true,
        },
      };
    });
    showToast(
      `Largada sincronizada em ${curVideoSec.toFixed(1)}s (00:00.0 da passada travado neste frame).`
    );
  }, [commitState, showToast]);

  const handleLockTelemetrySyncHere = useCallback(() => {
    setIsPlaying(false);
    setIsTelemetryPlaying(false);
    const curVideoSec = Number(playheadRef.current.toFixed(2));
    commitState((prev) => {
      const curSync = prev.telemetrySync ?? DEFAULT_TELEMETRY_SYNC;
      const anchorTelem = Number(curSync.previewTelemetrySec.toFixed(2));
      return {
        ...prev,
        telemetrySync: {
          ...curSync,
          videoAnchorSec: curVideoSec,
          telemetryAnchorSec: anchorTelem,
          isLocked: true,
        },
      };
    });
    showToast('Sincronia travada! Vídeo e telemetria agora avançam juntos.');
  }, [commitState, showToast]);

  const handleUnlockTelemetrySync = useCallback(() => {
    setIsPlaying(false);
    commitState((prev) => {
      const curSync = prev.telemetrySync ?? DEFAULT_TELEMETRY_SYNC;
      const curTelem = Number(
        resolveTelemetryTimeSec(playheadRef.current, curSync).toFixed(2)
      );
      return {
        ...prev,
        telemetrySync: {
          ...curSync,
          isLocked: false,
          previewTelemetrySec: curTelem,
        },
      };
    });
    showToast('Sincronia destravada para ajuste fino.');
  }, [commitState, showToast]);

  // === KML & UNIFIED TELEMETRY UPLOAD ===
  const handleUploadKml = async (file: File, enterEditor = false) => {
    try {
      const rawText = await file.text();
      const text = rawText.replace(/^\uFEFF/, '').trim();
      if (!text) {
        throw new Error('O arquivo selecionado está vazio.');
      }
      if (isPitstopTelemetryJson(text)) {
        handleImportTelemetryJson(text, file.name, enterEditor);
        return;
      }
      if (text.startsWith('PK')) {
        throw new Error(
          'Arquivo .KMZ compactado detectado. Exporte como .KML (não compactado) para importar.'
        );
      }
      if (!/<(?:kml|Placemark|Document|coordinates)\b/i.test(text)) {
        throw new Error('O arquivo selecionado não contém traçado .KML nem telemetria .JSON válidos.');
      }
      const kmlDoc = parseKmlDocument(text);
      const {
        documentName,
        supportLocationName,
        supportLocationCoordsDms,
        stages: parsed,
        eventSummary: parsedEventSummary,
      } = kmlDoc;
      const kmlTelemetryTracks = buildTelemetryTracksFromKmlDocument(kmlDoc, file.name);

      commitState((prev) => {
        const visible = prev.ignoreTransit
          ? parsed.filter((s) => !s.isIgnoredByDefault)
          : parsed;
        const nextActive = visible[0] || parsed[0];
        const matchingKmlTrack =
          kmlTelemetryTracks.find((t) => t.stageId === nextActive?.id) ||
          kmlTelemetryTracks[0] ||
          null;

        const currentSubtitle = prev.eventHeader.subtitle.trim();
        const isDefaultOrAutoSubtitle =
          currentSubtitle === '' ||
          currentSubtitle === DEFAULT_HEADER_SUBTITLE ||
          currentSubtitle.endsWith('• Etapa Oficial');

        const nextSubtitle =
          supportLocationName && isDefaultOrAutoSubtitle
            ? `${supportLocationName} • Etapa Oficial`
            : prev.eventHeader.subtitle;

        return {
          ...prev,
          stages: parsed,
          activeStageId: nextActive?.id || '',
          telemetrySync: {
            appName: documentName || 'Google Earth (.KML)',
            fileName: file.name,
            tracks: kmlTelemetryTracks,
            activeTrackId: matchingKmlTrack?.id || null,
            videoAnchorSec: 0,
            telemetryAnchorSec: 0,
            isLocked: false,
            previewTelemetrySec: 0,
          },
          eventHeader: {
            ...prev.eventHeader,
            title: documentName || prev.eventHeader.title,
            subtitle: nextSubtitle,
          },
          gpsLocation: {
            ...prev.gpsLocation,
            title: supportLocationName || prev.gpsLocation.title,
            coordsOrCity: supportLocationCoordsDms || prev.gpsLocation.coordsOrCity,
          },
          stageIntro: {
            ...prev.stageIntro,
            topBannerText: documentName || prev.stageIntro.topBannerText,
          },
          eventSummary: parsedEventSummary,
        };
      });

      if (enterEditor) {
        setHasEnteredStudio(true);
        setActiveTab('pista');
        setMobileStep('edit');
        setMobileSubTab('pista');
        setMainStep('dados');
      }
      showToast(
        documentName
          ? `KML "${documentName}" carregado com ${parsed.length} trechos.`
          : `KML carregado: ${parsed.length} trechos encontrados.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao ler arquivo KML.', 'error');
    }
  };

  const handleResetSampleKml = () => {
    const kmlDoc = parseKmlDocument(SAMPLE_RALLY_KML);
    const {
      documentName,
      supportLocationName,
      supportLocationCoordsDms,
      stages: parsed,
      eventSummary: parsedEventSummary,
    } = kmlDoc;
    const sampleTracks = buildTelemetryTracksFromKmlDocument(kmlDoc, 'exemplo.kml');
    commitState((prev) => {
      const visible = prev.ignoreTransit
        ? parsed.filter((s) => !s.isIgnoredByDefault)
        : parsed;
      const nextActive = visible[0] || parsed[0];
      const matchingTrack =
        sampleTracks.find((t) => t.stageId === nextActive?.id) || sampleTracks[0] || null;
      return {
        ...prev,
        stages: parsed,
        activeStageId: nextActive?.id || '',
        telemetrySync: {
          appName: documentName || 'Exemplo Rally',
          fileName: 'exemplo.kml',
          tracks: sampleTracks,
          activeTrackId: matchingTrack?.id || null,
          videoAnchorSec: 0,
          telemetryAnchorSec: 0,
          isLocked: false,
          previewTelemetrySec: 0,
        },
        eventHeader: {
          ...prev.eventHeader,
          title: documentName || DEFAULT_HEADER_TITLE,
          subtitle: DEFAULT_HEADER_SUBTITLE,
        },
        gpsLocation: {
          ...prev.gpsLocation,
          title: supportLocationName || 'SHAKEDOWN',
          coordsOrCity: supportLocationCoordsDms || prev.gpsLocation.coordsOrCity,
        },
        stageIntro: {
          ...prev.stageIntro,
          topBannerText: documentName || DEFAULT_HEADER_TITLE,
        },
        eventSummary: parsedEventSummary,
      };
    });
    showToast('KML de exemplo restaurado.');
  };

  const handleToggleIgnoreTransit = (ignore: boolean) => {
    commitState((prev) => {
      const visible = ignore ? prev.stages.filter((s) => !s.isIgnoredByDefault) : prev.stages;
      const currentStillVisible = visible.some((s) => s.id === prev.activeStageId);
      return {
        ...prev,
        ignoreTransit: ignore,
        activeStageId: currentStillVisible ? prev.activeStageId : (visible[0]?.id || prev.activeStageId),
      };
    });
  };

  const handleRefreshElevation = (stageId: string) => {
    const stage = state.stages.find((s) => s.id === stageId);
    if (!stage) return;
    setState((prev) => ({
      ...prev,
      stages: prev.stages.map((s) =>
        s.id === stageId ? { ...s, elevationSource: 'loading' } : s
      ),
    }));
    fetchElevationForStage({ ...stage, elevationSource: 'loading' }, true);
  };

  // === MULTI-CLIP MEDIA HANDLERS ===
  const handleAddClips = (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setIsPlaying(false);

    const newClips: TimelineClip[] = arr.map((file) => {
      const url = URL.createObjectURL(file);
      objectUrlsRef.current.push(url);
      const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name);
      return makeClip({
        type: isVideo ? 'video' : 'image',
        src: url,
        localFilePath: extractLocalFilePath(file),
        fileName: file.name,
        rawDuration: isVideo ? 15 : 5,
        trimStart: 0,
        trimEnd: isVideo ? 15 : 5,
        kenBurns: !isVideo,
        metadataResolved: !isVideo,
      });
    });

    const firstVideoClip = newClips.find((c) => c.type === 'video');
    if (firstVideoClip) {
      newClips.forEach((c) => {
        if (c.type === 'video') loadingClipIdsRef.current.add(c.id);
      });
      setMediaLoadingState({ active: true, fileName: firstVideoClip.fileName });
    }

    commitState((prev) => {
      // If the project only has the untouched default rally photo, replace it when user adds their first clip(s)
      const hasOnlyDefaultImage =
        prev.clips.length === 1 && prev.clips[0].src === DEFAULT_RALLY_IMAGE;
      const nextClips = hasOnlyDefaultImage ? newClips : [...prev.clips, ...newClips];
      return {
        ...prev,
        clips: nextClips,
        activeClipId: newClips[0].id,
        media: { ...prev.media, backgroundMode: 'media' },
      };
    });

    showToast(
      newClips.length === 1
        ? `Clipe "${newClips[0].fileName}" adicionado à linha do tempo!`
        : `${newClips.length} clipes adicionados à linha do tempo!`
    );
  };

  const handleReplaceActiveClipMedia = (file: File) => {
    const url = URL.createObjectURL(file);
    objectUrlsRef.current.push(url);
    const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name);
    setIsPlaying(false);

    const targetId = state.activeClipId || state.clips[0]?.id;
    if (isVideo && targetId) {
      loadingClipIdsRef.current.add(targetId);
      setMediaLoadingState({ active: true, fileName: file.name });
    }

    const localFilePath = extractLocalFilePath(file);
    commitState((prev) => {
      const resolvedTargetId = prev.activeClipId || prev.clips[0]?.id;
      return {
        ...prev,
        media: { ...prev.media, backgroundMode: 'media' },
        clips: prev.clips.map((c) =>
          c.id === resolvedTargetId
            ? {
                ...c,
                type: isVideo ? 'video' : 'image',
                src: url,
                localFilePath,
                fileName: file.name,
                rawDuration: isVideo ? 15 : 6,
                trimStart: 0,
                trimEnd: isVideo ? 15 : 6,
                panX: 0,
                panY: 0,
                zoom: 1,
                kenBurns: !isVideo,
                sourceWidth: undefined,
                sourceHeight: undefined,
                metadataResolved: !isVideo,
              }
            : c
        ),
      };
    });
  };

  const handleResetSampleMedia = () => {
    setIsPlaying(false);
    const defaultClip = makeClip({
      type: 'image',
      src: DEFAULT_RALLY_IMAGE,
      fileName: 'rally-serra-padrao.jpg',
      rawDuration: 15,
      trimStart: 0,
      trimEnd: 15,
      kenBurns: true,
    });
    commitState((prev) => ({
      ...prev,
      clips: [defaultClip],
      activeClipId: defaultClip.id,
      media: { ...prev.media, backgroundMode: 'media' },
    }));
    seekPlayhead(0);
  };

  const handleUpdateClip = useCallback(
    (clipId: string, patch: Partial<TimelineClip>, coalesceKey?: string) => {
      commitState(
        (prev) => ({
          ...prev,
          clips: prev.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
        }),
        coalesceKey
      );
    },
    [commitState]
  );

  const handleMoveClip = useCallback(
    (clipId: string, dir: -1 | 1) => {
      commitState((prev) => {
        const idx = prev.clips.findIndex((c) => c.id === clipId);
        const nextIdx = idx + dir;
        if (idx < 0 || nextIdx < 0 || nextIdx >= prev.clips.length) return prev;
        const arr = [...prev.clips];
        const [item] = arr.splice(idx, 1);
        arr.splice(nextIdx, 0, item);
        return { ...prev, clips: arr };
      });
    },
    [commitState]
  );

  const handleDuplicateClip = useCallback(
    (clipId: string) => {
      commitState((prev) => {
        const idx = prev.clips.findIndex((c) => c.id === clipId);
        if (idx < 0) return prev;
        const orig = prev.clips[idx];
        const clone: TimelineClip = {
          ...orig,
          id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        };
        const arr = [...prev.clips];
        arr.splice(idx + 1, 0, clone);
        return { ...prev, clips: arr, activeClipId: clone.id };
      });
      showToast('Clipe duplicado (Replay pronto na timeline)!');
    },
    [commitState, showToast]
  );

  const handleSplitClipAtPlayhead = useCallback(() => {
    setIsPlaying(false);
    const resolved = resolveClipAtTime(state.clips, playheadRef.current);
    if (!resolved) return;

    const seg = resolved.segment;
    const clip = seg.clip;
    const localTime = resolved.localTime;
    const minSlice = 0.35;

    if (localTime < minSlice || seg.durationSec - localTime < minSlice) {
      showToast('Posicione a agulha mais ao centro do clipe para dividir.', 'error');
      return;
    }

    const newId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    commitState((prev) => {
      const idx = prev.clips.findIndex((c) => c.id === clip.id);
      if (idx < 0) return prev;
      const target = prev.clips[idx];

      let clipA: TimelineClip;
      let clipB: TimelineClip;

      if (target.type === 'video') {
        const speed = target.speed || 1;
        const splitSource = Number(
          Math.max(
            target.trimStart + 0.3,
            Math.min(target.trimEnd - 0.3, target.trimStart + localTime * speed)
          ).toFixed(2)
        );
        clipA = { ...target, trimEnd: splitSource };
        clipB = {
          ...target,
          id: newId,
          trimStart: splitSource,
          transitionIn: 'cut',
        };
      } else {
        const firstDur = Number(Math.max(0.3, localTime).toFixed(2));
        const remDur = Number(Math.max(0.3, seg.durationSec - firstDur).toFixed(2));
        clipA = { ...target, trimStart: 0, trimEnd: firstDur };
        clipB = {
          ...target,
          id: newId,
          trimStart: 0,
          trimEnd: remDur,
          transitionIn: 'cut',
        };
      }

      const nextClips = [...prev.clips];
      nextClips.splice(idx, 1, clipA, clipB);
      return {
        ...prev,
        clips: nextClips,
        activeClipId: clipB.id,
      };
    });

    showToast('Clipe dividido exatamente na agulha!');
  }, [state.clips, commitState, showToast]);

  // Pro Video Editor Keyboard Shortcuts (Space, S, ArrowLeft/Right, I/O)
  useEffect(() => {
    const onProKeyDown = (e: KeyboardEvent) => {
      if (
        mainStep === 'home' ||
        showExportModal ||
        Boolean(readyMediaAsset) ||
        exportProgress.active ||
        mediaLoadingState.active
      ) {
        return;
      }

      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        targetEl?.isContentEditable
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleStepVideo(e.key === 'ArrowLeft' ? -0.033 : 0.033);
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();

      if (key === 's') {
        e.preventDefault();
        handleSplitClipAtPlayhead();
        return;
      }

      if (key === 'i' || key === 'o') {
        e.preventDefault();
        const resolved = resolveClipAtTime(clipsRef.current, playheadRef.current);
        if (!resolved) return;
        const clip = resolved.segment.clip;
        if (clip.type !== 'video') return;
        const srcPos = Number(resolved.sourceTime.toFixed(2));
        if (key === 'i') {
          const nextIn = Math.max(0, Math.min(srcPos, clip.trimEnd - 0.5));
          handleUpdateClip(clip.id, { trimStart: nextIn }, `shortcut-in-${clip.id}`);
          showToast(`Ponto In marcado em ${nextIn.toFixed(1)}s`);
        } else {
          const nextOut = Math.min(clip.rawDuration, Math.max(srcPos, clip.trimStart + 0.5));
          handleUpdateClip(clip.id, { trimEnd: nextOut }, `shortcut-out-${clip.id}`);
          showToast(`Ponto Out marcado em ${nextOut.toFixed(1)}s`);
        }
      }
    };

    window.addEventListener('keydown', onProKeyDown);
    return () => window.removeEventListener('keydown', onProKeyDown);
  }, [
    mainStep,
    showExportModal,
    readyMediaAsset,
    exportProgress.active,
    mediaLoadingState.active,
    handleTogglePlay,
    handleStepVideo,
    handleSplitClipAtPlayhead,
    handleUpdateClip,
    showToast,
  ]);

  const handleDeleteClip = useCallback(
    (clipId: string) => {
      commitState((prev) => {
        if (prev.clips.length <= 1) return prev;
        const nextClips = prev.clips.filter((c) => c.id !== clipId);
        const nextActive =
          prev.activeClipId === clipId ? nextClips[0]?.id || '' : prev.activeClipId;
        return { ...prev, clips: nextClips, activeClipId: nextActive };
      });
    },
    [commitState]
  );

  const handleCenterClip = useCallback(
    (clipId: string) => {
      handleUpdateClip(clipId, { panX: 0, panY: 0, zoom: 1 });
    },
    [handleUpdateClip]
  );

  const handleUploadSoundtrack = useCallback(
    (file: File) => {
      const url = URL.createObjectURL(file);
      objectUrlsRef.current.push(url);
      const localFilePath = extractLocalFilePath(file);
      commitState((prev) => ({
        ...prev,
        soundtrack: {
          enabled: true,
          src: url,
          localFilePath,
          fileName: file.name,
          volume: prev.soundtrack?.volume ?? 0.65,
          offsetSec: 0,
        },
      }));
      showToast(`Trilha "${file.name}" carregada e sincronizada!`);
    },
    [commitState, showToast]
  );

  const handleUpdateSoundtrack = useCallback(
    (patch: Partial<SoundtrackConfig>, coalesceKey?: string) => {
      commitState(
        (prev) => ({
          ...prev,
          soundtrack: {
            ...(prev.soundtrack || {
              enabled: true,
              src: null,
              fileName: '',
              volume: 0.65,
              offsetSec: 0,
            }),
            ...patch,
          },
        }),
        coalesceKey
      );
    },
    [commitState]
  );

  const handleRemoveSoundtrack = useCallback(() => {
    commitState((prev) => ({
      ...prev,
      soundtrack: {
        enabled: false,
        src: null,
        fileName: '',
        volume: 0.65,
        offsetSec: 0,
      },
    }));
    showToast('Trilha sonora removida.');
  }, [commitState, showToast]);

  const handleUploadLogo = async (file: File) => {
    try {
      const dataUrl = await fileToCompactDataUrl(file, 640);
      commitState((prev) => ({
        ...prev,
        eventHeader: { ...prev.eventHeader, logoSrc: dataUrl, showLogo: true },
      }));
    } catch {
      const url = URL.createObjectURL(file);
      objectUrlsRef.current.push(url);
      commitState((prev) => ({
        ...prev,
        eventHeader: { ...prev.eventHeader, logoSrc: url, showLogo: true },
      }));
    }
  };

  const handleUploadEventWatermark = async (file: File) => {
    try {
      const dataUrl = await fileToCompactDataUrl(file, 900);
      commitState((prev) => ({
        ...prev,
        eventWatermark: {
          ...prev.eventWatermark,
          src: dataUrl,
          enabled: true,
        },
        overlays: {
          ...prev.overlays,
          eventWatermark: {
            ...prev.overlays.eventWatermark,
            visible: true,
          },
        },
      }));
      showToast("Logotipo do evento aplicado como Marca d'Água!");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Erro ao processar marca d'água.", 'error');
    }
  };

  const handleUpdateEventWatermark = useCallback(
    (patch: Partial<EventWatermarkConfig>, coalesceKey?: string) => {
      commitState(
        (prev) => ({
          ...prev,
          eventWatermark: { ...prev.eventWatermark, ...patch },
        }),
        coalesceKey
      );
    },
    [commitState]
  );

  // === INSTAGRAM ASPECT RATIO, SPONSOR BAR & SPLIT SCREEN HANDLERS ===
  const handleChangeAspectRatio = useCallback(
    (ratio: AspectRatioId) => {
      setSelectedElement(null);
      commitState((prev) => clampStudioElementsToAspectRatio(prev, ratio));
      const dims = getCanvasDimensions(ratio);
      showToast(`Formato alterado para ${dims.label} (${dims.width}×${dims.height}).`);
    },
    [commitState, showToast]
  );

  const handleAddSponsorLogos = async (files: FileList | File[]) => {
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (arr.length === 0) return;

    const currentCount = state.sponsorBar?.logos.length ?? 0;
    const remainingSlots = Math.max(0, 5 - currentCount);
    if (remainingSlots === 0) {
      showToast('Limite máximo de 5 logos na Barra de Patrocinadores.', 'error');
      return;
    }

    const toProcess = arr.slice(0, remainingSlots);
    const created: SponsorLogoItem[] = [];
    for (const file of toProcess) {
      try {
        const dataUrl = await fileToCompactDataUrl(file, 420);
        created.push({
          id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          src: dataUrl,
        });
      } catch {
        // Skip unreadable image file
      }
    }

    if (created.length === 0) {
      showToast('Não foi possível ler as imagens dos patrocinadores.', 'error');
      return;
    }

    commitState((prev) => {
      const curBar = prev.sponsorBar ?? DEFAULT_SPONSOR_BAR;
      return {
        ...prev,
        sponsorBar: {
          ...curBar,
          enabled: true,
          logos: [...curBar.logos, ...created].slice(0, 5),
        },
      };
    });
    showToast(`${created.length} logo(s) adicionado(s) à Barra de Patrocinadores!`);
  };

  const handleRemoveSponsorLogo = useCallback(
    (logoId: string) => {
      commitState((prev) => {
        const curBar = prev.sponsorBar ?? DEFAULT_SPONSOR_BAR;
        const nextLogos = curBar.logos.filter((l) => l.id !== logoId);
        return {
          ...prev,
          sponsorBar: {
            ...curBar,
            logos: nextLogos,
            enabled: nextLogos.length > 0 ? curBar.enabled : false,
          },
        };
      });
    },
    [commitState]
  );

  const handleUpdateSponsorBar = useCallback(
    (patch: Partial<SponsorBarConfig>, coalesceKey?: string) => {
      commitState(
        (prev) => ({
          ...prev,
          sponsorBar: {
            ...(prev.sponsorBar ?? DEFAULT_SPONSOR_BAR),
            ...patch,
          },
        }),
        coalesceKey
      );
    },
    [commitState]
  );

  const handleUpdateSplitScreen = useCallback(
    (patch: Partial<SplitScreenConfig>, coalesceKey?: string) => {
      commitState(
        (prev) => ({
          ...prev,
          splitScreen: {
            ...(prev.splitScreen ?? DEFAULT_SPLIT_SCREEN),
            ...patch,
          },
        }),
        coalesceKey
      );
    },
    [commitState]
  );

  const handleUploadSplitSecondary = useCallback(
    (file: File) => {
      const isVideo = file.type.startsWith('video/');
      const isImage = file.type.startsWith('image/');
      if (!isVideo && !isImage) {
        showToast('Envie uma foto (JPG/PNG) ou vídeo (MP4/MOV) para a 2ª metade.', 'error');
        return;
      }
      const url = URL.createObjectURL(file);
      objectUrlsRef.current.push(url);
      const localFilePath = extractLocalFilePath(file);
      if (isVideo) {
        loadingClipIdsRef.current.add('split-secondary');
        setMediaLoadingState({ active: true, fileName: file.name });
      }
      commitState((prev) => {
        const curSplit = prev.splitScreen ?? DEFAULT_SPLIT_SCREEN;
        return {
          ...prev,
          media: { ...prev.media, backgroundMode: 'media' },
          splitScreen: {
            ...curSplit,
            mode: curSplit.mode === 'none' ? 'top-bottom' : curSplit.mode,
            secondaryMedia: {
              type: isVideo ? 'video' : 'image',
              src: url,
              localFilePath,
              fileName: file.name,
              rawDuration: isVideo ? 10 : 5,
              panX: 0,
              panY: 0,
              zoom: 1,
              volume: 0.5,
            },
          },
        };
      });
      showToast(`2ª mídia "${file.name}" carregada na Tela Dividida!`);
    },
    [commitState, showToast]
  );

  const handleUpdateSplitSecondaryMedia = useCallback(
    (patch: Partial<SplitMediaConfig>, coalesceKey?: string) => {
      commitState((prev) => {
        const curSplit = prev.splitScreen ?? DEFAULT_SPLIT_SCREEN;
        if (!curSplit.secondaryMedia) return prev;
        return {
          ...prev,
          splitScreen: {
            ...curSplit,
            secondaryMedia: {
              ...curSplit.secondaryMedia,
              ...patch,
            },
          },
        };
      }, coalesceKey);
    },
    [commitState]
  );

  const handleRemoveSplitSecondary = useCallback(() => {
    commitState((prev) => ({
      ...prev,
      splitScreen: {
        ...(prev.splitScreen ?? DEFAULT_SPLIT_SCREEN),
        secondaryMedia: null,
      },
    }));
  }, [commitState]);

  const handleCenterSplitSecondary = useCallback(() => {
    handleUpdateSplitSecondaryMedia({ panX: 0, panY: 0, zoom: 1 });
  }, [handleUpdateSplitSecondaryMedia]);

  // === MULTI-PROFILE CREW HANDLERS ===
  const handleSelectCrewProfile = useCallback(
    (profileId: string) => {
      const found = crewProfiles.find((p) => p.id === profileId);
      if (!found) return;
      setActiveCrewProfileId(profileId);
      saveActiveCrewProfileId(profileId);
      commitState((prev) => ({
        ...prev,
        crewBadge: normalizeCrewBadge(found.crew),
      }));
      showToast(`Perfil #${found.crew.carNumber} (${found.crew.driver}) selecionado.`);
    },
    [crewProfiles, commitState, showToast]
  );

  const handleSaveCrewProfileChanges = useCallback(
    (nextCrew: CrewBadgeConfig, asNew: boolean) => {
      const normalized = normalizeCrewBadge(nextCrew);
      if (asNew) {
        const newProfile: SavedCrewProfile = {
          id: `crew-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          crew: normalized,
          updatedAt: Date.now(),
        };
        const updatedList = [newProfile, ...crewProfiles].slice(0, 12);
        setCrewProfiles(updatedList);
        saveCrewProfiles(updatedList);
        setActiveCrewProfileId(newProfile.id);
        saveActiveCrewProfileId(newProfile.id);
        commitState((prev) => ({ ...prev, crewBadge: normalized }));
        showToast(`Novo perfil #${normalized.carNumber} salvo!`);
      } else {
        const updatedList = crewProfiles.map((p) =>
          p.id === activeCrewProfileId
            ? { ...p, crew: normalized, updatedAt: Date.now() }
            : p
        );
        setCrewProfiles(updatedList);
        saveCrewProfiles(updatedList);
        commitState((prev) => ({ ...prev, crewBadge: normalized }));
        showToast('Perfil da dupla atualizado!');
      }
    },
    [crewProfiles, activeCrewProfileId, commitState, showToast]
  );

  const handleDeleteCrewProfile = useCallback(
    (profileId: string) => {
      if (crewProfiles.length <= 1) return;
      const nextList = crewProfiles.filter((p) => p.id !== profileId);
      setCrewProfiles(nextList);
      saveCrewProfiles(nextList);
      const nextActive = nextList[0];
      if (nextActive) {
        setActiveCrewProfileId(nextActive.id);
        saveActiveCrewProfileId(nextActive.id);
        commitState((prev) => ({ ...prev, crewBadge: normalizeCrewBadge(nextActive.crew) }));
      }
      showToast('Perfil removido.');
    },
    [crewProfiles, commitState, showToast]
  );

  // === OFFLINE DRAFTS & .pitstop BACKUP HANDLERS ===
  const handleStartNewProject = () => {
    setIsPlaying(false);
    setSelectedElement(null);
    setHistoryPast([]);
    setHistoryFuture([]);
    setActiveDraftId(null);
    const fresh = buildBaseTemplateState(state.crewBadge);
    setState(fresh);
    setCurrentTime(0);
    setHasEnteredStudio(true);
    setActiveTab('pista');
    setMobileStep('edit');
    setMobileSubTab('pista');
    setTimelineCollapsed(false);
    setMainStep('video');
    showToast('Novo projeto pronto! Adicione seus clipes ou avance para Dados & Mapa.');
  };

  const handleCreateProjectWithFiles = (files: FileList | File[]) => {
    const valid = Array.from(files).filter(
      (f) =>
        f.type.startsWith('video/') ||
        f.type.startsWith('image/') ||
        /\.(mp4|mov|webm|jpe?g|png|webp)$/i.test(f.name)
    );
    if (valid.length === 0) {
      showToast('Selecione ou arraste arquivos de vídeo (MP4/MOV) ou foto (JPG/PNG).', 'error');
      return;
    }

    setIsPlaying(false);
    setSelectedElement(null);
    setHistoryPast([]);
    setHistoryFuture([]);
    setActiveDraftId(null);

    const newClips: TimelineClip[] = valid.map((file) => {
      const url = URL.createObjectURL(file);
      objectUrlsRef.current.push(url);
      const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name);
      return makeClip({
        type: isVideo ? 'video' : 'image',
        src: url,
        localFilePath: extractLocalFilePath(file),
        fileName: file.name,
        rawDuration: isVideo ? 15 : 5,
        trimStart: 0,
        trimEnd: isVideo ? 15 : 5,
        kenBurns: !isVideo,
        metadataResolved: !isVideo,
      });
    });

    const firstVideoClip = newClips.find((c) => c.type === 'video');
    if (firstVideoClip) {
      newClips.forEach((c) => {
        if (c.type === 'video') loadingClipIdsRef.current.add(c.id);
      });
      setMediaLoadingState({ active: true, fileName: firstVideoClip.fileName });
    }

    const fresh = buildBaseTemplateState(state.crewBadge);
    setState({
      ...fresh,
      clips: newClips,
      activeClipId: newClips[0].id,
      media: { ...fresh.media, backgroundMode: 'media' },
    });
    setCurrentTime(0);
    setHasEnteredStudio(true);
    setActiveTab('pista');
    setMobileStep('edit');
    setMobileSubTab('pista');
    setTimelineCollapsed(false);
    setMainStep('video');
    showToast(
      newClips.length === 1
        ? `Projeto criado com "${newClips[0].fileName}"!`
        : `Projeto criado com ${newClips.length} mídias!`
    );
  };

  const handleSaveCurrentDraft = async () => {
    try {
      const { draft, list } = await saveOfflineDraft(state);
      setDrafts(list);
      setActiveDraftId(draft.id);
      showToast(`Rascunho "${draft.title}" salvo offline!`);
    } catch {
      showToast('Não foi possível salvar o rascunho offline.', 'error');
    }
  };

  const handleOpenDraft = (draft: OfflineDraftItem) => {
    setIsPlaying(false);
    setSelectedElement(null);
    setHistoryPast([]);
    setHistoryFuture([]);
    const base = buildBaseTemplateState();
    const { state: hydrated, createdUrls } = hydrateStudioStateFromOffline(draft.state, base);
    createdUrls.forEach((u) => objectUrlsRef.current.push(u));
    setState(hydrated);
    setActiveDraftId(draft.id);
    setCurrentTime(0);
    setHasEnteredStudio(true);
    setActiveTab('pista');
    setMobileSubTab('pista');
    setMobileStep('preview');
    setMainStep('dados');
    showToast(`Rascunho "${draft.title}" restaurado!`);
  };

  const handleDownloadDraftBackup = async (draft: OfflineDraftItem) => {
    try {
      const filename = await exportPitstopBackupFile(draft);
      showToast(`Backup "${filename}" baixado!`);
    } catch {
      showToast('Erro ao gerar arquivo .pitstop.', 'error');
    }
  };

  const handleDuplicateDraft = async (id: string) => {
    const next = await duplicateOfflineDraft(id);
    setDrafts(next);
    showToast('Rascunho duplicado!');
  };

  const handleDeleteDraft = async (id: string) => {
    const next = await deleteOfflineDraft(id);
    setDrafts(next);
    if (activeDraftId === id) setActiveDraftId(null);
    showToast('Rascunho excluído.');
  };

  const handleImportBackupFile = async (file: File) => {
    try {
      const { title, rawState } = await parsePitstopBackupFile(file);
      const base = buildBaseTemplateState();
      const { state: hydrated, createdUrls } = hydrateStudioStateFromOffline(rawState, base);
      createdUrls.forEach((u) => objectUrlsRef.current.push(u));
      setIsPlaying(false);
      setSelectedElement(null);
      setHistoryPast([]);
      setHistoryFuture([]);
      setState(hydrated);
      const { draft, list } = await saveOfflineDraft(hydrated);
      setDrafts(list);
      setActiveDraftId(draft.id);
      setCurrentTime(0);
      setHasEnteredStudio(true);
      setActiveTab('pista');
      setMobileSubTab('pista');
      setMobileStep('preview');
      setMainStep('dados');
      showToast(`Backup "${title}" importado com sucesso!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao importar arquivo .pitstop.', 'error');
    }
  };

  const handleImportBackupOrTelemetryFile = async (file: File) => {
    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.kml') || lowerName.endsWith('.xml')) {
      await handleUploadKml(file, true);
      return;
    }
    if (lowerName.endsWith('.json')) {
      try {
        const text = (await file.text()).replace(/^\uFEFF/, '').trim();
        if (isPitstopTelemetryJson(text)) {
          handleImportTelemetryJson(text, file.name, true);
          return;
        }
      } catch {
        // Fallback to backup parser if JSON is a backup
      }
    }
    await handleImportBackupFile(file);
  };

  // === UNIFIED OVERLAY & FREE TEXT SELECTION HANDLERS ===
  const ensurePlayheadInWindow = useCallback(
    (startTime: number, endTime: number | null) => {
      const effEnd = endTime ?? totalDuration;
      if (playheadRef.current < startTime || playheadRef.current > effEnd) {
        seekPlayhead(Number(Math.min(effEnd, startTime + 0.1).toFixed(2)));
      }
    },
    [totalDuration, seekPlayhead]
  );

  const handleSelectElementFromPanel = useCallback(
    (sel: SelectedElement) => {
      setSelectedElement(sel);
      if (sel) {
        if (sel.kind === 'overlay') {
          const ov = state.overlays[sel.id];
          ensurePlayheadInWindow(ov.startTime ?? 0, ov.endTime ?? null);
        } else {
          const txt = state.freeTexts.find((t) => t.id === sel.id);
          if (txt) ensurePlayheadInWindow(txt.startTime ?? 0, txt.endTime ?? null);
        }
      }
    },
    [state.overlays, state.freeTexts, ensurePlayheadInWindow]
  );

  const handleMoveElement = useCallback(
    (sel: NonNullable<SelectedElement>, x: number, y: number) => {
      const key = `move-${sel.kind}-${sel.id}`;
      if (sel.kind === 'overlay') {
        const id = sel.id;
        commitState(
          (prev) => ({
            ...prev,
            overlays: {
              ...prev.overlays,
              [id]: { ...prev.overlays[id], x, y },
            },
          }),
          key
        );
      } else {
        commitState(
          (prev) => ({
            ...prev,
            freeTexts: prev.freeTexts.map((t) => (t.id === sel.id ? { ...t, x, y } : t)),
          }),
          key
        );
      }
    },
    [commitState]
  );

  const handleResizeElement = useCallback(
    (sel: NonNullable<SelectedElement>, delta: number) => {
      if (sel.kind === 'overlay') {
        const id = sel.id;
        commitState((prev) => {
          const cur = prev.overlays[id].scale;
          const next = Math.max(0.6, Math.min(1.8, Number((cur + delta).toFixed(2))));
          return {
            ...prev,
            overlays: {
              ...prev.overlays,
              [id]: { ...prev.overlays[id], scale: next },
            },
          };
        });
      } else {
        commitState((prev) => ({
          ...prev,
          freeTexts: prev.freeTexts.map((t) => {
            if (t.id !== sel.id) return t;
            const next = Math.max(0.6, Math.min(2.2, Number((t.scale + delta).toFixed(2))));
            return { ...t, scale: next };
          }),
        }));
      }
    },
    [commitState]
  );

  const handleSetElementScale = useCallback(
    (sel: NonNullable<SelectedElement>, scale: number) => {
      const key = `scale-${sel.kind}-${sel.id}`;
      if (sel.kind === 'overlay') {
        const id = sel.id;
        const clamped = Math.max(0.6, Math.min(1.8, Number(scale.toFixed(2))));
        commitState(
          (prev) => ({
            ...prev,
            overlays: {
              ...prev.overlays,
              [id]: { ...prev.overlays[id], scale: clamped },
            },
          }),
          key
        );
      } else {
        const clamped = Math.max(0.6, Math.min(2.2, Number(scale.toFixed(2))));
        commitState(
          (prev) => ({
            ...prev,
            freeTexts: prev.freeTexts.map((t) =>
              t.id === sel.id ? { ...t, scale: clamped } : t
            ),
          }),
          key
        );
      }
    },
    [commitState]
  );

  const handleSetOverlayBgStyle = useCallback(
    (id: OverlayId, bgStyle: 'clean' | 'card') => {
      commitState((prev) => ({
        ...prev,
        overlays: {
          ...prev.overlays,
          [id]: { ...prev.overlays[id], bgStyle },
        },
      }));
    },
    [commitState]
  );

  const handleEditElementFromCanvas = useCallback(
    (sel: NonNullable<SelectedElement>) => {
      if (isFullscreenPreview) {
        setEditingFullscreenEl(sel);
        return;
      }
      if (sel.kind === 'text') {
        setActiveTab('camadas');
        setMobileSubTab('camadas');
        setFocusedSection({ tab: 'camadas', sectionId: 'freeTexts', nonce: Date.now() });
        if (window.innerWidth < 1024) {
          setMobileStep('edit');
        }
        return;
      }
      if (sel.id === 'eventWatermark') {
        setActiveTab('cards');
        setMobileSubTab('cards');
        setFocusedSection({ tab: 'cards', sectionId: 'watermark', nonce: Date.now() });
      } else {
        setActiveTab('cards');
        setMobileSubTab('cards');
        setFocusedSection({ tab: 'cards', sectionId: sel.id, nonce: Date.now() });
      }
      if (window.innerWidth < 1024) {
        setMobileStep('edit');
      }
    },
    [isFullscreenPreview]
  );

  const handleToggleElementStyle = useCallback(
    (sel: NonNullable<SelectedElement>) => {
      if (sel.kind === 'overlay') {
        const id = sel.id;
        commitState((prev) => ({
          ...prev,
          overlays: {
            ...prev.overlays,
            [id]: {
              ...prev.overlays[id],
              bgStyle: prev.overlays[id].bgStyle === 'card' ? 'clean' : 'card',
            },
          },
        }));
      } else {
        commitState((prev) => ({
          ...prev,
          freeTexts: prev.freeTexts.map((t) => {
            if (t.id !== sel.id) return t;
            const nextStyle =
              t.style === 'clean-outline'
                ? 'red-banner'
                : t.style === 'red-banner'
                ? 'dark-box'
                : 'clean-outline';
            return { ...t, style: nextStyle };
          }),
        }));
      }
    },
    [commitState]
  );

  const handleHideElement = useCallback(
    (sel: NonNullable<SelectedElement>) => {
      if (sel.kind === 'overlay') {
        const id = sel.id;
        commitState((prev) => ({
          ...prev,
          overlays: {
            ...prev.overlays,
            [id]: { ...prev.overlays[id], visible: false },
          },
        }));
      } else {
        commitState((prev) => ({
          ...prev,
          freeTexts: prev.freeTexts.map((t) =>
            t.id === sel.id ? { ...t, visible: false } : t
          ),
        }));
      }
      setSelectedElement(null);
    },
    [commitState]
  );

  const handleApplyLayoutPreset = useCallback(
    (presetId: LayoutPresetId) => {
      setSelectedElement(null);
      setActiveLayoutPreset(presetId);
      commitState((prev) => applyLayoutPreset(prev, presetId));
    },
    [commitState]
  );

  // === FREE TEXT CRUD + LAYER DUPLICATION ===
  const handleAddFreeText = useCallback(() => {
    commitState((prev) => {
      if (prev.freeTexts.length >= 5) return prev;
      const newItem = createDefaultFreeText(prev.freeTexts.length);
      return {
        ...prev,
        freeTexts: [...prev.freeTexts, newItem],
      };
    });
  }, [commitState]);

  const handleUpdateFreeText = useCallback(
    (id: string, patch: Partial<FreeTextItem>, coalesceKey?: string) => {
      commitState(
        (prev) => ({
          ...prev,
          freeTexts: prev.freeTexts.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        }),
        coalesceKey
      );
    },
    [commitState]
  );

  const handleDeleteFreeText = useCallback(
    (id: string) => {
      commitState((prev) => ({
        ...prev,
        freeTexts: prev.freeTexts.filter((t) => t.id !== id),
      }));
      setSelectedElement((cur) => (cur?.kind === 'text' && cur.id === id ? null : cur));
    },
    [commitState]
  );

  const handleDuplicateLayer = useCallback(
    (sel: NonNullable<SelectedElement>) => {
      if (state.freeTexts.length >= 5) {
        showToast('Limite máximo de 5 textos livres atingido.', 'error');
        return;
      }

      if (sel.kind === 'text') {
        commitState((prev) => {
          const orig = prev.freeTexts.find((t) => t.id === sel.id);
          if (!orig || prev.freeTexts.length >= 5) return prev;
          const copy: FreeTextItem = {
            ...orig,
            id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            y: Math.min(0.92, orig.y + 0.065),
            visible: true,
          };
          return { ...prev, freeTexts: [...prev.freeTexts, copy] };
        });
        showToast('Texto duplicado!');
      } else {
        // Duplicating a Rally Card spawns a styled editable Text Banner copy of its key info
        const active =
          state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];
        const cardCopyText =
          sel.id === 'eventHeader'
            ? state.eventHeader.title
            : sel.id === 'crewBadge'
            ? `#${state.crewBadge.carNumber} ${state.crewBadge.driver}`
            : sel.id === 'podiumSeal'
            ? `${state.crewBadge.placement || '1º'} ${state.crewBadge.podiumLabel || 'PÓDIO'}`
            : sel.id === 'stageStats'
            ? `${active?.customName || 'ESPECIAL'} · ${state.stageStats.officialTime}`
            : sel.id === 'gpsLocation'
            ? state.gpsLocation.title
            : sel.id === 'interviewHeadline'
            ? state.interviewHeadline.headline
            : sel.id === 'eventSummary'
            ? state.eventSummary.eventName
            : ELEMENT_LABELS[sel.id].toUpperCase();

        commitState((prev) => {
          if (prev.freeTexts.length >= 5) return prev;
          const ov = prev.overlays[sel.id];
          const copy: FreeTextItem = {
            id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            text: cardCopyText || 'RALLY',
            color: '#FFFFFF',
            style: 'red-banner',
            font: 'condensed',
            startTime: ov.startTime ?? 0,
            endTime: ov.endTime ?? null,
            enterAnimation: ov.enterAnimation,
            loopAnimation: ov.loopAnimation,
            exitAnimation: ov.exitAnimation,
            x: ov.x,
            y: Math.min(0.92, ov.y + 0.06),
            scale: 0.92,
            visible: true,
          };
          return { ...prev, freeTexts: [...prev.freeTexts, copy] };
        });
        showToast(`Card "${ELEMENT_LABELS[sel.id]}" duplicado como Texto Livre!`);
      }
    },
    [state.freeTexts.length, state.stages, state.activeStageId, state.eventHeader.title, state.crewBadge, state.stageStats.officialTime, state.gpsLocation.title, state.interviewHeadline.headline, commitState, showToast]
  );

  // === EXPORT HANDLERS ===
  const handleExportPng = async () => {
    try {
      setSelectedElement(null);
      saveRecoverableSessionCache(state);
      void saveRecoverableSessionDraft(state)
        .then(setDrafts)
        .catch(() => undefined);

      const asset = await exportPng1080x1920(
        state,
        playheadRef.current,
        mediaMapRef.current,
        logoEl,
        watermarkEl,
        sponsorCanvases,
        exportQualityMode
      );
      openReadyMediaModal(asset);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao exportar PNG.', 'error');
    }
  };

  const updateBatchItem = useCallback((id: string, patch: Partial<BatchQueueItem>) => {
    setBatchQueue((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const handleCancelBatchQueue = useCallback(() => {
    batchCancelRef.current = true;
    exportAbortRef.current?.abort();
    const bridge =
      typeof window !== 'undefined' ? window.electronAPI || window.pitstopElectron : undefined;
    void bridge?.abortYoutubeUpload?.();
  }, []);

  const handleProcessBatchQueue = async () => {
    if (isBatchProcessing || exportProgress.active) return;
    const pendingItems = batchQueueRef.current.filter((it) => it.status === 'pending');
    if (pendingItems.length === 0) return;

    setIsPlaying(false);
    setSelectedElement(null);
    setIsBatchProcessing(true);
    batchCancelRef.current = false;

    const electronBridge =
      typeof window !== 'undefined' ? window.electronAPI || window.pitstopElectron : undefined;

    let doneCounter = 0;
    let errorCounter = 0;

    for (const item of pendingItems) {
      if (batchCancelRef.current) {
        updateBatchItem(item.id, {
          status: 'cancelled',
          statusText: 'Cancelado pelo usuário',
        });
        continue;
      }

      const abort = new AbortController();
      exportAbortRef.current = abort;
      ytUploadAbortedRef.current = false;

      updateBatchItem(item.id, {
        status: 'rendering',
        progressPercent: 1,
        statusText: 'Preparando mídia e renderizando vídeo...',
      });

      const snapshotForExport: StudioState = item.sourceFilePath
        ? {
            ...item.stateSnapshot,
            clips: item.stateSnapshot.clips.map((c, idx) =>
              idx === 0 && c.type === 'video' && !c.localFilePath
                ? { ...c, localFilePath: item.sourceFilePath! }
                : c
            ),
          }
        : item.stateSnapshot;

      const itemExportOverride: ExportConfigOverride = item.exportOverride
        ? item.exportOverride
        : item.instagramHighRes && snapshotForExport.aspectRatio === '9:16'
        ? { width: 1080, height: 1920, fps: exportFps }
        : activeExportOverride;

      let resolvedElectronPath = item.plannedOutputPath;
      if (electronBridge?.isElectron && !resolvedElectronPath) {
        const q = resolveVideoExportQuality(
          snapshotForExport,
          undefined,
          exportQualityMode,
          Boolean(item.instagramHighRes),
          itemExportOverride
        );
        resolvedElectronPath = await electronBridge.getTempVideoPath(
          buildExportVideoFilename(snapshotForExport, q.exportWidth, q.exportHeight, 'mp4')
        );
      }

      const resources = await resolveBatchMediaResources(
        snapshotForExport,
        mediaMapRef.current,
        logoEl,
        watermarkEl,
        sponsorCanvases
      );

      try {
        const asset = await exportVerticalVideo(
          snapshotForExport,
          resources.mediaMap,
          resources.logoEl,
          (percent, label) => {
            updateBatchItem(item.id, {
              progressPercent: percent,
              statusText: label,
            });
          },
          abort.signal,
          resources.watermarkEl,
          resources.sponsorCanvases,
          electronBridge?.isElectron ? null : item.plannedDiskStream,
          exportQualityMode,
          resolvedElectronPath,
          Boolean(item.instagramHighRes),
          itemExportOverride
        );

        if (batchCancelRef.current || abort.signal.aborted) {
          updateBatchItem(item.id, {
            status: 'cancelled',
            statusText: 'Cancelado durante renderização',
          });
          continue;
        }

        if (item.target === 'youtube' && item.youtube && electronBridge?.uploadYoutubeVideo) {
          updateBatchItem(item.id, {
            status: 'uploading',
            progressPercent: 0,
            statusText: 'Enviando para o YouTube em blocos de 8 MB...',
          });

          const latestConn = loadYoutubeConnection() || item.youtube.connection;
          const unsub = electronBridge.onYoutubeUploadProgress((prog) => {
            updateBatchItem(item.id, {
              progressPercent: prog.percent,
              statusText:
                prog.stageLabel ||
                `YouTube: ${(prog.uploadedBytes / (1024 * 1024)).toFixed(1)} / ${(
                  prog.totalBytes /
                  (1024 * 1024)
                ).toFixed(1)} MB (${prog.percent}%)`,
            });
          });

          try {
            const ytRes = await electronBridge.uploadYoutubeVideo({
              filePath: asset.filename,
              clientId: item.youtube.clientId,
              clientSecret: item.youtube.clientSecret,
              tokens: latestConn.tokens,
              title: item.youtube.title,
              description: item.youtube.description,
              privacyStatus: item.youtube.privacyStatus,
              deleteAfterUpload: item.youtube.deleteAfterUpload,
              thumbnailBytes: item.youtube.thumbnailBytes,
              thumbnailMimeType: item.youtube.thumbnailMimeType,
            });

            if (ytRes.updatedTokens) {
              saveYoutubeConnection({
                ...latestConn,
                tokens: ytRes.updatedTokens,
              });
            }

            if (!ytRes.ok) {
              if (batchCancelRef.current) {
                updateBatchItem(item.id, {
                  status: 'cancelled',
                  statusText: 'Envio ao YouTube cancelado',
                });
                continue;
              }
              throw new Error(ytRes.error || 'Falha no envio ao YouTube.');
            }

            doneCounter++;
            updateBatchItem(item.id, {
              status: 'done',
              progressPercent: 100,
              resultVideoUrl: ytRes.videoUrl,
              resultWatchUrl: ytRes.watchUrl,
              resultFilename: asset.filename,
              thumbnailSet: ytRes.thumbnailSet,
              statusText: ytRes.thumbnailSet
                ? 'Publicado no YouTube com Capa!'
                : 'Publicado no YouTube!',
            });
          } finally {
            unsub();
          }
        } else {
          if (!asset.savedToDisk) {
            await saveExportedMediaWithPickerOrDownload(asset);
          }
          doneCounter++;
          updateBatchItem(item.id, {
            status: 'done',
            progressPercent: 100,
            resultFilename: asset.filename,
            statusText: 'MP4 salvo no computador!',
          });
        }
      } catch (err) {
        if (batchCancelRef.current || abort.signal.aborted) {
          updateBatchItem(item.id, {
            status: 'cancelled',
            statusText: 'Cancelado',
          });
        } else {
          errorCounter++;
          updateBatchItem(item.id, {
            status: 'error',
            errorMessage: err instanceof Error ? err.message : 'Erro ao processar item da fila.',
            statusText: 'Falhou',
          });
        }
      } finally {
        resources.dispose();
        exportAbortRef.current = null;
      }
    }

    setIsBatchProcessing(false);
    if (batchCancelRef.current) {
      showToast('Processamento da fila interrompido.');
    } else if (errorCounter > 0) {
      showToast(
        `Fila finalizada: ${doneCounter} concluído(s), ${errorCounter} com erro.`,
        'error'
      );
    } else if (doneCounter > 0) {
      showToast(`Fila concluída! ${doneCounter} vídeo(s) processado(s) com sucesso.`);
    }
    batchCancelRef.current = false;
  };

  const handleRunExport = async (options: ExportLaunchOptions) => {
    setShowExportModal(false);
    setIsPlaying(false);
    setSelectedElement(null);
    ytUploadAbortedRef.current = false;

    // Mandatory pre-export auto-save ("Última Sessão Recuperável") to localStorage + IndexedDB
    saveRecoverableSessionCache(state);
    const recoverableSavePromise = saveRecoverableSessionDraft(state)
      .then((list) => setDrafts(list))
      .catch(() => undefined);

    const estDuration = getTotalTimelineDuration(state);
    const instagramHighRes = Boolean(options.instagramHighRes);
    const effectiveExportOverride: ExportConfigOverride =
      state.aspectRatio === '9:16' && instagramHighRes && activeExportOverride.width === 720
        ? { width: 1080, height: 1920, fps: exportFps }
        : activeExportOverride;
    const quality = resolveVideoExportQuality(
      state,
      mediaMapRef.current,
      exportQualityMode,
      instagramHighRes,
      effectiveExportOverride
    );
    const suggested = buildExportVideoFilename(
      state,
      quality.exportWidth,
      quality.exportHeight,
      'mp4'
    );

    let diskStream: DiskVideoStreamHandle | null = null;
    let electronOutputPath: string | null = null;

    const electronBridge =
      typeof window !== 'undefined' ? window.electronAPI || window.pitstopElectron : undefined;
    const primarySourceFilePath =
      state.clips.find((c) => c.type === 'video' && Boolean(c.localFilePath))?.localFilePath ||
      null;

    if (options.target === 'youtube') {
      if (!electronBridge?.isElectron || !electronBridge.uploadYoutubeVideo) {
        showToast(
          'O envio direto para o YouTube está disponível no aplicativo Windows (.exe).',
          'error'
        );
        return;
      }
      const ffmpegCheck = await electronBridge.checkFfmpegReady();
      if (!ffmpegCheck?.available) {
        showToast('Motor FFmpeg nativo indisponível para gerar o MP4.', 'error');
        return;
      }
      if (options.youtube?.deleteAfterUpload) {
        electronOutputPath = await electronBridge.getTempVideoPath(suggested);
      } else {
        const pickedPath = await electronBridge.chooseSaveVideoPath(suggested);
        if (!pickedPath) {
          return;
        }
        electronOutputPath = pickedPath;
      }
    } else if (electronBridge?.isElectron) {
      // Force native FFmpeg in 100% of Electron .exe exports across all aspect ratios (9:16, 4:5, 1:1, 16:9)
      const ffmpegCheck = await electronBridge.checkFfmpegReady();
      if (!ffmpegCheck?.available) {
        showToast('Motor FFmpeg nativo indisponível para exportar o MP4.', 'error');
        return;
      }
      const pickedPath = await electronBridge.chooseSaveVideoPath(suggested);
      if (!pickedPath) {
        return;
      }
      electronOutputPath = pickedPath;
    } else {
      // Web browser fallback only: stream long or 4K MP4 straight to disk via File System Access API
      if (estDuration > 45 || quality.is4K) {
        try {
          diskStream = await openDiskStreamForVideo(suggested, 'mp4');
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
        }
      }
    }

    // Generate 1920x1080 thumbnail right away while video element is at playheadRef.current
    let preparedThumb: {
      bytes: Uint8Array;
      mimeType: 'image/png' | 'image/jpeg';
      previewDataUrl: string;
    } | null = null;

    if (options.target === 'youtube' && options.youtube?.generateThumbnail) {
      try {
        preparedThumb = await generateYoutubeThumbnail1920x1080(
          state,
          playheadRef.current,
          mediaMapRef.current,
          logoEl
        );
      } catch {
        preparedThumb = null;
      }
    }

    // Queue Mode: store complete snapshot + paths and return immediately without blocking studio
    if (options.action === 'queue') {
      await recoverableSavePromise;
      const curStage =
        state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];
      const curTrack = resolveActiveTelemetryTrack(state.telemetrySync, curStage?.id);
      const curPass =
        curTrack?.passes?.find((p) => p.id === curTrack.activePassId) ||
        curTrack?.passes?.[0] ||
        null;

      const stageName = (curStage?.customName || curStage?.name || 'Especial Rally').trim();
      const passLabel = curPass?.name || '';
      const itemLabel =
        options.target === 'youtube' && options.youtube?.title
          ? options.youtube.title
          : `${stageName}${passLabel ? ` · ${passLabel}` : ''}`;

      const queueItem: BatchQueueItem = {
        id: `batch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        addedAt: Date.now(),
        label: itemLabel,
        stageName,
        passLabel,
        target: options.target,
        stateSnapshot: cloneStudioStateForBatch(state),
        sourceFilePath: primarySourceFilePath,
        instagramHighRes,
        exportOverride: effectiveExportOverride,
        capturedTimeSec: playheadRef.current,
        plannedOutputPath: electronOutputPath,
        plannedDiskStream: diskStream,
        status: 'pending',
        progressPercent: 0,
        statusText:
          options.target === 'youtube'
            ? `Aguardando fila (YouTube · ${
                options.youtube?.privacyStatus === 'public'
                  ? 'Público'
                  : options.youtube?.privacyStatus === 'private'
                  ? 'Privado'
                  : 'Não Listado'
              })`
            : 'Aguardando fila (MP4 Local)',
        youtube:
          options.target === 'youtube' && options.youtube
            ? {
                ...options.youtube,
                thumbnailBytes: preparedThumb?.bytes,
                thumbnailMimeType: preparedThumb?.mimeType,
                thumbnailPreviewUrl: preparedThumb?.previewDataUrl,
              }
            : undefined,
      };

      setBatchQueue((prev) => [...prev, queueItem]);
      showToast(`"${itemLabel}" adicionado à Fila de Exportação!`);
      return;
    }

    // Ensure IndexedDB auto-save completed before starting heavy 4K rendering
    await recoverableSavePromise;

    const estFrames = Math.max(1, Math.floor(estDuration * quality.targetFps));
    const abort = new AbortController();
    exportAbortRef.current = abort;
    setExportProgress({
      active: true,
      percent: 1,
      label: electronOutputPath
        ? `Iniciando motor FFmpeg nativo (${quality.exportWidth}×${quality.exportHeight})...`
        : quality.is4K
        ? `Renderizando Quadro 1 de ${estFrames} (1%) · 4K MP4 Fluido`
        : `Renderizando Quadro 1 de ${estFrames} (1%) · ${quality.exportWidth}×${quality.exportHeight} MP4 Fluido`,
      elapsedSec: 0,
      etaSec: null,
      diskStreaming: Boolean(diskStream || electronOutputPath),
      is4K: quality.is4K,
      exportWidth: quality.exportWidth,
      exportHeight: quality.exportHeight,
      audioActive: false,
      nativeFfmpeg: Boolean(electronOutputPath),
      isYoutubeUpload: false,
    });

    try {
      const asset = await exportVerticalVideo(
        state,
        mediaMapRef.current,
        logoEl,
        (percent, label, meta?: VideoExportProgressMeta) =>
          setExportProgress({
            active: true,
            percent,
            label,
            elapsedSec: meta?.elapsedSec ?? 0,
            etaSec: meta?.etaSec ?? null,
            diskStreaming: meta?.diskStreaming ?? Boolean(diskStream || electronOutputPath),
            is4K: meta?.is4K ?? quality.is4K,
            exportWidth: meta?.exportWidth ?? quality.exportWidth,
            exportHeight: meta?.exportHeight ?? quality.exportHeight,
            audioActive: meta?.audioActive ?? false,
            audioCodecLabel: meta?.audioCodecLabel,
            encoderLabel: meta?.encoderLabel,
            nativeFfmpeg: meta?.nativeFfmpeg,
            isYoutubeUpload: false,
          }),
        abort.signal,
        watermarkEl,
        sponsorCanvases,
        diskStream,
        exportQualityMode,
        electronOutputPath,
        instagramHighRes,
        effectiveExportOverride
      );

      if (options.target === 'youtube' && options.youtube && electronBridge?.uploadYoutubeVideo) {
        const totalMb = Math.round((asset.sizeBytes / (1024 * 1024)) * 10) / 10;
        const uploadStartMs = Date.now();

        setExportProgress({
          active: true,
          percent: 0,
          label: 'Conectando ao YouTube e enviando em blocos de 8 MB...',
          elapsedSec: 0,
          etaSec: null,
          diskStreaming: false,
          is4K: quality.is4K,
          exportWidth: quality.exportWidth,
          exportHeight: quality.exportHeight,
          audioActive: false,
          nativeFfmpeg: false,
          isYoutubeUpload: true,
          uploadedMb: 0,
          totalMb,
        });

        const unsubscribe = electronBridge.onYoutubeUploadProgress((prog) => {
          const elapsedSec = Math.max(0, (Date.now() - uploadStartMs) / 1000);
          const frac = prog.totalBytes > 0 ? prog.uploadedBytes / prog.totalBytes : 0;
          const etaSec = frac > 0.02 ? Math.max(0, (elapsedSec / frac) * (1 - frac)) : null;
          const upMb = Math.round((prog.uploadedBytes / (1024 * 1024)) * 10) / 10;
          const totMb = Math.round((prog.totalBytes / (1024 * 1024)) * 10) / 10;

          setExportProgress({
            active: true,
            percent: prog.percent,
            label:
              prog.stageLabel ||
              `Enviando ao YouTube em blocos de 8 MB · ${upMb.toFixed(1)} MB de ${totMb.toFixed(1)} MB (${prog.percent}%)`,
            elapsedSec,
            etaSec,
            diskStreaming: false,
            is4K: quality.is4K,
            exportWidth: quality.exportWidth,
            exportHeight: quality.exportHeight,
            audioActive: false,
            nativeFfmpeg: false,
            isYoutubeUpload: true,
            uploadedMb: upMb,
            totalMb: totMb,
          });
        });

        try {
          const ytRes = await electronBridge.uploadYoutubeVideo({
            filePath: asset.filename,
            clientId: options.youtube.clientId,
            clientSecret: options.youtube.clientSecret,
            tokens: options.youtube.connection.tokens,
            title: options.youtube.title,
            description: options.youtube.description,
            privacyStatus: options.youtube.privacyStatus,
            deleteAfterUpload: options.youtube.deleteAfterUpload,
            thumbnailBytes: preparedThumb?.bytes,
            thumbnailMimeType: preparedThumb?.mimeType,
          });

          if (ytRes.updatedTokens) {
            saveYoutubeConnection({
              ...options.youtube.connection,
              tokens: ytRes.updatedTokens,
            });
          }

          if (!ytRes.ok) {
            if (ytUploadAbortedRef.current) {
              setExportProgress({
                active: false,
                percent: 0,
                label: '',
                elapsedSec: 0,
                etaSec: null,
                diskStreaming: false,
                is4K: false,
                audioActive: false,
                isYoutubeUpload: false,
              });
              showToast('Envio para o YouTube cancelado.');
              return;
            }
            throw new Error(ytRes.error || 'Falha ao enviar vídeo para o YouTube.');
          }

          asset.youtubeUrl = ytRes.videoUrl;
          asset.youtubeWatchUrl = ytRes.watchUrl;
          asset.youtubeVideoId = ytRes.videoId;
          asset.youtubePrivacyStatus = options.youtube.privacyStatus;
          asset.deletedLocalTemp = Boolean(ytRes.deletedTempFile);
          asset.thumbnailSet = ytRes.thumbnailSet;
          asset.thumbnailError = ytRes.thumbnailError;
        } finally {
          unsubscribe();
        }
      }

      setExportProgress({
        active: false,
        percent: 100,
        label: '',
        elapsedSec: 0,
        etaSec: null,
        diskStreaming: false,
        is4K: false,
        audioActive: false,
        isYoutubeUpload: false,
      });
      openReadyMediaModal(asset);
    } catch (err) {
      setExportProgress({
        active: false,
        percent: 0,
        label: '',
        elapsedSec: 0,
        etaSec: null,
        diskStreaming: false,
        is4K: false,
        audioActive: false,
        isYoutubeUpload: false,
      });
      if (!abort.signal.aborted && !ytUploadAbortedRef.current) {
        showToast(err instanceof Error ? err.message : 'Falha na exportação de vídeo.', 'error');
      }
    } finally {
      exportAbortRef.current = null;
      ytUploadAbortedRef.current = false;
    }
  };

  const dadosTabs: Array<{ id: StudioTab; label: string; icon: React.ReactNode }> = [
    { id: 'pista', label: 'Pista & Mapa', icon: <Route className="h-4 w-4 shrink-0" /> },
    { id: 'cards', label: 'Cards', icon: <LayoutTemplateIcon /> },
    { id: 'camadas', label: 'Textos', icon: <Type className="h-4 w-4 shrink-0" /> },
  ];

  const activeAspectRatio = state.aspectRatio ?? '9:16';
  const activeDims = getCanvasDimensions(activeAspectRatio);

  const activeSegAtTime = resolveClipAtTime(state.clips, currentTime)?.segment;
  const hasVideoAudio =
    (state.media.backgroundMode !== 'transparent' &&
      (Boolean(activeSegAtTime?.clip.type === 'video' || state.clips.some((c) => c.type === 'video')) ||
        Boolean(
          state.splitScreen?.mode !== 'none' &&
            state.splitScreen?.secondaryMedia?.type === 'video'
        ))) ||
    Boolean(state.soundtrack?.enabled && state.soundtrack?.src);

  const renderPanels = (tab: StudioTab, videoMenuMode = false) => (
    <EditorPanels
      activeTab={tab}
      videoMenuMode={videoMenuMode}
      focusedSection={focusedSection}
      state={state}
      watermarkPreviewEl={watermarkEl}
      sponsorCanvases={sponsorCanvases}
      activeLayoutPreset={activeLayoutPreset}
      onSelectElement={handleSelectElementFromPanel}
      onNavigateHome={() => handleNavigateMenuStep('home')}
      onApplyLayoutPreset={handleApplyLayoutPreset}
      onUploadKml={handleUploadKml}
      onResetSampleKml={handleResetSampleKml}
      onSelectStage={(stageId) =>
        commitState((prev) => {
          const curSync = prev.telemetrySync ?? DEFAULT_TELEMETRY_SYNC;
          const matchingTrack = curSync.tracks.find((t) => t.stageId === stageId);
          return {
            ...prev,
            activeStageId: stageId,
            telemetrySync: matchingTrack
              ? {
                  ...curSync,
                  activeTrackId: matchingTrack.id,
                  previewTelemetrySec: 0,
                  telemetryAnchorSec: 0,
                  isLocked: false,
                }
              : curSync,
          };
        })
      }
      onDeleteStage={handleDeleteStage}
      onRenameStage={(stageId, customName) =>
        commitState(
          (prev) => ({
            ...prev,
            stages: prev.stages.map((s) => (s.id === stageId ? { ...s, customName } : s)),
          }),
          `rename-stage-${stageId}`
        )
      }
      onUpdateStageDetails={(stageId, patch) =>
        commitState(
          (prev) => ({
            ...prev,
            stages: prev.stages.map((s) => (s.id === stageId ? { ...s, ...patch } : s)),
          }),
          `details-stage-${stageId}`
        )
      }
      onToggleIgnoreTransit={handleToggleIgnoreTransit}
      onRefreshElevation={handleRefreshElevation}
      onAddClips={handleAddClips}
      onReplaceActiveClipMedia={handleReplaceActiveClipMedia}
      onResetSampleMedia={handleResetSampleMedia}
      onCenterClip={handleCenterClip}
      onUpdateClip={handleUpdateClip}
      onUpdateMedia={(patch, coalesceKey) =>
        commitState(
          (prev) => ({ ...prev, media: { ...prev.media, ...patch } }),
          coalesceKey
        )
      }
      onUpdateDuration={(durationSec) => {
        commitState((prev) => ({ ...prev, durationSec }));
        seekPlayhead(Math.min(playheadRef.current, durationSec));
      }}
      onUpdateOverlay={(id, patch, coalesceKey) =>
        commitState(
          (prev) => ({
            ...prev,
            overlays: { ...prev.overlays, [id]: { ...prev.overlays[id], ...patch } },
          }),
          coalesceKey
        )
      }
      onUpdateMinimap={(patch: Partial<MinimapConfig>) =>
        commitState(
          (prev) => ({ ...prev, minimap: { ...prev.minimap, ...patch } }),
          'minimap-cfg'
        )
      }
      onUpdateStageStats={(patch: Partial<StageStatsConfig>) =>
        commitState(
          (prev) => ({ ...prev, stageStats: { ...prev.stageStats, ...patch } }),
          'stage-stats'
        )
      }
      onUpdateCrewBadge={(patch: Partial<CrewBadgeConfig>) =>
        commitState(
          (prev) => ({ ...prev, crewBadge: { ...prev.crewBadge, ...patch } }),
          'crew-badge'
        )
      }
      onUpdateEventHeader={(patch: Partial<EventHeaderConfig>) =>
        commitState(
          (prev) => ({ ...prev, eventHeader: { ...prev.eventHeader, ...patch } }),
          'event-header'
        )
      }
      onUploadLogo={(file) => void handleUploadLogo(file)}
      onUpdateGpsLocation={(patch: Partial<GpsLocationConfig>) =>
        commitState(
          (prev) => ({ ...prev, gpsLocation: { ...prev.gpsLocation, ...patch } }),
          'gps-loc'
        )
      }
      onUpdateStageSchedule={(patch: Partial<StageScheduleConfig>) =>
        commitState(
          (prev) => ({ ...prev, stageSchedule: { ...prev.stageSchedule, ...patch } }),
          'stage-sched'
        )
      }
      onUpdateStageIntro={(patch: Partial<StageIntroConfig>) =>
        commitState(
          (prev) => ({ ...prev, stageIntro: { ...prev.stageIntro, ...patch } }),
          'stage-intro'
        )
      }
      onUpdateBroadcastBar={(patch: Partial<BroadcastBarConfig>) =>
        commitState(
          (prev) => ({ ...prev, broadcastBar: { ...prev.broadcastBar, ...patch } }),
          'broadcast-bar'
        )
      }
      onUpdateInterviewHeadline={(patch: Partial<InterviewHeadlineConfig>) =>
        commitState(
          (prev) => ({ ...prev, interviewHeadline: { ...prev.interviewHeadline, ...patch } }),
          'interview-hl'
        )
      }
      onUpdateEventSummary={(patch: Partial<EventSummaryConfig>) =>
        commitState(
          (prev) => ({ ...prev, eventSummary: { ...prev.eventSummary, ...patch } }),
          'event-summary'
        )
      }
      onAddFreeText={handleAddFreeText}
      onUpdateFreeText={handleUpdateFreeText}
      onDeleteFreeText={handleDeleteFreeText}
      onDuplicateLayer={handleDuplicateLayer}
      onUploadSoundtrack={handleUploadSoundtrack}
      onUpdateSoundtrack={handleUpdateSoundtrack}
      onRemoveSoundtrack={handleRemoveSoundtrack}
      onUploadEventWatermark={(file) => void handleUploadEventWatermark(file)}
      onUpdateEventWatermark={handleUpdateEventWatermark}
      onAddSponsorLogos={(files) => void handleAddSponsorLogos(files)}
      onRemoveSponsorLogo={handleRemoveSponsorLogo}
      onUpdateSponsorBar={handleUpdateSponsorBar}
      onUpdateSplitScreen={handleUpdateSplitScreen}
      onUploadSplitSecondary={handleUploadSplitSecondary}
      onUpdateSplitSecondaryMedia={handleUpdateSplitSecondaryMedia}
      onRemoveSplitSecondary={handleRemoveSplitSecondary}
      onCenterSplitSecondary={handleCenterSplitSecondary}
      currentTime={currentTime}
      totalDuration={totalDuration}
      isPlaying={isPlaying}
      onTogglePlay={handleTogglePlay}
      onSeekVideo={(t) => {
        setIsPlaying(false);
        seekPlayhead(t);
      }}
      onStepVideo={handleStepVideo}
      isTelemetryPlaying={isTelemetryPlaying}
      onToggleTelemetryPlay={handleToggleTelemetryPlay}
      onUpdateTelemetrySync={handleUpdateTelemetrySync}
      onSelectTelemetryTrack={handleSelectTelemetryTrack}
      onSelectTelemetryPass={handleSelectTelemetryPass}
      onDeleteTelemetryTrack={handleDeleteTelemetryTrack}
      onSyncStartHere={handleSyncStartHere}
      onLockTelemetrySyncHere={handleLockTelemetrySyncHere}
      onUnlockTelemetrySync={handleUnlockTelemetrySync}
    />
  );

  const activeStage =
    state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];

  const timelineProps = {
    state,
    currentTime,
    selectedClipId: state.activeClipId,
    selectedElement,
    subscribePlaybackFrame,
    onSeek: (t: number) => {
      setIsPlaying(false);
      seekPlayhead(t);
    },
    onAddClips: handleAddClips,
    onSelectClip: (clipId: string) =>
      setState((prev) => ({ ...prev, activeClipId: clipId })),
    onUpdateClip: handleUpdateClip,
    onMoveClip: handleMoveClip,
    onSplitClipAtPlayhead: handleSplitClipAtPlayhead,
    onDuplicateClip: handleDuplicateClip,
    onDeleteClip: handleDeleteClip,
    onSelectElement: setSelectedElement,
    onUpdateOverlayTiming: (
      id: OverlayId,
      startTime: number,
      endTime: number | null,
      coalesceKey?: string
    ) =>
      commitState(
        (prev) => ({
          ...prev,
          overlays: {
            ...prev.overlays,
            [id]: { ...prev.overlays[id], startTime, endTime },
          },
        }),
        coalesceKey
      ),
    onUpdateFreeTextTiming: (
      id: string,
      startTime: number,
      endTime: number | null,
      coalesceKey?: string
    ) =>
      commitState(
        (prev) => ({
          ...prev,
          freeTexts: prev.freeTexts.map((t) =>
            t.id === id ? { ...t, startTime, endTime } : t
          ),
        }),
        coalesceKey
      ),
  };

  const topMenuItems: Array<{ id: MainMenuStep; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Início', icon: <Home className="h-4 w-4 shrink-0" /> },
    { id: 'video', label: 'Montar Vídeo', icon: <Scissors className="h-4 w-4 shrink-0" /> },
    { id: 'dados', label: 'Dados & Mapa', icon: <MapIcon className="h-4 w-4 shrink-0" /> },
  ];

  const isVideoStep = mainStep === 'video';
  const isDadosStep = mainStep === 'dados';

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#09090B] text-zinc-100">
      {/* CLEAN FIXED TOP NAVIGATION BAR (shown ONLY inside the Editing Studio, never on HomeScreen or Fullscreen) */}
      {!isFullscreenPreview && mainStep !== 'home' && (
          <>
            <header className="flex h-14 shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-white/10 bg-[#111114] px-3 sm:px-4">
              {/* Zone 1: Brand + Undo / Redo */}
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => handleNavigateMenuStep('home')}
                  className="flex h-10 items-center gap-2 text-left shrink-0 rounded-lg focus:outline-none"
                  title="Ir para Início"
                >
                  <img
                    src="./app-icon.png"
                    alt="PitStop Reels Studio"
                    className="h-8 w-8 shrink-0 rounded-lg object-cover border border-white/10"
                  />
                  <span className="hidden xl:inline font-display text-lg font-extrabold tracking-wide text-white whitespace-nowrap">
                    PitStop Reels Studio
                  </span>
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={historyPast.length === 0}
                    onClick={handleUndo}
                    title="Desfazer (Ctrl+Z)"
                    aria-label="Desfazer"
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-zinc-900 text-zinc-200 hover:border-white/25 disabled:opacity-30 transition"
                  >
                    <Undo2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={historyFuture.length === 0}
                    onClick={handleRedo}
                    title="Refazer (Ctrl+Y)"
                    aria-label="Refazer"
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-zinc-900 text-zinc-200 hover:border-white/25 disabled:opacity-30 transition"
                  >
                    <Redo2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Zone 2: Desktop 3-Step Navigation */}
              <nav
                aria-label="Navegação principal"
                className="hidden md:flex items-center gap-1 rounded-xl border border-white/10 bg-zinc-950 p-1 shrink-0"
              >
                {topMenuItems.map((item) => {
                  const active = mainStep === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigateMenuStep(item.id)}
                      className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold transition whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#DC2626] text-white shadow-sm'
                          : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>

              {/* Zone 3: Format Switcher + Delivery Actions (Baixar PNG & Exportar MP4) */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <div
                  role="group"
                  aria-label="Proporção do Vídeo / Arte"
                  className="hidden sm:inline-flex items-center rounded-lg border border-white/12 bg-zinc-950 p-0.5"
                >
                  {ASPECT_RATIO_OPTIONS.map((opt) => {
                    const active = opt.id === activeAspectRatio;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleChangeAspectRatio(opt.id)}
                        title={`${opt.label} (${opt.description})`}
                        className={`h-8 rounded-md px-2 font-mono-tabular text-[11px] font-bold transition whitespace-nowrap ${
                          active
                            ? 'bg-[#DC2626] text-white shadow-sm'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>

                {/* Windows-Style Resolution & FPS Dropdown Menu */}
                <div ref={resDropdownRef} className="relative hidden md:block shrink-0">
                  <button
                    type="button"
                    disabled={exportProgress.active || isBatchProcessing}
                    onClick={() => setShowResDropdown((o) => !o)}
                    title="Escolher Resolução e FPS de Exportação"
                    className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-2.5 font-mono-tabular text-[11px] font-bold transition whitespace-nowrap ${
                      activeExportPreset.recommended
                        ? 'border-amber-400/40 bg-amber-500/12 text-[#FACC15] hover:border-amber-400/70'
                        : 'border-white/15 bg-zinc-900 text-zinc-200 hover:border-white/30 hover:text-white'
                    }`}
                  >
                    <span>
                      {activeExportPreset.shortLabel} · {exportFps} FPS
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  </button>

                  {showResDropdown && (
                    <div className="absolute right-0 top-12 z-50 w-80 rounded-xl border border-white/15 bg-[#111114]/98 p-2 shadow-2xl backdrop-blur-md">
                      <div className="px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-zinc-400 border-b border-white/10">
                        Resolução ({activeDims.label})
                      </div>

                      <div className="py-1.5 space-y-1">
                        {getExportResolutionPresets(activeDims.id).map((preset) => {
                          const selected =
                            activeExportPreset.width === preset.width &&
                            activeExportPreset.height === preset.height;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => {
                                setExportPresetByRatio((prev) => ({
                                  ...prev,
                                  [activeDims.id]: preset,
                                }));
                                if (activeDims.id === '16:9') {
                                  setExportQualityMode(preset.width >= 3840 ? 'original' : 'fast');
                                }
                                setShowResDropdown(false);
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                                selected
                                  ? 'bg-[#DC2626] text-white font-bold'
                                  : 'text-zinc-200 hover:bg-zinc-800/90'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="truncate leading-tight">{preset.label}</div>
                              </div>
                              {selected && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
                            </button>
                          );
                        })}
                      </div>

                      <div className="border-t border-white/10 pt-2 px-1 pb-0.5 space-y-1.5">
                        <div className="px-1.5 text-[10px] font-extrabold uppercase tracking-wider text-zinc-400">
                          Taxa de Quadros (FPS)
                        </div>
                        <div className="grid grid-cols-1 gap-1">
                          {(
                            [
                              {
                                fps: 30 as ExportFpsOption,
                                label: '30 FPS (Recomendado · Mais Rápido)',
                              },
                              {
                                fps: 60 as ExportFpsOption,
                                label: '60 FPS (Fluidez Máxima)',
                              },
                            ]
                          ).map((opt) => {
                            const active = exportFps === opt.fps;
                            return (
                              <button
                                key={opt.fps}
                                type="button"
                                onClick={() => setExportFps(opt.fps)}
                                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] font-semibold transition ${
                                  active
                                    ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200'
                                    : 'border border-transparent text-zinc-300 hover:bg-zinc-800'
                                }`}
                              >
                                <span>{opt.label}</span>
                                {active && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleExportPng}
                  disabled={exportProgress.active || isBatchProcessing}
                  title={
                    state.media.backgroundMode === 'transparent'
                      ? `Baixar PNG Transparente`
                      : activeDims.id === '16:9' && exportQualityMode === 'original'
                      ? 'Baixar PNG 4K (3840×2160)'
                      : `Baixar PNG ${activeDims.width}×${activeDims.height}`
                  }
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-900 px-2.5 sm:px-3.5 text-xs font-bold text-zinc-100 hover:border-white/30 hover:bg-zinc-800 disabled:opacity-50 transition whitespace-nowrap shrink-0"
                >
                  <Camera className="h-4 w-4 text-zinc-300 shrink-0" />
                  <span className="hidden sm:inline">Baixar PNG</span>
                  <span className="sm:hidden">PNG</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowExportModal(true)}
                  disabled={exportProgress.active || isBatchProcessing}
                  title={`Exportar MP4 (${activeExportPreset.width}×${activeExportPreset.height} · ${exportFps} FPS)`}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#DC2626] px-2.5 sm:px-4 text-xs font-bold text-white hover:bg-[#B91C1C] disabled:opacity-50 transition whitespace-nowrap shrink-0 shadow-sm"
                >
                  <Film className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">Exportar MP4</span>
                  <span className="sm:hidden">MP4</span>
                </button>
              </div>
            </header>

            {/* Mobile 3-Menu Segmented Bar + Format Switcher (< md) */}
            <nav
              aria-label="Navegação principal mobile"
              className="md:hidden shrink-0 border-b border-white/10 bg-[#111114] px-3 py-2 space-y-1.5"
            >
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-zinc-950 p-1 border border-white/10">
                {topMenuItems.map((item) => {
                  const active = mainStep === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigateMenuStep(item.id)}
                      className={`flex h-10 items-center justify-center gap-1 rounded-lg px-1.5 text-[11px] sm:text-xs font-bold transition whitespace-nowrap ${
                        active
                          ? 'bg-[#DC2626] text-white shadow-sm'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="sm:hidden flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950 px-2 py-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 pl-1">
                  Formato
                </span>
                <div className="grid grid-cols-4 gap-1 flex-1 max-w-[270px]">
                  {ASPECT_RATIO_OPTIONS.map((opt) => {
                    const active = opt.id === activeAspectRatio;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleChangeAspectRatio(opt.id)}
                        className={`h-7 rounded-lg font-mono-tabular text-[11px] font-bold transition ${
                          active
                            ? 'bg-[#DC2626] text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            </nav>

            <BatchQueueBar
              items={batchQueue}
              isProcessing={isBatchProcessing}
              onProcessAll={() => void handleProcessBatchQueue()}
              onCancelBatch={handleCancelBatchQueue}
              onRemoveItem={(id) =>
                setBatchQueue((prev) => prev.filter((it) => it.id !== id))
              }
              onClearDone={() =>
                setBatchQueue((prev) =>
                  prev.filter((it) => it.status !== 'done' && it.status !== 'cancelled')
                )
              }
              onOpenUrl={(url) => {
                const bridge =
                  typeof window !== 'undefined'
                    ? window.electronAPI || window.pitstopElectron
                    : undefined;
                if (bridge?.openExternalUrl) {
                  void bridge.openExternalUrl(url);
                }
              }}
            />
          </>
      )}

      {/* === MENU 1: INÍCIO (CENTRAL DE PROJETOS E PERFIL) === */}
      {mainStep === 'home' ? (
        <div className="studio-scroll flex-1 min-h-0 overflow-y-auto">
          <HomeScreen
            crewBadge={state.crewBadge}
            crewProfiles={crewProfiles}
            activeCrewProfileId={activeCrewProfileId}
            hasActiveProject={
              hasEnteredStudio ||
              activeDraftId !== null ||
              historyPast.length > 0 ||
              state.clips.some((c) => c.src !== DEFAULT_RALLY_IMAGE)
            }
            drafts={drafts}
            onStartNewProject={handleStartNewProject}
            onCreateProjectWithFiles={handleCreateProjectWithFiles}
            onSelectCrewProfile={handleSelectCrewProfile}
            onSaveCrewProfileChanges={handleSaveCrewProfileChanges}
            onDeleteCrewProfile={handleDeleteCrewProfile}
            onSaveCurrentDraft={() => void handleSaveCurrentDraft()}
            onOpenDraft={handleOpenDraft}
            onDownloadDraftBackup={(draft) => void handleDownloadDraftBackup(draft)}
            onDuplicateDraft={(id) => void handleDuplicateDraft(id)}
            onDeleteDraft={(id) => void handleDeleteDraft(id)}
            onImportBackupOrTelemetryFile={(file) => void handleImportBackupOrTelemetryFile(file)}
          />
        </div>
      ) : (
        /* === MENU 2 (MONTAR VÍDEO) & MENU 3 (DADOS & MAPA) WORKSPACE === */
        <>
          {/* MOBILE 2-STEP SUB-SWITCHER (< lg, hidden in clean fullscreen preview) */}
          {!isFullscreenPreview && (
            <div className="lg:hidden shrink-0 border-b border-white/10 bg-[#111114] px-3 py-2">
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-950 p-1 border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedElement(null);
                    setMobileStep('edit');
                  }}
                  className={`flex h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition whitespace-nowrap ${
                    mobileStep === 'edit'
                      ? 'bg-[#DC2626] text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {isVideoStep ? (
                    <>
                      <Scissors className="h-4 w-4 shrink-0" />
                      <span>1. Clipes &amp; Filtros</span>
                    </>
                  ) : (
                    <>
                      <SlidersHorizontal className="h-4 w-4 shrink-0" />
                      <span>1. Editar Dados</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setMobileStep('preview')}
                  className={`flex h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition whitespace-nowrap ${
                    mobileStep === 'preview'
                      ? 'bg-[#DC2626] text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Eye className="h-4 w-4 shrink-0" />
                  <span>2. Preview {activeDims.shortLabel}</span>
                </button>
              </div>
            </div>
          )}

          {/* WORKSPACE BODY */}
          <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
            <div className="flex flex-1 min-h-0 flex-col lg:flex-row overflow-hidden">
              {/* DESKTOP LEFT SIDEBAR (hidden on < lg and hidden in fullscreen) */}
              {!isFullscreenPreview && (
                <aside className="hidden lg:flex w-[400px] xl:w-[430px] shrink-0 flex-col border-r border-white/10 bg-[#111114]">
                  {isVideoStep ? (
                    <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/10">
                      <div className="flex items-center gap-2">
                        <SlidersHorizontal className="h-5 w-5 text-[#DC2626]" />
                        <span className="text-xs font-bold uppercase tracking-wider text-white">
                          Clipes, Enquadramento &amp; Filtros
                        </span>
                      </div>
                      <span className="text-xs font-mono-tabular text-[#CBD5E1]">
                        {state.clips.length} {state.clips.length === 1 ? 'clipe' : 'clipes'}
                      </span>
                    </div>
                  ) : (
                    <div className="p-3 border-b border-white/10">
                      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-zinc-950 p-1.5 border border-white/10">
                        {dadosTabs.map((tab) => {
                          const active = activeTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setActiveTab(tab.id)}
                              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition whitespace-nowrap ${
                                active
                                  ? 'bg-[#DC2626] text-white shadow-sm'
                                  : 'text-[#CBD5E1] hover:text-white'
                              }`}
                            >
                              {tab.icon}
                              <span className="truncate">{tab.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="studio-scroll flex-1 overflow-y-auto p-4">
                    {isVideoStep
                      ? renderPanels('midia', true)
                      : renderPanels(activeTab === 'midia' ? 'pista' : activeTab, false)}
                    <div className="mt-6 border-t border-white/8 pt-3 text-center text-[11px] font-medium text-[#CBD5E1]/70">
                      Desenvolvido por Márlon Zill · PitStop-Sports
                    </div>
                  </div>
                </aside>
              )}

              {/* MOBILE ETAPA 1 (< lg when mobileStep === 'edit') */}
              {!isFullscreenPreview && mobileStep === 'edit' && (
                <section className="lg:hidden flex flex-1 min-h-0 flex-col bg-[#09090B]">
                  {isDadosStep && (
                    <div className="shrink-0 border-b border-white/10 bg-[#111114]/95 px-3 py-2.5">
                      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-zinc-950 p-1.5 border border-white/10">
                        {dadosTabs.map((tab) => {
                          const active = mobileSubTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setMobileSubTab(tab.id)}
                              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition whitespace-nowrap ${
                                active
                                  ? 'bg-[#DC2626] text-white shadow-sm'
                                  : 'text-[#CBD5E1] hover:text-white'
                              }`}
                            >
                              {tab.icon}
                              <span className="truncate">{tab.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="studio-scroll flex-1 overflow-y-auto px-4 py-4 space-y-4">
                    {isVideoStep ? (
                      <>
                        {renderPanels('midia', true)}
                        <div className="rounded-2xl border border-white/10 overflow-hidden">
                          <TimelineStudio {...timelineProps} compactMode videoOnlyMode />
                        </div>
                      </>
                    ) : (
                      renderPanels(mobileSubTab === 'midia' ? 'pista' : mobileSubTab, false)
                    )}

                    <button
                      type="button"
                      onClick={() => setMobileStep('preview')}
                      className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-bold text-white shadow-lg shadow-[#DC2626]/20 hover:bg-[#B91C1C] transition"
                    >
                      <Eye className="h-4 w-4 shrink-0" />
                      <span>
                        {isVideoStep
                          ? `Visualizar Vídeo & Posicionar Cards (${activeDims.shortLabel})`
                          : `Visualizar & Ajustar no Preview ${activeDims.shortLabel}`}
                      </span>
                    </button>

                    <div className="border-t border-white/8 pt-3 pb-2 text-center text-[11px] font-medium text-[#CBD5E1]/70">
                      Desenvolvido por Márlon Zill · PitStop-Sports
                    </div>
                  </div>
                </section>
              )}

              {/* INTERACTIVE STAGE */}
              <main
                className={`${
                  isFullscreenPreview
                    ? 'fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#050507] p-2 sm:p-4'
                    : mobileStep === 'preview'
                    ? 'relative flex flex-1 min-h-0 flex-col items-center justify-between overflow-hidden bg-[#09090B] px-3 pt-2 pb-2 lg:p-3'
                    : 'relative hidden lg:flex flex-1 min-h-0 flex-col items-center justify-between overflow-hidden bg-[#09090B] lg:p-3'
                }`}
              >
                <div
                  className={
                    isFullscreenPreview
                      ? 'flex h-[84dvh] w-full max-w-[96vw] items-center justify-center'
                      : 'flex flex-1 min-h-0 w-full items-center justify-center'
                  }
                >
                  <CanvasPreview
                    state={state}
                    currentTime={currentTime}
                    isPlaying={isPlaying}
                    playheadRef={playheadRef}
                    subscribePlaybackFrame={subscribePlaybackFrame}
                    selectedElement={selectedElement}
                    showInstagramGuides={showInstagramGuides}
                    isFullscreen={isFullscreenPreview}
                    hideOverlays={false}
                    mediaMap={mediaMapRef.current}
                    mediaVersion={mediaVersion}
                    logoEl={logoEl}
                    watermarkEl={watermarkEl}
                    sponsorCanvases={sponsorCanvases}
                    onSelectElement={setSelectedElement}
                    onMoveElement={handleMoveElement}
                    onResizeElement={handleResizeElement}
                    onSetElementScale={handleSetElementScale}
                    onSetOverlayBgStyle={handleSetOverlayBgStyle}
                    onToggleElementStyle={handleToggleElementStyle}
                    onHideElement={handleHideElement}
                    onEditElement={handleEditElementFromCanvas}
                    onPanClip={(clipId, panX, panY) =>
                      handleUpdateClip(clipId, { panX, panY }, `pan-${clipId}`)
                    }
                    onZoomClip={(clipId, zoom) =>
                      handleUpdateClip(clipId, { zoom }, `zoom-${clipId}`)
                    }
                    onPanSplitSecondary={(panX, panY) =>
                      handleUpdateSplitSecondaryMedia({ panX, panY }, 'pan-split-sec')
                    }
                    onZoomSplitSecondary={(zoom) =>
                      handleUpdateSplitSecondaryMedia({ zoom }, 'zoom-split-sec')
                    }
                    onFullscreenTap={handleTogglePlay}
                  />
                </div>

                {/* INTERACTIVE FULLSCREEN STUDIO FLOATING TIME BAR */}
                {isFullscreenPreview ? (
                  <>
                    <div
                      data-floating-toolbar="true"
                      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-50 flex w-[calc(100%-24px)] max-w-[540px] items-center gap-2 rounded-2xl border border-white/15 bg-zinc-950/85 px-3 py-2 shadow-2xl backdrop-blur-md"
                    >
                      <button
                        type="button"
                        onClick={handleTogglePlay}
                        title={isPlaying ? 'Pausar' : 'Reproduzir'}
                        aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#DC2626] text-white hover:bg-[#B91C1C] transition"
                      >
                        {isPlaying ? (
                          <Pause className="h-4 w-4" />
                        ) : (
                          <Play className="h-4 w-4 ml-0.5" />
                        )}
                      </button>

                      <span className="font-mono-tabular text-[11px] font-semibold text-white whitespace-nowrap shrink-0">
                        {formatClock(currentTime)} / {formatClock(totalDuration)}
                      </span>

                      <input
                        ref={fullscreenScrubberRef}
                        type="range"
                        min={0}
                        max={totalDuration}
                        step={0.05}
                        value={currentTime}
                        onChange={(e) => {
                          setIsPlaying(false);
                          seekPlayhead(Number.parseFloat(e.target.value));
                        }}
                        aria-label="Linha do tempo em tela cheia"
                        className="studio-slider flex-1 min-w-[48px]"
                      />

                      <button
                        type="button"
                        onClick={() => setShowInstagramGuides((g) => !g)}
                        title="Grid & Área Segura Reels"
                        aria-label="Grid & Área Segura Reels"
                        className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition whitespace-nowrap ${
                          showInstagramGuides
                            ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                            : 'border-white/15 bg-zinc-900/90 text-white hover:border-white/30'
                        }`}
                      >
                        <Grid className="h-4 w-4 shrink-0" />
                        <span className="hidden sm:inline">Grid Reels</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsFullscreenPreview(false)}
                        title="Sair da Tela Cheia"
                        aria-label="Sair da Tela Cheia"
                        className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900/90 px-3 text-xs font-bold text-white hover:border-[#DC2626] transition whitespace-nowrap"
                      >
                        <Minimize2 className="h-4 w-4 text-[#CBD5E1]" />
                        <span>Sair</span>
                      </button>
                    </div>

                    {/* INLINE QUICK TEXT/DATA EDIT SHEET INSIDE FULLSCREEN */}
                    {editingFullscreenEl && (
                      <div
                        data-floating-toolbar="true"
                        className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/65 p-3 backdrop-blur-xs"
                        onClick={() => setEditingFullscreenEl(null)}
                      >
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="w-full max-w-md rounded-2xl border border-white/15 bg-[#111114] p-4 shadow-2xl space-y-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm font-extrabold text-white">
                              Edição Rápida:{' '}
                              {editingFullscreenEl.kind === 'text'
                                ? 'Texto Livre'
                                : ELEMENT_LABELS[editingFullscreenEl.id]}
                            </h4>
                            <button
                              type="button"
                              onClick={() => setEditingFullscreenEl(null)}
                              aria-label="Fechar edição rápida"
                              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-zinc-900 text-white"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>

                          {editingFullscreenEl.kind === 'text' ? (() => {
                            const txt = state.freeTexts.find((t) => t.id === editingFullscreenEl.id);
                            if (!txt) return null;
                            return (
                              <div className="space-y-3">
                                <div>
                                  <label className="block text-xs font-semibold text-white mb-1.5">
                                    Texto Principal
                                  </label>
                                  <input
                                    type="text"
                                    value={txt.text}
                                    onChange={(e) =>
                                      handleUpdateFreeText(
                                        txt.id,
                                        { text: e.target.value },
                                        `fs-txt-${txt.id}`
                                      )
                                    }
                                    className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                                  />
                                </div>
                                {(txt.layoutMode || 'single') === 'two-line' && (
                                  <div>
                                    <label className="block text-xs font-semibold text-white mb-1.5">
                                      Subtítulo (Linha 2)
                                    </label>
                                    <input
                                      type="text"
                                      value={txt.subtitleText ?? ''}
                                      onChange={(e) =>
                                        handleUpdateFreeText(
                                          txt.id,
                                          { subtitleText: e.target.value },
                                          `fs-sub-${txt.id}`
                                        )
                                      }
                                      className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                                    />
                                  </div>
                                )}
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-semibold text-[#CBD5E1]">Cor:</span>
                                  {['#FFFFFF', '#FACC15', '#DC2626', '#22D3EE', '#4ADE80'].map(
                                    (hex) => (
                                      <button
                                        key={hex}
                                        type="button"
                                        onClick={() => handleUpdateFreeText(txt.id, { color: hex })}
                                        className={`h-8 w-8 rounded-full border-2 ${
                                          txt.color.toUpperCase() === hex
                                            ? 'border-white scale-110'
                                            : 'border-white/25'
                                        }`}
                                        style={{ backgroundColor: hex }}
                                      />
                                    )
                                  )}
                                </div>
                              </div>
                            );
                          })() : editingFullscreenEl.id === 'eventHeader' ? (
                            <div className="space-y-3">
                              <div>
                                <label className="block text-xs font-semibold text-white mb-1.5">
                                  Título do Evento
                                </label>
                                <input
                                  type="text"
                                  value={state.eventHeader.title}
                                  onChange={(e) =>
                                    commitState(
                                      (p) => ({
                                        ...p,
                                        eventHeader: { ...p.eventHeader, title: e.target.value },
                                      }),
                                      'fs-eh-t'
                                    )
                                  }
                                  className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-white mb-1.5">
                                  Subtítulo / Local
                                </label>
                                <input
                                  type="text"
                                  value={state.eventHeader.subtitle}
                                  onChange={(e) =>
                                    commitState(
                                      (p) => ({
                                        ...p,
                                        eventHeader: { ...p.eventHeader, subtitle: e.target.value },
                                      }),
                                      'fs-eh-s'
                                    )
                                  }
                                  className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                                />
                              </div>
                            </div>
                          ) : editingFullscreenEl.id === 'stageStats' ? (
                            <div className="space-y-3">
                              <div>
                                <label className="block text-xs font-semibold text-white mb-1.5">
                                  Tempo Oficial (MM:SS.d)
                                </label>
                                <input
                                  type="text"
                                  value={state.stageStats.officialTime}
                                  onChange={(e) =>
                                    commitState(
                                      (p) => ({
                                        ...p,
                                        stageStats: {
                                          ...p.stageStats,
                                          officialTime: e.target.value,
                                        },
                                      }),
                                      'fs-ss-time'
                                    )
                                  }
                                  className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 font-mono-tabular text-sm font-bold text-white focus:border-[#DC2626] focus:outline-none"
                                />
                              </div>
                              {activeStage && (
                                <div>
                                  <label className="block text-xs font-semibold text-white mb-1.5">
                                    Nome da Especial
                                  </label>
                                  <input
                                    type="text"
                                    value={activeStage.customName}
                                    onChange={(e) =>
                                      commitState(
                                        (p) => ({
                                          ...p,
                                          stages: p.stages.map((s) =>
                                            s.id === activeStage.id
                                              ? { ...s, customName: e.target.value }
                                              : s
                                          ),
                                        }),
                                        'fs-ss-name'
                                      )
                                    }
                                    className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                                  />
                                </div>
                              )}
                            </div>
                          ) : editingFullscreenEl.id === 'interviewHeadline' ? (
                            <div className="space-y-3">
                              <div>
                                <label className="block text-xs font-semibold text-white mb-1.5">
                                  Etiqueta Superior
                                </label>
                                <input
                                  type="text"
                                  value={state.interviewHeadline.tag}
                                  onChange={(e) =>
                                    commitState(
                                      (p) => ({
                                        ...p,
                                        interviewHeadline: {
                                          ...p.interviewHeadline,
                                          tag: e.target.value,
                                        },
                                      }),
                                      'fs-ih-tag'
                                    )
                                  }
                                  className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-bold uppercase text-white focus:border-[#DC2626] focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-white mb-1.5">
                                  Manchete
                                </label>
                                <textarea
                                  rows={2}
                                  value={state.interviewHeadline.headline}
                                  onChange={(e) =>
                                    commitState(
                                      (p) => ({
                                        ...p,
                                        interviewHeadline: {
                                          ...p.interviewHeadline,
                                          headline: e.target.value,
                                        },
                                      }),
                                      'fs-ih-hl'
                                    )
                                  }
                                  className="w-full rounded-xl border border-white/15 bg-zinc-950 p-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none resize-none"
                                />
                              </div>
                            </div>
                          ) : editingFullscreenEl.id === 'podiumSeal' ? (
                            <div className="space-y-3">
                              <div className="grid grid-cols-3 gap-2">
                                {['1º', '2º', '3º'].map((pos) => (
                                  <button
                                    key={pos}
                                    type="button"
                                    onClick={() =>
                                      commitState((p) => ({
                                        ...p,
                                        crewBadge: { ...p.crewBadge, placement: pos },
                                      }))
                                    }
                                    className={`h-11 rounded-xl font-bold text-sm border ${
                                      state.crewBadge.placement === pos
                                        ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                                        : 'border-white/15 bg-zinc-950 text-[#CBD5E1]'
                                    }`}
                                  >
                                    {pos} Lugar
                                  </button>
                                ))}
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-white mb-1.5">
                                  Rótulo do Selo
                                </label>
                                <input
                                  type="text"
                                  value={state.crewBadge.podiumLabel ?? 'PÓDIO'}
                                  onChange={(e) =>
                                    commitState(
                                      (p) => ({
                                        ...p,
                                        crewBadge: {
                                          ...p.crewBadge,
                                          podiumLabel: e.target.value,
                                        },
                                      }),
                                      'fs-pod-lbl'
                                    )
                                  }
                                  className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                                />
                              </div>
                            </div>
                          ) : editingFullscreenEl.id === 'minimap' ? (
                            <div className="space-y-3">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-white">Cor:</span>
                                {['#DC2626', '#FACC15', '#22D3EE', '#4ADE80', '#FFFFFF'].map(
                                  (hex) => (
                                    <button
                                      key={hex}
                                      type="button"
                                      onClick={() =>
                                        commitState((p) => ({
                                          ...p,
                                          minimap: { ...p.minimap, color: hex },
                                        }))
                                      }
                                      className={`h-8 w-8 rounded-full border-2 ${
                                        state.minimap.color.toUpperCase() === hex
                                          ? 'border-white scale-110'
                                          : 'border-white/25'
                                      }`}
                                      style={{ backgroundColor: hex }}
                                    />
                                  )
                                )}
                              </div>
                            </div>
                          ) : editingFullscreenEl.id === 'crewBadge' ? (
                            <div className="space-y-2.5">
                              <div className="grid grid-cols-3 gap-2">
                                <div className="col-span-1">
                                  <label className="block text-xs font-semibold text-white mb-1">
                                    Nº Carro
                                  </label>
                                  <input
                                    type="text"
                                    value={state.crewBadge.carNumber}
                                    onChange={(e) =>
                                      commitState(
                                        (p) => ({
                                          ...p,
                                          crewBadge: { ...p.crewBadge, carNumber: e.target.value },
                                        }),
                                        'fs-cb-num'
                                      )
                                    }
                                    className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 font-mono-tabular text-sm font-bold text-white focus:border-[#DC2626] focus:outline-none"
                                  />
                                </div>
                                <div className="col-span-2">
                                  <label className="block text-xs font-semibold text-white mb-1">
                                    Carro / Modelo
                                  </label>
                                  <input
                                    type="text"
                                    value={state.crewBadge.carModel}
                                    onChange={(e) =>
                                      commitState(
                                        (p) => ({
                                          ...p,
                                          crewBadge: { ...p.crewBadge, carModel: e.target.value },
                                        }),
                                        'fs-cb-car'
                                      )
                                    }
                                    className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                                  />
                                </div>
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-white mb-1">
                                  Piloto
                                </label>
                                <input
                                  type="text"
                                  value={state.crewBadge.driver}
                                  onChange={(e) =>
                                    commitState(
                                      (p) => ({
                                        ...p,
                                        crewBadge: { ...p.crewBadge, driver: e.target.value },
                                      }),
                                      'fs-cb-drv'
                                    )
                                  }
                                  className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-white mb-1">
                                  Navegador
                                </label>
                                <input
                                  type="text"
                                  value={state.crewBadge.coDriver}
                                  onChange={(e) =>
                                    commitState(
                                      (p) => ({
                                        ...p,
                                        crewBadge: { ...p.crewBadge, coDriver: e.target.value },
                                      }),
                                      'fs-cb-codrv'
                                    )
                                  }
                                  className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                                />
                              </div>
                            </div>
                          ) : editingFullscreenEl.id === 'gpsLocation' ? (
                            <div className="space-y-2.5">
                              <div>
                                <label className="block text-xs font-semibold text-white mb-1">
                                  Local / Título
                                </label>
                                <input
                                  type="text"
                                  value={state.gpsLocation.title}
                                  onChange={(e) =>
                                    commitState(
                                      (p) => ({
                                        ...p,
                                        gpsLocation: { ...p.gpsLocation, title: e.target.value },
                                      }),
                                      'fs-gps-t'
                                    )
                                  }
                                  className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-white mb-1">
                                  Cidade / Coordenadas
                                </label>
                                <input
                                  type="text"
                                  value={state.gpsLocation.coordsOrCity}
                                  onChange={(e) =>
                                    commitState(
                                      (p) => ({
                                        ...p,
                                        gpsLocation: { ...p.gpsLocation, coordsOrCity: e.target.value },
                                      }),
                                      'fs-gps-c'
                                    )
                                  }
                                  className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                                />
                              </div>
                            </div>
                          ) : editingFullscreenEl.id === 'stageSchedule' ? (
                            <div>
                              <label className="block text-xs font-semibold text-white mb-1">
                                Cabeçalho do Cronograma
                              </label>
                              <input
                                type="text"
                                value={state.stageSchedule.headerLabel}
                                onChange={(e) =>
                                  commitState(
                                    (p) => ({
                                      ...p,
                                      stageSchedule: {
                                        ...p.stageSchedule,
                                        headerLabel: e.target.value,
                                      },
                                    }),
                                    'fs-sch-h'
                                  )
                                }
                                className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-bold uppercase text-white focus:border-[#DC2626] focus:outline-none"
                              />
                            </div>
                          ) : editingFullscreenEl.id === 'eventSummary' ? (
                            <div>
                              <label className="block text-xs font-semibold text-white mb-1">
                                Nome do Evento
                              </label>
                              <input
                                type="text"
                                value={state.eventSummary.eventName}
                                onChange={(e) =>
                                  commitState(
                                    (p) => ({
                                      ...p,
                                      eventSummary: {
                                        ...p.eventSummary,
                                        eventName: e.target.value,
                                      },
                                    }),
                                    'fs-es-name'
                                  )
                                }
                                className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-bold uppercase text-white focus:border-[#DC2626] focus:outline-none"
                              />
                            </div>
                          ) : editingFullscreenEl.id === 'stageIntro' ? (
                            <div className="space-y-2.5">
                              <div>
                                <label className="block text-xs font-semibold text-white mb-1">
                                  Faixa Superior
                                </label>
                                <input
                                  type="text"
                                  value={state.stageIntro.topBannerText}
                                  onChange={(e) =>
                                    commitState(
                                      (p) => ({
                                        ...p,
                                        stageIntro: {
                                          ...p.stageIntro,
                                          topBannerText: e.target.value,
                                        },
                                      }),
                                      'fs-si-top'
                                    )
                                  }
                                  className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-bold uppercase text-white focus:border-[#DC2626] focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-white mb-1">
                                  Passagens / Subtítulo
                                </label>
                                <input
                                  type="text"
                                  value={state.stageIntro.passCountText}
                                  onChange={(e) =>
                                    commitState(
                                      (p) => ({
                                        ...p,
                                        stageIntro: {
                                          ...p.stageIntro,
                                          passCountText: e.target.value,
                                        },
                                      }),
                                      'fs-si-pass'
                                    )
                                  }
                                  className="w-full h-11 rounded-xl border border-white/15 bg-zinc-950 px-3 text-sm font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                                />
                              </div>
                            </div>
                          ) : (
                            <p className="text-xs text-[#CBD5E1] leading-relaxed">
                              Arraste este card livremente na tela cheia, aproxime do centro para alinhar com o snap magnético ou use a alça no canto inferior direito para redimensionar.
                            </p>
                          )}

                          <button
                            type="button"
                            onClick={() => setEditingFullscreenEl(null)}
                            className="h-11 w-full rounded-xl bg-[#DC2626] text-sm font-bold text-white hover:bg-[#B91C1C] transition"
                          >
                            Concluir Edição
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="w-full max-w-[680px] shrink-0 pt-2">
                    <input
                      ref={quickAddMediaInputRef}
                      type="file"
                      multiple
                      accept="video/*,image/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          handleAddClips(e.target.files);
                        }
                        e.target.value = '';
                      }}
                    />

                    {/* CLEAN SINGLE-ROW PLAYBACK & QUICK STUDIO BAR */}
                    <div className="flex w-full items-center gap-1.5 sm:gap-2 rounded-xl border border-white/10 bg-[#111114] px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={handleTogglePlay}
                        aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#DC2626] text-white hover:bg-[#B91C1C] transition"
                      >
                        {isPlaying ? (
                          <Pause className="h-4 w-4" />
                        ) : (
                          <Play className="h-4 w-4 ml-0.5" />
                        )}
                      </button>

                      <input
                        ref={scrubberRef}
                        type="range"
                        min={0}
                        max={totalDuration}
                        step={0.05}
                        value={currentTime}
                        onChange={(e) => {
                          setIsPlaying(false);
                          seekPlayhead(Number.parseFloat(e.target.value));
                        }}
                        aria-label="Linha do tempo"
                        className="studio-slider flex-1 min-w-[48px]"
                      />

                      <span className="font-mono-tabular text-xs font-medium text-white whitespace-nowrap shrink-0">
                        {formatClock(currentTime)} / {formatClock(totalDuration)}
                      </span>

                      {hasVideoAudio && (
                        <button
                          type="button"
                          onClick={() => setIsMuted((m) => !m)}
                          title={isMuted ? 'Ativar áudio do vídeo' : 'Silenciar vídeo'}
                          aria-label="Alternar áudio do vídeo"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-white border border-white/10 transition"
                        >
                          {isMuted ? (
                            <VolumeX className="h-4 w-4" />
                          ) : (
                            <Volume2 className="h-4 w-4" />
                          )}
                        </button>
                      )}

                      {isVideoStep && (
                        <button
                          type="button"
                          onClick={handleSplitClipAtPlayhead}
                          title="Dividir clipe na agulha"
                          className="flex h-9 items-center gap-1 rounded-lg bg-zinc-900 px-2.5 text-xs font-semibold text-white border border-white/10 hover:border-[#DC2626] transition shrink-0 whitespace-nowrap"
                        >
                          <Scissors className="h-3.5 w-3.5 text-[#DC2626] shrink-0" />
                          <span className="hidden sm:inline">Dividir</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => quickAddMediaInputRef.current?.click()}
                        title="Adicionar vídeo ou foto à linha do tempo"
                        className="flex h-9 items-center gap-1 rounded-lg bg-zinc-900 px-2.5 text-xs font-semibold text-white border border-white/10 hover:border-[#DC2626] transition shrink-0 whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5 text-[#DC2626] shrink-0" />
                        <span className="hidden sm:inline">Mídia</span>
                      </button>

                      {state.media.backgroundMode !== 'transparent' && activeSegAtTime && (
                        <button
                          type="button"
                          onClick={() => handleCenterClip(activeSegAtTime.clip.id)}
                          title="Centralizar clipe atual"
                          aria-label="Centralizar clipe atual"
                          className="hidden md:flex h-9 items-center gap-1 rounded-lg bg-zinc-900 px-2.5 text-xs font-semibold text-white border border-white/10 hover:border-white/25 transition shrink-0 whitespace-nowrap"
                        >
                          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                          <span>Centralizar</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setShowInstagramGuides((g) => !g)}
                        title={
                          activeDims.id === '16:9'
                            ? 'Grade de Alinhamento (16:9)'
                            : 'Grid & Área Segura'
                        }
                        className={`flex h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition shrink-0 whitespace-nowrap ${
                          showInstagramGuides
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-400/50'
                            : 'bg-zinc-900 text-[#CBD5E1] border border-white/10 hover:text-white'
                        }`}
                      >
                        <Grid className="h-3.5 w-3.5 shrink-0" />
                        <span className="hidden sm:inline">Grid</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsFullscreenPreview(true)}
                        title={`Tela Cheia (${activeDims.shortLabel})`}
                        aria-label={`Tela Cheia (${activeDims.shortLabel})`}
                        className="flex h-9 items-center gap-1.5 rounded-lg bg-zinc-900 px-2.5 sm:px-3 text-xs font-bold text-white border border-white/15 hover:border-[#DC2626] transition shrink-0 whitespace-nowrap"
                      >
                        <Maximize2 className="h-3.5 w-3.5 text-[#DC2626] shrink-0" />
                        <span className="hidden sm:inline">Tela Cheia</span>
                      </button>
                    </div>
                  </div>
                )}
              </main>
            </div>

            {/* DESKTOP BOTTOM CAPCUT-STYLE TIMELINE DOCK (MONTAR VÍDEO) */}
            {!isFullscreenPreview && isVideoStep && (
              <section className="hidden lg:block shrink-0 border-t border-white/10 bg-[#111114]">
                <TimelineStudio
                  {...timelineProps}
                  videoOnlyMode
                  isCollapsed={timelineCollapsed}
                  onToggleCollapse={() => setTimelineCollapsed((c) => !c)}
                />
              </section>
            )}
          </div>
        </>
      )}

      {/* MEDIA LOADING OVERLAY (HIGH-RES 4K / LONG VIDEO) */}
      {mediaLoadingState.active && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#080B10]/85 p-4 backdrop-blur-md">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#11151D] p-6 text-center shadow-2xl space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#DC2626]/35 bg-[#DC2626]/15">
              <Loader2 className="h-8 w-8 animate-spin text-[#DC2626]" />
            </div>
            <div className="space-y-1.5">
              <h3 className="font-display text-2xl font-extrabold tracking-wide text-white">
                Carregando mídia em alta resolução...
              </h3>
              <p className="text-xs leading-relaxed text-zinc-300">
                Aguarde enquanto preparamos o vídeo e a telemetria
              </p>
            </div>
            {mediaLoadingState.fileName && (
              <div className="mx-auto max-w-full truncate rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 font-mono-tabular text-[11px] font-medium text-zinc-400">
                {mediaLoadingState.fileName}
              </div>
            )}
          </div>
        </div>
      )}

      {/* YOUTUBE + LOCAL MP4 EXPORT MODAL */}
      <YoutubeExportModal
        isOpen={showExportModal}
        state={state}
        currentTime={currentTime}
        mediaMap={mediaMapRef.current}
        logoEl={logoEl}
        exportWidth={
          resolveVideoExportQuality(
            state,
            mediaMapRef.current,
            exportQualityMode,
            false,
            activeExportOverride
          ).exportWidth
        }
        exportHeight={
          resolveVideoExportQuality(
            state,
            mediaMapRef.current,
            exportQualityMode,
            false,
            activeExportOverride
          ).exportHeight
        }
        exportFps={exportFps}
        is4K={
          resolveVideoExportQuality(
            state,
            mediaMapRef.current,
            exportQualityMode,
            false,
            activeExportOverride
          ).is4K
        }
        isElectron={Boolean(
          typeof window !== 'undefined' && (window.electronAPI || window.pitstopElectron)?.isElectron
        )}
        onClose={() => setShowExportModal(false)}
        onStartExport={handleRunExport}
        onToast={(msg, type) => showToast(msg, type === 'error' ? 'error' : 'info')}
      />

      {/* EXPORT VIDEO PROGRESS MODAL */}
      {exportProgress.active && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#111114] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-display text-xl font-bold text-white truncate flex items-center gap-2">
                  {exportProgress.isYoutubeUpload && (
                    <Youtube className="h-5 w-5 text-[#DC2626] shrink-0" />
                  )}
                  <span>
                    {exportProgress.isYoutubeUpload
                      ? 'Enviando para o YouTube'
                      : `Exportando Vídeo (${activeDims.shortLabel})`}
                  </span>
                </h3>
                {exportProgress.isYoutubeUpload && (
                  <div className="mt-0.5 flex items-center gap-1 font-mono-tabular text-[10px] font-bold uppercase tracking-wider text-sky-400">
                    <Upload className="h-3 w-3 shrink-0" />
                    <span>
                      Upload Resumível 8 MB ·{' '}
                      {exportProgress.uploadedMb !== undefined &&
                      exportProgress.totalMb !== undefined
                        ? `${exportProgress.uploadedMb.toFixed(1)} / ${exportProgress.totalMb.toFixed(1)} MB`
                        : `${exportProgress.exportWidth || 3840}×${exportProgress.exportHeight || 2160}`}
                    </span>
                  </div>
                )}
                {!exportProgress.isYoutubeUpload && exportProgress.is4K && (
                  <div className="mt-0.5 font-mono-tabular text-[10px] font-bold uppercase tracking-wider text-amber-400">
                    4K Original · {exportProgress.exportWidth || 3840}×{exportProgress.exportHeight || 2160}
                    {exportProgress.encoderLabel ? ` · ${exportProgress.encoderLabel}` : ' · 35 Mbps'}
                  </div>
                )}
                {!exportProgress.isYoutubeUpload &&
                  !exportProgress.is4K &&
                  exportProgress.encoderLabel && (
                    <div className="mt-0.5 font-mono-tabular text-[10px] font-bold uppercase tracking-wider text-sky-400">
                      FFmpeg Nativo · {exportProgress.encoderLabel}
                    </div>
                  )}
                {!exportProgress.isYoutubeUpload && exportProgress.audioActive && (
                  <div className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
                    <Volume2 className="h-3 w-3 shrink-0" />
                    <span>
                      {exportProgress.audioCodecLabel || 'Áudio AAC Ativo'}
                      {exportProgress.nativeFfmpeg ? '' : ' (48 kHz Estéreo · 192 kbps)'}
                    </span>
                  </div>
                )}
                {!exportProgress.isYoutubeUpload && exportProgress.diskStreaming && (
                  <div className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
                    <HardDrive className="h-3 w-3 shrink-0" />
                    <span>
                      {exportProgress.nativeFfmpeg
                        ? 'Zero cópia em disco (Pipe RGBA direto no FFmpeg)'
                        : 'Gravando direto no disco (zero estouro de RAM)'}
                    </span>
                  </div>
                )}
              </div>
              <span className="font-mono-tabular text-sm font-bold text-[#DC2626] shrink-0">
                {exportProgress.percent}%
              </span>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-[#DC2626] transition-all duration-150"
                style={{ width: `${exportProgress.percent}%` }}
              />
            </div>

            <p className="text-xs font-medium leading-relaxed text-zinc-200">
              {exportProgress.label}
            </p>
            {!exportProgress.isYoutubeUpload && exportProgress.is4K && (
              <p className="text-[11px] leading-relaxed text-zinc-400">
                Renderizando em 4K Original... Isso pode levar alguns minutos conforme o tamanho do vídeo. Não feche esta janela.
              </p>
            )}

            <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-zinc-950/75 px-3 py-2 text-[11px]">
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-zinc-500">
                  Tempo decorrido
                </span>
                <span className="font-mono-tabular font-bold text-zinc-100">
                  {formatClock(exportProgress.elapsedSec)}
                </span>
              </div>
              <div className="text-right">
                <span className="block text-[10px] uppercase tracking-wider text-zinc-500">
                  Restante estimado
                </span>
                <span className="font-mono-tabular font-bold text-[#FACC15]">
                  {exportProgress.etaSec !== null ? formatClock(exportProgress.etaSec) : '--:--'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (exportProgress.isYoutubeUpload) {
                  ytUploadAbortedRef.current = true;
                  const bridge =
                    typeof window !== 'undefined'
                      ? window.electronAPI || window.pitstopElectron
                      : undefined;
                  void bridge?.abortYoutubeUpload?.();
                } else {
                  exportAbortRef.current?.abort();
                }
              }}
              className="w-full h-11 rounded-xl border border-white/15 bg-zinc-900 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 transition"
            >
              {exportProgress.isYoutubeUpload ? 'Cancelar Envio ao YouTube' : 'Cancelar Exportação'}
            </button>
          </div>
        </div>
      )}

      {/* MÍDIA PRONTA! MODAL (PREVIEW + SALVAR + YOUTUBE + COMPARTILHAR) */}
      {readyMediaAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5 backdrop-blur-sm">
          <div className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#111114] shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5">
              <div className="min-w-0">
                <h3 className="font-display text-xl font-extrabold tracking-wide text-white leading-tight">
                  {readyMediaAsset.youtubeUrl ? 'Publicado no YouTube!' : 'Mídia Pronta!'}
                </h3>
                <p className="mt-0.5 font-mono-tabular text-[11px] font-semibold text-zinc-400 truncate">
                  {readyMediaAsset.kind === 'image'
                    ? readyMediaAsset.isTransparent
                      ? `PNG Transparente (Alfa) · ${readyMediaAsset.width}×${readyMediaAsset.height}`
                      : `PNG Alta Resolução · ${readyMediaAsset.width}×${readyMediaAsset.height}`
                    : readyMediaAsset.mimeType.includes('vp9')
                    ? `Vídeo MP4 (VP9) · ${readyMediaAsset.width}×${readyMediaAsset.height}`
                    : `Vídeo MP4 (H.264/AAC) · ${readyMediaAsset.width}×${readyMediaAsset.height}`}{' '}
                  {readyMediaAsset.fps ? `· ${readyMediaAsset.fps}fps ` : ''}
                  ·{' '}
                  {readyMediaAsset.sizeBytes >= 1024 * 1024
                    ? `${(readyMediaAsset.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
                    : `${Math.max(1, Math.round(readyMediaAsset.sizeBytes / 1024))} KB`}
                </p>
              </div>
              <button
                type="button"
                onClick={closeReadyMediaModal}
                aria-label="Fechar Mídia Pronta"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-zinc-900 text-zinc-300 hover:text-white transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {readyMediaAsset.youtubeUrl ? (
              <div className="flex flex-col items-center justify-center gap-3.5 bg-[#09090B] p-6 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#DC2626]/40 bg-[#DC2626]/15">
                  <Youtube className="h-7 w-7 text-[#DC2626]" />
                </div>
                <div className="space-y-1.5 w-full">
                  <div className="flex items-center justify-center gap-1.5 text-sm font-bold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Vídeo enviado com sucesso para o YouTube!</span>
                  </div>
                  <p className="font-mono-tabular text-xs font-semibold text-sky-300 break-all">
                    {readyMediaAsset.youtubeWatchUrl || readyMediaAsset.youtubeUrl}
                  </p>
                  {readyMediaAsset.thumbnailSet && (
                    <p className="text-[11px] font-semibold text-amber-300">
                      Capa (Thumbnail) 1920×1080 aplicada automaticamente ao vídeo!
                    </p>
                  )}
                  {!readyMediaAsset.thumbnailSet && readyMediaAsset.thumbnailError && (
                    <p className="text-[11px] text-amber-300/90">
                      Aviso da capa: {readyMediaAsset.thumbnailError}
                    </p>
                  )}
                  <p className="text-[11px] text-zinc-400 leading-relaxed pt-0.5">
                    {readyMediaAsset.deletedLocalTemp
                      ? 'Arquivo temporário do PC removido automaticamente após concluir o upload.'
                      : `Cópia local mantida em: ${readyMediaAsset.filename}`}
                  </p>
                </div>
              </div>
            ) : readyMediaAsset.savedToDisk ? (
              <div className="flex flex-col items-center justify-center gap-3 bg-[#09090B] p-6 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/35 bg-emerald-500/15">
                  <HardDrive className="h-7 w-7 text-emerald-400" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-center gap-1.5 text-sm font-bold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Arquivo gravado diretamente no disco!</span>
                  </div>
                  <p className="font-mono-tabular text-xs text-zinc-300 break-all">
                    {readyMediaAsset.filename}
                  </p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed pt-1">
                    O vídeo foi salvo em streaming contínuo diretamente na pasta escolhida, preservando qualidade original sem consumir memória RAM.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-1 min-h-0 items-center justify-center bg-[#09090B] p-4">
                <div
                  style={{ aspectRatio: `${readyMediaAsset.width} / ${readyMediaAsset.height}` }}
                  className={`relative h-[44dvh] max-h-[420px] max-w-full w-auto overflow-hidden rounded-xl border border-white/12 shadow-xl ${
                    readyMediaAsset.isTransparent ? 'studio-checkerboard' : 'bg-black'
                  }`}
                >
                  {readyMediaAsset.kind === 'image' ? (
                    <img
                      src={readyMediaAsset.previewUrl}
                      alt={`Preview exportado ${readyMediaAsset.width}x${readyMediaAsset.height}`}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <video
                      src={readyMediaAsset.previewUrl}
                      controls
                      playsInline
                      autoPlay
                      loop
                      muted
                      className="h-full w-full object-contain"
                    />
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2.5 border-t border-white/10 p-4 bg-[#111114]">
              {readyMediaAsset.youtubeUrl ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const targetUrl =
                        readyMediaAsset.youtubeWatchUrl || readyMediaAsset.youtubeUrl || '';
                      const bridge =
                        typeof window !== 'undefined'
                          ? window.electronAPI || window.pitstopElectron
                          : undefined;
                      if (bridge?.openExternalUrl) {
                        void bridge.openExternalUrl(targetUrl);
                      }
                    }}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-extrabold tracking-wide text-white shadow-lg shadow-[#DC2626]/30 hover:bg-[#B91C1C] transition"
                  >
                    <ExternalLink className="h-4 w-4 shrink-0" />
                    <span>Abrir no YouTube</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const targetUrl =
                          readyMediaAsset.youtubeWatchUrl || readyMediaAsset.youtubeUrl || '';
                        try {
                          await navigator.clipboard.writeText(targetUrl);
                          showToast('Link do YouTube copiado!');
                        } catch {
                          showToast('Não foi possível copiar o link.', 'error');
                        }
                      }}
                      className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-3 text-xs font-bold text-white hover:border-white/30 hover:bg-zinc-800 transition"
                    >
                      <Copy className="h-4 w-4 shrink-0 text-sky-400" />
                      <span>Copiar Link</span>
                    </button>

                    <button
                      type="button"
                      onClick={closeReadyMediaModal}
                      className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-3 text-xs font-bold text-zinc-200 hover:bg-zinc-800 transition"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      <span>Concluir</span>
                    </button>
                  </div>
                </>
              ) : readyMediaAsset.savedToDisk ? (
                <button
                  type="button"
                  onClick={closeReadyMediaModal}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-extrabold tracking-wide text-white shadow-lg shadow-[#DC2626]/30 hover:bg-[#B91C1C] transition"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Concluir e Voltar ao Estúdio</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isSharingMedia}
                    onClick={async () => {
                      setIsSharingMedia(true);
                      try {
                        const res = await shareExportedMedia(readyMediaAsset);
                        if (res === 'shared') {
                          showToast('Salvo / compartilhado com sucesso!');
                        } else if (res === 'downloaded') {
                          showToast('Arquivo baixado para Downloads (menu de compartilhamento indisponível).');
                        }
                      } catch (err) {
                        showToast(
                          err instanceof Error ? err.message : 'Não foi possível compartilhar.',
                          'error'
                        );
                      } finally {
                        setIsSharingMedia(false);
                      }
                    }}
                    className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-extrabold tracking-wide text-white shadow-lg shadow-[#DC2626]/30 hover:bg-[#B91C1C] disabled:opacity-60 transition"
                  >
                    <Share2 className="h-5 w-5 shrink-0" />
                    <span>
                      {isSharingMedia
                        ? 'Abrindo menu do aparelho...'
                        : 'SALVAR NA GALERIA / FOTOS'}
                    </span>
                  </button>

                  <p className="text-center text-[11px] font-medium text-[#CBD5E1] leading-snug px-1">
                    No iPhone: toque em &ldquo;Salvar Vídeo&rdquo; ou &ldquo;Salvar Imagem&rdquo; no menu que abrir para enviar direto para suas Fotos.
                  </p>

                  <button
                    type="button"
                    onClick={async () => {
                      const res = await saveExportedMediaWithPickerOrDownload(readyMediaAsset);
                      if (res === 'saved-picker' || res === 'downloaded') {
                        showToast(`"${readyMediaAsset.filename}" salvo com sucesso!`);
                      }
                    }}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-4 text-sm font-bold text-white hover:border-white/30 hover:bg-zinc-800 transition"
                  >
                    <Download className="h-4 w-4 shrink-0 text-[#DC2626]" />
                    <span>Baixar Arquivo ({readyMediaAsset.format.toUpperCase()})</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TOAST FEEDBACK */}
      {toast && (
        <div className="fixed top-16 right-4 z-50 flex max-w-xs items-center gap-2.5 rounded-xl border border-white/15 bg-zinc-950/95 px-4 py-3 text-xs font-medium text-white shadow-xl backdrop-blur-md">
          {toast.type === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-[#DC2626]" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Fechar aviso"
            className="text-zinc-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}

function LayoutTemplateIcon() {
  return <Film className="h-4 w-4 shrink-0" />;
}

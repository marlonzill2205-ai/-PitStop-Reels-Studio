import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Film,
  Grid,
  Home,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  Play,
  RotateCcw,
  Route,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CanvasPreview } from './components/CanvasPreview';
import { EditorPanels, type StudioTab } from './components/EditorPanels';
import { HomeScreen } from './components/HomeScreen';
import type {
  AudioConfig,
  AudioTrackId,
  CrewBadgeConfig,
  EventHeaderConfig,
  LayoutPresetId,
  MinimapConfig,
  OverlayId,
  RallyStage,
  StageStatsConfig,
  StudioState,
} from './types/studio';
import { LiveAudioController } from './utils/audioEngine';
import { enrichStageElevation } from './utils/elevation';
import { exportPng1080x1920, exportVerticalVideo } from './utils/exporter';
import { parseKmlDocument, SAMPLE_RALLY_KML } from './utils/kmlParser';
import { applyLayoutPreset } from './utils/layoutPresets';
import {
  hasSavedStudioSession,
  loadCrewProfileCache,
  loadStudioSessionCache,
  saveCrewProfileCache,
  saveStudioSessionCache,
} from './utils/storage';

const DEFAULT_RALLY_IMAGE = '/src/assets/images/rally_stage_default_1796150577751.jpg';
const DEFAULT_HEADER_TITLE = 'RALLY DA SERRA GAÚCHA';
const DEFAULT_HEADER_SUBTITLE = 'Bento Gonçalves · RS · Etapa Oficial';

function buildInitialState(): StudioState {
  const { documentName, stages: initialStages } = parseKmlDocument(SAMPLE_RALLY_KML);
  const firstVisible =
    initialStages.find((s) => !s.isIgnoredByDefault) || initialStages[0];

  const baseState: StudioState = {
    stages: initialStages,
    activeStageId: firstVisible?.id || '',
    ignoreTransit: true,
    durationSec: 15,
    media: {
      type: 'image',
      src: DEFAULT_RALLY_IMAGE,
      fileName: 'rally-serra-padrao.jpg',
      panX: 0,
      panY: 0,
      zoom: 1,
      kenBurns: true,
      brightness: 1,
      contrast: 1,
      vignette: 0.35,
      visualFilter: 'original',
      filterIntensity: 1,
      originalVideoDuration: null,
    },
    audio: {
      trackId: 'none',
      countdownSfx: false,
      engineTurboSfx: false,
      musicVolume: 0.75,
      videoVolume: 1,
    },
    overlays: {
      eventHeader: {
        x: 0.5,
        y: 0.095,
        scale: 0.96,
        visible: true,
        bgStyle: 'card',
      },
      minimap: {
        x: 0.74,
        y: 0.31,
        scale: 0.95,
        visible: true,
        bgStyle: 'clean',
      },
      stageStats: {
        x: 0.32,
        y: 0.59,
        scale: 0.95,
        visible: true,
        bgStyle: 'card',
      },
      crewBadge: {
        x: 0.36,
        y: 0.735,
        scale: 0.96,
        visible: true,
        bgStyle: 'card',
      },
      elevationChart: {
        x: 0.5,
        y: 0.875,
        scale: 0.96,
        visible: true,
        bgStyle: 'card',
      },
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
    },
    crewBadge: {
      carNumber: '11',
      driver: 'Lucas Martins',
      coDriver: 'Rafael Souza',
      team: 'Apex Rally Team',
      instagram: '@martinsrally',
      placement: '1º',
      category: 'GERAL',
      flag: 'br',
      carModel: 'Peugeot 208 Rally4',
    },
    eventHeader: {
      title: documentName || DEFAULT_HEADER_TITLE,
      subtitle: DEFAULT_HEADER_SUBTITLE,
      logoSrc: null,
      showLogo: true,
    },
  };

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

    return {
      ...baseState,
      ...cachedSession,
      stages: mergedStages,
      media: {
        ...baseState.media,
        ...(cachedSession.media || {}),
        src: cachedSession.media?.src || baseState.media.src,
      },
      audio: { ...baseState.audio, ...(cachedSession.audio || {}) },
      overlays: { ...baseState.overlays, ...(cachedSession.overlays || {}) },
      minimap: { ...baseState.minimap, ...(cachedSession.minimap || {}) },
      stageStats: { ...baseState.stageStats, ...(cachedSession.stageStats || {}) },
      crewBadge: {
        ...baseState.crewBadge,
        ...(cachedSession.crewBadge || {}),
        ...(cachedCrew || {}),
      },
      eventHeader: { ...baseState.eventHeader, ...(cachedSession.eventHeader || {}) },
    };
  }

  if (cachedCrew) {
    return {
      ...baseState,
      crewBadge: {
        ...baseState.crewBadge,
        ...cachedCrew,
      },
    };
  }

  return baseState;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export default function App() {
  const [state, setState] = useState<StudioState>(() => buildInitialState());
  const [showHome, setShowHome] = useState<boolean>(true);
  const [savedSessionExists, setSavedSessionExists] = useState<boolean>(() =>
    hasSavedStudioSession()
  );
  const [activeTab, setActiveTab] = useState<StudioTab>('pista');
  const [selectedOverlay, setSelectedOverlay] = useState<OverlayId | null>(null);
  const [activeLayoutPreset, setActiveLayoutPreset] = useState<LayoutPresetId | null>(null);
  const [showInstagramGuides, setShowInstagramGuides] = useState(false);

  // Playback
  const [currentTime, setCurrentTime] = useState<number>(10.5);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  // Web Audio controller for live timeline & preview
  const audioControllerRef = useRef<LiveAudioController | null>(null);
  if (!audioControllerRef.current) {
    audioControllerRef.current = new LiveAudioController();
  }
  const [previewingTrackId, setPreviewingTrackId] = useState<AudioTrackId | null>(null);

  // Mobile drawer collapse toggle & fullscreen preview mode
  const [mobileDrawerCollapsed, setMobileDrawerCollapsed] = useState(false);
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);

  // Loaded media & logo HTML elements for Canvas 2D
  const [mediaEl, setMediaEl] = useState<HTMLImageElement | HTMLVideoElement | null>(null);
  const [logoEl, setLogoEl] = useState<HTMLImageElement | null>(null);
  const objectUrlsRef = useRef<string[]>([]);

  // Export & notifications
  const [exportProgress, setExportProgress] = useState<{
    active: boolean;
    percent: number;
    label: string;
  }>({ active: false, percent: 0, label: '' });
  const exportAbortRef = useRef<AbortController | null>(null);
  const [toast, setToast] = useState<{ type: 'info' | 'error'; message: string } | null>(null);

  const showToast = useCallback((message: string, type: 'info' | 'error' = 'info') => {
    setToast({ message, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  }, []);

  // Cleanup created Object URLs and live audio on unmount
  useEffect(() => {
    return () => {
      objectUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      audioControllerRef.current?.stop();
    };
  }, []);

  // Allow Escape key to exit fullscreen preview
  useEffect(() => {
    if (!isFullscreenPreview) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreenPreview(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreenPreview]);

  // Auto-save Crew Profile and Studio Session to localStorage
  useEffect(() => {
    saveCrewProfileCache(state.crewBadge);
  }, [state.crewBadge]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveStudioSessionCache(state);
      setSavedSessionExists(true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Load media element whenever state.media.src or type changes
  useEffect(() => {
    let cancelled = false;

    if (state.media.type === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (!cancelled) setMediaEl(img);
      };
      img.onerror = () => {
        if (!cancelled) {
          setMediaEl(null);
          showToast('Não foi possível carregar a imagem selecionada.', 'error');
        }
      };
      img.src = state.media.src;
      return () => {
        cancelled = true;
      };
    } else {
      const vid = document.createElement('video');
      vid.crossOrigin = 'anonymous';
      vid.playsInline = true;
      vid.loop = true;
      vid.muted = isMuted;
      vid.preload = 'auto';

      vid.onloadedmetadata = () => {
        if (cancelled) return;
        const origDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : null;
        setState((prev) => {
          if (prev.media.originalVideoDuration === origDur) return prev;
          return {
            ...prev,
            media: {
              ...prev.media,
              originalVideoDuration: origDur,
            },
          };
        });
      };
      vid.onloadeddata = () => {
        if (!cancelled) {
          vid.currentTime = Math.min(currentTime, vid.duration || 0);
          setMediaEl(vid);
        }
      };
      vid.onerror = () => {
        if (!cancelled) {
          setMediaEl(null);
          showToast('Formato de vídeo não suportado neste navegador.', 'error');
        }
      };
      vid.src = state.media.src;

      return () => {
        cancelled = true;
        vid.pause();
        vid.removeAttribute('src');
        vid.load();
      };
    }
  }, [state.media.src, state.media.type]);

  // Sync mute & volume state on active video element
  useEffect(() => {
    if (mediaEl instanceof HTMLVideoElement) {
      mediaEl.volume = state.audio.videoVolume;
      mediaEl.muted = isMuted || state.audio.videoVolume <= 0.005;
    }
  }, [isMuted, state.audio.videoVolume, mediaEl]);

  // Load logo image whenever logoSrc changes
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

  // Fetch real elevation for active stage if not yet loaded (guarded against duplicate in-flight fetches)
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

  // Keep ref to latest audio config and currentTime for playback sync
  const audioConfigRef = useRef(state.audio);
  audioConfigRef.current = state.audio;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  // Playback loop (60fps smooth clock & video sync)
  useEffect(() => {
    if (!isPlaying) {
      if (mediaEl instanceof HTMLVideoElement && !mediaEl.paused) {
        mediaEl.pause();
      }
      return;
    }

    if (mediaEl instanceof HTMLVideoElement) {
      mediaEl.play().catch(() => undefined);
    }

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;

      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= state.durationSec) {
          if (mediaEl instanceof HTMLVideoElement) {
            mediaEl.currentTime = 0;
          }
          audioControllerRef.current?.startTimeline(
            audioConfigRef.current,
            0,
            state.durationSec,
            isMuted
          );
          return 0;
        }
        return next;
      });
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, state.durationSec, mediaEl, isMuted]);

  // Single unified live audio sync effect
  useEffect(() => {
    if (!isPlaying) {
      audioControllerRef.current?.stop();
      return;
    }
    audioControllerRef.current?.startTimeline(
      state.audio,
      currentTimeRef.current,
      state.durationSec,
      isMuted
    );
    return () => {
      audioControllerRef.current?.stop();
    };
  }, [state.audio, isPlaying, state.durationSec, isMuted]);

  // Seek video element when paused & scrubbing
  useEffect(() => {
    if (!isPlaying && mediaEl instanceof HTMLVideoElement && mediaEl.duration > 0) {
      const target = currentTime % mediaEl.duration;
      if (Math.abs(mediaEl.currentTime - target) > 0.04) {
        mediaEl.currentTime = target;
      }
    }
  }, [currentTime, isPlaying, mediaEl]);

  const handleTogglePlay = () => {
    setPreviewingTrackId(null);
    if (!isPlaying && currentTime >= state.durationSec - 0.05) {
      setCurrentTime(0);
    }
    setIsPlaying((p) => !p);
  };

  // === KML HANDLERS ===
  const handleUploadKml = async (file: File, enterEditor = false) => {
    try {
      const text = await file.text();
      const { documentName, supportLocationName, stages: parsed } = parseKmlDocument(text);
      setState((prev) => {
        const visible = prev.ignoreTransit
          ? parsed.filter((s) => !s.isIgnoredByDefault)
          : parsed;
        const nextActive = visible[0] || parsed[0];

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
          eventHeader: {
            ...prev.eventHeader,
            title: documentName || prev.eventHeader.title,
            subtitle: nextSubtitle,
          },
        };
      });
      if (enterEditor) {
        setActiveTab('pista');
        setShowHome(false);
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
    const { documentName, stages: parsed } = parseKmlDocument(SAMPLE_RALLY_KML);
    setState((prev) => {
      const visible = prev.ignoreTransit
        ? parsed.filter((s) => !s.isIgnoredByDefault)
        : parsed;
      return {
        ...prev,
        stages: parsed,
        activeStageId: (visible[0] || parsed[0])?.id || '',
        eventHeader: {
          ...prev.eventHeader,
          title: documentName || DEFAULT_HEADER_TITLE,
          subtitle: DEFAULT_HEADER_SUBTITLE,
        },
      };
    });
    showToast('KML de exemplo restaurado.');
  };

  const handleToggleIgnoreTransit = (ignore: boolean) => {
    setState((prev) => {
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
    fetchElevationForStage({ ...stage, elevationSource: 'loading' });
  };

  // === MEDIA HANDLERS ===
  const handleUploadMedia = (file: File) => {
    const url = URL.createObjectURL(file);
    objectUrlsRef.current.push(url);
    const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name);
    setIsPlaying(false);
    setCurrentTime(isVideo ? 0 : state.durationSec * 0.65);

    setState((prev) => ({
      ...prev,
      media: {
        ...prev.media,
        type: isVideo ? 'video' : 'image',
        src: url,
        fileName: file.name,
        panX: 0,
        panY: 0,
        zoom: 1,
        originalVideoDuration: null,
      },
    }));
  };

  const handleResetSampleMedia = () => {
    setIsPlaying(false);
    setState((prev) => ({
      ...prev,
      media: {
        ...prev.media,
        type: 'image',
        src: DEFAULT_RALLY_IMAGE,
        fileName: 'rally-serra-padrao.jpg',
        panX: 0,
        panY: 0,
        zoom: 1,
        originalVideoDuration: null,
      },
    }));
  };

  const handleCenterMedia = () => {
    setState((prev) => ({
      ...prev,
      media: { ...prev.media, panX: 0, panY: 0, zoom: 1 },
    }));
  };

  const handleUseOriginalVideoDuration = () => {
    const orig = state.media.originalVideoDuration;
    if (!orig) return;
    const clamped = Math.max(3, Math.min(120, Math.round(orig * 10) / 10));
    setState((prev) => ({ ...prev, durationSec: clamped }));
    setCurrentTime((t) => Math.min(t, clamped));
  };

  const handleUploadLogo = (file: File) => {
    const url = URL.createObjectURL(file);
    objectUrlsRef.current.push(url);
    setState((prev) => ({
      ...prev,
      eventHeader: { ...prev.eventHeader, logoSrc: url, showLogo: true },
    }));
  };

  // === OVERLAY HANDLERS ===
  const handleMoveOverlay = useCallback((id: OverlayId, x: number, y: number) => {
    setState((prev) => ({
      ...prev,
      overlays: {
        ...prev.overlays,
        [id]: { ...prev.overlays[id], x, y },
      },
    }));
  }, []);

  const handleResizeOverlay = useCallback((id: OverlayId, delta: number) => {
    setState((prev) => {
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
  }, []);

  const handleToggleOverlayBg = useCallback((id: OverlayId) => {
    setState((prev) => ({
      ...prev,
      overlays: {
        ...prev.overlays,
        [id]: {
          ...prev.overlays[id],
          bgStyle: prev.overlays[id].bgStyle === 'card' ? 'clean' : 'card',
        },
      },
    }));
  }, []);

  const handleHideOverlay = useCallback((id: OverlayId) => {
    setState((prev) => ({
      ...prev,
      overlays: {
        ...prev.overlays,
        [id]: { ...prev.overlays[id], visible: false },
      },
    }));
    setSelectedOverlay(null);
  }, []);

  const handleApplyLayoutPreset = useCallback((presetId: LayoutPresetId) => {
    setSelectedOverlay(null);
    setActiveLayoutPreset(presetId);
    setState((prev) => applyLayoutPreset(prev, presetId));
  }, []);

  const handleTogglePreviewTrack = useCallback(
    (trackId: AudioTrackId) => {
      setIsPlaying(false);
      if (previewingTrackId === trackId) {
        audioControllerRef.current?.stop();
        setPreviewingTrackId(null);
        return;
      }
      setPreviewingTrackId(trackId);
      audioControllerRef.current?.previewTrack(trackId, state.audio.musicVolume, () => {
        setPreviewingTrackId((cur) => (cur === trackId ? null : cur));
      });
    },
    [previewingTrackId, state.audio.musicVolume]
  );

  const handleTestSfx = useCallback(
    (sfx: 'countdown' | 'engine') => {
      setIsPlaying(false);
      setPreviewingTrackId(null);
      audioControllerRef.current?.previewSfx(sfx, state.audio.musicVolume);
    },
    [state.audio.musicVolume]
  );

  // === EXPORT HANDLERS ===
  const handleExportPng = async () => {
    try {
      setSelectedOverlay(null);
      await exportPng1080x1920(state, currentTime, mediaEl, logoEl);
      showToast('Foto 1080x1920 PNG exportada com sucesso!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao exportar PNG.', 'error');
    }
  };

  const handleExportVideo = async () => {
    setIsPlaying(false);
    setPreviewingTrackId(null);
    audioControllerRef.current?.stop();
    setSelectedOverlay(null);
    const abort = new AbortController();
    exportAbortRef.current = abort;
    setExportProgress({ active: true, percent: 1, label: 'Iniciando renderização...' });

    try {
      const res = await exportVerticalVideo(
        state,
        mediaEl,
        logoEl,
        (percent, label) => setExportProgress({ active: true, percent, label }),
        abort.signal
      );
      setExportProgress({ active: false, percent: 100, label: '' });
      showToast(
        res.format === 'mp4'
          ? 'Vídeo MP4 (9:16 Reels) exportado e pronto para iPhone/Instagram!'
          : 'Vídeo vertical exportado com sucesso!'
      );
    } catch (err) {
      setExportProgress({ active: false, percent: 0, label: '' });
      if (!abort.signal.aborted) {
        showToast(err instanceof Error ? err.message : 'Falha na exportação de vídeo.', 'error');
      }
    } finally {
      exportAbortRef.current = null;
    }
  };

  const tabs: Array<{ id: StudioTab; label: string; icon: React.ReactNode }> = [
    { id: 'pista', label: 'Pista', icon: <Route className="h-3.5 w-3.5 shrink-0" /> },
    { id: 'midia', label: 'Mídia', icon: <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" /> },
    { id: 'cards', label: 'Cards', icon: <Layers className="h-3.5 w-3.5 shrink-0" /> },
    { id: 'minimapa', label: 'Minimapa', icon: <MapIcon className="h-3.5 w-3.5 shrink-0" /> },
    { id: 'audio', label: 'Áudio', icon: <Music className="h-3.5 w-3.5 shrink-0" /> },
  ];

  const hasActiveAudio =
    state.media.type === 'video' ||
    state.audio.trackId !== 'none' ||
    state.audio.countdownSfx ||
    state.audio.engineTurboSfx;

  const panelsElement = (
    <EditorPanels
      activeTab={activeTab}
      state={state}
      selectedOverlay={selectedOverlay}
      activeLayoutPreset={activeLayoutPreset}
      previewingTrackId={previewingTrackId}
      onSelectOverlay={setSelectedOverlay}
      onApplyLayoutPreset={handleApplyLayoutPreset}
      onUploadKml={handleUploadKml}
      onResetSampleKml={handleResetSampleKml}
      onSelectStage={(stageId) => setState((prev) => ({ ...prev, activeStageId: stageId }))}
      onRenameStage={(stageId, customName) =>
        setState((prev) => ({
          ...prev,
          stages: prev.stages.map((s) => (s.id === stageId ? { ...s, customName } : s)),
        }))
      }
      onUpdateStageDetails={(stageId, patch) =>
        setState((prev) => ({
          ...prev,
          stages: prev.stages.map((s) =>
            s.id === stageId ? { ...s, ...patch } : s
          ),
        }))
      }
      onToggleIgnoreTransit={handleToggleIgnoreTransit}
      onRefreshElevation={handleRefreshElevation}
      onUploadMedia={handleUploadMedia}
      onResetSampleMedia={handleResetSampleMedia}
      onCenterMedia={handleCenterMedia}
      onUpdateMedia={(patch) =>
        setState((prev) => ({ ...prev, media: { ...prev.media, ...patch } }))
      }
      onUpdateDuration={(durationSec) => {
        setState((prev) => ({ ...prev, durationSec }));
        setCurrentTime((t) => Math.min(t, durationSec));
      }}
      onUseOriginalVideoDuration={handleUseOriginalVideoDuration}
      onUpdateOverlay={(id, patch) =>
        setState((prev) => ({
          ...prev,
          overlays: { ...prev.overlays, [id]: { ...prev.overlays[id], ...patch } },
        }))
      }
      onUpdateMinimap={(patch: Partial<MinimapConfig>) =>
        setState((prev) => ({ ...prev, minimap: { ...prev.minimap, ...patch } }))
      }
      onUpdateStageStats={(patch: Partial<StageStatsConfig>) =>
        setState((prev) => ({ ...prev, stageStats: { ...prev.stageStats, ...patch } }))
      }
      onUpdateCrewBadge={(patch: Partial<CrewBadgeConfig>) =>
        setState((prev) => ({ ...prev, crewBadge: { ...prev.crewBadge, ...patch } }))
      }
      onUpdateEventHeader={(patch: Partial<EventHeaderConfig>) =>
        setState((prev) => ({ ...prev, eventHeader: { ...prev.eventHeader, ...patch } }))
      }
      onUploadLogo={handleUploadLogo}
      onUpdateAudio={(patch: Partial<AudioConfig>) =>
        setState((prev) => ({ ...prev, audio: { ...prev.audio, ...patch } }))
      }
      onTogglePreviewTrack={handleTogglePreviewTrack}
      onTestSfx={handleTestSfx}
    />
  );

  const activeStage =
    state.stages.find((s) => s.id === state.activeStageId) || state.stages[0];

  if (showHome) {
    return (
      <>
        <HomeScreen
          crewBadge={state.crewBadge}
          hasSavedSession={savedSessionExists}
          activeStageName={activeStage?.customName || ''}
          onStartNewWithKml={(file) => void handleUploadKml(file, true)}
          onContinueLastEdit={() => setShowHome(false)}
          onQuickMediaEdit={() => {
            setActiveTab('midia');
            setShowHome(false);
          }}
          onEditCrewProfile={() => {
            setActiveTab('cards');
            setShowHome(false);
          }}
        />
        {toast && (
          <div className="fixed top-4 right-4 z-50 flex max-w-xs items-center gap-2.5 rounded-xl border border-white/15 bg-zinc-950/95 px-3.5 py-2.5 text-xs font-medium text-white shadow-xl backdrop-blur-md">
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
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#09090B] text-zinc-100">
      {/* TOP STUDIO BAR (hidden in fullscreen preview) */}
      {!isFullscreenPreview && (
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-white/10 bg-[#111114] px-2.5 sm:px-5">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setPreviewingTrackId(null);
                audioControllerRef.current?.stop();
                setShowHome(true);
              }}
              title="Voltar para a Tela Inicial"
              aria-label="Início"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-900/80 px-2.5 text-xs font-medium text-zinc-300 hover:border-white/25 hover:text-white transition shrink-0 whitespace-nowrap"
            >
              <Home className="h-3.5 w-3.5 text-[#DC2626]" />
              <span>Início</span>
            </button>

            <img
              src="/app-icon.png"
              alt="PitStop Reels Studio"
              className="h-8 w-8 sm:h-7 sm:w-7 shrink-0 rounded-lg sm:rounded-md object-cover border border-white/10"
            />
            <span className="hidden sm:inline font-display text-lg sm:text-xl font-extrabold tracking-wide text-white whitespace-nowrap truncate">
              PitStop Reels Studio
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportPng}
              disabled={exportProgress.active}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-900 px-2.5 sm:px-3.5 text-xs font-semibold text-zinc-100 hover:border-white/30 hover:bg-zinc-800 disabled:opacity-50 transition whitespace-nowrap shrink-0"
            >
              <Camera className="h-3.5 w-3.5 text-zinc-300" />
              <span className="hidden md:inline">Baixar Foto (1080x1920 PNG)</span>
              <span className="md:hidden">Foto PNG</span>
            </button>

            <button
              type="button"
              onClick={handleExportVideo}
              disabled={exportProgress.active}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#DC2626] px-3 sm:px-4 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50 transition whitespace-nowrap shrink-0 shadow-sm"
            >
              <Film className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Exportar Vídeo Vertical (Reels)</span>
              <span className="md:hidden">Exportar Reels</span>
            </button>
          </div>
        </header>
      )}

      {/* WORKSPACE BODY */}
      <div className="flex flex-1 min-h-0 flex-col lg:flex-row overflow-hidden">
        {/* DESKTOP LEFT SIDEBAR (hidden in fullscreen preview) */}
        {!isFullscreenPreview && (
          <aside className="hidden lg:flex w-[420px] xl:w-[440px] shrink-0 flex-col border-r border-white/10 bg-[#111114]">
            {/* 5 Pill Tabs */}
            <div className="p-2.5 border-b border-white/10">
              <div className="grid grid-cols-5 gap-1 rounded-full bg-zinc-950 p-1 border border-white/10">
                {tabs.map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex h-9 items-center justify-center gap-1 rounded-full px-1.5 text-[11px] font-semibold transition whitespace-nowrap ${
                        active
                          ? 'bg-[#DC2626] text-white shadow-sm'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Tab Body */}
            <div className="studio-scroll flex-1 overflow-y-auto p-4">
              {panelsElement}
              <div className="mt-6 border-t border-white/8 pt-3 text-center text-[11px] font-medium text-zinc-500">
                Desenvolvido por Márlon Zill · PitStop-Sports
              </div>
            </div>
          </aside>
        )}

        {/* CENTER 9:16 INTERACTIVE STAGE */}
        <main
          className={`relative flex flex-1 min-h-0 flex-col items-center justify-between overflow-hidden ${
            isFullscreenPreview
              ? 'bg-[#050507] p-2 sm:p-4'
              : 'bg-[#09090B] px-3 pt-2.5 pb-2 lg:p-5'
          }`}
        >
          <div className="flex flex-1 min-h-0 w-full items-center justify-center">
            <CanvasPreview
              state={state}
              currentTime={currentTime}
              isPlaying={isPlaying}
              selectedOverlay={isFullscreenPreview ? null : selectedOverlay}
              showInstagramGuides={showInstagramGuides}
              isFullscreen={isFullscreenPreview}
              mediaEl={mediaEl}
              logoEl={logoEl}
              onSelectOverlay={setSelectedOverlay}
              onMoveOverlay={handleMoveOverlay}
              onResizeOverlay={handleResizeOverlay}
              onToggleOverlayBg={handleToggleOverlayBg}
              onHideOverlay={handleHideOverlay}
              onPanMedia={(panX, panY) =>
                setState((prev) => ({ ...prev, media: { ...prev.media, panX, panY } }))
              }
              onZoomMedia={(zoom) =>
                setState((prev) => ({ ...prev, media: { ...prev.media, zoom } }))
              }
            />
          </div>

          {/* FULLSCREEN FLOATING CONTROLS */}
          {isFullscreenPreview ? (
            <>
              <button
                type="button"
                onClick={() => setIsFullscreenPreview(false)}
                title="Sair da Tela Cheia"
                aria-label="Sair da Tela Cheia"
                className="fixed top-3 right-3 z-40 inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/20 bg-zinc-950/85 px-3 text-xs font-semibold text-zinc-100 shadow-xl backdrop-blur-md hover:border-[#DC2626] hover:bg-zinc-900 transition"
              >
                <Minimize2 className="h-4 w-4 text-[#DC2626]" />
                <span>Sair da Tela Cheia</span>
              </button>

              <div className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-white/15 bg-zinc-950/85 px-3 py-1.5 shadow-2xl backdrop-blur-md">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#DC2626] text-white hover:bg-[#B91C1C] transition"
                >
                  {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
                </button>

                <span className="font-mono-tabular text-xs font-medium text-zinc-200 whitespace-nowrap px-1">
                  {formatClock(currentTime)} / {formatClock(state.durationSec)}
                </span>

                {hasActiveAudio && (
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    title={isMuted ? 'Ativar áudio' : 'Silenciar'}
                    aria-label="Alternar áudio"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-zinc-300 hover:text-white border border-white/10 transition"
                  >
                    {isMuted ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>
            </>
          ) : (
            /* PLAYBACK & SAFE-GUIDE BAR */
            <div className="mt-2.5 flex w-full max-w-[490px] shrink-0 items-center gap-1.5 sm:gap-2 rounded-xl border border-white/10 bg-[#111114] px-2 sm:px-2.5 py-1.5">
              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#DC2626] text-white hover:bg-[#B91C1C] transition"
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
              </button>

              <input
                type="range"
                min={0}
                max={state.durationSec}
                step={0.05}
                value={currentTime}
                onChange={(e) => {
                  setIsPlaying(false);
                  setCurrentTime(Number.parseFloat(e.target.value));
                }}
                aria-label="Linha do tempo"
                className="studio-slider flex-1 min-w-[48px]"
              />

              <span className="font-mono-tabular text-[11px] font-medium text-zinc-300 whitespace-nowrap shrink-0">
                {formatClock(currentTime)} / {formatClock(state.durationSec)}
              </span>

              {hasActiveAudio && (
                <button
                  type="button"
                  onClick={() => setIsMuted((m) => !m)}
                  title={isMuted ? 'Ativar áudio' : 'Silenciar'}
                  aria-label="Alternar áudio"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-zinc-300 hover:text-white border border-white/10 transition"
                >
                  {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
              )}

              <button
                type="button"
                onClick={handleCenterMedia}
                title="Centralizar fundo"
                aria-label="Centralizar fundo"
                className="hidden sm:flex h-8 items-center gap-1 rounded-lg bg-zinc-900 px-2 text-[11px] font-medium text-zinc-300 hover:text-white border border-white/10 transition shrink-0"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Centralizar</span>
              </button>

              <button
                type="button"
                onClick={() => setShowInstagramGuides((g) => !g)}
                title="Guias Instagram"
                className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition shrink-0 whitespace-nowrap ${
                  showInstagramGuides
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-400/50'
                    : 'bg-zinc-900 text-zinc-300 border border-white/10 hover:text-white'
                }`}
              >
                <Grid className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Guias Instagram</span>
                <span className="sm:hidden">Guias</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedOverlay(null);
                  setIsFullscreenPreview(true);
                }}
                title="Tela Cheia"
                aria-label="Tela Cheia"
                className="flex h-8 items-center gap-1 rounded-lg bg-zinc-900 px-2 text-[11px] font-medium text-zinc-300 border border-white/10 hover:text-white hover:border-white/25 transition shrink-0 whitespace-nowrap"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Tela Cheia</span>
              </button>
            </div>
          )}
        </main>

        {/* MOBILE BOTTOM COMPACT DRAWER (< lg, hidden in fullscreen preview) */}
        {!isFullscreenPreview && (
          <section className="lg:hidden shrink-0 border-t border-white/10 bg-[#111114] rounded-t-2xl flex flex-col">
            {/* Drawer Collapse/Expand Bar + 5 Thumb Tabs */}
            <div
              className={`flex items-center gap-1.5 px-2 pt-2 pb-1.5 ${
                mobileDrawerCollapsed ? '' : 'border-b border-white/8'
              }`}
            >
              <div className="grid flex-1 grid-cols-5 gap-0.5 rounded-full bg-zinc-950 p-1 border border-white/10">
                {tabs.map((tab) => {
                  const active = activeTab === tab.id && !mobileDrawerCollapsed;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(tab.id);
                        setMobileDrawerCollapsed(false);
                      }}
                      className={`flex h-9 items-center justify-center gap-1 rounded-full px-1 text-[10px] sm:text-[11px] font-semibold transition whitespace-nowrap ${
                        active ? 'bg-[#DC2626] text-white' : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setMobileDrawerCollapsed((v) => !v)}
                aria-label={mobileDrawerCollapsed ? 'Expandir menu inferior' : 'Recolher menu inferior'}
                title={mobileDrawerCollapsed ? 'Expandir menu inferior' : 'Recolher menu inferior'}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-zinc-900 text-zinc-300 hover:text-white"
              >
                {mobileDrawerCollapsed ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>
            </div>

            <div
              className={`studio-scroll overflow-y-auto transition-all duration-200 ${
                mobileDrawerCollapsed
                  ? 'h-0 py-0 px-3.5 overflow-hidden opacity-0 pointer-events-none'
                  : 'h-[31dvh] px-3.5 py-3 opacity-100'
              }`}
            >
              {panelsElement}
              <div className="mt-5 border-t border-white/8 pt-3 pb-1 text-center text-[11px] font-medium text-zinc-500">
                Desenvolvido por Márlon Zill · PitStop-Sports
              </div>
            </div>
          </section>
        )}
      </div>

      {/* EXPORT VIDEO PROGRESS MODAL */}
      {exportProgress.active && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#111114] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-bold text-white">
                Exportando Vídeo Reels (9:16)
              </h3>
              <span className="font-mono-tabular text-sm font-bold text-[#DC2626]">
                {exportProgress.percent}%
              </span>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-[#DC2626] transition-all duration-150"
                style={{ width: `${exportProgress.percent}%` }}
              />
            </div>

            <p className="text-xs text-zinc-300">{exportProgress.label}</p>

            <button
              type="button"
              onClick={() => exportAbortRef.current?.abort()}
              className="w-full h-10 rounded-xl border border-white/15 bg-zinc-900 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 transition"
            >
              Cancelar Exportação
            </button>
          </div>
        </div>
      )}

      {/* TOAST FEEDBACK */}
      {toast && (
        <div className="fixed top-16 right-4 z-50 flex max-w-xs items-center gap-2.5 rounded-xl border border-white/15 bg-zinc-950/95 px-3.5 py-2.5 text-xs font-medium text-white shadow-xl backdrop-blur-md">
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
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

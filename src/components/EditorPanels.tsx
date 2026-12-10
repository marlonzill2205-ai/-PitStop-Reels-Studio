import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Award,
  CalendarClock,
  Check,
  ChevronDown,
  Clock,
  Columns2,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Film,
  Flag,
  Gauge,
  Grid,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  LayoutTemplate,
  ListChecks,
  Lock,
  Map as MapIcon,
  MapPin,
  Mic,
  Mountain,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Route,
  Rows2,
  Settings,
  Sparkles,
  Square,
  Stamp,
  Sun,
  Timer,
  Trash2,
  Trophy,
  Unlock,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AudioVoiceFilterId,
  BroadcastBarConfig,
  CrewBadgeConfig,
  CrewBadgeVisualStyle,
  CrewDisplayMode,
  EnterAnimationType,
  EventHeaderConfig,
  EventSummaryConfig,
  EventSummaryStageItem,
  EventWatermarkConfig,
  ExitAnimationType,
  FreeTextAlign,
  FreeTextFont,
  FreeTextItem,
  FreeTextLayoutMode,
  FreeTextStyle,
  GpsLocationConfig,
  InterviewHeadlineConfig,
  LayoutPresetId,
  LoopAnimationType,
  MinimapConfig,
  OverlayId,
  RallyStage,
  SelectedElement,
  SoundtrackConfig,
  SplitMediaConfig,
  SplitScreenConfig,
  SplitScreenMode,
  SponsorBarConfig,
  StageIntroConfig,
  StageScheduleConfig,
  StageStatsConfig,
  StudioState,
  TelemetryPass,
  TelemetrySyncConfig,
  TimelineClip,
  WatermarkMode,
} from '../types/studio';
import { VISUAL_FILTERS } from '../utils/canvasFilters';
import { getCanvasDimensions } from '../utils/canvasRenderer';
import {
  buildEventSummaryFromStages,
  calculateAvgSpeedKmh,
  recalculateEventSummaryTotals,
} from '../utils/kmlParser';
import { LAYOUT_PRESETS } from '../utils/layoutPresets';
import {
  DEFAULT_SPONSOR_BAR,
  DEFAULT_SPLIT_SCREEN,
  DEFAULT_TELEMETRY_SYNC,
} from '../utils/storage';
import {
  formatTelemetryClock,
  resolveActiveTelemetryTrack,
  resolveTelemetryTimeSec,
  sampleTelemetryAtTime,
} from '../utils/telemetryParser';
import { getClipOutputDuration, getTotalTimelineDuration, resolveClipAtTime } from '../utils/timeline';
import {
  startVoiceFilterPreview5s,
  stopVoiceFilterPreview5s,
  updateActiveVoicePreviewFilter,
} from '../utils/voicePreviewAudio';
import { sampleLiveVuLevel } from '../utils/liveAudioMonitor';
import { ELEMENT_LABELS } from './CanvasPreview';
import { CarBrandSvg, FlagSvg, SteeringWheelSvg, StopwatchSvg } from './RallyGraphics';

export type StudioTab = 'pista' | 'midia' | 'cards' | 'camadas';

export interface FocusedAccordionRequest {
  tab: StudioTab;
  sectionId: string;
  nonce: number;
}

interface EditorPanelsProps {
  activeTab: StudioTab;
  videoMenuMode?: boolean;
  state: StudioState;
  watermarkPreviewEl?: HTMLCanvasElement | null;
  sponsorCanvases?: Map<string, HTMLCanvasElement>;
  activeLayoutPreset: LayoutPresetId | null;
  focusedSection?: FocusedAccordionRequest | null;
  onNavigateHome?: () => void;
  onSelectElement: (sel: SelectedElement) => void;
  onApplyLayoutPreset: (presetId: LayoutPresetId) => void;
  onUploadKml: (file: File) => void;
  onResetSampleKml: () => void;
  onSelectStage: (stageId: string) => void;
  onDeleteStage?: (stageId: string) => void;
  onRenameStage: (stageId: string, name: string) => void;
  onUpdateStageDetails: (
    stageId: string,
    patch: { officialLengthLine?: string; scheduleLine?: string }
  ) => void;
  onToggleIgnoreTransit: (ignore: boolean) => void;
  onRefreshElevation: (stageId: string) => void;
  onAddClips: (files: FileList | File[]) => void;
  onReplaceActiveClipMedia: (file: File) => void;
  onResetSampleMedia: () => void;
  onCenterClip: (clipId: string) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>, coalesceKey?: string) => void;
  onUpdateMedia: (patch: Partial<StudioState['media']>, coalesceKey?: string) => void;
  onUpdateDuration: (sec: number) => void;
  onUpdateOverlay: (
    id: OverlayId,
    patch: Partial<StudioState['overlays'][OverlayId]>,
    coalesceKey?: string
  ) => void;
  onUpdateMinimap: (patch: Partial<MinimapConfig>) => void;
  onUpdateStageStats: (patch: Partial<StageStatsConfig>) => void;
  onUpdateCrewBadge: (patch: Partial<CrewBadgeConfig>) => void;
  onUpdateEventHeader: (patch: Partial<EventHeaderConfig>) => void;
  onUploadLogo: (file: File) => void;
  onUpdateGpsLocation: (patch: Partial<GpsLocationConfig>) => void;
  onUpdateStageSchedule: (patch: Partial<StageScheduleConfig>) => void;
  onUpdateStageIntro: (patch: Partial<StageIntroConfig>) => void;
  onUpdateBroadcastBar: (patch: Partial<BroadcastBarConfig>) => void;
  onUpdateInterviewHeadline: (patch: Partial<InterviewHeadlineConfig>) => void;
  onUpdateEventSummary?: (patch: Partial<EventSummaryConfig>) => void;
  onAddFreeText: () => void;
  onUpdateFreeText: (id: string, patch: Partial<FreeTextItem>, coalesceKey?: string) => void;
  onDeleteFreeText: (id: string) => void;
  onDuplicateLayer: (sel: NonNullable<SelectedElement>) => void;
  onUploadSoundtrack?: (file: File) => void;
  onUpdateSoundtrack?: (patch: Partial<SoundtrackConfig>, coalesceKey?: string) => void;
  onRemoveSoundtrack?: () => void;
  onUploadEventWatermark?: (file: File) => void;
  onUpdateEventWatermark?: (
    patch: Partial<EventWatermarkConfig>,
    coalesceKey?: string
  ) => void;
  onAddSponsorLogos?: (files: FileList | File[]) => void;
  onRemoveSponsorLogo?: (id: string) => void;
  onUpdateSponsorBar?: (patch: Partial<SponsorBarConfig>, coalesceKey?: string) => void;
  onUpdateSplitScreen?: (patch: Partial<SplitScreenConfig>, coalesceKey?: string) => void;
  onUploadSplitSecondary?: (file: File) => void;
  onUpdateSplitSecondaryMedia?: (
    patch: Partial<SplitMediaConfig>,
    coalesceKey?: string
  ) => void;
  onRemoveSplitSecondary?: () => void;
  onCenterSplitSecondary?: () => void;
  currentTime?: number;
  totalDuration?: number;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
  onSeekVideo?: (timeSec: number) => void;
  onStepVideo?: (deltaSec: number) => void;
  isTelemetryPlaying?: boolean;
  onToggleTelemetryPlay?: () => void;
  onUpdateTelemetrySync?: (patch: Partial<TelemetrySyncConfig>, coalesceKey?: string) => void;
  onSelectTelemetryTrack?: (trackId: string) => void;
  onSelectTelemetryPass?: (trackId: string, passId: string) => void;
  onDeleteTelemetryTrack?: (trackId: string) => void;
  onSyncStartHere?: () => void;
  onLockTelemetrySyncHere?: () => void;
  onUnlockTelemetrySync?: () => void;
}

const MINIMAP_COLORS = [
  '#DC2626',
  '#FACC15',
  '#22D3EE',
  '#4ADE80',
  '#F97316',
  '#FFFFFF',
];

const TEXT_COLORS = ['#FFFFFF', '#FACC15', '#DC2626', '#22D3EE', '#4ADE80'];
const DURATION_PRESETS = [5, 10, 15, 30, 60];

const ENTER_ANIMATION_OPTIONS: Array<{ id: EnterAnimationType; label: string }> = [
  { id: 'none', label: 'Nenhuma' },
  { id: 'split-slide', label: 'Deslize Cruzado (Split Slide)' },
  { id: 'shake-hit', label: 'Impacto com Tremor (Shake Hit)' },
  { id: 'wipe-curtain', label: 'Revelação em Cortina (Wipe)' },
  { id: 'glitch', label: 'Glitch Rápido (Falha Digital)' },
  { id: 'neon-flash', label: 'Flash Neon' },
  { id: 'slide', label: 'Deslize' },
  { id: 'bounce', label: 'Pulo (Bounce)' },
  { id: 'spin', label: 'Giro (Spin)' },
  { id: 'zoom-in', label: 'Zoom In' },
  { id: 'typewriter', label: 'Máquina de Escrever' },
];

const LOOP_ANIMATION_OPTIONS: Array<{ id: LoopAnimationType; label: string }> = [
  { id: 'none', label: 'Nenhum' },
  { id: 'neon-pulse', label: 'Neon Sutil' },
  { id: 'pulse', label: 'Pulsar' },
];

const EXIT_ANIMATION_OPTIONS: Array<{ id: ExitAnimationType; label: string }> = [
  { id: 'none', label: 'Nenhuma' },
  { id: 'split-slide-out', label: 'Saída Cruzada (Split)' },
  { id: 'wipe-close', label: 'Fechar Cortina (Wipe)' },
  { id: 'glitch-out', label: 'Glitch de Saída' },
  { id: 'shake-out', label: 'Saída com Tremor' },
  { id: 'slide-out', label: 'Deslizar Fora' },
  { id: 'flicker-off', label: 'Apagar Neon' },
  { id: 'shrink', label: 'Encolher' },
  { id: 'fade-out', label: 'Fade Out' },
];

const INPUT_CLS =
  'w-full h-[44px] rounded-xl border border-white/15 bg-zinc-950 px-3.5 text-base md:text-sm text-white placeholder-slate-400 focus:border-[#DC2626] focus:outline-none transition';

const SELECT_CLS =
  'w-full h-[44px] appearance-none rounded-xl border border-white/15 bg-zinc-950 pl-3.5 pr-9 text-base md:text-sm font-medium text-white focus:border-[#DC2626] focus:outline-none cursor-pointer transition';

const LABEL_CLS = 'block text-xs font-semibold text-white mb-2';

function AnimationAndTimingControls({
  enterAnimation,
  loopAnimation,
  exitAnimation,
  startTime,
  endTime,
  totalDuration,
  onChange,
}: {
  enterAnimation: EnterAnimationType;
  loopAnimation: LoopAnimationType;
  exitAnimation: ExitAnimationType;
  startTime: number;
  endTime: number | null;
  totalDuration: number;
  onChange: (patch: {
    enterAnimation?: EnterAnimationType;
    loopAnimation?: LoopAnimationType;
    exitAnimation?: ExitAnimationType;
    startTime?: number;
    endTime?: number | null;
  }) => void;
}) {
  return (
    <div className="space-y-3.5 rounded-xl border border-white/12 bg-zinc-950/75 p-3.5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative">
          <span className="block text-xs font-semibold text-white mb-1.5">Entrada</span>
          <select
            aria-label="Animação de Entrada"
            value={enterAnimation || 'none'}
            onChange={(e) => onChange({ enterAnimation: e.target.value as EnterAnimationType })}
            className="w-full h-[44px] appearance-none rounded-xl border border-white/15 bg-zinc-900 pl-3 pr-8 text-base md:text-xs font-medium text-white focus:border-[#DC2626] focus:outline-none cursor-pointer"
          >
            {ENTER_ANIMATION_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 bottom-3 h-4 w-4 text-[#CBD5E1]" />
        </div>

        <div className="relative">
          <span className="block text-xs font-semibold text-white mb-1.5">Loop</span>
          <select
            aria-label="Efeito Contínuo (Loop)"
            value={loopAnimation || 'none'}
            onChange={(e) => onChange({ loopAnimation: e.target.value as LoopAnimationType })}
            className="w-full h-[44px] appearance-none rounded-xl border border-white/15 bg-zinc-900 pl-3 pr-8 text-base md:text-xs font-medium text-white focus:border-[#DC2626] focus:outline-none cursor-pointer"
          >
            {LOOP_ANIMATION_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 bottom-3 h-4 w-4 text-[#CBD5E1]" />
        </div>

        <div className="relative">
          <span className="block text-xs font-semibold text-white mb-1.5">Saída</span>
          <select
            aria-label="Animação de Saída"
            value={exitAnimation || 'none'}
            onChange={(e) => onChange({ exitAnimation: e.target.value as ExitAnimationType })}
            className="w-full h-[44px] appearance-none rounded-xl border border-white/15 bg-zinc-900 pl-3 pr-8 text-base md:text-xs font-medium text-white focus:border-[#DC2626] focus:outline-none cursor-pointer"
          >
            {EXIT_ANIMATION_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 bottom-3 h-4 w-4 text-[#CBD5E1]" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-2.5 border-t border-white/10 text-xs">
        <Clock className="h-4 w-4 text-[#DC2626] shrink-0" />
        <label className="flex items-center gap-1.5 text-[#CBD5E1] font-medium">
          <span>In:</span>
          <input
            type="number"
            min={0}
            max={Math.max(0, totalDuration - 0.3)}
            step={0.1}
            value={startTime ?? 0}
            onChange={(e) => {
              const v = Math.max(
                0,
                Math.min(totalDuration - 0.3, Number.parseFloat(e.target.value) || 0)
              );
              const nextEnd =
                endTime !== null && endTime <= v + 0.2 ? Math.min(totalDuration, v + 0.5) : endTime;
              onChange({ startTime: Number(v.toFixed(1)), endTime: nextEnd });
            }}
            className="h-[42px] w-16 rounded-xl border border-white/12 bg-zinc-900 px-1.5 text-center font-mono-tabular text-base md:text-xs text-white"
          />
        </label>

        <label className="flex items-center gap-1.5 text-[#CBD5E1] font-medium">
          <span>Out:</span>
          <input
            type="number"
            min={0.3}
            max={totalDuration}
            step={0.1}
            value={endTime ?? totalDuration}
            onChange={(e) => {
              const v = Math.max(
                (startTime ?? 0) + 0.3,
                Math.min(totalDuration, Number.parseFloat(e.target.value) || totalDuration)
              );
              const endVal = Math.abs(v - totalDuration) < 0.08 ? null : Number(v.toFixed(1));
              onChange({ endTime: endVal });
            }}
            className="h-[42px] w-16 rounded-xl border border-white/15 bg-zinc-900 px-1.5 text-center font-mono-tabular text-base md:text-xs text-white"
          />
        </label>

        {endTime !== null && (
          <button
            type="button"
            onClick={() => onChange({ startTime: 0, endTime: null })}
            className="ml-auto min-h-[40px] rounded-xl border border-white/15 bg-zinc-900 px-3 text-xs font-semibold text-white hover:border-[#DC2626] whitespace-nowrap"
          >
            Vídeo Todo
          </button>
        )}
      </div>
    </div>
  );
}

interface AccordionProps {
  id: string;
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  isOpen: boolean;
  onToggle: (id: string) => void;
  visibility?: {
    visible: boolean;
    onToggleVisible: () => void;
  };
  children: React.ReactNode;
}

function AccordionSection({
  id,
  title,
  subtitle,
  icon,
  isOpen,
  onToggle,
  visibility,
  children,
}: AccordionProps) {
  return (
    <section
      className={`rounded-2xl border transition ${
        isOpen
          ? 'border-[#DC2626]/55 bg-[#141418]'
          : 'border-white/12 bg-[#111114] hover:border-white/25'
      }`}
    >
      <div className="flex items-center gap-2.5 p-3 pl-4">
        <button
          type="button"
          onClick={() => onToggle(id)}
          aria-expanded={isOpen}
          className="flex min-h-[44px] flex-1 items-center gap-3 text-left min-w-0"
        >
          <span className="shrink-0 text-[#DC2626]">{icon}</span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-white truncate">{title}</div>
            {subtitle && !isOpen && (
              <div className="mt-0.5 text-xs text-[#CBD5E1] truncate">{subtitle}</div>
            )}
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[#CBD5E1] transition-transform duration-150 ${
              isOpen ? 'rotate-180 text-white' : ''
            }`}
          />
        </button>

        {visibility && (
          <button
            type="button"
            onClick={visibility.onToggleVisible}
            aria-label={visibility.visible ? `Ocultar ${title}` : `Mostrar ${title}`}
            title={visibility.visible ? 'Visível na tela' : 'Oculto na tela'}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition ${
              visibility.visible
                ? 'border-white/20 bg-zinc-900 text-[#DC2626]'
                : 'border-white/10 bg-zinc-950 text-slate-400'
            }`}
          >
            {visibility.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          </button>
        )}
      </div>

      {isOpen && <div className="border-t border-white/10 p-4 space-y-4">{children}</div>}
    </section>
  );
}

const DEFAULT_OPEN_BY_TAB: Record<StudioTab, string> = {
  pista: 'kml',
  midia: 'clipes',
  cards: 'hudFooter',
  camadas: 'freeTexts',
};

const WATERMARK_MODE_OPTIONS: Array<{ id: WatermarkMode; label: string }> = [
  { id: 'cutout', label: 'Vazada' },
  { id: 'badge', label: 'Selo Suave' },
  { id: 'original', label: 'Original' },
];

function WatermarkThumbnail({
  previewEl,
  src,
  opacity,
  mode,
}: {
  previewEl?: HTMLCanvasElement | null;
  src: string | null;
  opacity: number;
  mode: WatermarkMode;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const target = canvasRef.current;
    if (!target || !previewEl) return;
    const ctx = target.getContext('2d');
    if (!ctx) return;
    target.width = 160;
    target.height = 160;
    ctx.clearRect(0, 0, 160, 160);
    const ratio = Math.min(136 / previewEl.width, 136 / previewEl.height);
    const drawW = previewEl.width * ratio;
    const drawH = previewEl.height * ratio;
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.drawImage(previewEl, (160 - drawW) / 2, (160 - drawH) / 2, drawW, drawH);
    ctx.restore();
  }, [previewEl, src, opacity, mode]);

  if (previewEl) {
    return (
      <canvas
        ref={canvasRef}
        className="h-full w-full object-contain"
        aria-label="Prévia da marca d'água do evento"
      />
    );
  }
  if (src) {
    return (
      <img
        src={src}
        alt="Marca d'água do evento"
        className="max-h-full max-w-full object-contain p-1"
        style={{ opacity }}
      />
    );
  }
  return <Stamp className="h-7 w-7 text-zinc-600" />;
}

export const EditorPanels: React.FC<EditorPanelsProps> = ({
  activeTab,
  videoMenuMode = false,
  state,
  watermarkPreviewEl = null,
  sponsorCanvases,
  activeLayoutPreset,
  focusedSection = null,
  onNavigateHome,
  onSelectElement,
  onApplyLayoutPreset,
  onUploadKml,
  onResetSampleKml,
  onSelectStage,
  onDeleteStage,
  onRenameStage,
  onUpdateStageDetails,
  onToggleIgnoreTransit,
  onRefreshElevation,
  onAddClips,
  onReplaceActiveClipMedia,
  onResetSampleMedia,
  onCenterClip,
  onUpdateClip,
  onUpdateMedia,
  onUpdateDuration,
  onUpdateOverlay,
  onUpdateMinimap,
  onUpdateStageStats,
  onUpdateCrewBadge,
  onUpdateEventHeader,
  onUploadLogo,
  onUpdateGpsLocation,
  onUpdateStageSchedule,
  onUpdateStageIntro,
  onUpdateBroadcastBar,
  onUpdateInterviewHeadline,
  onUpdateEventSummary,
  onAddFreeText,
  onUpdateFreeText,
  onDeleteFreeText,
  onDuplicateLayer,
  onUploadSoundtrack,
  onUpdateSoundtrack,
  onRemoveSoundtrack,
  onUploadEventWatermark,
  onUpdateEventWatermark,
  onAddSponsorLogos,
  onRemoveSponsorLogo,
  onUpdateSponsorBar,
  onUpdateSplitScreen,
  onUploadSplitSecondary,
  onUpdateSplitSecondaryMedia,
  onRemoveSplitSecondary,
  onCenterSplitSecondary,
  currentTime = 0,
  totalDuration: totalDurationProp,
  isPlaying = false,
  onTogglePlay,
  onSeekVideo,
  onStepVideo,
  isTelemetryPlaying = false,
  onToggleTelemetryPlay,
  onUpdateTelemetrySync,
  onSelectTelemetryTrack,
  onSelectTelemetryPass,
  onDeleteTelemetryTrack,
  onSyncStartHere,
  onLockTelemetrySyncHere,
  onUnlockTelemetrySync,
}) => {
  const kmlInputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const addClipInputRef = useRef<HTMLInputElement | null>(null);
  const splitSecondaryInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const soundtrackInputRef = useRef<HTMLInputElement | null>(null);
  const watermarkInputRef = useRef<HTMLInputElement | null>(null);
  const sponsorLogoInputRef = useRef<HTMLInputElement | null>(null);

  const [confirmDeleteTrackKey, setConfirmDeleteTrackKey] = useState<string | null>(null);
  const [voiceTestSecLeft, setVoiceTestSecLeft] = useState<number | null>(null);
  const [voiceTestError, setVoiceTestError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      stopVoiceFilterPreview5s();
    };
  }, []);

  const [openByTab, setOpenByTab] = useState<Record<StudioTab, string | null>>({
    ...DEFAULT_OPEN_BY_TAB,
  });

  const [editingTextId, setEditingTextId] = useState<string | null>(
    () => state.freeTexts[0]?.id ?? null
  );
  const prevTextIdsRef = useRef<string[]>(state.freeTexts.map((t) => t.id));

  useEffect(() => {
    const prevIds = prevTextIdsRef.current;
    const curIds = state.freeTexts.map((t) => t.id);
    if (curIds.length > prevIds.length) {
      const newest = curIds.find((id) => !prevIds.includes(id)) || curIds[curIds.length - 1];
      if (newest) setEditingTextId(newest);
    } else if (editingTextId && !curIds.includes(editingTextId)) {
      setEditingTextId(curIds[0] ?? null);
    }
    prevTextIdsRef.current = curIds;
  }, [state.freeTexts, editingTextId]);

  useEffect(() => {
    if (!focusedSection) return;
    setOpenByTab((prev) => ({
      ...prev,
      [focusedSection.tab]: focusedSection.sectionId,
    }));
  }, [focusedSection]);

  const toggleAccordion = (tab: StudioTab, id: string, overlaySelectId?: OverlayId) => {
    setOpenByTab((prev) => {
      const next = prev[tab] === id ? null : id;
      return { ...prev, [tab]: next };
    });
    if (overlaySelectId && openByTab[tab] !== id) {
      if (!state.overlays[overlaySelectId].visible) {
        onUpdateOverlay(overlaySelectId, { visible: true });
      }
      onSelectElement({ kind: 'overlay', id: overlaySelectId });
    }
  };

  const dims = getCanvasDimensions(state.aspectRatio);
  const splitScreen = state.splitScreen ?? DEFAULT_SPLIT_SCREEN;
  const sponsorBar = state.sponsorBar ?? DEFAULT_SPONSOR_BAR;
  const telemetrySync = state.telemetrySync ?? DEFAULT_TELEMETRY_SYNC;

  const totalDuration = totalDurationProp ?? getTotalTimelineDuration(state);
  const activeClip =
    state.clips.find((c) => c.id === state.activeClipId) || state.clips[0] || null;

  const visibleStages: RallyStage[] = state.ignoreTransit
    ? state.stages.filter((s) => !s.isIgnoredByDefault)
    : state.stages;

  const activeStage =
    state.stages.find((s) => s.id === state.activeStageId) || visibleStages[0] || state.stages[0];

  const activeTelemetryTrack = resolveActiveTelemetryTrack(telemetrySync, activeStage?.id || '');
  const telemetryDurationSec =
    activeTelemetryTrack && activeTelemetryTrack.durationMs > 0
      ? Number((activeTelemetryTrack.durationMs / 1000).toFixed(2))
      : Math.max(10, totalDuration);
  const resolvedTelemetrySec = resolveTelemetryTimeSec(currentTime, telemetrySync);
  const liveTelemetrySample = sampleTelemetryAtTime(
    activeTelemetryTrack,
    activeStage || null,
    resolvedTelemetrySec,
    telemetryDurationSec,
    state.stageStats.officialTime
  );

  const avgSpeed = activeStage
    ? calculateAvgSpeedKmh(activeStage.distanceKm, state.stageStats.officialTime)
    : null;

  const activeTrackPass =
    activeTelemetryTrack?.passes?.find((p) => p.id === activeTelemetryTrack.activePassId) ||
    activeTelemetryTrack?.passes?.[0] ||
    null;

  const renderSyncPanelBody = () => (
    <div className="space-y-3">
      {activeTelemetryTrack && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-zinc-950/90 px-3 py-1.5 text-[11px]">
          <span className="truncate font-semibold text-white">
            {activeTelemetryTrack.name}
          </span>
          <span className="shrink-0 font-bold text-[#FACC15]">
            {activeTrackPass?.name || 'Traçado Base'}
          </span>
        </div>
      )}
      <p className="text-[11px] leading-relaxed text-[#CBD5E1]">
        Posicione o <strong className="text-white">Vídeo</strong> no momento exato da largada (ou curva), alinhe o ponteiro da <strong className="text-white">Telemetria</strong> e toque em <strong className="text-white">Travar Sincronia</strong>.
      </p>

      {/* CONTROLE 1: VÍDEO GOPRO */}
      <div className="space-y-2 rounded-xl border border-white/10 bg-zinc-950/90 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-white">
            1. Vídeo (GoPro)
          </span>
          <span className="font-mono-tabular text-xs font-bold text-[#FACC15]">
            {currentTime.toFixed(1)}s / {totalDuration.toFixed(1)}s
          </span>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          <button
            type="button"
            onClick={() => onTogglePlay?.()}
            aria-label={isPlaying ? 'Pausar Vídeo' : 'Reproduzir Vídeo'}
            className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] text-white hover:bg-[#B91C1C] transition"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
          </button>
          {[-0.5, -0.1, 0.1, 0.5].map((delta) => (
            <button
              key={`vid-${delta}`}
              type="button"
              onClick={() => onStepVideo?.(delta)}
              className="flex h-9 items-center justify-center rounded-lg border border-white/12 bg-zinc-900 font-mono-tabular text-[11px] font-bold text-white hover:border-[#DC2626] transition"
            >
              {delta > 0 ? `+${delta}s` : `${delta}s`}
            </button>
          ))}
        </div>

        <input
          type="range"
          min={0}
          max={totalDuration}
          step={0.05}
          value={currentTime}
          onChange={(e) => onSeekVideo?.(Number.parseFloat(e.target.value))}
          aria-label="Posição do vídeo para sincronia"
          className="studio-slider w-full"
        />
      </div>

      {/* CONTROLE 2: TELEMETRIA (.JSON / GPS) */}
      <div className="space-y-2 rounded-xl border border-white/10 bg-zinc-950/90 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-white">
            2. Telemetria ({liveTelemetrySample.hasRealTelemetry ? '.JSON' : 'GPS'})
          </span>
          <span className="font-mono-tabular text-xs font-bold text-emerald-300">
            {formatTelemetryClock(liveTelemetrySample.elapsedMs)} ·{' '}
            {Math.round(liveTelemetrySample.speedKmh)} km/h ·{' '}
            {liveTelemetrySample.gTotal.toFixed(2)}G
          </span>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          <button
            type="button"
            disabled={telemetrySync.isLocked}
            onClick={() => onToggleTelemetryPlay?.()}
            aria-label={isTelemetryPlaying ? 'Pausar Telemetria' : 'Reproduzir Telemetria'}
            className="flex h-9 items-center justify-center rounded-lg bg-zinc-800 border border-white/15 text-white hover:border-[#DC2626] disabled:opacity-40 transition"
          >
            {isTelemetryPlaying ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4 ml-0.5" />
            )}
          </button>
          {[-0.5, -0.1, 0.1, 0.5].map((delta) => (
            <button
              key={`tel-${delta}`}
              type="button"
              onClick={() => {
                const base = telemetrySync.isLocked
                  ? resolvedTelemetrySec
                  : telemetrySync.previewTelemetrySec;
                const next = Math.max(
                  0,
                  Math.min(telemetryDurationSec, Number((base + delta).toFixed(2)))
                );
                if (telemetrySync.isLocked) {
                  onUpdateTelemetrySync?.({
                    telemetryAnchorSec: Number(
                      (telemetrySync.telemetryAnchorSec + delta).toFixed(2)
                    ),
                  });
                } else {
                  onUpdateTelemetrySync?.({ previewTelemetrySec: next }, 'telem-step');
                }
              }}
              className="flex h-9 items-center justify-center rounded-lg border border-white/12 bg-zinc-900 font-mono-tabular text-[11px] font-bold text-white hover:border-[#DC2626] transition"
            >
              {delta > 0 ? `+${delta}s` : `${delta}s`}
            </button>
          ))}
        </div>

        <input
          type="range"
          min={0}
          max={telemetryDurationSec}
          step={0.05}
          disabled={telemetrySync.isLocked}
          value={Math.min(
            telemetryDurationSec,
            telemetrySync.isLocked ? resolvedTelemetrySec : telemetrySync.previewTelemetrySec
          )}
          onChange={(e) =>
            onUpdateTelemetrySync?.(
              { previewTelemetrySec: Number.parseFloat(e.target.value) },
              'telem-scrub'
            )
          }
          aria-label="Posição da telemetria para sincronia"
          className="studio-slider w-full disabled:opacity-50"
        />
      </div>

      {/* BOTÃO DE SINCRONIA RÁPIDA (LARGADA AQUI) + TRAVAR / DESTRAVAR */}
      <button
        type="button"
        onClick={() => onSyncStartHere?.()}
        className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-amber-400/45 bg-gradient-to-r from-[#DC2626] to-[#B91C1C] px-3.5 py-2 text-center text-[11px] font-extrabold tracking-wide text-white shadow-lg shadow-[#DC2626]/30 hover:brightness-110 transition"
      >
        <Flag className="h-4 w-4 shrink-0 text-[#FACC15]" />
        <span>LARGADA AQUI (Sincronizar Início da Especial neste Frame)</span>
      </button>

      {telemetrySync.isLocked ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-emerald-400" />
              <span>Sincronia Travada</span>
            </span>
            <span className="font-mono-tabular text-[11px]">
              V {telemetrySync.videoAnchorSec.toFixed(1)}s ↔ GPS{' '}
              {telemetrySync.telemetryAnchorSec.toFixed(1)}s
            </span>
          </div>
          <button
            type="button"
            onClick={() => onUnlockTelemetrySync?.()}
            className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-4 text-xs font-bold text-white hover:border-[#DC2626] transition"
          >
            <Unlock className="h-4 w-4 text-[#FACC15]" />
            <span>Destravar para Reajustar</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onLockTelemetrySyncHere?.()}
          className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-4 text-xs font-bold text-white hover:border-[#DC2626] transition"
        >
          <Lock className="h-4 w-4 shrink-0 text-[#FACC15]" />
          <span>TRAVAR SINCRONIA MANUAL (Ponto Atual)</span>
        </button>
      )}
    </div>
  );

  // === TAB 1: PISTA (SINGLE-OPEN ACCORDIONS; NO DUPLICATE WATERMARK) ===
  if (activeTab === 'pista') {
    const curOpen = openByTab.pista;
    const isJsonTelemetryLoaded =
      telemetrySync.tracks.length > 0 &&
      !telemetrySync.fileName?.toLowerCase().endsWith('.kml');

    const activePassesList: TelemetryPass[] = activeTelemetryTrack?.passes?.length
      ? activeTelemetryTrack.passes
      : activeStage
      ? [
          {
            id: `base-${activeStage.id}`,
            name: 'Traçado Base de Referência',
            passNumber: 0,
            isBaseReference: true,
            hasRealSpeeds: false,
            durationMs: 0,
            distanceKm: activeStage.distanceKm,
            maxSpeedKmh: 0,
            maxGLat: 0,
            maxGLon: 0,
            trace: [],
            traps: [],
          },
        ]
      : [];

    const hasRecordedPasses = Boolean(
      activeTelemetryTrack?.hasRecordedPasses &&
        activePassesList.some((p) => !p.isBaseReference)
    );

    const activePassId =
      activeTelemetryTrack?.activePassId || activePassesList[0]?.id || null;

    return (
      <div className="space-y-4">
        <input
          ref={kmlInputRef}
          type="file"
          accept=".kml,.xml,.json,application/json,application/vnd.google-earth.kml+xml,text/xml,*/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onUploadKml(f);
            e.target.value = '';
          }}
        />

        <AccordionSection
          id="kml"
          title="Traçado .KML / Telemetria .JSON"
          subtitle={
            activeTelemetryTrack
              ? `${activeTelemetryTrack.name} · ${activeTelemetryTrack.referenceDistanceKm.toFixed(1)} km`
              : activeStage?.customName || 'Selecionar especial'
          }
          icon={<Route className="h-5 w-5" />}
          isOpen={curOpen === 'kml'}
          onToggle={(id) => toggleAccordion('pista', id)}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => kmlInputRef.current?.click()}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-950 px-4 text-xs font-semibold text-white hover:border-[#DC2626] transition whitespace-nowrap"
            >
              <Upload className="h-4 w-4 text-[#DC2626]" />
              <span>Importar .KML / .JSON</span>
            </button>
            <button
              type="button"
              onClick={onResetSampleKml}
              className="min-h-[44px] rounded-xl border border-white/10 bg-zinc-950 px-3 text-xs font-semibold text-zinc-300 hover:text-white transition whitespace-nowrap"
            >
              Exemplo
            </button>
          </div>

          {isJsonTelemetryLoaded && (
            <div className="space-y-2 rounded-xl border border-[#DC2626]/35 bg-zinc-950/90 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-white">
                  PitStop-Sports (.JSON) · {telemetrySync.tracks.length}{' '}
                  {telemetrySync.tracks.length === 1 ? 'Pista' : 'Pistas'}
                </span>
                <span className="truncate max-w-[140px] text-[10px] font-semibold text-emerald-300">
                  {telemetrySync.fileName || telemetrySync.appName}
                </span>
              </div>
              <div className="space-y-1.5">
                {telemetrySync.tracks.map((tr) => {
                  const isSel = activeTelemetryTrack?.id === tr.id;
                  const delKey = `tel-${tr.id}`;
                  const isConfirming = confirmDeleteTrackKey === delKey;
                  const passCount = tr.hasRecordedPasses ? tr.passes?.length || 1 : 0;
                  return (
                    <div
                      key={tr.id}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 transition ${
                        isSel
                          ? 'border-[#DC2626] bg-[#DC2626]/15'
                          : 'border-white/10 bg-zinc-900/90 hover:border-white/25'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectTelemetryTrack?.(tr.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold text-white">{tr.name}</span>
                          <span className="shrink-0 rounded-md bg-zinc-950 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[#FACC15]">
                            {tr.referenceDistanceKm.toFixed(1)} km
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-tabular text-[10px] text-[#CBD5E1]">
                          <span>
                            {passCount > 0
                              ? `${passCount} ${passCount === 1 ? 'passada' : 'passadas'}`
                              : 'Traçado base'}
                          </span>
                          <span>·</span>
                          <span>
                            {tr.maxSpeedKmh > 0 ? `Vmáx ${tr.maxSpeedKmh} km/h` : 'Sem vel. gravada'}
                          </span>
                          {tr.durationMs > 0 && (
                            <>
                              <span>·</span>
                              <span>{formatTelemetryClock(tr.durationMs, false)}</span>
                            </>
                          )}
                        </div>
                      </button>

                      {onDeleteTelemetryTrack && (
                        isConfirming ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteTelemetryTrack(tr.id);
                                setConfirmDeleteTrackKey(null);
                              }}
                              title="Confirmar exclusão da pista"
                              aria-label="Confirmar exclusão"
                              className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DC2626] text-white hover:bg-[#B91C1C] transition"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTrackKey(null)}
                              title="Cancelar exclusão"
                              aria-label="Cancelar exclusão"
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-zinc-950 text-zinc-300 hover:text-white transition"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTrackKey(delKey)}
                            title="Excluir pista da lista"
                            aria-label={`Excluir pista ${tr.name}`}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-zinc-950 text-zinc-400 hover:border-[#DC2626]/50 hover:text-[#DC2626] transition"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {!isJsonTelemetryLoaded && (
            <>
              <label className="flex min-h-[46px] items-center justify-between gap-3 rounded-xl border border-white/10 bg-zinc-950/70 px-4 py-2.5 cursor-pointer">
                <span className="text-xs font-medium text-white">
                  Ignorar &ldquo;Deslocamento&rdquo; e &ldquo;Apoio&rdquo;
                </span>
                <input
                  type="checkbox"
                  checked={state.ignoreTransit}
                  onChange={(e) => onToggleIgnoreTransit(e.target.checked)}
                  className="h-4 w-4 accent-[#DC2626] rounded"
                />
              </label>

              <div className="space-y-2.5">
                {visibleStages.map((stage) => {
                  const isSelected = stage.id === activeStage?.id;
                  const delKey = `stage-${stage.id}`;
                  const isConfirming = confirmDeleteTrackKey === delKey;
                  const stageTrack = telemetrySync.tracks.find((t) => t.stageId === stage.id);
                  const stagePassesCount = stageTrack?.hasRecordedPasses
                    ? stageTrack.passes?.length || 0
                    : 0;
                  return (
                    <div
                      key={stage.id}
                      className={`flex min-h-[60px] items-center gap-2 rounded-xl border p-3.5 transition ${
                        isSelected
                          ? 'border-[#DC2626] bg-[#DC2626]/10'
                          : 'border-white/10 bg-zinc-950 hover:border-white/25'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectStage(stage.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-bold text-white">
                            {stage.customName}
                          </span>
                          {isSelected && <Check className="h-4 w-4 shrink-0 text-[#DC2626]" />}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#CBD5E1] font-mono-tabular">
                          <span>{stage.distanceKm.toFixed(2)} km</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {stage.elevationSource === 'loading'
                              ? 'Buscando altitude...'
                              : `Alt ${stage.minElevation ?? '--'}–${stage.maxElevation ?? '--'}m`}
                          </span>
                          {stagePassesCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-300">
                                {stagePassesCount} {stagePassesCount === 1 ? 'passada' : 'passadas'}
                              </span>
                            </>
                          )}
                        </div>
                      </button>

                      {onDeleteStage && (
                        isConfirming ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteStage(stage.id);
                                setConfirmDeleteTrackKey(null);
                              }}
                              title="Confirmar exclusão da pista"
                              aria-label="Confirmar exclusão"
                              className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DC2626] text-white hover:bg-[#B91C1C] transition"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTrackKey(null)}
                              title="Cancelar exclusão"
                              aria-label="Cancelar exclusão"
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-zinc-900 text-zinc-300 hover:text-white transition"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTrackKey(delKey)}
                            title="Excluir pista"
                            aria-label={`Excluir pista ${stage.customName}`}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-zinc-900 text-zinc-400 hover:border-[#DC2626]/50 hover:text-[#DC2626] transition"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* PASSADAS / VOLTAS ENCONTRADAS NA PISTA SELECIONADA */}
          {activePassesList.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-white/12 bg-zinc-950/90 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-white">
                  Passadas / Voltas Encontradas
                </span>
                <span className="truncate max-w-[145px] text-[10px] font-semibold text-[#FACC15]">
                  {activeTelemetryTrack?.name || activeStage?.customName}
                </span>
              </div>

              {hasRecordedPasses ? (
                <div className="space-y-2">
                  {activePassesList.map((pass) => {
                    const isPassSelected = pass.id === activePassId;
                    const splitLabels = pass.traps
                      .filter((t) => t.kind === 'split')
                      .map((t) => t.name);
                    return (
                      <div
                        key={pass.id}
                        className={`rounded-xl border p-3 transition ${
                          isPassSelected
                            ? 'border-emerald-500/60 bg-emerald-500/10'
                            : 'border-white/10 bg-zinc-900/90 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="text-xs font-extrabold text-white">
                              {pass.name}
                            </span>
                            {pass.subLabel && (
                              <span className="truncate rounded-md border border-white/10 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300">
                                {pass.subLabel}
                              </span>
                            )}
                          </div>
                          {isPassSelected && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                              <Check className="h-3 w-3" />
                              Ativa
                            </span>
                          )}
                        </div>

                        <div className="mt-2 grid grid-cols-3 gap-1.5 text-left font-mono-tabular">
                          <div className="rounded-lg bg-zinc-950/85 px-2 py-1.5">
                            <div className="text-[9px] uppercase tracking-wide text-zinc-400">
                              Largada
                            </div>
                            <div className="text-[11px] font-bold text-white">
                              {pass.startTimeLabel || '--:--'}
                            </div>
                          </div>
                          <div className="rounded-lg bg-zinc-950/85 px-2 py-1.5">
                            <div className="text-[9px] uppercase tracking-wide text-zinc-400">
                              Tempo Volta
                            </div>
                            <div className="text-[11px] font-bold text-[#FACC15]">
                              {pass.durationMs > 0
                                ? formatTelemetryClock(pass.durationMs, true)
                                : '--:--'}
                            </div>
                          </div>
                          <div className="rounded-lg bg-zinc-950/85 px-2 py-1.5">
                            <div className="text-[9px] uppercase tracking-wide text-zinc-400">
                              Vmáx
                            </div>
                            <div className="text-[11px] font-bold text-emerald-300">
                              {pass.maxSpeedKmh > 0 ? `${pass.maxSpeedKmh} km/h` : '-- km/h'}
                            </div>
                          </div>
                        </div>

                        {splitLabels.length > 0 && (
                          <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-[#CBD5E1] font-mono-tabular">
                            <span className="truncate">
                              Parciais: {splitLabels.join(' · ')}
                            </span>
                            <span className="shrink-0">{pass.distanceKm.toFixed(1)} km</span>
                          </div>
                        )}

                        <button
                          type="button"
                          disabled={isPassSelected}
                          onClick={() => {
                            if (activeTelemetryTrack && onSelectTelemetryPass) {
                              onSelectTelemetryPass(activeTelemetryTrack.id, pass.id);
                            }
                          }}
                          className={`mt-2.5 flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold transition ${
                            isPassSelected
                              ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 cursor-default'
                              : 'bg-[#DC2626] text-white hover:bg-[#B91C1C] shadow-sm shadow-[#DC2626]/25'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>
                            {isPassSelected ? 'Passada em Uso' : 'Usar esta Passada'}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">
                      Traçado Base de Referência
                    </span>
                    <span className="rounded-md bg-zinc-950 px-2 py-0.5 font-mono-tabular text-[10px] font-bold text-[#FACC15]">
                      {(activePassesList[0]?.distanceKm || activeStage?.distanceKm || 0).toFixed(2)} km
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-200/85">
                    Para velocidade real, exporte com passadas gravadas no PitStop-Sports.
                  </p>
                </div>
              )}
            </div>
          )}
        </AccordionSection>

        <AccordionSection
          id="sync"
          title="Alinhar Vídeo e Telemetria"
          subtitle={
            telemetrySync.isLocked
              ? `Travado (V ${telemetrySync.videoAnchorSec.toFixed(1)}s = GPS ${telemetrySync.telemetryAnchorSec.toFixed(1)}s)`
              : `${Math.round(liveTelemetrySample.speedKmh)} km/h · ${liveTelemetrySample.gTotal.toFixed(2)}G`
          }
          icon={<Gauge className="h-5 w-5" />}
          isOpen={curOpen === 'sync'}
          onToggle={(id) => toggleAccordion('pista', id)}
        >
          {renderSyncPanelBody()}
        </AccordionSection>

        {activeStage && (
          <AccordionSection
            id="detalhes"
            title="Detalhes da Especial & Elevação"
            subtitle={`${activeStage.distanceKm.toFixed(1)} km · D+ ${activeStage.elevationGain ?? '--'}m`}
            icon={<Mountain className="h-5 w-5" />}
            isOpen={curOpen === 'detalhes'}
            onToggle={(id) => toggleAccordion('pista', id)}
          >
            <div>
              <label className={LABEL_CLS}>Nome da Especial</label>
              <input
                type="text"
                value={activeStage.customName}
                onChange={(e) => onRenameStage(activeStage.id, e.target.value)}
                placeholder="Ex: SS1 — Serra das Antas"
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label className={LABEL_CLS}>Linha 1 — Extensão Oficial</label>
              <input
                type="text"
                value={activeStage.officialLengthLine}
                onChange={(e) =>
                  onUpdateStageDetails(activeStage.id, { officialLengthLine: e.target.value })
                }
                placeholder="Ex: EXTENSÃO OFICIAL: 9,6 km"
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label className={LABEL_CLS}>Linha 2 — Largadas / Horários</label>
              <input
                type="text"
                value={activeStage.scheduleLine}
                onChange={(e) =>
                  onUpdateStageDetails(activeStage.id, { scheduleLine: e.target.value })
                }
                placeholder="Ex: LARGADAS: SS1 11:45h • SS3 13:40h"
                className={INPUT_CLS}
              />
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-white/8 bg-zinc-950 p-2.5">
                <div className="text-xs text-[#CBD5E1]">Distância</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-bold text-white">
                  {activeStage.distanceKm.toFixed(2)} km
                </div>
              </div>
              <div className="rounded-xl border border-white/8 bg-zinc-950 p-2.5">
                <div className="text-xs text-[#CBD5E1]">Alt. Máx</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-bold text-white">
                  {activeStage.maxElevation !== null ? `${activeStage.maxElevation} m` : '...'}
                </div>
              </div>
              <div className="rounded-xl border border-white/8 bg-zinc-950 p-2.5">
                <div className="text-xs text-[#CBD5E1]">Ganho D+</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-bold text-white">
                  {activeStage.elevationGain !== null ? `+${activeStage.elevationGain} m` : '...'}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs text-[#CBD5E1]">
              <span>
                Elevação:{' '}
                {activeStage.elevationSource === 'open-meteo'
                  ? 'Open-Meteo API'
                  : activeStage.elevationSource === 'kml'
                  ? 'KML'
                  : activeStage.elevationSource === 'loading'
                  ? 'Carregando...'
                  : 'Estimada offline'}
              </span>
              <button
                type="button"
                onClick={() => onRefreshElevation(activeStage.id)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-950 px-3 font-semibold text-zinc-200 hover:text-white transition whitespace-nowrap"
              >
                <RefreshCw className="h-4 w-4 text-[#DC2626]" />
                <span>Atualizar</span>
              </button>
            </div>
          </AccordionSection>
        )}

        <AccordionSection
          id="fundo"
          title="Fundo da Exportação (Overlay Strava)"
          subtitle={
            state.media.backgroundMode === 'transparent'
              ? 'Fundo Transparente Ativo'
              : 'Vídeo / Foto Montado'
          }
          icon={<Grid className="h-5 w-5" />}
          isOpen={curOpen === 'fundo'}
          onToggle={(id) => toggleAccordion('pista', id)}
        >
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-950 p-1.5 border border-white/10">
            <button
              type="button"
              onClick={() => onUpdateMedia({ backgroundMode: 'media' })}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition whitespace-nowrap ${
                state.media.backgroundMode !== 'transparent'
                  ? 'bg-[#DC2626] text-white'
                  : 'text-[#CBD5E1] hover:text-white'
              }`}
            >
              <ImageIcon className="h-4 w-4 shrink-0" />
              <span>Vídeo Montado</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateMedia({ backgroundMode: 'transparent' })}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition whitespace-nowrap ${
                state.media.backgroundMode === 'transparent'
                  ? 'bg-[#DC2626] text-white'
                  : 'text-[#CBD5E1] hover:text-white'
              }`}
            >
              <Grid className="h-4 w-4 shrink-0" />
              <span>Transparente</span>
            </button>
          </div>

          {state.media.backgroundMode === 'transparent' && (
            <div className="space-y-3 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3">
              <p className="text-xs text-zinc-200 leading-relaxed">
                <strong>Foto PNG:</strong> Exporta {dims.width}×{dims.height} com fundo 100% transparente (canal Alfa).
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateMedia({ transparentVideoBg: 'chroma-green' })}
                  className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition whitespace-nowrap ${
                    state.media.transparentVideoBg === 'chroma-green'
                      ? 'border-emerald-400 bg-[#00B140]/25 text-white'
                      : 'border-white/10 bg-zinc-950 text-[#CBD5E1]'
                  }`}
                >
                  <span className="h-3 w-3 rounded-full bg-[#00B140] border border-white/50 shrink-0" />
                  <span>Verde Chroma</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateMedia({ transparentVideoBg: 'blend-black' })}
                  className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition whitespace-nowrap ${
                    state.media.transparentVideoBg === 'blend-black'
                      ? 'border-white bg-black text-white'
                      : 'border-white/10 bg-zinc-950 text-[#CBD5E1]'
                  }`}
                >
                  <span className="h-3 w-3 rounded-full bg-black border border-white/60 shrink-0" />
                  <span>Preto (Tela)</span>
                </button>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span>Duração do Vídeo Overlay</span>
                  <span className="font-mono-tabular font-bold text-white">
                    {state.durationSec}s
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {DURATION_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => onUpdateDuration(sec)}
                      className={`min-h-[40px] rounded-xl text-xs font-semibold font-mono-tabular transition ${
                        Math.round(state.durationSec) === sec
                          ? 'bg-[#DC2626] text-white'
                          : 'bg-zinc-900 text-zinc-300 border border-white/10'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </AccordionSection>

        <AccordionSection
          id="minimapa"
          title="Minimapa (Cor, Traçado & Neon)"
          subtitle={`${state.minimap.thickness}px · Brilho ${state.minimap.neonGlow}`}
          icon={<MapIcon className="h-5 w-5" />}
          isOpen={curOpen === 'minimapa'}
          onToggle={(id) => toggleAccordion('pista', id, 'minimap')}
          visibility={{
            visible: state.overlays.minimap.visible,
            onToggleVisible: () =>
              onUpdateOverlay('minimap', { visible: !state.overlays.minimap.visible }),
          }}
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-300">Cor do Traçado &amp; Ponto Neon</span>
              <span className="font-mono-tabular text-[#CBD5E1] uppercase">
                {state.minimap.color}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {MINIMAP_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onUpdateMinimap({ color: hex })}
                  aria-label={`Cor ${hex}`}
                  className={`h-9 w-9 rounded-full border-2 transition ${
                    state.minimap.color.toUpperCase() === hex.toUpperCase()
                      ? 'border-white scale-110'
                      : 'border-white/20 hover:scale-105'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
              <label className="ml-auto flex h-9 items-center gap-1.5 rounded-xl border border-white/12 bg-zinc-950 px-2.5 text-xs text-zinc-300 cursor-pointer">
                <span>Outra</span>
                <input
                  type="color"
                  value={state.minimap.color}
                  onChange={(e) => onUpdateMinimap({ color: e.target.value })}
                  className="h-5 w-5 cursor-pointer bg-transparent border-0 p-0"
                />
              </label>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-zinc-300 font-medium">Espessura da linha</span>
              <span className="font-mono-tabular text-zinc-100">{state.minimap.thickness} px</span>
            </div>
            <input
              type="range"
              min={3}
              max={18}
              step={1}
              value={state.minimap.thickness}
              onChange={(e) => onUpdateMinimap({ thickness: Number.parseInt(e.target.value, 10) })}
              className="studio-slider w-full"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-zinc-300 font-medium">Brilho Neon</span>
              <span className="font-mono-tabular text-zinc-100">{state.minimap.neonGlow}</span>
            </div>
            <input
              type="range"
              min={0}
              max={36}
              step={1}
              value={state.minimap.neonGlow}
              onChange={(e) => onUpdateMinimap({ neonGlow: Number.parseInt(e.target.value, 10) })}
              className="studio-slider w-full"
            />
          </div>

          <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-white/8 bg-zinc-950 px-3.5 py-2.5 cursor-pointer">
            <span className="text-xs text-zinc-200">
              Mostrar demais especiais ao fundo (20%)
            </span>
            <input
              type="checkbox"
              checked={state.minimap.showOtherStages}
              onChange={(e) => onUpdateMinimap({ showOtherStages: e.target.checked })}
              className="h-4 w-4 shrink-0 accent-[#DC2626] rounded"
            />
          </label>
        </AccordionSection>

        <AccordionSection
          id="minimapaTiming"
          title="Animação & Tempo do Minimapa"
          subtitle={`${(state.overlays.minimap.startTime ?? 0).toFixed(1)}s – ${(
            state.overlays.minimap.endTime ?? totalDuration
          ).toFixed(1)}s`}
          icon={<Clock className="h-5 w-5" />}
          isOpen={curOpen === 'minimapaTiming'}
          onToggle={(id) => toggleAccordion('pista', id, 'minimap')}
        >
          <AnimationAndTimingControls
            enterAnimation={state.overlays.minimap.enterAnimation}
            loopAnimation={state.overlays.minimap.loopAnimation}
            exitAnimation={state.overlays.minimap.exitAnimation}
            startTime={state.overlays.minimap.startTime}
            endTime={state.overlays.minimap.endTime}
            totalDuration={totalDuration}
            onChange={(patch) => onUpdateOverlay('minimap', patch)}
          />
        </AccordionSection>
      </div>
    );
  }

  // === TAB 2: MONTAR VÍDEO (SINGLE-OPEN ACCORDIONS; NO DUPLICATE AUDIO SLIDER) ===
  if (activeTab === 'midia') {
    const activeFilterMeta =
      VISUAL_FILTERS.find((f) => f.id === state.media.visualFilter) || VISUAL_FILTERS[0];
    const isTransparent = state.media.backgroundMode === 'transparent';
    const curOpen = openByTab.midia;

    return (
      <div className="space-y-4">
        <input
          ref={addClipInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onAddClips(e.target.files);
            }
            e.target.value = '';
          }}
        />
        <input
          ref={mediaInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onReplaceActiveClipMedia(f);
            e.target.value = '';
          }}
        />
        <input
          ref={splitSecondaryInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f && onUploadSplitSecondary) onUploadSplitSecondary(f);
            e.target.value = '';
          }}
        />

        {videoMenuMode && isTransparent && (
          <div className="space-y-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4">
            <div className="text-xs font-bold text-amber-300">
              Modo Fundo Transparente ativo
            </div>
            <button
              type="button"
              onClick={() => onUpdateMedia({ backgroundMode: 'media' })}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-xs font-bold text-white hover:bg-[#B91C1C] transition whitespace-nowrap"
            >
              <ImageIcon className="h-4 w-4" />
              <span>Ativar Vídeo / Foto</span>
            </button>
          </div>
        )}

        <AccordionSection
          id="clipes"
          title={`Clipes & Enquadramento (${state.clips.length})`}
          subtitle={activeClip ? `${activeClip.fileName} · ${totalDuration.toFixed(1)}s` : ''}
          icon={<Film className="h-5 w-5" />}
          isOpen={curOpen === 'clipes'}
          onToggle={(id) => toggleAccordion('midia', id)}
        >
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => addClipInputRef.current?.click()}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#DC2626] px-3 text-xs font-bold text-white hover:bg-[#B91C1C] transition whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Adicionar Clipe</span>
            </button>
            <button
              type="button"
              onClick={() => mediaInputRef.current?.click()}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-dashed border-zinc-700 bg-zinc-950 px-3 text-xs font-semibold text-zinc-100 hover:border-[#DC2626] transition whitespace-nowrap"
            >
              <Upload className="h-4 w-4 shrink-0 text-[#DC2626]" />
              <span>Trocar Atual</span>
            </button>
          </div>

          <div className="flex items-center justify-between text-xs text-[#CBD5E1]">
            <span className="truncate max-w-[190px]">
              Ativo: <strong className="text-zinc-200">{activeClip?.fileName || '—'}</strong>
            </span>
            <button
              type="button"
              onClick={onResetSampleMedia}
              className="font-semibold text-zinc-300 hover:text-white transition whitespace-nowrap"
            >
              Foto Padrão
            </button>
          </div>

          {activeClip && (
            <div className="space-y-3 border-t border-white/10 pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300">
                  {splitScreen.mode !== 'none' ? 'Zoom Metade 1' : 'Zoom'} ({activeClip.zoom.toFixed(2)}x) · arraste ou pinça
                </span>
                <button
                  type="button"
                  onClick={() => onCenterClip(activeClip.id)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-zinc-950 px-3 text-xs font-semibold text-zinc-200 hover:text-white transition whitespace-nowrap"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Centralizar</span>
                </button>
              </div>

              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={activeClip.zoom}
                onChange={(e) =>
                  onUpdateClip(
                    activeClip.id,
                    { zoom: Number.parseFloat(e.target.value) },
                    `zoom-${activeClip.id}`
                  )
                }
                className="studio-slider w-full"
              />

              {activeClip.type === 'image' && (
                <>
                  <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-white/8 bg-zinc-950/70 px-3.5 py-2 cursor-pointer">
                    <span className="text-xs text-zinc-200">
                      Efeito Ken Burns (movimento suave na foto)
                    </span>
                    <input
                      type="checkbox"
                      checked={activeClip.kenBurns}
                      onChange={(e) =>
                        onUpdateClip(activeClip.id, { kenBurns: e.target.checked })
                      }
                      className="h-4 w-4 accent-[#DC2626] rounded"
                    />
                  </label>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-300 font-medium">Duração desta foto</span>
                      <span className="font-mono-tabular font-bold text-white">
                        {getClipOutputDuration(activeClip).toFixed(1)}s
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {[3, 5, 10, 15, 30].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() =>
                            onUpdateClip(activeClip.id, { trimStart: 0, trimEnd: sec })
                          }
                          className={`min-h-[40px] rounded-xl text-xs font-semibold font-mono-tabular transition ${
                            Math.round(activeClip.trimEnd) === sec
                              ? 'bg-[#DC2626] text-white'
                              : 'bg-zinc-950 text-zinc-300 border border-white/10'
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </AccordionSection>

        <AccordionSection
          id="split"
          title="Modo Tela Dividida (2 Mídias)"
          subtitle={
            splitScreen.mode === 'none'
              ? 'Único (Tela Cheia)'
              : splitScreen.mode === 'top-bottom'
              ? 'Cima / Baixo (2 quadros)'
              : 'Lado a Lado (2 quadros)'
          }
          icon={<Columns2 className="h-5 w-5" />}
          isOpen={curOpen === 'split'}
          onToggle={(id) => toggleAccordion('midia', id)}
        >
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'none', label: 'Único', icon: <Square className="h-4 w-4" /> },
                { id: 'top-bottom', label: 'Cima / Baixo', icon: <Rows2 className="h-4 w-4" /> },
                { id: 'left-right', label: 'Lado a Lado', icon: <Columns2 className="h-4 w-4" /> },
              ] as Array<{ id: SplitScreenMode; label: string; icon: React.ReactNode }>
            ).map((opt) => {
              const active = splitScreen.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSplitScreen?.({ mode: opt.id })}
                  className={`flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition ${
                    active
                      ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                      : 'border-white/12 bg-zinc-950 text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  {opt.icon}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {splitScreen.mode !== 'none' && (
            <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-950/75 p-3">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-zinc-300 font-medium">Divisória entre quadros</span>
                  <span className="font-mono-tabular text-zinc-100">{splitScreen.dividerGap} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={16}
                  step={1}
                  value={splitScreen.dividerGap}
                  onChange={(e) =>
                    onUpdateSplitScreen?.(
                      { dividerGap: Number.parseInt(e.target.value, 10) },
                      'split-gap'
                    )
                  }
                  className="studio-slider w-full"
                />
              </div>

              <div className="space-y-2 border-t border-white/10 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">
                    2ª Mídia (Metade {splitScreen.mode === 'top-bottom' ? 'Inferior' : 'Direita'})
                  </span>
                  {splitScreen.secondaryMedia && (
                    <span className="rounded-md bg-zinc-900 px-2 py-0.5 text-[10px] font-bold uppercase text-[#FACC15]">
                      {splitScreen.secondaryMedia.type === 'video' ? 'Vídeo' : 'Foto'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => splitSecondaryInputRef.current?.click()}
                    className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-600 bg-zinc-900 px-3 text-xs font-semibold text-white hover:border-[#DC2626] transition whitespace-nowrap"
                  >
                    <Upload className="h-4 w-4 shrink-0 text-[#DC2626]" />
                    <span>
                      {splitScreen.secondaryMedia ? 'Trocar 2ª Mídia' : 'Enviar Foto ou Vídeo'}
                    </span>
                  </button>

                  {splitScreen.secondaryMedia && onRemoveSplitSecondary && (
                    <button
                      type="button"
                      onClick={onRemoveSplitSecondary}
                      aria-label="Remover 2ª mídia"
                      className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-white/12 bg-zinc-900 text-zinc-300 hover:border-[#DC2626] hover:text-[#DC2626] transition"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {splitScreen.secondaryMedia ? (
                  <div className="space-y-2.5 pt-1">
                    <div className="text-[11px] text-[#CBD5E1] truncate">
                      Arquivo: <strong className="text-white">{splitScreen.secondaryMedia.fileName}</strong>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-300">
                        Zoom Metade 2 ({splitScreen.secondaryMedia.zoom.toFixed(2)}x) · arraste na tela
                      </span>
                      <button
                        type="button"
                        onClick={() => onCenterSplitSecondary?.()}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-white/12 bg-zinc-900 px-2.5 text-xs font-semibold text-zinc-200 hover:text-white transition whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Centralizar</span>
                      </button>
                    </div>

                    <input
                      type="range"
                      min={1}
                      max={3}
                      step={0.05}
                      value={splitScreen.secondaryMedia.zoom}
                      onChange={(e) =>
                        onUpdateSplitSecondaryMedia?.(
                          { zoom: Number.parseFloat(e.target.value) },
                          'split-sec-zoom'
                        )
                      }
                      className="studio-slider w-full"
                    />

                    {splitScreen.secondaryMedia.type === 'video' && (
                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-zinc-300 font-medium">Volume da 2ª Mídia</span>
                          <span className="font-mono-tabular text-zinc-200">
                            {Math.round(splitScreen.secondaryMedia.volume * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={splitScreen.secondaryMedia.volume}
                          onChange={(e) =>
                            onUpdateSplitSecondaryMedia?.(
                              { volume: Number.parseFloat(e.target.value) },
                              'split-sec-vol'
                            )
                          }
                          className="studio-slider w-full"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-[11px] text-[#CBD5E1] leading-relaxed">
                    Combine 2 fotos ou 2 vídeos (ex: onboard + câmera externa) no mesmo quadro e arraste cada metade direto no preview.
                  </p>
                )}
              </div>
            </div>
          )}
        </AccordionSection>

        <AccordionSection
          id="filtros"
          title="Filtros & Presets Visuais"
          subtitle={activeFilterMeta.shortName}
          icon={<Sparkles className="h-5 w-5" />}
          isOpen={curOpen === 'filtros'}
          onToggle={(id) => toggleAccordion('midia', id)}
        >
          <div className="studio-scroll flex gap-2 overflow-x-auto pb-2">
            {VISUAL_FILTERS.map((preset) => {
              const isActive = state.media.visualFilter === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.name}
                  onClick={() => onUpdateMedia({ visualFilter: preset.id })}
                  className={`group flex w-[88px] shrink-0 flex-col items-center gap-1.5 rounded-xl p-1.5 transition ${
                    isActive
                      ? 'bg-[#DC2626]/15 ring-2 ring-[#DC2626]'
                      : 'bg-zinc-950 hover:bg-zinc-900 border border-white/10'
                  }`}
                >
                  <div className="relative h-14 w-full overflow-hidden rounded-lg bg-zinc-800">
                    {activeClip?.type === 'image' ? (
                      <img
                        src={activeClip.src}
                        alt={preset.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                        style={{ filter: preset.cssPreviewFilter }}
                      />
                    ) : (
                      <div
                        className="h-full w-full bg-gradient-to-br from-amber-500/70 via-zinc-700 to-zinc-900"
                        style={{ filter: preset.cssPreviewFilter }}
                      />
                    )}
                    {preset.tintOverlay && (
                      <div
                        className="pointer-events-none absolute inset-0"
                        style={{ background: preset.tintOverlay }}
                      />
                    )}
                  </div>
                  <span
                    className={`w-full truncate text-center text-xs font-medium ${
                      isActive ? 'text-white' : 'text-[#CBD5E1] group-hover:text-zinc-200'
                    }`}
                  >
                    {preset.shortName}
                  </span>
                </button>
              );
            })}
          </div>

          {state.media.visualFilter !== 'original' && (
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-zinc-300 font-medium">
                  Intensidade ({activeFilterMeta.name})
                </span>
                <span className="font-mono-tabular text-zinc-100">
                  {Math.round(state.media.filterIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={state.media.filterIntensity}
                onChange={(e) =>
                  onUpdateMedia(
                    { filterIntensity: Number.parseFloat(e.target.value) },
                    'filter-intensity'
                  )
                }
                className="studio-slider w-full"
              />
            </div>
          )}
        </AccordionSection>

        <AccordionSection
          id="luz"
          title="Luz, Contraste & Vinheta"
          subtitle={`Brilho ${Math.round(state.media.brightness * 100)}% · Contraste ${Math.round(
            state.media.contrast * 100
          )}% · Sat ${Math.round((state.media.saturation ?? 1) * 100)}%`}
          icon={<Sun className="h-5 w-5" />}
          isOpen={curOpen === 'luz'}
          onToggle={(id) => toggleAccordion('midia', id)}
        >
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-zinc-300 font-medium">Brilho</span>
              <span className="font-mono-tabular text-zinc-200">
                {Math.round(state.media.brightness * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={1.5}
              step={0.02}
              value={state.media.brightness}
              onChange={(e) =>
                onUpdateMedia({ brightness: Number.parseFloat(e.target.value) }, 'brightness')
              }
              className="studio-slider w-full"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-zinc-300 font-medium">Contraste</span>
              <span className="font-mono-tabular text-zinc-200">
                {Math.round(state.media.contrast * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={1.5}
              step={0.02}
              value={state.media.contrast}
              onChange={(e) =>
                onUpdateMedia({ contrast: Number.parseFloat(e.target.value) }, 'contrast')
              }
              className="studio-slider w-full"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-zinc-300 font-medium">Saturação</span>
              <span className="font-mono-tabular text-zinc-200">
                {Math.round((state.media.saturation ?? 1) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={1.5}
              step={0.02}
              value={state.media.saturation ?? 1}
              onChange={(e) =>
                onUpdateMedia({ saturation: Number.parseFloat(e.target.value) }, 'saturation')
              }
              className="studio-slider w-full"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-zinc-300 font-medium">Temperatura de Cor (Frio / Quente)</span>
              <span className="font-mono-tabular text-zinc-200">
                {(state.media.temperature ?? 0) === 0
                  ? 'Neutro'
                  : (state.media.temperature ?? 0) > 0
                  ? `Quente +${Math.round(state.media.temperature ?? 0)}`
                  : `Frio ${Math.round(state.media.temperature ?? 0)}`}
              </span>
            </div>
            <input
              type="range"
              min={-100}
              max={100}
              step={2}
              value={state.media.temperature ?? 0}
              onChange={(e) =>
                onUpdateMedia({ temperature: Number.parseFloat(e.target.value) }, 'temperature')
              }
              className="studio-slider w-full"
            />
            <div className="mt-1 flex justify-between text-[10px] font-medium text-zinc-400">
              <span>Frio (Azul)</span>
              <button
                type="button"
                onClick={() => onUpdateMedia({ temperature: 0 })}
                className="text-zinc-400 hover:text-white transition"
              >
                Neutro
              </button>
              <span>Quente (Dourado)</span>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-zinc-300 font-medium">Vinheta escura</span>
              <span className="font-mono-tabular text-zinc-200">
                {Math.round(state.media.vignette * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={state.media.vignette}
              onChange={(e) =>
                onUpdateMedia({ vignette: Number.parseFloat(e.target.value) }, 'vignette')
              }
              className="studio-slider w-full"
            />
          </div>
        </AccordionSection>

        <AccordionSection
          id="trilha"
          title="Áudio, Trilha & Filtro de Voz"
          subtitle={
            `${
              state.media.voiceFilter === 'voice-focus'
                ? 'Voz: Foco Máximo'
                : state.media.voiceFilter === 'balanced'
                ? 'Voz: Nítida + Motor'
                : 'Voz: Original'
            }${
              state.soundtrack?.src
                ? ` · ${state.soundtrack.fileName || 'Trilha'} (${
                    state.soundtrack.enabled ? `${Math.round(state.soundtrack.volume * 100)}%` : 'Mudo'
                  })`
                : ''
            }`
          }
          icon={<Music className="h-5 w-5" />}
          isOpen={curOpen === 'trilha'}
          onToggle={(id) => toggleAccordion('midia', id)}
        >
          <input
            ref={soundtrackInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f && onUploadSoundtrack) onUploadSoundtrack(f);
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => soundtrackInputRef.current?.click()}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-950 px-3 text-xs font-semibold text-zinc-100 hover:border-[#DC2626] transition whitespace-nowrap"
            >
              <Upload className="h-4 w-4 shrink-0 text-[#DC2626]" />
              <span>{state.soundtrack?.src ? 'Trocar Música' : 'Enviar Música (MP3 / WAV / M4A)'}</span>
            </button>

            {state.soundtrack?.src && onRemoveSoundtrack && (
              <button
                type="button"
                onClick={onRemoveSoundtrack}
                title="Remover trilha sonora"
                aria-label="Remover trilha sonora"
                className="flex h-[44px] w-[44px] items-center justify-center rounded-xl border border-white/12 bg-zinc-950 text-zinc-300 hover:border-[#DC2626] hover:text-[#DC2626] transition"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>

          {state.soundtrack?.src ? (
            <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-950/80 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-bold text-white">
                  {state.soundtrack.fileName || 'Trilha Sonora'}
                </span>
                {onUpdateSoundtrack && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSoundtrack({ enabled: !state.soundtrack?.enabled })
                    }
                    className={`min-h-[36px] rounded-lg px-2.5 text-xs font-bold transition whitespace-nowrap ${
                      state.soundtrack.enabled
                        ? 'bg-[#DC2626] text-white'
                        : 'border border-white/12 bg-zinc-900 text-[#CBD5E1]'
                    }`}
                  >
                    {state.soundtrack.enabled ? 'Ativa' : 'Mutada'}
                  </button>
                )}
              </div>

              {onUpdateSoundtrack && (
                <>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-zinc-300 font-medium">Volume da Trilha</span>
                      <span className="font-mono-tabular text-zinc-200">
                        {Math.round(state.soundtrack.volume * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={state.soundtrack.volume}
                      onChange={(e) =>
                        onUpdateSoundtrack(
                          { volume: Number.parseFloat(e.target.value) },
                          'soundtrack-vol'
                        )
                      }
                      className="studio-slider w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-zinc-300 font-medium">Início da Música (Corte)</span>
                      <span className="font-mono-tabular text-zinc-200">
                        {state.soundtrack.offsetSec.toFixed(1)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      step={0.5}
                      value={state.soundtrack.offsetSec}
                      onChange={(e) =>
                        onUpdateSoundtrack(
                          { offsetSec: Number.parseFloat(e.target.value) },
                          'soundtrack-offset'
                        )
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                </>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#CBD5E1] leading-relaxed">
              Envie um arquivo de áudio do seu celular ou computador para tocar em sincronia no preview e entrar na exportação MP4.
            </p>
          )}

          {/* GANHO DE VOLUME (50% A 200%) + MEDIDOR VU METER EM TEMPO REAL */}
          <div className="space-y-2.5 rounded-xl border border-white/10 bg-zinc-950/80 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Volume2 className="h-3.5 w-3.5 text-[#DC2626]" />
                <span>Ganho de Volume do Vídeo</span>
              </span>
              <div className="flex items-center gap-2">
                {Math.abs((state.media.audioGain ?? 1) - 1) > 0.02 && (
                  <button
                    type="button"
                    onClick={() => onUpdateMedia({ audioGain: 1 })}
                    className="rounded border border-white/15 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300 hover:text-white transition"
                  >
                    100%
                  </button>
                )}
                <span className="font-mono-tabular text-xs font-bold text-amber-300">
                  {Math.round((state.media.audioGain ?? 1) * 100)}%
                </span>
              </div>
            </div>
            <input
              type="range"
              min={0.5}
              max={2}
              step={0.05}
              value={state.media.audioGain ?? 1}
              onChange={(e) =>
                onUpdateMedia({ audioGain: Number.parseFloat(e.target.value) }, 'audio-gain')
              }
              className="studio-slider w-full"
            />
            <div className="flex justify-between text-[10px] font-mono-tabular text-zinc-400">
              <span>50% (Suave)</span>
              <span>100% (Original)</span>
              <span>200% (Amplificado)</span>
            </div>

            <LiveVuMeter active={curOpen === 'trilha' && (Boolean(isPlaying) || voiceTestSecLeft !== null)} />
          </div>

          {/* FILTRO DE VOZ & MOTOR (PROCESSADO NATIVAMENTE NO FFMPEG + PRÉVIA 5s WEB AUDIO) */}
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Mic className="h-3.5 w-3.5 text-[#DC2626]" />
                <span>Filtro de Voz da Cabine / Motor</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setVoiceTestError(null);
                  if (voiceTestSecLeft !== null) {
                    stopVoiceFilterPreview5s();
                    return;
                  }
                  const resolved = resolveClipAtTime(state.clips, currentTime);
                  const clip = resolved?.segment.clip || activeClip;
                  if (!clip || clip.type !== 'video' || !clip.src) {
                    setVoiceTestError('Importe um vídeo onboard para testar o filtro de voz.');
                    return;
                  }
                  if (isPlaying && onTogglePlay) {
                    onTogglePlay();
                  }
                  const sourceTimeSec = resolved ? resolved.sourceTime : clip.trimStart || 0;
                  void startVoiceFilterPreview5s({
                    videoSrc: clip.src,
                    sourceTimeSec,
                    playbackRate: clip.speed || 1,
                    volume: (clip.volume ?? 1) * (state.media.audioGain ?? 1),
                    voiceFilter: state.media.voiceFilter || 'original',
                    onTickSecondsLeft: setVoiceTestSecLeft,
                    onEnded: () => setVoiceTestSecLeft(null),
                    onError: (msg) => {
                      setVoiceTestSecLeft(null);
                      setVoiceTestError(msg);
                    },
                  });
                }}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-bold transition whitespace-nowrap ${
                  voiceTestSecLeft !== null
                    ? 'border-amber-400/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                    : 'border-white/15 bg-zinc-900 text-zinc-100 hover:border-[#DC2626] hover:bg-zinc-800'
                }`}
              >
                {voiceTestSecLeft !== null ? (
                  <>
                    <Square className="h-3 w-3 fill-current text-amber-300" />
                    <span>Parar Teste ({voiceTestSecLeft}s)</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5 text-[#DC2626]" />
                    <span>Testar Áudio (5s)</span>
                  </>
                )}
              </button>
            </div>

            {voiceTestError && (
              <p className="text-[11px] font-medium text-red-400">{voiceTestError}</p>
            )}

            <div className="grid grid-cols-1 gap-1.5">
              {(
                [
                  { id: 'original', label: 'Original', desc: 'Áudio original intacto sem alteração' },
                  {
                    id: 'balanced',
                    label: 'Voz Nítida + Motor Equilibrado',
                    desc: 'Destaca intercom/piloto mantendo ronco limpo',
                  },
                  {
                    id: 'voice-focus',
                    label: 'Foco Máximo na Voz',
                    desc: 'Reduz ruído grave de motor e vento para máxima clareza',
                  },
                ] as Array<{ id: AudioVoiceFilterId; label: string; desc: string }>
              ).map((opt) => {
                const active = (state.media.voiceFilter || 'original') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onUpdateMedia({ voiceFilter: opt.id });
                      updateActiveVoicePreviewFilter(opt.id);
                    }}
                    className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition ${
                      active
                        ? 'border-[#DC2626] bg-[#DC2626]/15 text-white'
                        : 'border-white/10 bg-zinc-950 text-zinc-300 hover:border-white/25 hover:text-white'
                    }`}
                  >
                    <span className="text-xs font-bold">{opt.label}</span>
                    <span className="text-[10px] text-zinc-400">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </AccordionSection>
      </div>
    );
  }

  // === TAB 3: CARDS (UNIFIED 2-COL QUICK GRID WITH ALL 17 CARDS VISIBLE + SINGLE INLINE EDITOR) ===
  if (activeTab === 'cards') {
    const rawOpen = openByTab.cards;
    const activeCardSection =
      rawOpen === 'eventWatermark' ? 'watermark' : rawOpen || 'hudFooter';
    const wm = state.eventWatermark;

    type QuickCardDef = {
      id: OverlayId;
      sectionId: string;
      label: string;
      icon: React.ReactNode;
      group: 'main' | 'hud' | 'tv';
    };

    const allQuickCards: QuickCardDef[] = [
      // Principais (7)
      {
        id: 'crewBadge',
        sectionId: 'crewBadge',
        label: 'Dupla / Carro',
        icon: <Users className="h-3.5 w-3.5 shrink-0" />,
        group: 'main',
      },
      {
        id: 'stageStats',
        sectionId: 'stageStats',
        label: 'KM / Especial',
        icon: <Clock className="h-3.5 w-3.5 shrink-0" />,
        group: 'main',
      },
      {
        id: 'minimap',
        sectionId: 'minimap',
        label: 'Minimapa GPS',
        icon: <MapIcon className="h-3.5 w-3.5 shrink-0" />,
        group: 'main',
      },
      {
        id: 'podiumSeal',
        sectionId: 'podiumSeal',
        label: 'Pódio / Troféu',
        icon: <Trophy className="h-3.5 w-3.5 shrink-0" />,
        group: 'main',
      },
      {
        id: 'eventHeader',
        sectionId: 'eventHeader',
        label: 'Cabeçalho',
        icon: <Award className="h-3.5 w-3.5 shrink-0" />,
        group: 'main',
      },
      {
        id: 'elevationChart',
        sectionId: 'elevationChart',
        label: 'Altimetria',
        icon: <Mountain className="h-3.5 w-3.5 shrink-0" />,
        group: 'main',
      },
      {
        id: 'eventWatermark',
        sectionId: 'watermark',
        label: "Marca d'Água",
        icon: <Stamp className="h-3.5 w-3.5 shrink-0" />,
        group: 'main',
      },
      // Telemetria HUD GoPro (4)
      {
        id: 'hudFooter',
        sectionId: 'hudFooter',
        label: 'Rodapé HUD',
        icon: <Activity className="h-3.5 w-3.5 shrink-0" />,
        group: 'hud',
      },
      {
        id: 'hudSpeedometer',
        sectionId: 'hudSpeedometer',
        label: 'Velocímetro',
        icon: <Gauge className="h-3.5 w-3.5 shrink-0" />,
        group: 'hud',
      },
      {
        id: 'hudGForce',
        sectionId: 'hudGForce',
        label: 'Força G',
        icon: <Activity className="h-3.5 w-3.5 shrink-0" />,
        group: 'hud',
      },
      {
        id: 'hudTimeDelta',
        sectionId: 'hudTimeDelta',
        label: 'Tempo & Delta',
        icon: <Timer className="h-3.5 w-3.5 shrink-0" />,
        group: 'hud',
      },
      // Transmissão Oficial TV WRC / BR (6)
      {
        id: 'interviewHeadline',
        sectionId: 'interviewHeadline',
        label: 'Manchete TV',
        icon: <Mic className="h-3.5 w-3.5 shrink-0" />,
        group: 'tv',
      },
      {
        id: 'gpsLocation',
        sectionId: 'gpsLocation',
        label: 'Local & GPS',
        icon: <MapPin className="h-3.5 w-3.5 shrink-0" />,
        group: 'tv',
      },
      {
        id: 'stageSchedule',
        sectionId: 'stageSchedule',
        label: 'Cronograma',
        icon: <CalendarClock className="h-3.5 w-3.5 shrink-0" />,
        group: 'tv',
      },
      {
        id: 'stageIntro',
        sectionId: 'stageIntro',
        label: 'Abertura WRC',
        icon: <Radio className="h-3.5 w-3.5 shrink-0" />,
        group: 'tv',
      },
      {
        id: 'broadcastBar',
        sectionId: 'broadcastBar',
        label: 'Barra TV WRC',
        icon: <LayoutTemplate className="h-3.5 w-3.5 shrink-0" />,
        group: 'tv',
      },
      {
        id: 'eventSummary',
        sectionId: 'eventSummary',
        label: 'Resumo da Prova',
        icon: <ListChecks className="h-3.5 w-3.5 shrink-0" />,
        group: 'tv',
      },
    ];

    const isCardVisible = (id: OverlayId) =>
      id === 'eventWatermark'
        ? wm.enabled && state.overlays.eventWatermark.visible
        : state.overlays[id].visible;

    const toggleCardVisibility = (card: QuickCardDef) => {
      const nextVis = !isCardVisible(card.id);
      if (card.id === 'eventWatermark') {
        onUpdateEventWatermark?.({ enabled: nextVis });
        onUpdateOverlay('eventWatermark', { visible: nextVis });
      } else {
        onUpdateOverlay(card.id, { visible: nextVis });
      }
      if (nextVis) {
        setOpenByTab((prev) => ({ ...prev, cards: card.sectionId }));
        onSelectElement({ kind: 'overlay', id: card.id });
      }
    };

    const focusCardEditor = (card: QuickCardDef) => {
      setOpenByTab((prev) => ({ ...prev, cards: card.sectionId }));
      onSelectElement({ kind: 'overlay', id: card.id });
    };

    const renderQuickCardTile = (card: QuickCardDef) => {
      const isVis = isCardVisible(card.id);
      const isEditing = activeCardSection === card.sectionId;
      return (
        <div
          key={card.id}
          className={`flex min-h-[40px] items-center rounded-xl border transition overflow-hidden ${
            isVis
              ? 'border-[#ef4444]/80 bg-[#ef4444]/15 text-white'
              : 'border-white/10 bg-zinc-950 text-[#CBD5E1] hover:border-white/25'
          } ${isEditing ? 'ring-1 ring-white/80' : ''}`}
        >
          <button
            type="button"
            onClick={() => toggleCardVisibility(card)}
            title={isVis ? `Desativar ${card.label}` : `Ativar e editar ${card.label}`}
            className="flex min-w-0 flex-1 items-center gap-1.5 px-2.5 py-2 text-left"
          >
            <span className={isVis ? 'text-[#ef4444]' : 'text-zinc-400'}>{card.icon}</span>
            <span className="truncate text-[11px] font-bold">{card.label}</span>
          </button>

          <button
            type="button"
            onClick={() => focusCardEditor(card)}
            title={`Editar ${card.label}`}
            aria-label={`Editar ${card.label}`}
            className={`flex h-9 w-8 shrink-0 items-center justify-center border-l transition ${
              isEditing
                ? 'border-[#ef4444]/50 bg-[#ef4444] text-white'
                : 'border-white/10 bg-zinc-900/70 text-[#CBD5E1] hover:text-white'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      );
    };

    const isSyncMode = activeCardSection === 'sync';
    const activeCardMeta =
      allQuickCards.find((c) => c.sectionId === activeCardSection) || allQuickCards[0];
    const activeCardVisible = isSyncMode ? telemetrySync.isLocked : isCardVisible(activeCardMeta.id);

    return (
      <div className="space-y-3">
        <input
          ref={logoInputRef}
          type="file"
          accept="image/png,image/webp,image/svg+xml"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onUploadLogo(f);
            e.target.value = '';
          }}
        />
        <input
          ref={watermarkInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f && onUploadEventWatermark) {
              onUploadEventWatermark(f);
            }
            e.target.value = '';
          }}
        />
        <input
          ref={sponsorLogoInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0 && onAddSponsorLogos) {
              onAddSponsorLogos(e.target.files);
            }
            e.target.value = '';
          }}
        />

        {/* UNIFIED QUICK CARDS & TV WRC GRID (ALL 17 CARDS VISIBLE AT ONCE) */}
        <div className="space-y-2.5 rounded-2xl border border-white/12 bg-[#111114] p-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-white">
                Exibição Rápida dos Cards
              </h3>
              <p className="text-[11px] text-[#CBD5E1]">
                Toque para ligar/desligar · engrenagem edita abaixo
              </p>
            </div>
            <span className="rounded-lg border border-white/10 bg-zinc-950 px-2 py-0.5 font-mono-tabular text-[11px] font-bold text-[#ef4444]">
              {allQuickCards.filter((c) => isCardVisible(c.id)).length}/{allQuickCards.length}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {allQuickCards.filter((c) => c.group === 'main').map(renderQuickCardTile)}
          </div>

          <div className="space-y-1.5 border-t border-white/10 pt-2">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-1.5">
                <Gauge className="h-3.5 w-3.5 text-[#ef4444]" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#CBD5E1]">
                  Telemetria HUD (GoPro)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setOpenByTab((prev) => ({ ...prev, cards: 'sync' }))}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold transition ${
                  telemetrySync.isLocked
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/15 bg-zinc-950 text-[#CBD5E1] hover:border-[#DC2626] hover:text-white'
                } ${isSyncMode ? 'ring-1 ring-white/80' : ''}`}
              >
                {telemetrySync.isLocked ? (
                  <Lock className="h-2.5 w-2.5 text-emerald-400" />
                ) : (
                  <Gauge className="h-2.5 w-2.5 text-[#ef4444]" />
                )}
                <span>Alinhar Vídeo/GPS</span>
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {allQuickCards.filter((c) => c.group === 'hud').map(renderQuickCardTile)}
            </div>
          </div>

          <div className="space-y-1.5 border-t border-white/10 pt-2">
            <div className="flex items-center gap-1.5 px-0.5">
              <Radio className="h-3.5 w-3.5 text-[#ef4444]" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#CBD5E1]">
                Transmissão Oficial TV (WRC / BR)
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {allQuickCards.filter((c) => c.group === 'tv').map(renderQuickCardTile)}
            </div>
          </div>
        </div>

        {/* COMPACT LAYOUT PRESET PICKER */}
        <div className="relative">
          <LayoutTemplate className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#ef4444]" />
          <select
            aria-label="Escolher Preset de Layout"
            value={activeLayoutPreset ?? ''}
            onChange={(e) => {
              const value = e.target.value as LayoutPresetId | '';
              if (value) onApplyLayoutPreset(value);
            }}
            className="w-full h-[40px] appearance-none rounded-xl border border-white/15 bg-[#111114] pl-9 pr-8 text-base md:text-xs font-semibold text-white hover:border-white/30 focus:border-[#ef4444] focus:outline-none transition cursor-pointer"
          >
            <option value="" disabled className="bg-zinc-950 text-slate-300">
              Aplicar Preset de Layout...
            </option>
            {LAYOUT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id} className="bg-zinc-950 text-white">
                {preset.name}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#CBD5E1]" />
        </div>

        {/* SINGLE ACTIVE CARD EDITOR */}
        <section className="rounded-2xl border border-[#ef4444]/55 bg-[#141418] overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#111114]/90 px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[#ef4444]">
                {isSyncMode ? <Gauge className="h-3.5 w-3.5 shrink-0" /> : activeCardMeta.icon}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold uppercase tracking-wide text-white truncate">
                  {isSyncMode ? 'Alinhar Vídeo e Telemetria' : `Editar: ${activeCardMeta.label}`}
                </div>
              </div>
            </div>

            {isSyncMode ? (
              <span
                className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold ${
                  telemetrySync.isLocked
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/15 bg-zinc-950 text-[#CBD5E1]'
                }`}
              >
                {telemetrySync.isLocked ? 'Travado' : 'Livre'}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => toggleCardVisibility(activeCardMeta)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-bold transition ${
                  activeCardVisible
                    ? 'border-[#ef4444] bg-[#ef4444]/20 text-white'
                    : 'border-white/15 bg-zinc-950 text-[#CBD5E1]'
                }`}
              >
                {activeCardVisible ? (
                  <>
                    <Eye className="h-3.5 w-3.5 text-[#ef4444]" />
                    <span>Ativo</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    <span>Oculto</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="p-3.5 space-y-3">
            {activeCardSection === 'sync' && renderSyncPanelBody()}
            {activeCardSection === 'eventHeader' && (
              <>
                <div>
                  <label className={LABEL_CLS}>Título do Evento</label>
                  <input
                    type="text"
                    value={state.eventHeader.title}
                    onChange={(e) => onUpdateEventHeader({ title: e.target.value })}
                    placeholder="Nome do Campeonato"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Subtítulo / Local</label>
                  <input
                    type="text"
                    value={state.eventHeader.subtitle}
                    onChange={(e) => onUpdateEventHeader({ subtitle: e.target.value })}
                    placeholder="Parque de Serviços · Etapa Oficial"
                    className={INPUT_CLS}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-zinc-950 px-3 text-xs font-semibold text-zinc-200 hover:border-[#DC2626] transition whitespace-nowrap"
                  >
                    <Award className="h-4 w-4 text-[#DC2626]" />
                    <span>{state.eventHeader.logoSrc ? 'Trocar Logo PNG' : 'Subir Logo PNG'}</span>
                  </button>
                  {state.eventHeader.logoSrc && (
                    <button
                      type="button"
                      onClick={() => onUpdateEventHeader({ logoSrc: null })}
                      aria-label="Remover logo"
                      className="h-[42px] w-[42px] inline-flex items-center justify-center rounded-xl border border-white/12 bg-zinc-950 text-[#CBD5E1] hover:text-white transition"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  <label className="inline-flex min-h-[42px] items-center gap-2 text-xs font-medium text-zinc-300 cursor-pointer px-2">
                    <input
                      type="checkbox"
                      checked={state.eventHeader.showLogo}
                      onChange={(e) => onUpdateEventHeader({ showLogo: e.target.checked })}
                      className="h-4 w-4 accent-[#DC2626] rounded"
                    />
                    <span>Logo</span>
                  </label>
                </div>
                <AnimationAndTimingControls
                  enterAnimation={state.overlays.eventHeader.enterAnimation}
                  loopAnimation={state.overlays.eventHeader.loopAnimation}
                  exitAnimation={state.overlays.eventHeader.exitAnimation}
                  startTime={state.overlays.eventHeader.startTime}
                  endTime={state.overlays.eventHeader.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateOverlay('eventHeader', patch)}
                />
              </>
            )}

            {activeCardSection === 'stageStats' && (
              <>
                {activeStage && (
                  <div>
                    <label className={LABEL_CLS}>Nome da Especial</label>
                    <input
                      type="text"
                      value={activeStage.customName}
                      onChange={(e) => onRenameStage(activeStage.id, e.target.value)}
                      placeholder="Ex: SS1 — Serra das Antas"
                      className={INPUT_CLS}
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={LABEL_CLS}>Tempo Oficial</label>
                    <input
                      type="text"
                      value={state.stageStats.officialTime}
                      onChange={(e) => onUpdateStageStats({ officialTime: e.target.value })}
                      placeholder="08:42.5"
                      className={`${INPUT_CLS} font-mono-tabular`}
                    />
                  </div>
                  <div>
                    <span className={LABEL_CLS}>Média Calculada</span>
                    <div className="flex h-[44px] items-center rounded-xl border border-white/8 bg-zinc-950/70 px-3 font-mono-tabular text-sm font-bold text-[#FACC15]">
                      {avgSpeed ? `${avgSpeed.toFixed(1)} km/h` : '-- km/h'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex min-h-[38px] items-center gap-2 text-xs font-medium text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={state.stageStats.showTime}
                      onChange={(e) => onUpdateStageStats({ showTime: e.target.checked })}
                      className="h-4 w-4 accent-[#DC2626] rounded"
                    />
                    <span>Exibir Tempo</span>
                  </label>
                  <label className="flex min-h-[38px] items-center gap-2 text-xs font-medium text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={state.stageStats.showAvgSpeed}
                      onChange={(e) => onUpdateStageStats({ showAvgSpeed: e.target.checked })}
                      className="h-4 w-4 accent-[#DC2626] rounded"
                    />
                    <span>Exibir Média</span>
                  </label>
                  <label className="col-span-2 flex min-h-[38px] items-center gap-2 rounded-xl border border-white/10 bg-zinc-950/70 px-2.5 text-xs font-medium text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(state.stageStats.showAltitude)}
                      onChange={(e) => onUpdateStageStats({ showAltitude: e.target.checked })}
                      className="h-4 w-4 accent-[#DC2626] rounded"
                    />
                    <span>Exibir Altitude (ALT • +D+)</span>
                  </label>
                </div>

                <AnimationAndTimingControls
                  enterAnimation={state.overlays.stageStats.enterAnimation}
                  loopAnimation={state.overlays.stageStats.loopAnimation}
                  exitAnimation={state.overlays.stageStats.exitAnimation}
                  startTime={state.overlays.stageStats.startTime}
                  endTime={state.overlays.stageStats.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateOverlay('stageStats', patch)}
                />
              </>
            )}

            {activeCardSection === 'minimap' && (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-300">Cor do Traçado &amp; Ponto Neon</span>
                    <span className="font-mono-tabular text-[#CBD5E1] uppercase">
                      {state.minimap.color}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {MINIMAP_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => onUpdateMinimap({ color: hex })}
                        aria-label={`Cor ${hex}`}
                        className={`h-8 w-8 rounded-full border-2 transition ${
                          state.minimap.color.toUpperCase() === hex.toUpperCase()
                            ? 'border-white scale-110'
                            : 'border-white/20 hover:scale-105'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                    <label className="ml-auto flex h-8 items-center gap-1.5 rounded-xl border border-white/12 bg-zinc-950 px-2 text-xs text-zinc-300 cursor-pointer">
                      <span>Outra</span>
                      <input
                        type="color"
                        value={state.minimap.color}
                        onChange={(e) => onUpdateMinimap({ color: e.target.value })}
                        className="h-4 w-4 cursor-pointer bg-transparent border-0 p-0"
                      />
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-zinc-300 font-medium">Espessura</span>
                      <span className="font-mono-tabular text-zinc-100">{state.minimap.thickness}px</span>
                    </div>
                    <input
                      type="range"
                      min={3}
                      max={18}
                      step={1}
                      value={state.minimap.thickness}
                      onChange={(e) =>
                        onUpdateMinimap({ thickness: Number.parseInt(e.target.value, 10) })
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-zinc-300 font-medium">Brilho Neon</span>
                      <span className="font-mono-tabular text-zinc-100">{state.minimap.neonGlow}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={36}
                      step={1}
                      value={state.minimap.neonGlow}
                      onChange={(e) =>
                        onUpdateMinimap({ neonGlow: Number.parseInt(e.target.value, 10) })
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                </div>

                <label className="flex min-h-[40px] items-center justify-between gap-3 rounded-xl border border-white/8 bg-zinc-950 px-3 py-2 cursor-pointer">
                  <span className="text-xs text-zinc-200">
                    Mostrar demais especiais ao fundo (20%)
                  </span>
                  <input
                    type="checkbox"
                    checked={state.minimap.showOtherStages}
                    onChange={(e) => onUpdateMinimap({ showOtherStages: e.target.checked })}
                    className="h-4 w-4 shrink-0 accent-[#DC2626] rounded"
                  />
                </label>

                <AnimationAndTimingControls
                  enterAnimation={state.overlays.minimap.enterAnimation}
                  loopAnimation={state.overlays.minimap.loopAnimation}
                  exitAnimation={state.overlays.minimap.exitAnimation}
                  startTime={state.overlays.minimap.startTime}
                  endTime={state.overlays.minimap.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateOverlay('minimap', patch)}
                />
              </>
            )}

            {activeCardSection === 'crewBadge' && (
              <>
                <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-zinc-950/75 p-2.5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <span className="font-mono-tabular text-[#FACC15]">
                        #{state.crewBadge.carNumber}
                      </span>
                      <SteeringWheelSvg className="h-3.5 w-3.5 shrink-0" />
                      <FlagSvg flag={state.crewBadge.flag} className="h-3.5 w-5 shrink-0" />
                      <span className="truncate">{state.crewBadge.driver}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-zinc-300">
                      <StopwatchSvg className="h-3.5 w-3.5 shrink-0" />
                      <FlagSvg
                        flag={state.crewBadge.coDriverFlag}
                        className="h-3.5 w-5 shrink-0"
                      />
                      <span className="truncate">{state.crewBadge.coDriver}</span>
                      <CarBrandSvg
                        brand={state.crewBadge.carBrand}
                        className="h-3.5 w-3.5 shrink-0 ml-auto"
                      />
                    </div>
                  </div>
                  {onNavigateHome && (
                    <button
                      type="button"
                      onClick={onNavigateHome}
                      className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-2.5 text-xs font-semibold text-white hover:border-[#DC2626] transition whitespace-nowrap"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-[#DC2626]" />
                      <span>Editar Dupla</span>
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <span className={LABEL_CLS}>Modo de Exibição</span>
                  <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-zinc-950 p-1">
                    {(
                      [
                        { id: 'both', label: 'Dupla' },
                        { id: 'driver', label: 'Só Piloto' },
                        { id: 'coDriver', label: 'Navegador' },
                      ] as Array<{ id: CrewDisplayMode; label: string }>
                    ).map((modeOpt) => {
                      const active = (state.crewBadge.displayMode || 'both') === modeOpt.id;
                      return (
                        <button
                          key={modeOpt.id}
                          type="button"
                          onClick={() => onUpdateCrewBadge({ displayMode: modeOpt.id })}
                          className={`min-h-[38px] rounded-lg px-2 text-xs font-semibold transition whitespace-nowrap ${
                            active ? 'bg-[#DC2626] text-white' : 'text-[#CBD5E1] hover:text-zinc-200'
                          }`}
                        >
                          {modeOpt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className={LABEL_CLS}>Modelo Visual (4 Estilos)</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'classic', title: '1. Rally Clássico', sub: 'Placa esq + nomes' },
                        { id: 'wrc-strip', title: '2. Faixa WRC TV', sub: '// Nome / Logo' },
                        { id: 'footer-bar', title: '3. Barra Rodapé', sub: '1 linha compacta' },
                        { id: 'vertical-sport', title: '4. Vertical Sport', sub: 'Nº topo + logo' },
                      ] as Array<{ id: CrewBadgeVisualStyle; title: string; sub: string }>
                    ).map((styleOpt) => {
                      const active = (state.crewBadge.visualStyle || 'classic') === styleOpt.id;
                      return (
                        <button
                          key={styleOpt.id}
                          type="button"
                          onClick={() => onUpdateCrewBadge({ visualStyle: styleOpt.id })}
                          className={`min-h-[48px] rounded-xl border px-2.5 py-1.5 text-left transition ${
                            active
                              ? 'border-[#DC2626] bg-[#DC2626]/15 text-white'
                              : 'border-white/10 bg-zinc-950 text-zinc-300 hover:border-white/25'
                          }`}
                        >
                          <div className="text-xs font-bold leading-tight">{styleOpt.title}</div>
                          <div className="mt-0.5 text-[10px] text-[#CBD5E1] leading-tight">
                            {styleOpt.sub}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <AnimationAndTimingControls
                  enterAnimation={state.overlays.crewBadge.enterAnimation}
                  loopAnimation={state.overlays.crewBadge.loopAnimation}
                  exitAnimation={state.overlays.crewBadge.exitAnimation}
                  startTime={state.overlays.crewBadge.startTime}
                  endTime={state.overlays.crewBadge.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateOverlay('crewBadge', patch)}
                />
              </>
            )}

            {activeCardSection === 'podiumSeal' && (
              <>
                <div className="space-y-1.5">
                  <span className={LABEL_CLS}>Colocação / Troféu</span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { label: '1º Ouro', val: '1º', color: 'text-[#FACC15]' },
                      { label: '2º Prata', val: '2º', color: 'text-[#E2E8F0]' },
                      { label: '3º Bronze', val: '3º', color: 'text-[#D97706]' },
                    ].map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => {
                          onUpdateCrewBadge({ placement: opt.val });
                          if (!state.overlays.podiumSeal.visible) {
                            onUpdateOverlay('podiumSeal', { visible: true });
                          }
                        }}
                        className={`min-h-[40px] rounded-xl text-xs font-bold transition whitespace-nowrap ${
                          state.crewBadge.placement === opt.val
                            ? 'bg-zinc-800 border border-[#DC2626] text-white'
                            : 'bg-zinc-950 border border-white/10 text-zinc-300'
                        } ${opt.color}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <input
                      type="text"
                      value={state.crewBadge.placement}
                      onChange={(e) => onUpdateCrewBadge({ placement: e.target.value })}
                      placeholder="4º..."
                      aria-label="Colocação livre"
                      className="h-[40px] rounded-xl border border-white/12 bg-zinc-950 px-2 text-center text-base md:text-xs font-semibold text-white focus:border-[#DC2626] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className={LABEL_CLS}>Rótulo do Selo</label>
                  <input
                    type="text"
                    value={state.crewBadge.podiumLabel ?? 'PÓDIO'}
                    onChange={(e) => onUpdateCrewBadge({ podiumLabel: e.target.value })}
                    placeholder="PÓDIO"
                    className={INPUT_CLS}
                  />
                </div>

                <AnimationAndTimingControls
                  enterAnimation={state.overlays.podiumSeal.enterAnimation}
                  loopAnimation={state.overlays.podiumSeal.loopAnimation}
                  exitAnimation={state.overlays.podiumSeal.exitAnimation}
                  startTime={state.overlays.podiumSeal.startTime}
                  endTime={state.overlays.podiumSeal.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateOverlay('podiumSeal', patch)}
                />
              </>
            )}

            {activeCardSection === 'elevationChart' && (
              <AnimationAndTimingControls
                enterAnimation={state.overlays.elevationChart.enterAnimation}
                loopAnimation={state.overlays.elevationChart.loopAnimation}
                exitAnimation={state.overlays.elevationChart.exitAnimation}
                startTime={state.overlays.elevationChart.startTime}
                endTime={state.overlays.elevationChart.endTime}
                totalDuration={totalDuration}
                onChange={(patch) => onUpdateOverlay('elevationChart', patch)}
              />
            )}

            {activeCardSection === 'interviewHeadline' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const isTw = state.overlays.interviewHeadline.enterAnimation === 'typewriter';
                    onUpdateOverlay('interviewHeadline', {
                      enterAnimation: isTw ? 'slide' : 'typewriter',
                      visible: true,
                    });
                  }}
                  className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left transition ${
                    state.overlays.interviewHeadline.enterAnimation === 'typewriter'
                      ? 'border-[#DC2626] bg-[#DC2626]/15 text-white'
                      : 'border-white/10 bg-zinc-950 text-zinc-300 hover:border-white/25'
                  }`}
                >
                  <span className="text-xs font-bold">Efeito Máquina de Escrever</span>
                  <span className="text-xs font-bold text-[#FACC15]">
                    {state.overlays.interviewHeadline.enterAnimation === 'typewriter'
                      ? 'Ativo'
                      : 'Desligado'}
                  </span>
                </button>

                <div className="flex flex-wrap gap-1.5">
                  {['ENTREVISTA', 'BASTIDORES', 'VELOCIDADE', 'AO VIVO'].map((presetTag) => (
                    <button
                      key={presetTag}
                      type="button"
                      onClick={() => onUpdateInterviewHeadline({ tag: presetTag })}
                      className={`min-h-[36px] rounded-xl border px-2.5 text-xs font-bold uppercase transition whitespace-nowrap ${
                        state.interviewHeadline.tag.toUpperCase() === presetTag
                          ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                          : 'border-white/10 bg-zinc-950 text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      {presetTag}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-5 gap-2">
                  <div className="col-span-3">
                    <label className={LABEL_CLS}>Aba Superior</label>
                    <input
                      type="text"
                      value={state.interviewHeadline.tag}
                      onChange={(e) => onUpdateInterviewHeadline({ tag: e.target.value })}
                      placeholder="ENTREVISTA"
                      className={`${INPUT_CLS} uppercase font-bold`}
                    />
                  </div>
                  <div className="col-span-2">
                    <label className={LABEL_CLS}>Cor da Aba</label>
                    <div className="flex h-[44px] items-center justify-between gap-1 rounded-xl border border-white/12 bg-zinc-950 px-2">
                      {['#DC2626', '#FACC15', '#2563EB', '#16A34A'].map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => onUpdateInterviewHeadline({ tagColor: hex })}
                          aria-label={`Cor aba ${hex}`}
                          className={`h-6 w-6 rounded-full border transition shrink-0 ${
                            state.interviewHeadline.tagColor.toUpperCase() === hex
                              ? 'border-white scale-110'
                              : 'border-white/20'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className={LABEL_CLS}>Texto da Manchete (Faixa Branca)</label>
                  <textarea
                    rows={2}
                    value={state.interviewHeadline.headline}
                    onChange={(e) => onUpdateInterviewHeadline({ headline: e.target.value })}
                    placeholder="PILOTO ANDERSON GRAEFF PROJETA PRÓXIMA ESPECIAL"
                    className="w-full min-h-[60px] rounded-xl border border-white/12 bg-zinc-950 px-3 py-2 text-base md:text-sm font-semibold text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none resize-none"
                  />
                </div>

                <AnimationAndTimingControls
                  enterAnimation={state.overlays.interviewHeadline.enterAnimation}
                  loopAnimation={state.overlays.interviewHeadline.loopAnimation}
                  exitAnimation={state.overlays.interviewHeadline.exitAnimation}
                  startTime={state.overlays.interviewHeadline.startTime}
                  endTime={state.overlays.interviewHeadline.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateOverlay('interviewHeadline', patch)}
                />
              </>
            )}

            {activeCardSection === 'gpsLocation' && (
              <>
                <div>
                  <label className={LABEL_CLS}>Título do Local</label>
                  <input
                    type="text"
                    value={state.gpsLocation.title}
                    onChange={(e) => onUpdateGpsLocation({ title: e.target.value })}
                    placeholder="SHAKEDOWN / PARQUE DE SERVIÇOS"
                    className={INPUT_CLS}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={LABEL_CLS}>Coordenadas / Cidade</label>
                    <input
                      type="text"
                      value={state.gpsLocation.coordsOrCity}
                      onChange={(e) => onUpdateGpsLocation({ coordsOrCity: e.target.value })}
                      placeholder={'27°37\'15.8"S 52°22\'51.3"W'}
                      className={`${INPUT_CLS} font-mono-tabular`}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Dia / Turno</label>
                    <input
                      type="text"
                      value={state.gpsLocation.dayShift}
                      onChange={(e) => onUpdateGpsLocation({ dayShift: e.target.value })}
                      placeholder="SEXTA-FEIRA · MANHÃ"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
                <AnimationAndTimingControls
                  enterAnimation={state.overlays.gpsLocation.enterAnimation}
                  loopAnimation={state.overlays.gpsLocation.loopAnimation}
                  exitAnimation={state.overlays.gpsLocation.exitAnimation}
                  startTime={state.overlays.gpsLocation.startTime}
                  endTime={state.overlays.gpsLocation.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateOverlay('gpsLocation', patch)}
                />
              </>
            )}

            {activeCardSection === 'stageSchedule' && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className={LABEL_CLS}>Cabeçalho</label>
                    <input
                      type="text"
                      value={state.stageSchedule.headerLabel}
                      onChange={(e) => onUpdateStageSchedule({ headerLabel: e.target.value })}
                      placeholder="CRONOGRAMA"
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Máx. linhas</label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={state.stageSchedule.maxItems}
                      onChange={(e) =>
                        onUpdateStageSchedule({
                          maxItems: Math.max(1, Math.min(10, Number(e.target.value) || 6)),
                        })
                      }
                      className={`${INPUT_CLS} font-mono-tabular`}
                    />
                  </div>
                </div>
                <AnimationAndTimingControls
                  enterAnimation={state.overlays.stageSchedule.enterAnimation}
                  loopAnimation={state.overlays.stageSchedule.loopAnimation}
                  exitAnimation={state.overlays.stageSchedule.exitAnimation}
                  startTime={state.overlays.stageSchedule.startTime}
                  endTime={state.overlays.stageSchedule.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateOverlay('stageSchedule', patch)}
                />
              </>
            )}

            {activeCardSection === 'stageIntro' && (
              <>
                <div>
                  <label className={LABEL_CLS}>Faixa Vermelha Topo</label>
                  <input
                    type="text"
                    value={state.stageIntro.topBannerText}
                    onChange={(e) => onUpdateStageIntro({ topBannerText: e.target.value })}
                    placeholder="Data / Prova"
                    className={INPUT_CLS}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={LABEL_CLS}>Extensão (Km)</label>
                    <input
                      type="text"
                      value={state.stageIntro.lengthBadgeText}
                      onChange={(e) => onUpdateStageIntro({ lengthBadgeText: e.target.value })}
                      placeholder="Auto se vazio"
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Passagens</label>
                    <input
                      type="text"
                      value={state.stageIntro.passCountText}
                      onChange={(e) => onUpdateStageIntro({ passCountText: e.target.value })}
                      placeholder="2 PASSAGENS"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
                <AnimationAndTimingControls
                  enterAnimation={state.overlays.stageIntro.enterAnimation}
                  loopAnimation={state.overlays.stageIntro.loopAnimation}
                  exitAnimation={state.overlays.stageIntro.exitAnimation}
                  startTime={state.overlays.stageIntro.startTime}
                  endTime={state.overlays.stageIntro.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateOverlay('stageIntro', patch)}
                />
              </>
            )}

            {activeCardSection === 'broadcastBar' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateBroadcastBar({ rightMetricMode: 'time' })}
                    className={`min-h-[40px] rounded-xl border text-xs font-semibold transition whitespace-nowrap ${
                      state.broadcastBar.rightMetricMode === 'time'
                        ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                        : 'border-white/10 bg-zinc-950 text-[#CBD5E1]'
                    }`}
                  >
                    Mostrar Tempo
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateBroadcastBar({ rightMetricMode: 'distance' })}
                    className={`min-h-[40px] rounded-xl border text-xs font-semibold transition whitespace-nowrap ${
                      state.broadcastBar.rightMetricMode === 'distance'
                        ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                        : 'border-white/10 bg-zinc-950 text-[#CBD5E1]'
                    }`}
                  >
                    Mostrar Distância
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-zinc-300">Cor bloco direito:</span>
                  {['#DC2626', '#FACC15', '#2563EB', '#16A34A'].map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => onUpdateBroadcastBar({ rightBlockColor: hex })}
                      aria-label={`Cor bloco ${hex}`}
                      className={`h-7 w-7 rounded-full border-2 transition ${
                        state.broadcastBar.rightBlockColor.toUpperCase() === hex
                          ? 'border-white scale-110'
                          : 'border-white/20'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                <AnimationAndTimingControls
                  enterAnimation={state.overlays.broadcastBar.enterAnimation}
                  loopAnimation={state.overlays.broadcastBar.loopAnimation}
                  exitAnimation={state.overlays.broadcastBar.exitAnimation}
                  startTime={state.overlays.broadcastBar.startTime}
                  endTime={state.overlays.broadcastBar.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateOverlay('broadcastBar', patch)}
                />
              </>
            )}

            {activeCardSection === 'eventSummary' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={LABEL_CLS}>Título do Evento</label>
                    <input
                      type="text"
                      value={state.eventSummary.eventName}
                      onChange={(e) => onUpdateEventSummary?.({ eventName: e.target.value })}
                      placeholder="3º RALLY INTEGRAÇÃO"
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Selo Topo</label>
                    <input
                      type="text"
                      value={state.eventSummary.badgeLabel}
                      onChange={(e) => onUpdateEventSummary?.({ badgeLabel: e.target.value })}
                      placeholder="CRONOGRAMA & ESPECIAIS"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label className="flex min-h-[38px] flex-1 items-center gap-2 rounded-xl border border-white/10 bg-zinc-950/70 px-2.5 text-xs font-medium text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={state.eventSummary.showMiniTracks !== false}
                      onChange={(e) =>
                        onUpdateEventSummary?.({ showMiniTracks: e.target.checked })
                      }
                      className="h-4 w-4 accent-[#ef4444] rounded"
                    />
                    <span>Mini traçados KML</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      const synced = buildEventSummaryFromStages(
                        state.eventHeader.title,
                        state.stages
                      );
                      onUpdateEventSummary?.({
                        ...synced,
                        showMiniTracks: state.eventSummary.showMiniTracks,
                      });
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-3 text-xs font-semibold text-white hover:border-[#ef4444] transition whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-[#ef4444]" />
                    <span>Sincronizar KML</span>
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className={LABEL_CLS}>
                      Especiais da Etapa ({state.eventSummary.stages.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const nextIdx = state.eventSummary.stages.length + 1;
                        const newItem: EventSummaryStageItem = {
                          id: `sum-custom-${Date.now()}`,
                          codeLabel: `SS${nextIdx}`,
                          name: `Especial ${nextIdx}`,
                          distanceKm: 10.0,
                          timesText: '10:00',
                          passCount: 1,
                        };
                        const nextStages = [...state.eventSummary.stages, newItem];
                        const totals = recalculateEventSummaryTotals(nextStages);
                        onUpdateEventSummary?.({ stages: nextStages, ...totals });
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/15 bg-zinc-900 px-2 text-[11px] font-bold text-white hover:border-[#ef4444] transition"
                    >
                      <Plus className="h-3 w-3 text-[#ef4444]" />
                      <span>Especial</span>
                    </button>
                  </div>

                  {state.eventSummary.stages.map((item, idx) => {
                    const updateItem = (patch: Partial<EventSummaryStageItem>) => {
                      const nextStages = state.eventSummary.stages.map((st) =>
                        st.id === item.id ? { ...st, ...patch } : st
                      );
                      const totals = recalculateEventSummaryTotals(nextStages);
                      onUpdateEventSummary?.({ stages: nextStages, ...totals });
                    };

                    return (
                      <div
                        key={item.id}
                        className="space-y-1.5 rounded-xl border border-white/10 bg-zinc-950/75 p-2.5"
                      >
                        <div className="grid grid-cols-12 gap-1.5">
                          <input
                            type="text"
                            aria-label={`Código especial ${idx + 1}`}
                            value={item.codeLabel}
                            onChange={(e) => updateItem({ codeLabel: e.target.value })}
                            placeholder="SS1/3/5"
                            className="col-span-4 h-9 rounded-lg border border-white/12 bg-zinc-900 px-2 text-base md:text-xs font-bold text-[#FACC15] focus:border-[#ef4444] focus:outline-none"
                          />
                          <input
                            type="text"
                            aria-label={`Nome especial ${idx + 1}`}
                            value={item.name}
                            onChange={(e) => updateItem({ name: e.target.value })}
                            placeholder="Nome da especial"
                            className="col-span-7 h-9 rounded-lg border border-white/12 bg-zinc-900 px-2 text-base md:text-xs font-semibold text-white focus:border-[#ef4444] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={state.eventSummary.stages.length <= 1}
                            onClick={() => {
                              const nextStages = state.eventSummary.stages.filter(
                                (st) => st.id !== item.id
                              );
                              const totals = recalculateEventSummaryTotals(nextStages);
                              onUpdateEventSummary?.({ stages: nextStages, ...totals });
                            }}
                            aria-label="Remover especial"
                            className="col-span-1 flex h-9 items-center justify-center rounded-lg border border-white/10 bg-zinc-900 text-[#CBD5E1] hover:text-[#ef4444] disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-12 gap-1.5">
                          <input
                            type="text"
                            aria-label={`Horários especial ${idx + 1}`}
                            value={item.timesText}
                            onChange={(e) => updateItem({ timesText: e.target.value })}
                            placeholder="11:45 • 13:40 • 15:35"
                            className="col-span-6 h-9 rounded-lg border border-white/12 bg-zinc-900 px-2 font-mono-tabular text-base md:text-xs text-white focus:border-[#ef4444] focus:outline-none"
                          />
                          <label className="col-span-3 flex h-9 items-center justify-between gap-1 rounded-lg border border-white/12 bg-zinc-900 px-2 text-[11px] text-[#CBD5E1]">
                            <span>Km</span>
                            <input
                              type="number"
                              min={0}
                              step={0.1}
                              value={item.distanceKm}
                              onChange={(e) =>
                                updateItem({
                                  distanceKm: Math.max(0, Number.parseFloat(e.target.value) || 0),
                                })
                              }
                              className="w-11 bg-transparent text-right font-mono-tabular text-base md:text-xs font-bold text-white focus:outline-none"
                            />
                          </label>
                          <label className="col-span-3 flex h-9 items-center justify-between gap-1 rounded-lg border border-white/12 bg-zinc-900 px-2 text-[11px] text-[#CBD5E1]">
                            <span>Pass</span>
                            <input
                              type="number"
                              min={1}
                              max={20}
                              step={1}
                              value={item.passCount}
                              onChange={(e) =>
                                updateItem({
                                  passCount: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                                })
                              }
                              className="w-8 bg-transparent text-right font-mono-tabular text-base md:text-xs font-bold text-[#FACC15] focus:outline-none"
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between rounded-xl border border-[#ef4444]/35 bg-[#ef4444]/10 px-3 py-2 font-mono-tabular text-xs font-extrabold text-white">
                  <span>TOTAL: {state.eventSummary.totalStagesCount} ESPECIAIS</span>
                  <span className="text-[#FACC15]">
                    {state.eventSummary.totalTimedKm.toFixed(1).replace('.', ',')} KM CRONOMETRADOS
                  </span>
                </div>

                <AnimationAndTimingControls
                  enterAnimation={state.overlays.eventSummary.enterAnimation}
                  loopAnimation={state.overlays.eventSummary.loopAnimation}
                  exitAnimation={state.overlays.eventSummary.exitAnimation}
                  startTime={state.overlays.eventSummary.startTime}
                  endTime={state.overlays.eventSummary.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateOverlay('eventSummary', patch)}
                />
              </>
            )}

            {(activeCardSection === 'hudFooter' ||
              activeCardSection === 'hudSpeedometer' ||
              activeCardSection === 'hudGForce' ||
              activeCardSection === 'hudTimeDelta') && (() => {
              const hudId = activeCardSection as
                | 'hudFooter'
                | 'hudSpeedometer'
                | 'hudGForce'
                | 'hudTimeDelta';
              const hudOv = state.overlays[hudId];
              return (
                <>
                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/10 bg-zinc-950/90 p-2.5 text-center">
                    <div>
                      <div className="text-[10px] font-semibold uppercase text-[#CBD5E1]">
                        Velocidade
                      </div>
                      <div className="font-mono-tabular text-sm font-extrabold text-white">
                        {Math.round(liveTelemetrySample.speedKmh)} km/h
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold uppercase text-[#CBD5E1]">
                        Força G
                      </div>
                      <div className="font-mono-tabular text-sm font-extrabold text-[#FACC15]">
                        {liveTelemetrySample.gTotal.toFixed(2)}G
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold uppercase text-[#CBD5E1]">
                        {liveTelemetrySample.hasRealTelemetry ? '.JSON Real' : 'Estimado'}
                      </div>
                      <div className="font-mono-tabular text-sm font-extrabold text-emerald-300">
                        {liveTelemetrySample.deltaText}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateOverlay(hudId, { bgStyle: 'clean' })}
                      className={`min-h-[38px] rounded-xl border px-2 text-xs font-semibold transition ${
                        hudOv.bgStyle === 'clean'
                          ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                          : 'border-white/12 bg-zinc-950 text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      Transparente
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateOverlay(hudId, { bgStyle: 'card' })}
                      className={`min-h-[38px] rounded-xl border px-2 text-xs font-semibold transition ${
                        hudOv.bgStyle === 'card'
                          ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                          : 'border-white/12 bg-zinc-950 text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      Card Escuro
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateOverlay(hudId, {
                            scale: Math.max(0.6, Number((hudOv.scale - 0.1).toFixed(2))),
                          })
                        }
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/12 bg-zinc-950 text-sm font-bold text-white hover:border-[#DC2626]"
                        aria-label="Diminuir tamanho"
                      >
                        −
                      </button>
                      <span className="w-12 text-center font-mono-tabular text-xs font-bold text-white">
                        {Math.round(hudOv.scale * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateOverlay(hudId, {
                            scale: Math.min(1.8, Number((hudOv.scale + 0.1).toFixed(2))),
                          })
                        }
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/12 bg-zinc-950 text-sm font-bold text-white hover:border-[#DC2626]"
                        aria-label="Aumentar tamanho"
                      >
                        +
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onUpdateOverlay(hudId, { x: 0.5 })}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/12 bg-zinc-950 px-3 text-xs font-semibold text-white hover:border-[#DC2626]"
                    >
                      <AlignCenter className="h-3.5 w-3.5 text-[#DC2626]" />
                      <span>Centralizar</span>
                    </button>
                  </div>

                  <AnimationAndTimingControls
                    enterAnimation={hudOv.enterAnimation}
                    loopAnimation={hudOv.loopAnimation}
                    exitAnimation={hudOv.exitAnimation}
                    startTime={hudOv.startTime}
                    endTime={hudOv.endTime}
                    totalDuration={totalDuration}
                    onChange={(patch) => onUpdateOverlay(hudId, patch)}
                  />
                </>
              );
            })()}

            {activeCardSection === 'watermark' && (
              <>
                <div className="flex items-center gap-3">
                  <div className="studio-checkerboard flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15">
                    <WatermarkThumbnail
                      previewEl={watermarkPreviewEl}
                      src={wm.src}
                      opacity={wm.opacity ?? 0.45}
                      mode={wm.mode}
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => watermarkInputRef.current?.click()}
                        className="flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-600 bg-zinc-950 px-3 text-xs font-semibold text-white hover:border-[#DC2626] transition whitespace-nowrap"
                      >
                        <ImagePlus className="h-4 w-4 shrink-0 text-[#DC2626]" />
                        <span>{wm.src ? 'Trocar Logo' : 'Subir Logo'}</span>
                      </button>
                      {wm.src && (
                        <button
                          type="button"
                          onClick={() => onUpdateEventWatermark?.({ src: null, enabled: false })}
                          aria-label="Remover marca d'água"
                          className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-white/15 bg-zinc-950 text-[#CBD5E1] hover:text-[#DC2626] transition"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-[#CBD5E1] leading-snug">
                      Posição e opacidade em tempo real no Preview {dims.shortLabel}.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {WATERMARK_MODE_OPTIONS.map((m) => {
                    const active = wm.mode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onUpdateEventWatermark?.({ mode: m.id })}
                        className={`min-h-[38px] rounded-xl border px-2 text-xs font-semibold transition whitespace-nowrap ${
                          active
                            ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                            : 'border-white/12 bg-zinc-950 text-[#CBD5E1] hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-white font-semibold">Opacidade</span>
                    <span className="font-mono-tabular font-semibold text-white">
                      {Math.round((wm.opacity ?? 0.45) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={1}
                    step={0.05}
                    value={wm.opacity ?? 0.45}
                    onChange={(e) =>
                      onUpdateEventWatermark?.(
                        { opacity: Number.parseFloat(e.target.value) },
                        'wm-opacity'
                      )
                    }
                    className="studio-slider w-full"
                  />
                </div>

                <AnimationAndTimingControls
                  enterAnimation={state.overlays.eventWatermark.enterAnimation}
                  loopAnimation={state.overlays.eventWatermark.loopAnimation}
                  exitAnimation={state.overlays.eventWatermark.exitAnimation}
                  startTime={state.overlays.eventWatermark.startTime}
                  endTime={state.overlays.eventWatermark.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateOverlay('eventWatermark', patch)}
                />

                {/* BARRA DE PATROCINADORES / APOIADORES (ATÉ 5 LOGOS) */}
                <div className="space-y-3 border-t border-white/12 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-extrabold uppercase tracking-wider text-white">
                        Barra de Patrocinadores
                      </div>
                      <div className="text-[11px] text-[#CBD5E1]">
                        Até 5 logos centralizados no topo ou rodapé
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSponsorBar?.({ enabled: !sponsorBar.enabled })
                      }
                      className={`min-h-[34px] rounded-xl border px-3 text-xs font-bold transition whitespace-nowrap ${
                        sponsorBar.enabled
                          ? 'border-[#DC2626] bg-[#DC2626] text-white'
                          : 'border-white/15 bg-zinc-950 text-[#CBD5E1]'
                      }`}
                    >
                      {sponsorBar.enabled ? 'Ativa' : 'Oculta'}
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={sponsorBar.logos.length >= 5}
                      onClick={() => sponsorLogoInputRef.current?.click()}
                      className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-600 bg-zinc-950 px-3 text-xs font-semibold text-white hover:border-[#DC2626] disabled:opacity-40 transition whitespace-nowrap"
                    >
                      <ImagePlus className="h-4 w-4 shrink-0 text-[#DC2626]" />
                      <span>
                        {sponsorBar.logos.length >= 5
                          ? 'Limite de 5 logos atingido'
                          : `Adicionar Logos (${sponsorBar.logos.length}/5)`}
                      </span>
                    </button>
                  </div>

                  {sponsorBar.logos.length > 0 && (
                    <div className="grid grid-cols-5 gap-1.5">
                      {sponsorBar.logos.map((logo) => {
                        const processedCanvas = sponsorCanvases?.get(logo.id);
                        const previewSrc = processedCanvas
                          ? processedCanvas.toDataURL()
                          : logo.src;
                        return (
                          <div
                            key={logo.id}
                            className="studio-checkerboard relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-white/15 p-1"
                          >
                            <img
                              src={previewSrc}
                              alt={logo.name}
                              className="max-h-full max-w-full object-contain"
                            />
                            <button
                              type="button"
                              onClick={() => onRemoveSponsorLogo?.(logo.id)}
                              aria-label={`Remover ${logo.name}`}
                              className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/80 text-white hover:bg-[#DC2626] transition"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateSponsorBar?.({ position: 'bottom' })}
                      className={`min-h-[38px] rounded-xl border px-2 text-xs font-semibold transition ${
                        sponsorBar.position === 'bottom'
                          ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                          : 'border-white/12 bg-zinc-950 text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      Rodapé
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSponsorBar?.({ position: 'top' })}
                      className={`min-h-[38px] rounded-xl border px-2 text-xs font-semibold transition ${
                        sponsorBar.position === 'top'
                          ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                          : 'border-white/12 bg-zinc-950 text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      Topo
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateSponsorBar?.({ mode: 'cutout' })}
                      className={`min-h-[38px] rounded-xl border px-2 text-xs font-semibold transition ${
                        sponsorBar.mode === 'cutout'
                          ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                          : 'border-white/12 bg-zinc-950 text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      Fundo Limpo (Branco)
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSponsorBar?.({ mode: 'original' })}
                      className={`min-h-[38px] rounded-xl border px-2 text-xs font-semibold transition ${
                        sponsorBar.mode === 'original'
                          ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                          : 'border-white/12 bg-zinc-950 text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      Colorido Original
                    </button>
                  </div>

                  <label className="flex min-h-[42px] items-center justify-between gap-3 rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 cursor-pointer">
                    <span className="text-xs text-zinc-200">
                      Faixa escura translúcida atrás dos logos
                    </span>
                    <input
                      type="checkbox"
                      checked={sponsorBar.showBackdrop}
                      onChange={(e) =>
                        onUpdateSponsorBar?.({ showBackdrop: e.target.checked })
                      }
                      className="h-4 w-4 shrink-0 accent-[#DC2626] rounded"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-white font-semibold">Tamanho</span>
                        <span className="font-mono-tabular font-semibold text-white">
                          {Math.round((sponsorBar.size ?? 1) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.7}
                        max={1.4}
                        step={0.05}
                        value={sponsorBar.size ?? 1}
                        onChange={(e) =>
                          onUpdateSponsorBar?.(
                            { size: Number.parseFloat(e.target.value) },
                            'sponsor-size'
                          )
                        }
                        className="studio-slider w-full"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-white font-semibold">Opacidade</span>
                        <span className="font-mono-tabular font-semibold text-white">
                          {Math.round((sponsorBar.opacity ?? 0.9) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={1}
                        step={0.05}
                        value={sponsorBar.opacity ?? 0.9}
                        onChange={(e) =>
                          onUpdateSponsorBar?.(
                            { opacity: Number.parseFloat(e.target.value) },
                            'sponsor-opacity'
                          )
                        }
                        className="studio-slider w-full"
                      />
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    );
  }

  // === TAB 4: TEXTOS & LEGENDAS (COMPACT LIST + 2-COL INLINE EDITOR) ===
  const curOpen = openByTab.camadas;
  const overlayIds: OverlayId[] = [
    'eventHeader',
    'minimap',
    'stageStats',
    'crewBadge',
    'podiumSeal',
    'elevationChart',
    'eventWatermark',
    'hudFooter',
    'hudSpeedometer',
    'hudGForce',
    'hudTimeDelta',
    'interviewHeadline',
    'gpsLocation',
    'stageSchedule',
    'eventSummary',
    'stageIntro',
    'broadcastBar',
  ];

  return (
    <div className="space-y-3">
      {/* COMPACT TOP ADD BAR */}
      <div className="flex items-center gap-2 rounded-2xl border border-white/12 bg-[#111114] p-2.5">
        <button
          type="button"
          disabled={state.freeTexts.length >= 5}
          onClick={onAddFreeText}
          className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#ef4444] px-3 text-xs font-extrabold text-white shadow-sm hover:bg-[#DC2626] disabled:opacity-40 transition whitespace-nowrap"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>Adicionar Texto / Legenda</span>
        </button>
        <span className="flex h-10 items-center rounded-xl border border-white/12 bg-zinc-950 px-3 font-mono-tabular text-xs font-bold text-white shrink-0">
          {state.freeTexts.length}/5
        </span>
      </div>

      {/* COMPACT TEXT ITEMS LIST */}
      {state.freeTexts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#111114] p-3.5 text-center">
          <p className="text-xs text-[#CBD5E1] leading-relaxed">
            Nenhum texto adicionado. Toque em <strong className="text-white">+ Adicionar Texto / Legenda</strong> acima para inserir manchetes ou legendas animadas.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {state.freeTexts.map((txt, idx) => {
            const isEditing = editingTextId === txt.id;
            const effEnd = txt.endTime ?? totalDuration;
            const previewTitle =
              (txt.layoutMode || 'single') === 'two-line' && txt.subtitleText
                ? `${txt.text || 'Sem texto'} · ${txt.subtitleText}`
                : txt.text || `Texto #${idx + 1}`;

            return (
              <div
                key={txt.id}
                className={`rounded-2xl border transition overflow-hidden ${
                  isEditing
                    ? 'border-[#ef4444]/65 bg-[#141418]'
                    : 'border-white/12 bg-[#111114] hover:border-white/25'
                }`}
              >
                {/* COMPACT 1-LINE HEADER ROW */}
                <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectElement({ kind: 'text', id: txt.id });
                      setEditingTextId((prev) => (prev === txt.id ? null : txt.id));
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/30"
                        style={{ backgroundColor: txt.color }}
                      />
                      <span className="truncate text-xs font-bold text-white">
                        {previewTitle}
                      </span>
                    </div>
                    <div className="mt-0.5 pl-4 font-mono-tabular text-[11px] text-[#CBD5E1]">
                      {(txt.startTime ?? 0).toFixed(1)}s - {effEnd.toFixed(1)}s
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectElement({ kind: 'text', id: txt.id });
                        setEditingTextId((prev) => (prev === txt.id ? null : txt.id));
                      }}
                      title="Editar texto"
                      aria-label="Editar texto"
                      className={`flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                        isEditing
                          ? 'border-[#ef4444] bg-[#ef4444] text-white'
                          : 'border-white/12 bg-zinc-900 text-white hover:border-[#ef4444]'
                      }`}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateFreeText(txt.id, { visible: !txt.visible })}
                      title={txt.visible ? 'Ocultar texto' : 'Mostrar texto'}
                      aria-label={txt.visible ? 'Ocultar texto' : 'Mostrar texto'}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-zinc-900 text-zinc-200"
                    >
                      {txt.visible ? (
                        <Eye className="h-3.5 w-3.5 text-[#ef4444]" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 text-[#CBD5E1]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteFreeText(txt.id)}
                      title="Excluir texto"
                      aria-label="Excluir texto"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-zinc-900 text-[#CBD5E1] hover:text-[#ef4444]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* COMPACT 2-COL INLINE EDITOR */}
                {isEditing && (
                  <div className="space-y-2.5 border-t border-white/10 bg-zinc-950/75 p-2.5">
                    {/* Row 1: 1/2 Linhas + Alinhamento */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-zinc-900 p-0.5">
                        {(
                          [
                            { id: 'single', label: '1 Linha' },
                            { id: 'two-line', label: '2 Linhas' },
                          ] as Array<{ id: FreeTextLayoutMode; label: string }>
                        ).map((mode) => {
                          const isMode = (txt.layoutMode || 'single') === mode.id;
                          return (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => {
                                if (mode.id === 'two-line') {
                                  onUpdateFreeText(txt.id, {
                                    layoutMode: 'two-line',
                                    align: txt.align || 'center',
                                    line1Scale: txt.line1Scale ?? 1.2,
                                    subtitleText: txt.subtitleText ?? 'SS2 • CURVA DE ALTA',
                                    subtitleColor: txt.subtitleColor || '#FACC15',
                                    line2Scale: txt.line2Scale ?? 0.65,
                                  });
                                } else {
                                  onUpdateFreeText(txt.id, { layoutMode: 'single' });
                                }
                              }}
                              className={`h-8 rounded-lg text-[11px] font-bold transition whitespace-nowrap ${
                                isMode ? 'bg-[#ef4444] text-white' : 'text-[#CBD5E1] hover:text-white'
                              }`}
                            >
                              {mode.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-zinc-900 p-0.5">
                        {(
                          [
                            { id: 'left', icon: <AlignLeft className="h-3.5 w-3.5" />, label: 'Esquerda' },
                            { id: 'center', icon: <AlignCenter className="h-3.5 w-3.5" />, label: 'Centro' },
                            { id: 'right', icon: <AlignRight className="h-3.5 w-3.5" />, label: 'Direita' },
                          ] as Array<{ id: FreeTextAlign; icon: React.ReactNode; label: string }>
                        ).map((al) => {
                          const isAl = (txt.align || 'center') === al.id;
                          return (
                            <button
                              key={al.id}
                              type="button"
                              aria-label={al.label}
                              onClick={() => onUpdateFreeText(txt.id, { align: al.id })}
                              className={`flex h-8 items-center justify-center rounded-lg transition ${
                                isAl
                                  ? 'bg-zinc-700 text-white'
                                  : 'text-[#CBD5E1] hover:text-white'
                              }`}
                            >
                              {al.icon}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Row 2: Texto Principal */}
                    <input
                      type="text"
                      value={txt.text}
                      onChange={(e) =>
                        onUpdateFreeText(txt.id, { text: e.target.value }, `txt-val-${txt.id}`)
                      }
                      placeholder="Texto principal (ex: PÉ EMBAIXO)"
                      className="w-full h-10 rounded-xl border border-white/15 bg-zinc-950 px-3 text-base md:text-xs font-semibold text-white placeholder-slate-400 focus:border-[#ef4444] focus:outline-none"
                    />

                    {/* Row 3 (2-col): Cor L1 + Tamanho da Fonte */}
                    <div className="grid grid-cols-2 gap-2 items-center">
                      <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-zinc-900/80 px-2 h-10">
                        {TEXT_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => onUpdateFreeText(txt.id, { color: hex })}
                            aria-label={`Cor ${hex}`}
                            className={`h-5 w-5 rounded-full border transition shrink-0 ${
                              txt.color.toUpperCase() === hex
                                ? 'border-white scale-110'
                                : 'border-white/25'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        <input
                          type="color"
                          aria-label="Cor personalizada"
                          value={txt.color}
                          onChange={(e) => onUpdateFreeText(txt.id, { color: e.target.value })}
                          className="ml-auto h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                        />
                      </div>

                      <div className="rounded-xl border border-white/10 bg-zinc-900/80 px-2.5 py-1">
                        <div className="flex justify-between text-[10px] font-semibold text-[#CBD5E1]">
                          <span>Tamanho</span>
                          <span className="font-mono-tabular text-white">
                            {(txt.layoutMode || 'single') === 'two-line'
                              ? `${Math.round((txt.line1Scale ?? 1.2) * 100)}%`
                              : `${Math.round((txt.scale ?? 1) * 100)}%`}
                          </span>
                        </div>
                        {(txt.layoutMode || 'single') === 'two-line' ? (
                          <input
                            type="range"
                            min={1.0}
                            max={1.5}
                            step={0.05}
                            value={txt.line1Scale ?? 1.2}
                            onChange={(e) =>
                              onUpdateFreeText(
                                txt.id,
                                { line1Scale: Number.parseFloat(e.target.value) },
                                `txt-l1s-${txt.id}`
                              )
                            }
                            className="studio-slider w-full"
                          />
                        ) : (
                          <input
                            type="range"
                            min={0.6}
                            max={1.8}
                            step={0.05}
                            value={txt.scale ?? 1}
                            onChange={(e) =>
                              onUpdateFreeText(
                                txt.id,
                                { scale: Number.parseFloat(e.target.value) },
                                `txt-sc-${txt.id}`
                              )
                            }
                            className="studio-slider w-full"
                          />
                        )}
                      </div>
                    </div>

                    {/* Optional Linha 2 (Compact 2-col) */}
                    {(txt.layoutMode || 'single') === 'two-line' && (
                      <div className="space-y-2 rounded-xl border border-amber-400/20 bg-zinc-900/50 p-2">
                        <input
                          type="text"
                          value={txt.subtitleText ?? ''}
                          onChange={(e) =>
                            onUpdateFreeText(
                              txt.id,
                              { subtitleText: e.target.value },
                              `txt-sub-${txt.id}`
                            )
                          }
                          placeholder="Subtítulo Linha 2 (ex: SS2 • CURVA DE ALTA)"
                          className="w-full h-9 rounded-lg border border-white/15 bg-zinc-950 px-2.5 text-base md:text-xs font-medium text-white placeholder-slate-400 focus:border-[#ef4444] focus:outline-none"
                        />
                        <div className="grid grid-cols-2 gap-2 items-center">
                          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-zinc-950 px-2 h-9">
                            {TEXT_COLORS.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                onClick={() => onUpdateFreeText(txt.id, { subtitleColor: hex })}
                                aria-label={`Cor L2 ${hex}`}
                                className={`h-5 w-5 rounded-full border transition shrink-0 ${
                                  (txt.subtitleColor || '#FACC15').toUpperCase() === hex
                                    ? 'border-white scale-110'
                                    : 'border-white/25'
                                }`}
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                          <div className="rounded-lg border border-white/10 bg-zinc-950 px-2 py-0.5">
                            <div className="flex justify-between text-[10px] text-[#CBD5E1]">
                              <span>Subtítulo</span>
                              <span className="font-mono-tabular text-white">
                                {Math.round((txt.line2Scale ?? 0.65) * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0.5}
                              max={0.85}
                              step={0.05}
                              value={txt.line2Scale ?? 0.65}
                              onChange={(e) =>
                                onUpdateFreeText(
                                  txt.id,
                                  { line2Scale: Number.parseFloat(e.target.value) },
                                  `txt-l2s-${txt.id}`
                                )
                              }
                              className="studio-slider w-full"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Row 4 (2-col): Estilo/Fundo + Tipografia */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="relative">
                        <select
                          aria-label="Estilo do Texto"
                          value={txt.style}
                          onChange={(e) =>
                            onUpdateFreeText(txt.id, { style: e.target.value as FreeTextStyle })
                          }
                          className="w-full h-10 appearance-none rounded-xl border border-white/15 bg-zinc-900 pl-2.5 pr-7 text-base md:text-xs font-medium text-white focus:border-[#ef4444] focus:outline-none"
                        >
                          <option value="clean-outline">Contorno Forte</option>
                          <option value="red-banner">Faixa Vermelha</option>
                          <option value="dark-box">Caixa Escura</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#CBD5E1]" />
                      </div>

                      <div className="relative">
                        <select
                          aria-label="Tipografia do Texto"
                          value={txt.font}
                          onChange={(e) =>
                            onUpdateFreeText(txt.id, { font: e.target.value as FreeTextFont })
                          }
                          className="w-full h-10 appearance-none rounded-xl border border-white/15 bg-zinc-900 pl-2.5 pr-7 text-base md:text-xs font-medium text-white focus:border-[#ef4444] focus:outline-none"
                        >
                          <option value="condensed">Condensada WRC</option>
                          <option value="impact">Impacto</option>
                          <option value="modern">Moderna</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#CBD5E1]" />
                      </div>
                    </div>

                    {/* Row 5 (2-col): Tempo In/Out + Animações Entrada/Saída */}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex h-10 items-center justify-between gap-2 rounded-xl border border-white/12 bg-zinc-900 px-2.5 text-xs text-[#CBD5E1]">
                        <span className="font-semibold">Entrada (s)</span>
                        <input
                          type="number"
                          min={0}
                          max={Math.max(0, totalDuration - 0.3)}
                          step={0.1}
                          value={txt.startTime ?? 0}
                          onChange={(e) => {
                            const v = Math.max(
                              0,
                              Math.min(totalDuration - 0.3, Number.parseFloat(e.target.value) || 0)
                            );
                            const nextEnd =
                              txt.endTime !== null && txt.endTime <= v + 0.2
                                ? Math.min(totalDuration, v + 0.5)
                                : txt.endTime;
                            onUpdateFreeText(txt.id, {
                              startTime: Number(v.toFixed(1)),
                              endTime: nextEnd,
                            });
                          }}
                          className="h-7 w-14 rounded-lg border border-white/15 bg-zinc-950 px-1 text-center font-mono-tabular text-base md:text-xs font-bold text-white"
                        />
                      </label>

                      <label className="flex h-10 items-center justify-between gap-2 rounded-xl border border-white/12 bg-zinc-900 px-2.5 text-xs text-[#CBD5E1]">
                        <span className="font-semibold">Saída (s)</span>
                        <input
                          type="number"
                          min={0.3}
                          max={totalDuration}
                          step={0.1}
                          value={txt.endTime ?? totalDuration}
                          onChange={(e) => {
                            const v = Math.max(
                              (txt.startTime ?? 0) + 0.3,
                              Math.min(
                                totalDuration,
                                Number.parseFloat(e.target.value) || totalDuration
                              )
                            );
                            const endVal =
                              Math.abs(v - totalDuration) < 0.08 ? null : Number(v.toFixed(1));
                            onUpdateFreeText(txt.id, { endTime: endVal });
                          }}
                          className="h-7 w-14 rounded-lg border border-white/15 bg-zinc-950 px-1 text-center font-mono-tabular text-base md:text-xs font-bold text-white"
                        />
                      </label>

                      <div className="relative">
                        <select
                          aria-label="Animação de Entrada"
                          value={txt.enterAnimation || 'none'}
                          onChange={(e) =>
                            onUpdateFreeText(txt.id, {
                              enterAnimation: e.target.value as EnterAnimationType,
                            })
                          }
                          className="w-full h-10 appearance-none rounded-xl border border-white/15 bg-zinc-900 pl-2.5 pr-7 text-base md:text-xs font-medium text-white focus:border-[#ef4444] focus:outline-none"
                        >
                          {ENTER_ANIMATION_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                              Ent: {opt.label}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#CBD5E1]" />
                      </div>

                      <div className="relative">
                        <select
                          aria-label="Animação de Saída"
                          value={txt.exitAnimation || 'none'}
                          onChange={(e) =>
                            onUpdateFreeText(txt.id, {
                              exitAnimation: e.target.value as ExitAnimationType,
                            })
                          }
                          className="w-full h-10 appearance-none rounded-xl border border-white/15 bg-zinc-900 pl-2.5 pr-7 text-base md:text-xs font-medium text-white focus:border-[#ef4444] focus:outline-none"
                        >
                          {EXIT_ANIMATION_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                              Saí: {opt.label}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#CBD5E1]" />
                      </div>
                    </div>

                    {/* Row 6 (2-col): Loop + Duplicar */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="relative">
                        <select
                          aria-label="Efeito Contínuo (Loop)"
                          value={txt.loopAnimation || 'none'}
                          onChange={(e) =>
                            onUpdateFreeText(txt.id, {
                              loopAnimation: e.target.value as LoopAnimationType,
                            })
                          }
                          className="w-full h-9 appearance-none rounded-xl border border-white/12 bg-zinc-900 pl-2.5 pr-7 text-base md:text-xs font-medium text-white focus:border-[#ef4444] focus:outline-none"
                        >
                          {LOOP_ANIMATION_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                              Loop: {opt.label}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#CBD5E1]" />
                      </div>

                      <button
                        type="button"
                        disabled={state.freeTexts.length >= 5}
                        onClick={() => onDuplicateLayer({ kind: 'text', id: txt.id })}
                        className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-zinc-900 px-2.5 text-xs font-semibold text-white hover:border-[#ef4444] disabled:opacity-35 transition"
                      >
                        <Copy className="h-3.5 w-3.5 text-[#ef4444]" />
                        <span>Duplicar</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <AccordionSection
        id="layers"
        title={`Camadas & Visibilidade (${overlayIds.length})`}
        subtitle="Duplicar cards como texto ou ajustar ordem"
        icon={<Layers className="h-4 w-4" />}
        isOpen={curOpen === 'layers'}
        onToggle={(id) => toggleAccordion('camadas', id)}
      >
        <div className="space-y-1.5">
          {overlayIds.map((id) => {
            const ov = state.overlays[id];
            const effEnd = ov.endTime ?? totalDuration;
            return (
              <div
                key={id}
                className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 transition ${
                  ov.visible
                    ? 'border-white/12 bg-zinc-950/90'
                    : 'border-white/5 bg-zinc-950/50 opacity-65'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (!ov.visible) onUpdateOverlay(id, { visible: true });
                    onSelectElement({ kind: 'overlay', id });
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="text-xs font-bold text-white truncate">
                    {ELEMENT_LABELS[id]}
                  </div>
                  <div className="font-mono-tabular text-[10px] text-[#CBD5E1]">
                    {(ov.startTime ?? 0).toFixed(1)}s – {effEnd.toFixed(1)}s ·{' '}
                    {ov.bgStyle === 'card' ? 'Card Escuro' : 'Transparente'}
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdateOverlay(id, { visible: !ov.visible })}
                    title={ov.visible ? 'Ocultar camada' : 'Mostrar camada'}
                    aria-label={ov.visible ? 'Ocultar camada' : 'Mostrar camada'}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-zinc-900 text-zinc-200 hover:border-white/25"
                  >
                    {ov.visible ? (
                      <Eye className="h-3.5 w-3.5 text-[#ef4444]" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-[#CBD5E1]" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={state.freeTexts.length >= 5}
                    onClick={() => onDuplicateLayer({ kind: 'overlay', id })}
                    title="Duplicar como Texto Livre"
                    aria-label="Duplicar como Texto Livre"
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-zinc-900 text-zinc-200 hover:border-white/25 disabled:opacity-35"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </AccordionSection>
    </div>
  );
};

const VU_SEGMENTS = Array.from({ length: 20 }, (_, i) => i);

const LiveVuMeter: React.FC<{ active: boolean }> = ({ active }) => {
  const [level, setLevel] = useState(0);
  const [peak, setPeak] = useState(0);
  const peakHoldUntilRef = useRef(0);

  useEffect(() => {
    let raf = 0;
    let lastSampleMs = 0;

    const tick = (now: number) => {
      if (now - lastSampleMs >= 33) {
        lastSampleMs = now;
        const sampled = active ? sampleLiveVuLevel() : 0;
        setLevel((prev) => (sampled > prev ? sampled : prev * 0.82));
        setPeak((prevPeak) => {
          if (sampled >= prevPeak) {
            peakHoldUntilRef.current = now + 900;
            return sampled;
          }
          if (now > peakHoldUntilRef.current) {
            return Math.max(sampled, prevPeak * 0.9);
          }
          return prevPeak;
        });
      }
      if (active) {
        raf = requestAnimationFrame(tick);
      }
    };

    if (active) {
      raf = requestAnimationFrame(tick);
    } else {
      setLevel(0);
      setPeak(0);
    }

    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }, [active]);

  const activeBars = Math.round(level * VU_SEGMENTS.length);
  const peakBarIdx = Math.min(
    VU_SEGMENTS.length - 1,
    Math.max(-1, Math.round(peak * VU_SEGMENTS.length) - 1)
  );
  const peakDb =
    peak <= 0.002 ? '-∞' : `${Math.max(-48, Math.round(20 * Math.log10(peak)))} dB`;

  return (
    <div className="space-y-1 pt-0.5">
      <div className="flex items-center justify-between text-[10px]">
        <span className="font-bold uppercase tracking-wider text-zinc-400">
          Medidor VU em Tempo Real
        </span>
        <span
          className={`font-mono-tabular font-bold ${
            peak >= 0.88 ? 'text-red-400' : peak >= 0.65 ? 'text-amber-300' : 'text-emerald-400'
          }`}
        >
          {active ? peakDb : 'Em espera'}
        </span>
      </div>

      <div className="grid grid-cols-[repeat(20,minmax(0,1fr))] gap-0.5 rounded-lg border border-white/10 bg-[#09090B] p-1">
        {VU_SEGMENTS.map((idx) => {
          const lit = idx < activeBars || idx === peakBarIdx;
          const baseColor =
            idx >= 17
              ? lit
                ? 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)]'
                : 'bg-red-950/50'
              : idx >= 13
              ? lit
                ? 'bg-amber-400 shadow-[0_0_5px_rgba(250,204,21,0.65)]'
                : 'bg-amber-950/45'
              : lit
              ? 'bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.55)]'
              : 'bg-emerald-950/45';

          return <div key={idx} className={`h-2.5 rounded-[2px] transition-colors duration-75 ${baseColor}`} />;
        })}
      </div>
    </div>
  );
};


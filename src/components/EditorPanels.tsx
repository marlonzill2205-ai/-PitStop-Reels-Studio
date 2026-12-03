import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Award,
  CalendarClock,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Film,
  Grid,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  LayoutTemplate,
  Map as MapIcon,
  MapPin,
  Mic,
  Mountain,
  Music,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Route,
  Sparkles,
  Stamp,
  Sun,
  Trash2,
  Trophy,
  Type,
  Upload,
  Users,
} from 'lucide-react';
import type {
  BroadcastBarConfig,
  CrewBadgeConfig,
  CrewBadgeVisualStyle,
  CrewDisplayMode,
  EnterAnimationType,
  EventHeaderConfig,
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
  StageIntroConfig,
  StageScheduleConfig,
  StageStatsConfig,
  StudioState,
  TimelineClip,
  WatermarkMode,
} from '../types/studio';
import { VISUAL_FILTERS } from '../utils/canvasFilters';
import { calculateAvgSpeedKmh } from '../utils/kmlParser';
import { LAYOUT_PRESETS } from '../utils/layoutPresets';
import { getClipOutputDuration, getTotalTimelineDuration } from '../utils/timeline';
import { ELEMENT_LABELS } from './CanvasPreview';
import { CarBrandSvg, FlagSvg, SteeringWheelSvg, StopwatchSvg } from './RallyGraphics';

export type StudioTab = 'pista' | 'midia' | 'cards' | 'camadas' | 'marca';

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
  activeLayoutPreset: LayoutPresetId | null;
  focusedSection?: FocusedAccordionRequest | null;
  onNavigateHome?: () => void;
  onSelectElement: (sel: SelectedElement) => void;
  onApplyLayoutPreset: (presetId: LayoutPresetId) => void;
  onUploadKml: (file: File) => void;
  onResetSampleKml: () => void;
  onSelectStage: (stageId: string) => void;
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
  'w-full h-[42px] rounded-xl border border-white/12 bg-zinc-950 px-3 text-base md:text-sm text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none transition';

const SELECT_CLS =
  'w-full h-[42px] appearance-none rounded-xl border border-white/12 bg-zinc-950 pl-3 pr-8 text-base md:text-sm font-medium text-white focus:border-[#DC2626] focus:outline-none cursor-pointer transition';

const LABEL_CLS = 'block text-xs font-medium text-zinc-300 mb-1.5';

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
    <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-950/70 p-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="relative">
          <span className="block text-xs font-medium text-zinc-400 mb-1">Entrada</span>
          <select
            aria-label="Animação de Entrada"
            value={enterAnimation || 'none'}
            onChange={(e) => onChange({ enterAnimation: e.target.value as EnterAnimationType })}
            className="w-full h-[42px] appearance-none rounded-xl border border-white/12 bg-zinc-900 pl-2.5 pr-7 text-base md:text-xs font-medium text-zinc-100 focus:border-[#DC2626] focus:outline-none cursor-pointer"
          >
            {ENTER_ANIMATION_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 bottom-3 h-4 w-4 text-zinc-400" />
        </div>

        <div className="relative">
          <span className="block text-xs font-medium text-zinc-400 mb-1">Loop</span>
          <select
            aria-label="Efeito Contínuo (Loop)"
            value={loopAnimation || 'none'}
            onChange={(e) => onChange({ loopAnimation: e.target.value as LoopAnimationType })}
            className="w-full h-[42px] appearance-none rounded-xl border border-white/12 bg-zinc-900 pl-2.5 pr-7 text-base md:text-xs font-medium text-zinc-100 focus:border-[#DC2626] focus:outline-none cursor-pointer"
          >
            {LOOP_ANIMATION_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 bottom-3 h-4 w-4 text-zinc-400" />
        </div>

        <div className="relative">
          <span className="block text-xs font-medium text-zinc-400 mb-1">Saída</span>
          <select
            aria-label="Animação de Saída"
            value={exitAnimation || 'none'}
            onChange={(e) => onChange({ exitAnimation: e.target.value as ExitAnimationType })}
            className="w-full h-[42px] appearance-none rounded-xl border border-white/12 bg-zinc-900 pl-2.5 pr-7 text-base md:text-xs font-medium text-zinc-100 focus:border-[#DC2626] focus:outline-none cursor-pointer"
          >
            {EXIT_ANIMATION_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 bottom-3 h-4 w-4 text-zinc-400" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/8 text-xs">
        <Clock className="h-4 w-4 text-[#DC2626] shrink-0" />
        <label className="flex items-center gap-1.5 text-zinc-300">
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

        <label className="flex items-center gap-1.5 text-zinc-300">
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
            className="h-[42px] w-16 rounded-xl border border-white/12 bg-zinc-900 px-1.5 text-center font-mono-tabular text-base md:text-xs text-white"
          />
        </label>

        {endTime !== null && (
          <button
            type="button"
            onClick={() => onChange({ startTime: 0, endTime: null })}
            className="ml-auto min-h-[40px] rounded-xl border border-white/10 bg-zinc-900 px-3 text-xs font-semibold text-zinc-200 hover:text-white whitespace-nowrap"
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
          ? 'border-[#DC2626]/50 bg-[#141418]'
          : 'border-white/10 bg-[#111114] hover:border-white/20'
      }`}
    >
      <div className="flex items-center gap-2 p-2.5 pl-3.5">
        <button
          type="button"
          onClick={() => onToggle(id)}
          aria-expanded={isOpen}
          className="flex min-h-[42px] flex-1 items-center gap-2.5 text-left min-w-0"
        >
          <span className="shrink-0 text-[#DC2626]">{icon}</span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-white truncate">{title}</div>
            {subtitle && !isOpen && (
              <div className="text-xs text-zinc-400 truncate">{subtitle}</div>
            )}
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-150 ${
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
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
              visibility.visible
                ? 'border-white/15 bg-zinc-900 text-[#DC2626]'
                : 'border-white/8 bg-zinc-950 text-zinc-500'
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
  cards: 'eventHeader',
  camadas: 'freeTexts',
  marca: 'watermark',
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
  activeLayoutPreset,
  focusedSection = null,
  onNavigateHome,
  onSelectElement,
  onApplyLayoutPreset,
  onUploadKml,
  onResetSampleKml,
  onSelectStage,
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
  onAddFreeText,
  onUpdateFreeText,
  onDeleteFreeText,
  onDuplicateLayer,
  onUploadSoundtrack,
  onUpdateSoundtrack,
  onRemoveSoundtrack,
  onUploadEventWatermark,
  onUpdateEventWatermark,
}) => {
  const kmlInputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const addClipInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const soundtrackInputRef = useRef<HTMLInputElement | null>(null);
  const watermarkInputRef = useRef<HTMLInputElement | null>(null);

  const [openByTab, setOpenByTab] = useState<Record<StudioTab, string | null>>({
    ...DEFAULT_OPEN_BY_TAB,
  });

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

  const totalDuration = getTotalTimelineDuration(state);
  const activeClip =
    state.clips.find((c) => c.id === state.activeClipId) || state.clips[0] || null;

  const visibleStages: RallyStage[] = state.ignoreTransit
    ? state.stages.filter((s) => !s.isIgnoredByDefault)
    : state.stages;

  const activeStage =
    state.stages.find((s) => s.id === state.activeStageId) || visibleStages[0] || state.stages[0];

  const avgSpeed = activeStage
    ? calculateAvgSpeedKmh(activeStage.distanceKm, state.stageStats.officialTime)
    : null;

  // === TAB 1: PISTA (SINGLE-OPEN ACCORDIONS; NO DUPLICATE WATERMARK) ===
  if (activeTab === 'pista') {
    const curOpen = openByTab.pista;
    return (
      <div className="space-y-4">
        <input
          ref={kmlInputRef}
          type="file"
          accept=".kml,application/vnd.google-earth.kml+xml,text/xml"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onUploadKml(f);
            e.target.value = '';
          }}
        />

        <AccordionSection
          id="kml"
          title="Traçado .KML & Pista Ativa"
          subtitle={activeStage?.customName || 'Selecionar especial'}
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
              <span>Importar .KML</span>
            </button>
            <button
              type="button"
              onClick={onResetSampleKml}
              className="min-h-[44px] rounded-xl border border-white/10 bg-zinc-950 px-3 text-xs font-semibold text-zinc-300 hover:text-white transition whitespace-nowrap"
            >
              Exemplo
            </button>
          </div>

          <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-white/8 bg-zinc-950/70 px-3.5 py-2 cursor-pointer">
            <span className="text-xs text-zinc-300">
              Ignorar &ldquo;Deslocamento&rdquo; e &ldquo;Apoio&rdquo;
            </span>
            <input
              type="checkbox"
              checked={state.ignoreTransit}
              onChange={(e) => onToggleIgnoreTransit(e.target.checked)}
              className="h-4 w-4 accent-[#DC2626] rounded"
            />
          </label>

          <div className="space-y-2">
            {visibleStages.map((stage) => {
              const isSelected = stage.id === activeStage?.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => onSelectStage(stage.id)}
                  className={`w-full min-h-[56px] rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? 'border-[#DC2626] bg-[#DC2626]/10'
                      : 'border-white/10 bg-zinc-950 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold text-white">
                      {stage.customName}
                    </span>
                    {isSelected && <Check className="h-4 w-4 shrink-0 text-[#DC2626]" />}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-zinc-400 font-mono-tabular">
                    <span>{stage.distanceKm.toFixed(2)} km</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {stage.elevationSource === 'loading'
                        ? 'Buscando altitude...'
                        : `Alt ${stage.minElevation ?? '--'}–${stage.maxElevation ?? '--'}m`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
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
                <div className="text-xs text-zinc-400">Distância</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-bold text-white">
                  {activeStage.distanceKm.toFixed(2)} km
                </div>
              </div>
              <div className="rounded-xl border border-white/8 bg-zinc-950 p-2.5">
                <div className="text-xs text-zinc-400">Alt. Máx</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-bold text-white">
                  {activeStage.maxElevation !== null ? `${activeStage.maxElevation} m` : '...'}
                </div>
              </div>
              <div className="rounded-xl border border-white/8 bg-zinc-950 p-2.5">
                <div className="text-xs text-zinc-400">Ganho D+</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-bold text-white">
                  {activeStage.elevationGain !== null ? `+${activeStage.elevationGain} m` : '...'}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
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
                  : 'text-zinc-400 hover:text-white'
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
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Grid className="h-4 w-4 shrink-0" />
              <span>Transparente</span>
            </button>
          </div>

          {state.media.backgroundMode === 'transparent' && (
            <div className="space-y-3 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3">
              <p className="text-xs text-zinc-200 leading-relaxed">
                <strong>Foto PNG:</strong> Exporta 1080×1920 com fundo 100% transparente (canal Alfa).
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateMedia({ transparentVideoBg: 'chroma-green' })}
                  className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition whitespace-nowrap ${
                    state.media.transparentVideoBg === 'chroma-green'
                      ? 'border-emerald-400 bg-[#00B140]/25 text-white'
                      : 'border-white/10 bg-zinc-950 text-zinc-400'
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
                      : 'border-white/10 bg-zinc-950 text-zinc-400'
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
              <span className="font-mono-tabular text-zinc-400 uppercase">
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

          <div className="flex items-center justify-between text-xs text-zinc-400">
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
                  Zoom ({activeClip.zoom.toFixed(2)}x) · arraste ou faça pinça na tela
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
                  onClick={() => onUpdateMedia({ visualFilter: preset.id })}
                  className={`group flex w-[78px] shrink-0 flex-col items-center gap-1.5 rounded-xl p-1.5 transition ${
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
                      isActive ? 'text-white' : 'text-zinc-400 group-hover:text-zinc-200'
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
          )}%`}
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
          title="Trilha Sonora (MP3 / Áudio)"
          subtitle={
            state.soundtrack?.src
              ? `${state.soundtrack.fileName || 'Áudio anexado'} · ${
                  state.soundtrack.enabled ? `${Math.round(state.soundtrack.volume * 100)}%` : 'Mudo'
                }`
              : 'Opcional · misturada com áudio do vídeo'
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
                        : 'border border-white/12 bg-zinc-900 text-zinc-400'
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
            <p className="text-xs text-zinc-400 leading-relaxed">
              Envie um arquivo de áudio do seu celular ou computador para tocar em sincronia no preview e entrar na exportação MP4.
            </p>
          )}
        </AccordionSection>
      </div>
    );
  }

  // === TAB 3: CARDS (SINGLE-OPEN ACCORDIONS; UNIFIED STYLE/SCALE IN FLOATING BAR) ===
  if (activeTab === 'cards') {
    const curOpen = openByTab.cards;
    const visProps = (id: OverlayId) => ({
      visible: state.overlays[id].visible,
      onToggleVisible: () => onUpdateOverlay(id, { visible: !state.overlays[id].visible }),
    });

    return (
      <div className="space-y-4">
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

        <div className="relative">
          <LayoutTemplate className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#DC2626]" />
          <select
            aria-label="Escolher Preset de Layout"
            value={activeLayoutPreset ?? ''}
            onChange={(e) => {
              const value = e.target.value as LayoutPresetId | '';
              if (value) onApplyLayoutPreset(value);
            }}
            className="w-full h-[42px] appearance-none rounded-xl border border-white/12 bg-[#111114] pl-9 pr-9 text-base md:text-xs font-semibold text-white hover:border-white/25 focus:border-[#DC2626] focus:outline-none transition cursor-pointer"
          >
            <option value="" disabled className="bg-zinc-950 text-zinc-400">
              Escolher Preset de Layout...
            </option>
            {LAYOUT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id} className="bg-zinc-950 text-white">
                {preset.name}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
        </div>

        {/* 1. Cabeçalho do Evento */}
        <AccordionSection
          id="eventHeader"
          title="Cabeçalho do Evento"
          subtitle={state.eventHeader.title}
          icon={<Award className="h-5 w-5" />}
          isOpen={curOpen === 'eventHeader'}
          onToggle={(id) => toggleAccordion('cards', id, 'eventHeader')}
          visibility={visProps('eventHeader')}
        >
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
                className="h-[42px] w-[42px] inline-flex items-center justify-center rounded-xl border border-white/12 bg-zinc-950 text-zinc-400 hover:text-white transition"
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
        </AccordionSection>

        {/* 2. Especial, Tempo & Média */}
        <AccordionSection
          id="stageStats"
          title="Especial, Tempo & Média"
          subtitle={`${state.stageStats.officialTime}${avgSpeed ? ` · ${avgSpeed.toFixed(1)} km/h` : ''}`}
          icon={<Clock className="h-5 w-5" />}
          isOpen={curOpen === 'stageStats'}
          onToggle={(id) => toggleAccordion('cards', id, 'stageStats')}
          visibility={visProps('stageStats')}
        >
          {activeStage && (
            <>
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
            </>
          )}

          <div className="grid grid-cols-2 gap-3">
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
              <div className="flex h-[42px] items-center rounded-xl border border-white/8 bg-zinc-950/70 px-3 font-mono-tabular text-sm font-bold text-[#FACC15]">
                {avgSpeed ? `${avgSpeed.toFixed(1)} km/h` : '-- km/h'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex min-h-[42px] items-center gap-2 text-xs font-medium text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={state.stageStats.showTime}
                onChange={(e) => onUpdateStageStats({ showTime: e.target.checked })}
                className="h-4 w-4 accent-[#DC2626] rounded"
              />
              <span>Exibir Tempo</span>
            </label>
            <label className="flex min-h-[42px] items-center gap-2 text-xs font-medium text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={state.stageStats.showAvgSpeed}
                onChange={(e) => onUpdateStageStats({ showAvgSpeed: e.target.checked })}
                className="h-4 w-4 accent-[#DC2626] rounded"
              />
              <span>Exibir Média</span>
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
        </AccordionSection>

        {/* 3. Badge da Dupla / Piloto (Synced from 1. Início — Broadcast mode & 4 visual styles) */}
        <AccordionSection
          id="crewBadge"
          title="Badge da Dupla / Piloto"
          subtitle={`#${state.crewBadge.carNumber} · ${state.crewBadge.driver}`}
          icon={<Users className="h-5 w-5" />}
          isOpen={curOpen === 'crewBadge'}
          onToggle={(id) => toggleAccordion('cards', id, 'crewBadge')}
          visibility={visProps('crewBadge')}
        >
          {/* Synced active crew preview + shortcut to 1. Início (no duplicated 10-field form) */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-zinc-950/75 p-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <span className="font-mono-tabular text-[#FACC15]">#{state.crewBadge.carNumber}</span>
                <SteeringWheelSvg className="h-3.5 w-3.5 shrink-0" />
                <FlagSvg flag={state.crewBadge.flag} className="h-3.5 w-5 shrink-0" />
                <span className="truncate">{state.crewBadge.driver}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-zinc-300">
                <StopwatchSvg className="h-3.5 w-3.5 shrink-0" />
                <FlagSvg flag={state.crewBadge.coDriverFlag} className="h-3.5 w-5 shrink-0" />
                <span className="truncate">{state.crewBadge.coDriver}</span>
                <CarBrandSvg brand={state.crewBadge.carBrand} className="h-3.5 w-3.5 shrink-0 ml-auto" />
              </div>
            </div>
            {onNavigateHome && (
              <button
                type="button"
                onClick={onNavigateHome}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-3 text-xs font-semibold text-white hover:border-[#DC2626] transition whitespace-nowrap"
              >
                <Edit3 className="h-4 w-4 text-[#DC2626]" />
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
                    className={`min-h-[40px] rounded-lg px-2 text-xs font-semibold transition whitespace-nowrap ${
                      active ? 'bg-[#DC2626] text-white' : 'text-zinc-400 hover:text-zinc-200'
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
            <div className="grid grid-cols-2 gap-2">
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
                    className={`min-h-[54px] rounded-xl border px-3 py-2 text-left transition ${
                      active
                        ? 'border-[#DC2626] bg-[#DC2626]/15 text-white'
                        : 'border-white/10 bg-zinc-950 text-zinc-300 hover:border-white/25'
                    }`}
                  >
                    <div className="text-xs font-bold leading-tight">{styleOpt.title}</div>
                    <div className="mt-0.5 text-[11px] text-zinc-400 leading-tight">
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
        </AccordionSection>

        {/* 4. Selo de Pódio / Troféu */}
        <AccordionSection
          id="podiumSeal"
          title="Selo de Pódio / Troféu"
          subtitle={`${state.crewBadge.placement || '1º'} · ${state.crewBadge.podiumLabel || 'PÓDIO'}`}
          icon={<Trophy className="h-5 w-5 text-[#FACC15]" />}
          isOpen={curOpen === 'podiumSeal'}
          onToggle={(id) => toggleAccordion('cards', id, 'podiumSeal')}
          visibility={visProps('podiumSeal')}
        >
          <div className="space-y-1.5">
            <span className={LABEL_CLS}>Colocação / Troféu</span>
            <div className="grid grid-cols-4 gap-2">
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
                  className={`min-h-[42px] rounded-xl text-xs font-bold transition whitespace-nowrap ${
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
                className="h-[42px] rounded-xl border border-white/12 bg-zinc-950 px-2 text-center text-base md:text-xs font-semibold text-white focus:border-[#DC2626] focus:outline-none"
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
        </AccordionSection>

        {/* 5. Gráfico de Altimetria */}
        <AccordionSection
          id="elevationChart"
          title="Gráfico de Altimetria"
          subtitle="Perfil altimétrico animado da especial"
          icon={<Mountain className="h-5 w-5" />}
          isOpen={curOpen === 'elevationChart'}
          onToggle={(id) => toggleAccordion('cards', id, 'elevationChart')}
          visibility={visProps('elevationChart')}
        >
          <AnimationAndTimingControls
            enterAnimation={state.overlays.elevationChart.enterAnimation}
            loopAnimation={state.overlays.elevationChart.loopAnimation}
            exitAnimation={state.overlays.elevationChart.exitAnimation}
            startTime={state.overlays.elevationChart.startTime}
            endTime={state.overlays.elevationChart.endTime}
            totalDuration={totalDuration}
            onChange={(patch) => onUpdateOverlay('elevationChart', patch)}
          />
        </AccordionSection>

        {/* BROADCAST TV CARDS */}
        <div className="flex items-center gap-2 pt-2 px-1">
          <Radio className="h-4 w-4 text-[#DC2626]" />
          <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Transmissão Oficial TV (WRC / BR)
          </span>
        </div>

        {/* 6. Manchete de Entrevista */}
        <AccordionSection
          id="interviewHeadline"
          title="Manchete de Entrevista"
          subtitle={state.interviewHeadline.tag}
          icon={<Mic className="h-5 w-5" />}
          isOpen={curOpen === 'interviewHeadline'}
          onToggle={(id) => toggleAccordion('cards', id, 'interviewHeadline')}
          visibility={visProps('interviewHeadline')}
        >
          <button
            type="button"
            onClick={() => {
              const isTw = state.overlays.interviewHeadline.enterAnimation === 'typewriter';
              onUpdateOverlay('interviewHeadline', {
                enterAnimation: isTw ? 'slide' : 'typewriter',
                visible: true,
              });
            }}
            className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-left transition ${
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
                className={`min-h-[40px] rounded-xl border px-3 text-xs font-bold uppercase transition whitespace-nowrap ${
                  state.interviewHeadline.tag.toUpperCase() === presetTag
                    ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                    : 'border-white/10 bg-zinc-950 text-zinc-400 hover:text-white'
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
              <div className="flex h-[42px] items-center gap-1 rounded-xl border border-white/12 bg-zinc-950 px-2">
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
              className="w-full min-h-[68px] rounded-xl border border-white/12 bg-zinc-950 px-3 py-2.5 text-base md:text-sm font-semibold text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none resize-none"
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
        </AccordionSection>

        {/* 7. Localização & Coordenadas GPS */}
        <AccordionSection
          id="gpsLocation"
          title="Localização & GPS WRC"
          subtitle={state.gpsLocation.title}
          icon={<MapPin className="h-5 w-5 text-[#FACC15]" />}
          isOpen={curOpen === 'gpsLocation'}
          onToggle={(id) => toggleAccordion('cards', id, 'gpsLocation')}
          visibility={visProps('gpsLocation')}
        >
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
          <div>
            <label className={LABEL_CLS}>Coordenadas ou Cidade</label>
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
          <AnimationAndTimingControls
            enterAnimation={state.overlays.gpsLocation.enterAnimation}
            loopAnimation={state.overlays.gpsLocation.loopAnimation}
            exitAnimation={state.overlays.gpsLocation.exitAnimation}
            startTime={state.overlays.gpsLocation.startTime}
            endTime={state.overlays.gpsLocation.endTime}
            totalDuration={totalDuration}
            onChange={(patch) => onUpdateOverlay('gpsLocation', patch)}
          />
        </AccordionSection>

        {/* 8. Cronograma da Etapa */}
        <AccordionSection
          id="stageSchedule"
          title="Cronograma da Etapa"
          subtitle={state.stageSchedule.headerLabel}
          icon={<CalendarClock className="h-5 w-5" />}
          isOpen={curOpen === 'stageSchedule'}
          onToggle={(id) => toggleAccordion('cards', id, 'stageSchedule')}
          visibility={visProps('stageSchedule')}
        >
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
        </AccordionSection>

        {/* 9. Apresentação da Especial */}
        <AccordionSection
          id="stageIntro"
          title="Apresentação da Especial"
          subtitle={state.stageIntro.topBannerText}
          icon={<MapIcon className="h-5 w-5" />}
          isOpen={curOpen === 'stageIntro'}
          onToggle={(id) => toggleAccordion('cards', id, 'stageIntro')}
          visibility={visProps('stageIntro')}
        >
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
        </AccordionSection>

        {/* 10. Barra Inferior Oficial */}
        <AccordionSection
          id="broadcastBar"
          title="Barra Inferior Oficial"
          subtitle={
            state.broadcastBar.rightMetricMode === 'time' ? 'Mostrando Tempo' : 'Mostrando Distância'
          }
          icon={<LayoutTemplate className="h-5 w-5 text-[#FACC15]" />}
          isOpen={curOpen === 'broadcastBar'}
          onToggle={(id) => toggleAccordion('cards', id, 'broadcastBar')}
          visibility={visProps('broadcastBar')}
        >
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onUpdateBroadcastBar({ rightMetricMode: 'time' })}
              className={`min-h-[42px] rounded-xl border text-xs font-semibold transition whitespace-nowrap ${
                state.broadcastBar.rightMetricMode === 'time'
                  ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                  : 'border-white/10 bg-zinc-950 text-zinc-400'
              }`}
            >
              Mostrar Tempo
            </button>
            <button
              type="button"
              onClick={() => onUpdateBroadcastBar({ rightMetricMode: 'distance' })}
              className={`min-h-[42px] rounded-xl border text-xs font-semibold transition whitespace-nowrap ${
                state.broadcastBar.rightMetricMode === 'distance'
                  ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                  : 'border-white/10 bg-zinc-950 text-zinc-400'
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
                className={`h-8 w-8 rounded-full border-2 transition ${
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
        </AccordionSection>
      </div>
    );
  }

  // === TAB 4: MARCA D'ÁGUA DO EVENTO (SYNCED WITH HOME SCREEN + TIMING CONTROLS) ===
  if (activeTab === 'marca') {
    const curOpen = openByTab.marca;
    const wm = state.eventWatermark;
    return (
      <div className="space-y-4">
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

        <AccordionSection
          id="watermark"
          title="Logotipo & Marca d'Água do Evento"
          subtitle={wm.enabled ? `Ativa · ${Math.round((wm.opacity ?? 0.45) * 100)}%` : 'Desativada'}
          icon={<Stamp className="h-5 w-5" />}
          isOpen={curOpen === 'watermark'}
          onToggle={(id) => toggleAccordion('marca', id, 'eventWatermark')}
          visibility={{
            visible: wm.enabled && state.overlays.eventWatermark.visible,
            onToggleVisible: () => {
              const nextEnabled = !(wm.enabled && state.overlays.eventWatermark.visible);
              onUpdateEventWatermark?.({ enabled: nextEnabled });
              onUpdateOverlay('eventWatermark', { visible: nextEnabled });
            },
          }}
        >
          <div className="flex items-center gap-3.5">
            <div className="studio-checkerboard flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15">
              <WatermarkThumbnail
                previewEl={watermarkPreviewEl}
                src={wm.src}
                opacity={wm.opacity ?? 0.45}
                mode={wm.mode}
              />
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => watermarkInputRef.current?.click()}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-950 px-3 text-xs font-semibold text-zinc-100 hover:border-[#DC2626] transition whitespace-nowrap"
                >
                  <ImagePlus className="h-4 w-4 shrink-0 text-[#DC2626]" />
                  <span>{wm.src ? 'Trocar Logo' : 'Subir Logo'}</span>
                </button>
                {wm.src && (
                  <button
                    type="button"
                    onClick={() => onUpdateEventWatermark?.({ src: null, enabled: false })}
                    aria-label="Remover marca d'água"
                    className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-white/12 bg-zinc-950 text-zinc-400 hover:text-[#DC2626] transition"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="text-xs text-zinc-400 leading-snug">
                Visualize posição, recorte e opacidade em tempo real no Preview 9:16.
              </p>
            </div>
          </div>

          <div className="flex min-h-[48px] items-center justify-between gap-3 rounded-xl border border-white/8 bg-zinc-950 px-3.5 py-2">
            <div className="min-w-0">
              <span className="block text-xs font-semibold text-zinc-100">
                Ativar Marca d&apos;Água
              </span>
              <span className="block text-[11px] text-zinc-400">
                {wm.enabled ? 'Visível no vídeo, foto e overlay' : 'Desativada na exportação'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={wm.enabled}
              aria-label="Ativar Marca d'Água"
              onClick={() => {
                const nextEnabled = !wm.enabled;
                onUpdateEventWatermark?.({ enabled: nextEnabled });
                if (nextEnabled && !state.overlays.eventWatermark.visible) {
                  onUpdateOverlay('eventWatermark', { visible: true });
                }
              }}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ef4444]/70 ${
                wm.enabled
                  ? 'border-[#ef4444] bg-[#ef4444]'
                  : 'border-white/15 bg-zinc-800'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                  wm.enabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-zinc-300">Tratamento do Fundo</span>
            <div className="grid grid-cols-3 gap-2">
              {WATERMARK_MODE_OPTIONS.map((m) => {
                const active = wm.mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onUpdateEventWatermark?.({ mode: m.id })}
                    className={`min-h-[42px] rounded-xl border px-2 text-xs font-semibold transition whitespace-nowrap ${
                      active
                        ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                        : 'border-white/10 bg-zinc-950 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-zinc-300 font-medium">Opacidade</span>
              <span className="font-mono-tabular font-semibold text-zinc-100">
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
        </AccordionSection>

        <AccordionSection
          id="watermarkTiming"
          title="Animação & Tempo da Marca d'Água"
          subtitle={`${(state.overlays.eventWatermark.startTime ?? 0).toFixed(1)}s – ${(
            state.overlays.eventWatermark.endTime ?? totalDuration
          ).toFixed(1)}s`}
          icon={<Clock className="h-5 w-5" />}
          isOpen={curOpen === 'watermarkTiming'}
          onToggle={(id) => toggleAccordion('marca', id, 'eventWatermark')}
        >
          <AnimationAndTimingControls
            enterAnimation={state.overlays.eventWatermark.enterAnimation}
            loopAnimation={state.overlays.eventWatermark.loopAnimation}
            exitAnimation={state.overlays.eventWatermark.exitAnimation}
            startTime={state.overlays.eventWatermark.startTime}
            endTime={state.overlays.eventWatermark.endTime}
            totalDuration={totalDuration}
            onChange={(patch) => onUpdateOverlay('eventWatermark', patch)}
          />
        </AccordionSection>
      </div>
    );
  }

  // === TAB 5: TEXTOS & CAMADAS (SINGLE-OPEN ACCORDIONS) ===
  const curOpen = openByTab.camadas;
  const overlayIds: OverlayId[] = [
    'eventHeader',
    'minimap',
    'stageStats',
    'crewBadge',
    'podiumSeal',
    'elevationChart',
    'eventWatermark',
    'interviewHeadline',
    'gpsLocation',
    'stageSchedule',
    'stageIntro',
    'broadcastBar',
  ];

  return (
    <div className="space-y-4">
      <AccordionSection
        id="freeTexts"
        title={`Textos Livres Animados (${state.freeTexts.length}/5)`}
        subtitle="Adicionar títulos e legendas personalizadas"
        icon={<Type className="h-5 w-5" />}
        isOpen={curOpen === 'freeTexts'}
        onToggle={(id) => toggleAccordion('camadas', id)}
      >
        <button
          type="button"
          disabled={state.freeTexts.length >= 5}
          onClick={onAddFreeText}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-xs font-bold text-white hover:bg-[#B91C1C] disabled:opacity-40 transition whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Adicionar Novo Texto ({state.freeTexts.length}/5)</span>
        </button>

        {state.freeTexts.length === 0 ? (
          <p className="text-xs text-zinc-400 leading-relaxed">
            Adicione até 5 blocos de texto livre animado com tipografia WRC e tempo exato de aparição.
          </p>
        ) : (
          <div className="space-y-3">
            {state.freeTexts.map((txt, idx) => (
              <div
                key={txt.id}
                className="space-y-3 rounded-xl border border-white/10 bg-zinc-950/90 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectElement({ kind: 'text', id: txt.id })}
                    className="min-h-[40px] text-xs font-bold text-zinc-200 hover:text-[#DC2626] transition"
                  >
                    Texto #{idx + 1} · Selecionar na tela
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onUpdateFreeText(txt.id, { visible: !txt.visible })}
                      aria-label={txt.visible ? 'Ocultar texto' : 'Mostrar texto'}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 bg-zinc-900 text-zinc-300"
                    >
                      {txt.visible ? (
                        <Eye className="h-4 w-4 text-[#DC2626]" />
                      ) : (
                        <EyeOff className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={state.freeTexts.length >= 5}
                      onClick={() => onDuplicateLayer({ kind: 'text', id: txt.id })}
                      aria-label="Duplicar texto"
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 bg-zinc-900 text-zinc-300 disabled:opacity-35"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteFreeText(txt.id)}
                      aria-label="Excluir texto"
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 bg-zinc-900 text-zinc-400 hover:text-[#DC2626]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-zinc-900/70 p-1">
                  {(
                    [
                      { id: 'single', label: '1 Linha' },
                      { id: 'two-line', label: '2 Linhas (Título + Subtítulo)' },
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
                        className={`min-h-[40px] rounded-lg px-2 text-xs font-bold transition whitespace-nowrap truncate ${
                          isMode
                            ? 'bg-[#DC2626] text-white shadow-sm'
                            : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>

                {/* Alinhamento */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-400 shrink-0">Alinhamento:</span>
                  <div className="grid grid-cols-3 gap-1.5 flex-1">
                    {(
                      [
                        { id: 'left', label: 'Esquerda', icon: <AlignLeft className="h-3.5 w-3.5" /> },
                        { id: 'center', label: 'Centro', icon: <AlignCenter className="h-3.5 w-3.5" /> },
                        { id: 'right', label: 'Direita', icon: <AlignRight className="h-3.5 w-3.5" /> },
                      ] as Array<{ id: FreeTextAlign; label: string; icon: React.ReactNode }>
                    ).map((al) => {
                      const isAl = (txt.align || 'center') === al.id;
                      return (
                        <button
                          key={al.id}
                          type="button"
                          onClick={() => onUpdateFreeText(txt.id, { align: al.id })}
                          className={`flex min-h-[38px] items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold transition whitespace-nowrap ${
                            isAl
                              ? 'bg-zinc-800 text-white border border-white/25'
                              : 'border border-white/10 bg-zinc-900/50 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {al.icon}
                          <span className="hidden sm:inline">{al.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Linha 1 (Principal) */}
                <div className="space-y-2 rounded-xl border border-white/8 bg-zinc-900/40 p-2.5">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                    {(txt.layoutMode || 'single') === 'two-line'
                      ? 'Linha 1 (Título Principal)'
                      : 'Texto Principal'}
                  </span>
                  <input
                    type="text"
                    value={txt.text}
                    onChange={(e) =>
                      onUpdateFreeText(txt.id, { text: e.target.value }, `txt-val-${txt.id}`)
                    }
                    placeholder="Ex: PÉ EMBAIXO"
                    className={INPUT_CLS}
                  />

                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-zinc-400 shrink-0">Cor L1:</span>
                    <div className="flex items-center gap-1.5 flex-1">
                      {TEXT_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => onUpdateFreeText(txt.id, { color: hex })}
                          aria-label={`Cor Linha 1 ${hex}`}
                          className={`h-8 w-8 rounded-full border-2 transition ${
                            txt.color.toUpperCase() === hex
                              ? 'border-white scale-110'
                              : 'border-white/25'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                      <input
                        type="color"
                        aria-label="Cor personalizada Linha 1"
                        value={txt.color}
                        onChange={(e) => onUpdateFreeText(txt.id, { color: e.target.value })}
                        className="ml-auto h-8 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                    </div>
                  </div>

                  {(txt.layoutMode || 'single') === 'two-line' && (
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-zinc-300 font-medium">Tamanho Linha 1 (Maior)</span>
                        <span className="font-mono-tabular text-zinc-200">
                          {Math.round((txt.line1Scale ?? 1.2) * 100)}%
                        </span>
                      </div>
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
                    </div>
                  )}
                </div>

                {/* Linha 2 (Secundária - Apenas no modo 2 Linhas) */}
                {(txt.layoutMode || 'single') === 'two-line' && (
                  <div className="space-y-2 rounded-xl border border-amber-400/20 bg-zinc-900/40 p-2.5">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      Linha 2 (Subtítulo Menor)
                    </span>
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
                      placeholder="Ex: SS2 • CURVA DE ALTA"
                      className={INPUT_CLS}
                    />

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-zinc-400 shrink-0">Cor L2:</span>
                      <div className="flex items-center gap-1.5 flex-1">
                        {TEXT_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => onUpdateFreeText(txt.id, { subtitleColor: hex })}
                            aria-label={`Cor Linha 2 ${hex}`}
                            className={`h-8 w-8 rounded-full border-2 transition ${
                              (txt.subtitleColor || '#FACC15').toUpperCase() === hex
                                ? 'border-white scale-110'
                                : 'border-white/25'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        <input
                          type="color"
                          aria-label="Cor personalizada Linha 2"
                          value={txt.subtitleColor || '#FACC15'}
                          onChange={(e) =>
                            onUpdateFreeText(txt.id, { subtitleColor: e.target.value })
                          }
                          className="ml-auto h-8 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-zinc-300 font-medium">Tamanho Linha 2 (Menor)</span>
                        <span className="font-mono-tabular text-zinc-200">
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
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div className="relative">
                    <select
                      aria-label="Estilo do Texto"
                      value={txt.style}
                      onChange={(e) =>
                        onUpdateFreeText(txt.id, { style: e.target.value as FreeTextStyle })
                      }
                      className={SELECT_CLS}
                    >
                      <option value="clean-outline">Contorno Forte</option>
                      <option value="red-banner">Faixa Vermelha</option>
                      <option value="dark-box">Caixa Escura</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  </div>

                  <div className="relative">
                    <select
                      aria-label="Tipografia do Texto"
                      value={txt.font}
                      onChange={(e) =>
                        onUpdateFreeText(txt.id, { font: e.target.value as FreeTextFont })
                      }
                      className={SELECT_CLS}
                    >
                      <option value="condensed">Condensada WRC</option>
                      <option value="impact">Impacto</option>
                      <option value="modern">Moderna</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  </div>
                </div>

                <AnimationAndTimingControls
                  enterAnimation={txt.enterAnimation}
                  loopAnimation={txt.loopAnimation}
                  exitAnimation={txt.exitAnimation}
                  startTime={txt.startTime}
                  endTime={txt.endTime}
                  totalDuration={totalDuration}
                  onChange={(patch) => onUpdateFreeText(txt.id, patch)}
                />
              </div>
            ))}
          </div>
        )}
      </AccordionSection>

      <AccordionSection
        id="layers"
        title={`Camadas & Visibilidade (${overlayIds.length})`}
        subtitle="Mostrar, ocultar ou duplicar cards"
        icon={<Layers className="h-5 w-5" />}
        isOpen={curOpen === 'layers'}
        onToggle={(id) => toggleAccordion('camadas', id)}
      >
        <div className="space-y-2">
          {overlayIds.map((id) => {
            const ov = state.overlays[id];
            const effEnd = ov.endTime ?? totalDuration;
            return (
              <div
                key={id}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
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
                  className="min-h-[40px] min-w-0 flex-1 text-left"
                >
                  <div className="text-xs font-bold text-white truncate">
                    {ELEMENT_LABELS[id]}
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[11px] text-zinc-400">
                    {(ov.startTime ?? 0).toFixed(1)}s – {effEnd.toFixed(1)}s ·{' '}
                    {ov.bgStyle === 'card' ? 'Card Escuro' : 'Fundo Limpo'}
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdateOverlay(id, { visible: !ov.visible })}
                    title={ov.visible ? 'Ocultar camada' : 'Mostrar camada'}
                    aria-label={ov.visible ? 'Ocultar camada' : 'Mostrar camada'}
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 bg-zinc-900 text-zinc-200 hover:border-white/25"
                  >
                    {ov.visible ? (
                      <Eye className="h-4 w-4 text-[#DC2626]" />
                    ) : (
                      <EyeOff className="h-4 w-4 text-zinc-500" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={state.freeTexts.length >= 5}
                    onClick={() => onDuplicateLayer({ kind: 'overlay', id })}
                    title="Duplicar como Texto Livre"
                    aria-label="Duplicar como Texto Livre"
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 bg-zinc-900 text-zinc-200 hover:border-white/25 disabled:opacity-35"
                  >
                    <Copy className="h-4 w-4" />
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

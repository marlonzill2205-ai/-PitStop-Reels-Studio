import React, { useRef } from 'react';
import {
  Award,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Film,
  Flame,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Map as MapIcon,
  Mountain,
  Music,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Timer,
  Trash2,
  Trophy,
  Upload,
  Volume2,
} from 'lucide-react';
import type {
  AudioConfig,
  AudioTrackId,
  CrewBadgeConfig,
  CrewFlagId,
  EventHeaderConfig,
  LayoutPresetId,
  MinimapConfig,
  OverlayId,
  OverlayStyle,
  RallyStage,
  StageStatsConfig,
  StudioState,
} from '../types/studio';
import { BUILTIN_AUDIO_TRACKS } from '../utils/audioEngine';
import { VISUAL_FILTERS } from '../utils/canvasFilters';
import { calculateAvgSpeedKmh } from '../utils/kmlParser';
import { LAYOUT_PRESETS } from '../utils/layoutPresets';
import { CREW_FLAG_OPTIONS } from '../utils/storage';

export type StudioTab = 'pista' | 'midia' | 'cards' | 'minimapa' | 'audio';

interface EditorPanelsProps {
  activeTab: StudioTab;
  state: StudioState;
  selectedOverlay: OverlayId | null;
  activeLayoutPreset: LayoutPresetId | null;
  previewingTrackId: AudioTrackId | null;
  onSelectOverlay: (id: OverlayId | null) => void;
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
  onUploadMedia: (file: File) => void;
  onResetSampleMedia: () => void;
  onCenterMedia: () => void;
  onUpdateMedia: (patch: Partial<StudioState['media']>) => void;
  onUpdateDuration: (sec: number) => void;
  onUseOriginalVideoDuration: () => void;
  onUpdateOverlay: (id: OverlayId, patch: Partial<StudioState['overlays'][OverlayId]>) => void;
  onUpdateMinimap: (patch: Partial<MinimapConfig>) => void;
  onUpdateStageStats: (patch: Partial<StageStatsConfig>) => void;
  onUpdateCrewBadge: (patch: Partial<CrewBadgeConfig>) => void;
  onUpdateEventHeader: (patch: Partial<EventHeaderConfig>) => void;
  onUploadLogo: (file: File) => void;
  onUpdateAudio: (patch: Partial<AudioConfig>) => void;
  onTogglePreviewTrack: (trackId: AudioTrackId) => void;
  onTestSfx: (sfx: 'countdown' | 'engine') => void;
}

const MINIMAP_COLORS = [
  '#DC2626',
  '#FACC15',
  '#22D3EE',
  '#4ADE80',
  '#F97316',
  '#FFFFFF',
];

const DURATION_PRESETS = [5, 10, 15, 30, 60];

function StyleToggleButtons({
  value,
  cleanLabel = 'Fundo Limpo',
  cardLabel = 'Card Translúcido',
  onChange,
}: {
  value: OverlayStyle;
  cleanLabel?: string;
  cardLabel?: string;
  onChange: (style: OverlayStyle) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-950 p-1 border border-white/10">
      <button
        type="button"
        onClick={() => onChange('clean')}
        className={`h-8 rounded-md px-2 text-xs font-medium transition whitespace-nowrap ${
          value === 'clean'
            ? 'bg-zinc-800 text-white shadow-sm'
            : 'text-zinc-400 hover:text-zinc-200'
        }`}
      >
        {cleanLabel}
      </button>
      <button
        type="button"
        onClick={() => onChange('card')}
        className={`h-8 rounded-md px-2 text-xs font-medium transition whitespace-nowrap ${
          value === 'card'
            ? 'bg-zinc-800 text-white shadow-sm'
            : 'text-zinc-400 hover:text-zinc-200'
        }`}
      >
        {cardLabel}
      </button>
    </div>
  );
}

export const EditorPanels: React.FC<EditorPanelsProps> = ({
  activeTab,
  state,
  activeLayoutPreset,
  previewingTrackId,
  onSelectOverlay,
  onApplyLayoutPreset,
  onUploadKml,
  onResetSampleKml,
  onSelectStage,
  onRenameStage,
  onUpdateStageDetails,
  onToggleIgnoreTransit,
  onRefreshElevation,
  onUploadMedia,
  onResetSampleMedia,
  onCenterMedia,
  onUpdateMedia,
  onUpdateDuration,
  onUseOriginalVideoDuration,
  onUpdateOverlay,
  onUpdateMinimap,
  onUpdateStageStats,
  onUpdateCrewBadge,
  onUpdateEventHeader,
  onUploadLogo,
  onUpdateAudio,
  onTogglePreviewTrack,
  onTestSfx,
}) => {
  const kmlInputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const visibleStages: RallyStage[] = state.ignoreTransit
    ? state.stages.filter((s) => !s.isIgnoredByDefault)
    : state.stages;

  const activeStage =
    state.stages.find((s) => s.id === state.activeStageId) || visibleStages[0] || state.stages[0];

  const avgSpeed = activeStage
    ? calculateAvgSpeedKmh(activeStage.distanceKm, state.stageStats.officialTime)
    : null;

  // === TAB 1: PISTA ===
  if (activeTab === 'pista') {
    return (
      <div className="space-y-5">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Arquivo de Traçado (.KML)
            </h2>
            <button
              type="button"
              onClick={onResetSampleKml}
              className="text-xs font-medium text-zinc-400 hover:text-white transition"
            >
              Restaurar Exemplo
            </button>
          </div>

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

          <button
            type="button"
            onClick={() => kmlInputRef.current?.click()}
            className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-900/60 px-4 py-2.5 text-sm font-medium text-zinc-100 hover:border-[#DC2626] hover:bg-zinc-900 transition"
          >
            <Upload className="h-4 w-4 text-[#DC2626]" />
            <span>Importar arquivo .KML</span>
          </button>

          <label className="flex items-center justify-between gap-3 rounded-xl bg-zinc-900/50 border border-white/5 px-3 py-2.5 cursor-pointer">
            <span className="text-xs text-zinc-300">
              Ignorar trechos &ldquo;Deslocamento&rdquo; e &ldquo;Apoio&rdquo;
            </span>
            <input
              type="checkbox"
              checked={state.ignoreTransit}
              onChange={(e) => onToggleIgnoreTransit(e.target.checked)}
              className="h-4 w-4 accent-[#DC2626] rounded"
            />
          </label>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Pista de Referência ({visibleStages.length})
            </h2>
          </div>

          <div className="space-y-1.5">
            {visibleStages.map((stage) => {
              const isSelected = stage.id === activeStage?.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => onSelectStage(stage.id)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? 'border-[#DC2626] bg-[#DC2626]/10'
                      : 'border-white/8 bg-zinc-900/50 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-white">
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
        </div>

        {activeStage && (
          <div className="space-y-3 border-t border-white/10 pt-4">
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                Nome da Especial (exibido nos cards)
              </label>
              <input
                type="text"
                value={activeStage.customName}
                onChange={(e) => onRenameStage(activeStage.id, e.target.value)}
                placeholder="Ex: SS1 — Serra das Antas"
                className="w-full h-10 rounded-xl border border-white/10 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none"
              />
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Linha 1 — Extensão Oficial
                </label>
                <input
                  type="text"
                  value={activeStage.officialLengthLine}
                  onChange={(e) =>
                    onUpdateStageDetails(activeStage.id, { officialLengthLine: e.target.value })
                  }
                  placeholder="Ex: EXTENSÃO OFICIAL: 9,6 km"
                  className="w-full h-10 rounded-xl border border-white/10 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Linha 2 — Largadas / Horários
                </label>
                <input
                  type="text"
                  value={activeStage.scheduleLine}
                  onChange={(e) =>
                    onUpdateStageDetails(activeStage.id, { scheduleLine: e.target.value })
                  }
                  placeholder="Ex: LARGADAS: SS1 11:45h • SS3 13:40h • SS5 15:35h"
                  className="w-full h-10 rounded-xl border border-white/10 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-white/8 bg-zinc-900/60 p-2.5">
                <div className="text-[11px] text-zinc-400">Distância</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-bold text-white">
                  {activeStage.distanceKm.toFixed(2)} km
                </div>
              </div>
              <div className="rounded-xl border border-white/8 bg-zinc-900/60 p-2.5">
                <div className="text-[11px] text-zinc-400">Alt. Máxima</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-bold text-white">
                  {activeStage.maxElevation !== null ? `${activeStage.maxElevation} m` : '...'}
                </div>
              </div>
              <div className="rounded-xl border border-white/8 bg-zinc-900/60 p-2.5">
                <div className="text-[11px] text-zinc-400">Ganho D+</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-bold text-white">
                  {activeStage.elevationGain !== null ? `+${activeStage.elevationGain} m` : '...'}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>
                Elevação:{' '}
                {activeStage.elevationSource === 'open-meteo'
                  ? 'Open-Meteo API (real)'
                  : activeStage.elevationSource === 'kml'
                  ? 'Dados do KML'
                  : activeStage.elevationSource === 'loading'
                  ? 'Consultando Open-Meteo...'
                  : 'Perfil estimado offline'}
              </span>
              <button
                type="button"
                onClick={() => onRefreshElevation(activeStage.id)}
                className="inline-flex items-center gap-1 text-zinc-300 hover:text-white transition"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Atualizar</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // === TAB 2: MÍDIA + GALERIA DE 10 FILTROS VISUAIS ===
  if (activeTab === 'midia') {
    const activeFilterMeta =
      VISUAL_FILTERS.find((f) => f.id === state.media.visualFilter) || VISUAL_FILTERS[0];

    return (
      <div className="space-y-5">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Foto ou Vídeo de Fundo
            </h2>
            <button
              type="button"
              onClick={onResetSampleMedia}
              className="text-xs font-medium text-zinc-400 hover:text-white transition"
            >
              Foto Padrão
            </button>
          </div>

          <input
            ref={mediaInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadMedia(f);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => mediaInputRef.current?.click()}
            className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-900/60 px-4 py-2.5 text-sm font-medium text-zinc-100 hover:border-[#DC2626] hover:bg-zinc-900 transition"
          >
            {state.media.type === 'video' ? (
              <Film className="h-4 w-4 text-[#DC2626]" />
            ) : (
              <ImageIcon className="h-4 w-4 text-[#DC2626]" />
            )}
            <span>Subir Foto ou Vídeo (.jpg, .png, .mp4, .mov)</span>
          </button>

          <div className="flex items-center justify-between text-xs text-zinc-400 px-1">
            <span className="truncate max-w-[210px]">{state.media.fileName}</span>
            <span>Arraste na tela para enquadrar</span>
          </div>
        </div>

        {/* 10 Visual Filter Presets Gallery */}
        <div className="space-y-3 border-t border-white/10 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[#DC2626]" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Filtros & Presets Visuais
              </h3>
            </div>
            <span className="text-xs font-medium text-zinc-200 truncate max-w-[140px]">
              {activeFilterMeta.shortName}
            </span>
          </div>

          <div className="studio-scroll flex gap-2 overflow-x-auto pb-2">
            {VISUAL_FILTERS.map((preset) => {
              const isActive = state.media.visualFilter === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onUpdateMedia({ visualFilter: preset.id })}
                  className={`group flex w-[74px] shrink-0 flex-col items-center gap-1.5 rounded-xl p-1 transition ${
                    isActive
                      ? 'bg-[#DC2626]/15 ring-2 ring-[#DC2626]'
                      : 'bg-zinc-900/60 hover:bg-zinc-900 border border-white/8'
                  }`}
                >
                  <div className="relative h-14 w-full overflow-hidden rounded-lg bg-zinc-800">
                    {state.media.type === 'image' ? (
                      <img
                        src={state.media.src}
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
                    {preset.id === 'color-splash' && (
                      <div className="pointer-events-none absolute bottom-1 right-1 h-2.5 w-2.5 rounded-full bg-[#DC2626] ring-1 ring-white" />
                    )}
                  </div>
                  <span
                    className={`w-full truncate text-center text-[10px] font-medium ${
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
                <span className="text-zinc-300">Intensidade do Filtro ({activeFilterMeta.name})</span>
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
                  onUpdateMedia({ filterIntensity: Number.parseFloat(e.target.value) })
                }
                className="studio-slider w-full"
              />
            </div>
          )}
        </div>

        {/* Framing: Zoom & Center */}
        <div className="space-y-3 border-t border-white/10 pt-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Enquadramento
            </span>
            <button
              type="button"
              onClick={onCenterMedia}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700 transition"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Centralizar</span>
            </button>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-zinc-300">Zoom (ou pinça / scroll na tela)</span>
              <span className="font-mono-tabular text-zinc-100">{state.media.zoom.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={state.media.zoom}
              onChange={(e) => onUpdateMedia({ zoom: Number.parseFloat(e.target.value) })}
              className="studio-slider w-full"
            />
          </div>

          {state.media.type === 'image' && (
            <label className="flex items-center justify-between gap-3 rounded-xl bg-zinc-900/50 border border-white/5 px-3 py-2.5 cursor-pointer">
              <span className="text-xs text-zinc-200">Efeito Ken Burns (zoom lento no vídeo)</span>
              <input
                type="checkbox"
                checked={state.media.kenBurns}
                onChange={(e) => onUpdateMedia({ kenBurns: e.target.checked })}
                className="h-4 w-4 accent-[#DC2626] rounded"
              />
            </label>
          )}
        </div>

        {/* Video Duration */}
        <div className="space-y-3 border-t border-white/10 pt-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Duração do Reels
            </span>
            <span className="font-mono-tabular text-xs font-semibold text-white">
              {state.durationSec}s
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {DURATION_PRESETS.map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => onUpdateDuration(sec)}
                className={`h-9 rounded-lg text-xs font-semibold font-mono-tabular transition ${
                  Math.round(state.durationSec) === sec
                    ? 'bg-[#DC2626] text-white'
                    : 'bg-zinc-900 text-zinc-300 border border-white/10 hover:border-white/25'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs text-zinc-400 whitespace-nowrap">Livre (3–120s):</label>
            <input
              type="number"
              min={3}
              max={120}
              step={1}
              value={state.durationSec}
              onChange={(e) => {
                const v = Number.parseFloat(e.target.value);
                if (Number.isFinite(v)) {
                  onUpdateDuration(Math.max(3, Math.min(120, v)));
                }
              }}
              className="w-20 h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm font-mono-tabular text-white focus:border-[#DC2626] focus:outline-none"
            />
            {state.media.type === 'video' && state.media.originalVideoDuration && (
              <button
                type="button"
                onClick={onUseOriginalVideoDuration}
                className="flex-1 h-9 rounded-lg border border-[#DC2626]/50 bg-[#DC2626]/15 px-2.5 text-xs font-medium text-white hover:bg-[#DC2626]/25 transition truncate"
              >
                Duração Original ({Math.round(state.media.originalVideoDuration)}s)
              </button>
            )}
          </div>
        </div>

        {/* Color & Vignette Adjustments */}
        <div className="space-y-3 border-t border-white/10 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Luz e Vinheta
          </h3>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-zinc-300">Brilho</span>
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
              onChange={(e) => onUpdateMedia({ brightness: Number.parseFloat(e.target.value) })}
              className="studio-slider w-full"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-zinc-300">Contraste</span>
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
              onChange={(e) => onUpdateMedia({ contrast: Number.parseFloat(e.target.value) })}
              className="studio-slider w-full"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-zinc-300">Vinheta escura nas bordas</span>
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
              onChange={(e) => onUpdateMedia({ vignette: Number.parseFloat(e.target.value) })}
              className="studio-slider w-full"
            />
          </div>
        </div>
      </div>
    );
  }

  // === TAB 3: CARDS + PRESETS PRONTOS DE LAYOUT ===
  if (activeTab === 'cards') {
    return (
      <div className="space-y-4">
        {/* Compact 1-Line Layout Preset Selector */}
        <div className="relative">
          <LayoutTemplate className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#DC2626]" />
          <select
            aria-label="Escolher Preset de Layout"
            value={activeLayoutPreset ?? ''}
            onChange={(e) => {
              const value = e.target.value as LayoutPresetId | '';
              if (value) onApplyLayoutPreset(value);
            }}
            className="w-full h-10 appearance-none rounded-xl border border-white/10 bg-zinc-900/70 pl-9 pr-9 text-xs font-semibold text-white hover:border-white/25 focus:border-[#DC2626] focus:outline-none transition cursor-pointer"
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

        {/* Card 1: Event Header & Logo */}
        <section className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelectOverlay('eventHeader')}
              className="text-sm font-semibold text-white hover:text-[#DC2626] transition text-left"
            >
              Cabeçalho do Evento & Logo
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateOverlay('eventHeader', { visible: !state.overlays.eventHeader.visible })
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 h-8 text-xs font-medium transition ${
                state.overlays.eventHeader.visible
                  ? 'bg-zinc-800 text-white'
                  : 'bg-zinc-950 text-zinc-500 border border-white/10'
              }`}
            >
              {state.overlays.eventHeader.visible ? (
                <Eye className="h-3.5 w-3.5 text-[#DC2626]" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" />
              )}
              <span>{state.overlays.eventHeader.visible ? 'Visível' : 'Oculto'}</span>
            </button>
          </div>

          <StyleToggleButtons
            value={state.overlays.eventHeader.bgStyle}
            onChange={(bgStyle) => onUpdateOverlay('eventHeader', { bgStyle })}
          />

          <div className="space-y-2">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                Título do Evento
              </label>
              <input
                type="text"
                value={state.eventHeader.title}
                onChange={(e) => onUpdateEventHeader({ title: e.target.value })}
                placeholder="Nome do Campeonato"
                className="w-full h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm text-white focus:border-[#DC2626] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                Subtítulo / Parque de Apoio
              </label>
              <input
                type="text"
                value={state.eventHeader.subtitle}
                onChange={(e) => onUpdateEventHeader({ subtitle: e.target.value })}
                placeholder="Data e Local (ex: Parque Serviços • Etapa Oficial)"
                className="w-full h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm text-white focus:border-[#DC2626] focus:outline-none"
              />
            </div>
          </div>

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

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => logoInputRef.current?.click()}
              className="flex-1 h-9 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-zinc-950 px-3 text-xs font-medium text-zinc-200 hover:border-[#DC2626] transition"
            >
              <Award className="h-3.5 w-3.5 text-[#DC2626]" />
              <span>{state.eventHeader.logoSrc ? 'Trocar Logo PNG' : 'Subir Logo PNG'}</span>
            </button>
            {state.eventHeader.logoSrc && (
              <button
                type="button"
                onClick={() => onUpdateEventHeader({ logoSrc: null })}
                aria-label="Remover logo"
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-white/10 bg-zinc-950 text-zinc-400 hover:text-white transition"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer pl-1">
              <input
                type="checkbox"
                checked={state.eventHeader.showLogo}
                onChange={(e) => onUpdateEventHeader({ showLogo: e.target.checked })}
                className="h-4 w-4 accent-[#DC2626] rounded"
              />
              <span>Logo</span>
            </label>
          </div>
        </section>

        {/* Card 2: Stage Stats, Official Time & Avg Speed */}
        <section className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelectOverlay('stageStats')}
              className="text-sm font-semibold text-white hover:text-[#DC2626] transition text-left"
            >
              Especial, Tempo & Média
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateOverlay('stageStats', { visible: !state.overlays.stageStats.visible })
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 h-8 text-xs font-medium transition ${
                state.overlays.stageStats.visible
                  ? 'bg-zinc-800 text-white'
                  : 'bg-zinc-950 text-zinc-500 border border-white/10'
              }`}
            >
              {state.overlays.stageStats.visible ? (
                <Eye className="h-3.5 w-3.5 text-[#DC2626]" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" />
              )}
              <span>{state.overlays.stageStats.visible ? 'Visível' : 'Oculto'}</span>
            </button>
          </div>

          <StyleToggleButtons
            value={state.overlays.stageStats.bgStyle}
            onChange={(bgStyle) => onUpdateOverlay('stageStats', { bgStyle })}
          />

          {activeStage && (
            <div className="space-y-2">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Linha 1 — Extensão Oficial
                </label>
                <input
                  type="text"
                  value={activeStage.officialLengthLine}
                  onChange={(e) =>
                    onUpdateStageDetails(activeStage.id, { officialLengthLine: e.target.value })
                  }
                  placeholder="Ex: EXTENSÃO OFICIAL: 9,6 km"
                  className="w-full h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Linha 2 — Largadas / Horários
                </label>
                <input
                  type="text"
                  value={activeStage.scheduleLine}
                  onChange={(e) =>
                    onUpdateStageDetails(activeStage.id, { scheduleLine: e.target.value })
                  }
                  placeholder="Ex: LARGADAS: SS1 11:45h • SS3 13:40h • SS5 15:35h"
                  className="w-full h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                Tempo Oficial (MM:SS.d)
              </label>
              <input
                type="text"
                value={state.stageStats.officialTime}
                onChange={(e) => onUpdateStageStats({ officialTime: e.target.value })}
                placeholder="08:42.5"
                className="w-full h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm font-mono-tabular text-white focus:border-[#DC2626] focus:outline-none"
              />
            </div>
            <div>
              <div className="text-[11px] text-zinc-400 mb-1">Média Calculada</div>
              <div className="flex h-9 items-center rounded-lg border border-white/8 bg-zinc-950/70 px-2.5 font-mono-tabular text-sm font-bold text-[#DC2626]">
                {avgSpeed ? `${avgSpeed.toFixed(1)} km/h` : '-- km/h'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={state.stageStats.showTime}
                onChange={(e) => onUpdateStageStats({ showTime: e.target.checked })}
                className="h-4 w-4 accent-[#DC2626] rounded"
              />
              <span>Exibir Tempo</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={state.stageStats.showAvgSpeed}
                onChange={(e) => onUpdateStageStats({ showAvgSpeed: e.target.checked })}
                className="h-4 w-4 accent-[#DC2626] rounded"
              />
              <span>Exibir Média</span>
            </label>
          </div>
        </section>

        {/* Card 3: Crew Badge & Podium Trophy */}
        <section className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelectOverlay('crewBadge')}
              className="text-sm font-semibold text-white hover:text-[#DC2626] transition text-left"
            >
              Badge da Dupla & Pódio
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateOverlay('crewBadge', { visible: !state.overlays.crewBadge.visible })
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 h-8 text-xs font-medium transition ${
                state.overlays.crewBadge.visible
                  ? 'bg-zinc-800 text-white'
                  : 'bg-zinc-950 text-zinc-500 border border-white/10'
              }`}
            >
              {state.overlays.crewBadge.visible ? (
                <Eye className="h-3.5 w-3.5 text-[#DC2626]" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" />
              )}
              <span>{state.overlays.crewBadge.visible ? 'Visível' : 'Oculto'}</span>
            </button>
          </div>

          <StyleToggleButtons
            value={state.overlays.crewBadge.bgStyle}
            onChange={(bgStyle) => onUpdateOverlay('crewBadge', { bgStyle })}
          />

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Nº Carro</label>
              <input
                type="text"
                value={state.crewBadge.carNumber}
                onChange={(e) => onUpdateCrewBadge({ carNumber: e.target.value })}
                placeholder="11"
                className="w-full h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm font-mono-tabular text-white focus:border-[#DC2626] focus:outline-none"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] text-zinc-400 mb-1">
                Categoria / Rótulo do Pódio
              </label>
              <input
                type="text"
                value={state.crewBadge.category}
                onChange={(e) => onUpdateCrewBadge({ category: e.target.value })}
                placeholder="GERAL / RALLY 5 / RC2"
                className="w-full h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm text-white focus:border-[#DC2626] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Piloto</label>
              <input
                type="text"
                value={state.crewBadge.driver}
                onChange={(e) => onUpdateCrewBadge({ driver: e.target.value })}
                placeholder="Nome do Piloto"
                className="w-full h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm text-white focus:border-[#DC2626] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Navegador</label>
              <input
                type="text"
                value={state.crewBadge.coDriver}
                onChange={(e) => onUpdateCrewBadge({ coDriver: e.target.value })}
                placeholder="Nome do Navegador"
                className="w-full h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm text-white focus:border-[#DC2626] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Bandeira</label>
              <div className="relative">
                <select
                  aria-label="Selecionar Bandeira"
                  value={state.crewBadge.flag || 'none'}
                  onChange={(e) =>
                    onUpdateCrewBadge({ flag: e.target.value as CrewFlagId })
                  }
                  className="w-full h-9 appearance-none rounded-lg border border-white/10 bg-zinc-950 pl-2.5 pr-7 text-xs font-medium text-white focus:border-[#DC2626] focus:outline-none cursor-pointer"
                >
                  {CREW_FLAG_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                Modelo / Categoria do Carro
              </label>
              <input
                type="text"
                value={state.crewBadge.carModel}
                onChange={(e) => onUpdateCrewBadge({ carModel: e.target.value })}
                placeholder="Peugeot 208 Rally4"
                className="w-full h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Equipe</label>
              <input
                type="text"
                value={state.crewBadge.team}
                onChange={(e) => onUpdateCrewBadge({ team: e.target.value })}
                placeholder="Equipe Rally"
                className="w-full h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm text-white focus:border-[#DC2626] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">@Instagram</label>
              <input
                type="text"
                value={state.crewBadge.instagram}
                onChange={(e) => onUpdateCrewBadge({ instagram: e.target.value })}
                placeholder="@dupla_rally"
                className="w-full h-9 rounded-lg border border-white/10 bg-zinc-950 px-2.5 text-sm text-white focus:border-[#DC2626] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <Trophy className="h-3.5 w-3.5 text-amber-400" />
              <span>Colocação / Pódio com Troféu</span>
            </label>
            <div className="grid grid-cols-5 gap-1.5">
              {[
                { label: 'Oculto', val: '' },
                { label: '1º', val: '1º', color: 'text-[#FACC15]' },
                { label: '2º', val: '2º', color: 'text-[#E2E8F0]' },
                { label: '3º', val: '3º', color: 'text-[#D97706]' },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => onUpdateCrewBadge({ placement: opt.val })}
                  className={`h-9 rounded-lg text-xs font-bold transition ${
                    state.crewBadge.placement === opt.val
                      ? 'bg-zinc-800 border border-[#DC2626] text-white'
                      : 'bg-zinc-950 border border-white/10 text-zinc-300 hover:border-white/25'
                  } ${opt.color || ''}`}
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
                className="h-9 rounded-lg border border-white/10 bg-zinc-950 px-2 text-center text-xs font-semibold text-white focus:border-[#DC2626] focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* Card 4: Altimetry Elevation Profile */}
        <section className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelectOverlay('elevationChart')}
              className="flex items-center gap-2 text-sm font-semibold text-white hover:text-[#DC2626] transition text-left"
            >
              <Mountain className="h-4 w-4 text-[#DC2626]" />
              <span>Gráfico de Altimetria</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateOverlay('elevationChart', {
                  visible: !state.overlays.elevationChart.visible,
                })
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 h-8 text-xs font-medium transition ${
                state.overlays.elevationChart.visible
                  ? 'bg-zinc-800 text-white'
                  : 'bg-zinc-950 text-zinc-500 border border-white/10'
              }`}
            >
              {state.overlays.elevationChart.visible ? (
                <Eye className="h-3.5 w-3.5 text-[#DC2626]" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" />
              )}
              <span>{state.overlays.elevationChart.visible ? 'Visível' : 'Oculto'}</span>
            </button>
          </div>

          <StyleToggleButtons
            value={state.overlays.elevationChart.bgStyle}
            onChange={(bgStyle) => onUpdateOverlay('elevationChart', { bgStyle })}
          />
        </section>
      </div>
    );
  }

  // === TAB 4: MINIMAPA ===
  if (activeTab === 'minimapa') {
    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => onSelectOverlay('minimap')}
            className="flex items-center gap-2 text-sm font-semibold text-white hover:text-[#DC2626] transition"
          >
            <MapIcon className="h-4 w-4 text-[#DC2626]" />
            <span>Minimapa Animado da Pista</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateOverlay('minimap', { visible: !state.overlays.minimap.visible })}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 h-8 text-xs font-medium transition ${
              state.overlays.minimap.visible
                ? 'bg-zinc-800 text-white'
                : 'bg-zinc-950 text-zinc-500 border border-white/10'
            }`}
          >
            {state.overlays.minimap.visible ? (
              <Eye className="h-3.5 w-3.5 text-[#DC2626]" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            )}
            <span>{state.overlays.minimap.visible ? 'Visível' : 'Oculto'}</span>
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-400">
            <Layers className="h-3.5 w-3.5" />
            <span>Estilo do Minimapa</span>
          </div>
          <StyleToggleButtons
            value={state.overlays.minimap.bgStyle}
            cleanLabel="Traçado Limpo"
            cardLabel="Fundo Translúcido"
            onChange={(bgStyle) => onUpdateOverlay('minimap', { bgStyle })}
          />
        </div>

        <div className="space-y-2 border-t border-white/10 pt-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-300">Cor do Traçado & Ponto Neon</span>
            <span className="font-mono-tabular text-zinc-400 uppercase">{state.minimap.color}</span>
          </div>
          <div className="flex items-center gap-2">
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
            <label className="ml-auto flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-900 px-2 text-xs text-zinc-300 cursor-pointer">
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

        <div className="space-y-4 border-t border-white/10 pt-4">
          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-zinc-300">Espessura da linha</span>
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
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-zinc-300">Intensidade do Brilho Neon</span>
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

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-zinc-300">Tamanho do Minimapa</span>
              <span className="font-mono-tabular text-zinc-100">
                {Math.round(state.overlays.minimap.scale * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.8}
              step={0.05}
              value={state.overlays.minimap.scale}
              onChange={(e) =>
                onUpdateOverlay('minimap', { scale: Number.parseFloat(e.target.value) })
              }
              className="studio-slider w-full"
            />
          </div>
        </div>

        <div className="border-t border-white/10 pt-4">
          <label className="flex items-center justify-between gap-3 rounded-xl bg-zinc-900/60 border border-white/8 px-3 py-3 cursor-pointer">
            <span className="text-xs text-zinc-200 leading-relaxed">
              Mostrar Demais Especiais ao Fundo (20% opacidade)
            </span>
            <input
              type="checkbox"
              checked={state.minimap.showOtherStages}
              onChange={(e) => onUpdateMinimap({ showOtherStages: e.target.checked })}
              className="h-4 w-4 shrink-0 accent-[#DC2626] rounded"
            />
          </label>
        </div>
      </div>
    );
  }

  // === TAB 5: ÁUDIO (BIBLIOTECA EMBUTIDA WEB AUDIO API) ===
  return (
    <div className="space-y-5">
      {/* Built-in Music Selector */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-1.5">
          <Music className="h-3.5 w-3.5 text-[#DC2626]" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Trilha Sonora Embutida (Web Audio)
          </h2>
        </div>

        <div className="space-y-1.5">
          {BUILTIN_AUDIO_TRACKS.map((track) => {
            const isSelected = state.audio.trackId === track.id;
            const isPreviewing = previewingTrackId === track.id;

            return (
              <div
                key={track.id}
                className={`flex items-center gap-2 rounded-xl border p-2.5 transition ${
                  isSelected
                    ? 'border-[#DC2626] bg-[#DC2626]/10'
                    : 'border-white/8 bg-zinc-900/50 hover:border-white/20'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onUpdateAudio({ trackId: track.id })}
                  className="flex-1 min-w-0 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-white">
                      {track.name}
                    </span>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" />}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                    {track.subtitle}
                  </div>
                </button>

                {track.id !== 'none' && (
                  <button
                    type="button"
                    onClick={() => onTogglePreviewTrack(track.id)}
                    title={isPreviewing ? 'Parar pré-escuta' : 'Pré-escutar trilha'}
                    aria-label={isPreviewing ? 'Parar pré-escuta' : 'Pré-escutar trilha'}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition ${
                      isPreviewing
                        ? 'border-[#DC2626] bg-[#DC2626] text-white'
                        : 'border-white/10 bg-zinc-950 text-zinc-200 hover:border-white/30'
                    }`}
                  >
                    {isPreviewing ? (
                      <Square className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5 ml-0.5" />
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Synchronized Rally Sound Effects */}
      <div className="space-y-2.5 border-t border-white/10 pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
          Efeitos Sonoros de Rally (Sincronizados)
        </h3>

        <div className="rounded-xl border border-white/8 bg-zinc-900/50 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="flex flex-1 items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={state.audio.countdownSfx}
                onChange={(e) => onUpdateAudio({ countdownSfx: e.target.checked })}
                className="h-4 w-4 shrink-0 accent-[#DC2626] rounded"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Timer className="h-3.5 w-3.5 text-[#DC2626]" />
                  <span>Contagem Regressiva de Largada</span>
                </div>
                <div className="text-[11px] text-zinc-400">
                  Bip-Bip-Bip + Largada nos primeiros 2 segundos
                </div>
              </div>
            </label>
            <button
              type="button"
              onClick={() => onTestSfx('countdown')}
              title="Ouvir efeito"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-zinc-950 text-zinc-300 hover:text-white"
            >
              <Play className="h-3 w-3 ml-0.5" />
            </button>
          </div>

          <div className="h-px bg-white/8" />

          <div className="flex items-center justify-between gap-2">
            <label className="flex flex-1 items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={state.audio.engineTurboSfx}
                onChange={(e) => onUpdateAudio({ engineTurboSfx: e.target.checked })}
                className="h-4 w-4 shrink-0 accent-[#DC2626] rounded"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Flame className="h-3.5 w-3.5 text-amber-400" />
                  <span>Ronco de Motor & Turbo (Largada)</span>
                </div>
                <div className="text-[11px] text-zinc-400">
                  Aceleração e espirro de turbo ao iniciar o traçado
                </div>
              </div>
            </label>
            <button
              type="button"
              onClick={() => onTestSfx('engine')}
              title="Ouvir efeito"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-zinc-950 text-zinc-300 hover:text-white"
            >
              <Play className="h-3 w-3 ml-0.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Volume Mixers */}
      <div className="space-y-3.5 border-t border-white/10 pt-4">
        <div className="flex items-center gap-1.5">
          <Volume2 className="h-3.5 w-3.5 text-[#DC2626]" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Mixer de Volume (Preview e Exportação)
          </h3>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="text-zinc-300">Volume da Trilha / Efeitos</span>
            <span className="font-mono-tabular text-zinc-100">
              {Math.round(state.audio.musicVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={state.audio.musicVolume}
            onChange={(e) =>
              onUpdateAudio({ musicVolume: Number.parseFloat(e.target.value) })
            }
            className="studio-slider w-full"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="text-zinc-300">Volume do Áudio Original do Vídeo</span>
            <span className="font-mono-tabular text-zinc-100">
              {Math.round(state.audio.videoVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={state.audio.videoVolume}
            onChange={(e) =>
              onUpdateAudio({ videoVolume: Number.parseFloat(e.target.value) })
            }
            className="studio-slider w-full"
          />
          {state.media.type !== 'video' && (
            <p className="mt-1 text-[11px] text-zinc-500">
              Ativo automaticamente quando você envia um vídeo na aba Mídia.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

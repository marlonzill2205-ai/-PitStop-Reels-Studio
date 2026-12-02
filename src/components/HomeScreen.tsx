import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Film,
  FolderOpen,
  History,
  ImagePlus,
  Plus,
  Save,
  Stamp,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type {
  CarBrandId,
  CrewBadgeConfig,
  CrewFlagId,
  EventWatermarkConfig,
  SavedCrewProfile,
  WatermarkMode,
} from '../types/studio';
import type { OfflineDraftItem } from '../utils/draftsStorage';
import { CREW_FLAG_OPTIONS, normalizeCrewBadge } from '../utils/storage';
import {
  CAR_BRAND_OPTIONS,
  CarBrandSvg,
  FlagSvg,
  SteeringWheelSvg,
  StopwatchSvg,
} from './RallyGraphics';

const HORIZONTAL_LOGO_SRC =
  '/assets/aistudio/seedream-5.0-flash_Using_this_exact_PITSTOP_SPORTS_logo_as_reference_para_criar_um_novo_produto_Pit-0__1__d0965a94.jpg';

interface HomeScreenProps {
  crewBadge: CrewBadgeConfig;
  crewProfiles: SavedCrewProfile[];
  activeCrewProfileId: string;
  eventWatermark: EventWatermarkConfig;
  watermarkPreviewEl: HTMLCanvasElement | null;
  hasSavedSession: boolean;
  activeStageName: string;
  drafts: OfflineDraftItem[];
  onCreateFullVideo: () => void;
  onOpenStravaOverlay: () => void;
  onResumeCurrentSession: () => void;
  onStartNewProject: () => void;
  onSelectCrewProfile: (id: string) => void;
  onSaveCrewProfileChanges: (crew: CrewBadgeConfig, asNew: boolean) => void;
  onDeleteCrewProfile: (id: string) => void;
  onUploadEventWatermark: (file: File) => void;
  onUpdateEventWatermark: (patch: Partial<EventWatermarkConfig>, coalesceKey?: string) => void;
  onSaveCurrentDraft: () => void;
  onOpenDraft: (draft: OfflineDraftItem) => void;
  onDownloadDraftBackup: (draft: OfflineDraftItem) => void;
  onDuplicateDraft: (id: string) => void;
  onDeleteDraft: (id: string) => void;
  onImportBackupFile: (file: File) => void;
}

const WATERMARK_MODE_OPTIONS: Array<{ id: WatermarkMode; label: string }> = [
  { id: 'cutout', label: 'Vazada' },
  { id: 'badge', label: 'Selo Suave' },
  { id: 'original', label: 'Original' },
];

const STD_INPUT_CLS =
  'w-full h-[42px] rounded-xl border border-white/12 bg-zinc-950 px-3 text-base md:text-sm text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none transition';

const STD_SELECT_CLS =
  'w-full h-[42px] appearance-none rounded-xl border border-white/12 bg-zinc-950 pl-3 pr-8 text-base md:text-sm font-medium text-white focus:border-[#DC2626] focus:outline-none cursor-pointer transition';

function formatDraftDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  crewBadge,
  crewProfiles,
  activeCrewProfileId,
  eventWatermark,
  watermarkPreviewEl,
  hasSavedSession,
  activeStageName,
  drafts,
  onCreateFullVideo,
  onOpenStravaOverlay,
  onResumeCurrentSession,
  onStartNewProject,
  onSelectCrewProfile,
  onSaveCrewProfileChanges,
  onDeleteCrewProfile,
  onUploadEventWatermark,
  onUpdateEventWatermark,
  onSaveCurrentDraft,
  onOpenDraft,
  onDownloadDraftBackup,
  onDuplicateDraft,
  onDeleteDraft,
  onImportBackupFile,
}) => {
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const wmInputRef = useRef<HTMLInputElement | null>(null);
  const wmPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [logoFailed, setLogoFailed] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showCrewModal, setShowCrewModal] = useState(false);
  const [draftCrew, setDraftCrew] = useState<CrewBadgeConfig>(() => normalizeCrewBadge(crewBadge));

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  useEffect(() => {
    setDraftCrew(normalizeCrewBadge(crewBadge));
  }, [crewBadge]);

  useEffect(() => {
    const canvas = wmPreviewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!watermarkPreviewEl) return;

    const scale = Math.min(
      (canvas.width - 8) / Math.max(1, watermarkPreviewEl.width),
      (canvas.height - 8) / Math.max(1, watermarkPreviewEl.height)
    );
    const dw = watermarkPreviewEl.width * scale;
    const dh = watermarkPreviewEl.height * scale;
    ctx.drawImage(
      watermarkPreviewEl,
      (canvas.width - dw) / 2,
      (canvas.height - dh) / 2,
      dw,
      dh
    );
  }, [watermarkPreviewEl, eventWatermark.mode]);

  const modelAndCategory = [crewBadge.carModel?.trim(), crewBadge.category?.trim()]
    .filter(Boolean)
    .join(' · ')
    .toUpperCase();

  return (
    <div className="studio-carbon-bg relative flex min-h-full w-full flex-col justify-between p-4 sm:p-6">
      <input
        ref={backupInputRef}
        type="file"
        accept=".pitstop,.json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportBackupFile(f);
          e.target.value = '';
        }}
      />

      <input
        ref={wmInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadEventWatermark(f);
          e.target.value = '';
        }}
      />

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6">
        {/* HERO ROW: BRANDING + PRIMARY ACTIONS */}
        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-12 lg:items-center lg:gap-8">
          <div className="flex flex-col items-center text-center lg:col-span-6 lg:items-start lg:text-left space-y-3">
            <div className="w-full max-w-[320px] sm:max-w-[380px] aspect-[2.38/1] overflow-hidden flex items-center justify-center">
              {!logoFailed ? (
                <img
                  src={HORIZONTAL_LOGO_SRC}
                  alt="PitStop Reels Studio"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="h-full w-full scale-[1.34] object-cover object-center mix-blend-lighten select-none"
                />
              ) : (
                <div className="flex items-center gap-3 px-4 py-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#DC2626] font-display text-3xl font-extrabold text-white">
                    P
                  </div>
                  <div className="text-left">
                    <div className="font-display text-3xl font-extrabold tracking-wide text-white">
                      PITSTOP REELS
                    </div>
                    <div className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-400">
                      Studio 9:16
                    </div>
                  </div>
                </div>
              )}
            </div>

            <p className="max-w-md text-sm text-zinc-400 leading-relaxed [text-wrap:balance]">
              Estúdio vertical 9:16 com múltiplos clipes, traçado .KML, cards estilo transmissão oficial e exportação limpa em PNG ou MP4.
            </p>
          </div>

          <div className="mx-auto flex w-full max-w-lg flex-col gap-3 lg:col-span-6 lg:max-w-none">
            <button
              type="button"
              onClick={onCreateFullVideo}
              className="group flex min-h-[72px] w-full items-center gap-4 rounded-2xl bg-[#DC2626] p-4 text-left text-white shadow-lg shadow-[#DC2626]/20 hover:bg-[#B91C1C] active:scale-[0.99] transition"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-black/25">
                <Film className="h-5 w-5 text-white" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-display text-xl sm:text-2xl font-extrabold tracking-wide uppercase leading-tight">
                  Criar Vídeo Completo
                </div>
                <div className="mt-0.5 text-xs text-white/90 leading-snug">
                  Montar clipes, cortar trechos, ajustar velocidade e filtros
                </div>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-white/85 group-hover:translate-x-0.5 transition-transform" />
            </button>

            <button
              type="button"
              onClick={onOpenStravaOverlay}
              className="group flex min-h-[68px] w-full items-center gap-4 rounded-2xl border border-white/15 bg-[#111114] p-4 text-left text-zinc-100 hover:border-[#DC2626]/70 hover:bg-zinc-900 active:scale-[0.99] transition"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-zinc-950">
                <Stamp className="h-5 w-5 text-[#DC2626]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-display text-lg sm:text-xl font-bold tracking-wide text-white uppercase leading-tight">
                  Apenas Dados da Prova (Overlay)
                </div>
                <div className="mt-0.5 text-xs text-zinc-400 leading-snug">
                  Fundo transparente direto em Dados &amp; Mapa para PNG ou Overlay
                </div>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-zinc-500 group-hover:text-white group-hover:translate-x-0.5 transition" />
            </button>

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <button
                type="button"
                onClick={onResumeCurrentSession}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#111114] px-3 text-xs font-semibold text-zinc-200 hover:border-white/25 hover:text-white transition whitespace-nowrap overflow-hidden"
              >
                <History className="h-4 w-4 shrink-0 text-[#DC2626]" />
                <span className="truncate">
                  {hasSavedSession
                    ? `Continuar: ${activeStageName || 'Edição'}`
                    : `Abrir: ${activeStageName || 'Exemplo'}`}
                </span>
              </button>
              <button
                type="button"
                onClick={onStartNewProject}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#111114] px-3 text-xs font-semibold text-zinc-200 hover:border-white/25 hover:text-white transition whitespace-nowrap"
              >
                <Plus className="h-4 w-4 shrink-0 text-[#DC2626]" />
                <span>Novo Projeto</span>
              </button>
            </div>

            {!isInstalled && (isInstallable || isIOS) && (
              <button
                type="button"
                onClick={() => {
                  if (isInstallable) {
                    void install();
                  } else {
                    setShowIOSGuide(true);
                  }
                }}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-zinc-950 px-4 text-xs font-semibold text-zinc-200 hover:border-white/25 hover:text-white transition whitespace-nowrap"
              >
                <Download className="h-4 w-4 text-[#DC2626]" />
                <span>
                  {isInstallable ? 'Instalar PitStop Reels' : 'Instalar no iPhone / iPad'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* CENTRAL SETTINGS: CREW PROFILES + EVENT WATERMARK (SINGLE SOURCE OF TRUTH, AUTO-SYNCED) */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* SAVED CREW PROFILES */}
          <section className="rounded-2xl border border-white/10 bg-[#111114] p-4 space-y-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-[#DC2626]" />
                <h2 className="text-sm font-bold text-white">
                  Perfil da Dupla ({crewProfiles.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDraftCrew(normalizeCrewBadge(crewBadge));
                  setShowCrewModal(true);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-950 px-3.5 text-xs font-semibold text-zinc-100 hover:border-[#DC2626] transition whitespace-nowrap"
              >
                <Edit3 className="h-4 w-4 text-[#DC2626]" />
                <span>Editar / Novo Perfil</span>
              </button>
            </div>

            {/* Active Crew Card */}
            <div className="flex items-center gap-4 rounded-xl border border-white/8 bg-zinc-950/75 p-4">
              <div className="flex h-[74px] min-w-[50px] shrink-0 flex-col overflow-hidden rounded-lg border-2 border-white/90 bg-gradient-to-b from-white to-zinc-200 shadow-md">
                <div className="flex h-4 w-full items-center justify-center bg-gradient-to-r from-[#DC2626] to-[#B91C1C] border-b border-zinc-900 px-1.5">
                  <span className="text-[8px] font-extrabold uppercase tracking-wider text-white whitespace-nowrap">
                    CAR·Nº
                  </span>
                </div>
                <div className="flex flex-1 items-center justify-center px-2">
                  <span className="font-display text-3xl font-extrabold leading-none text-zinc-950 tabular-nums">
                    {crewBadge.carNumber || '00'}
                  </span>
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-2 text-base font-bold text-white">
                  <SteeringWheelSvg className="h-4 w-4 shrink-0" />
                  <FlagSvg flag={crewBadge.flag} className="h-4 w-6 shrink-0" />
                  <span className="truncate">{crewBadge.driver || 'Piloto'}</span>
                </div>
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-200">
                  <StopwatchSvg className="h-4 w-4 shrink-0" />
                  <FlagSvg flag={crewBadge.coDriverFlag} className="h-4 w-6 shrink-0" />
                  <span className="truncate">{crewBadge.coDriver || 'Navegador'}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
                  <CarBrandSvg brand={crewBadge.carBrand} className="h-4 w-4 shrink-0" />
                  {modelAndCategory && (
                    <span className="font-display text-sm font-bold uppercase tracking-wide text-[#FACC15]">
                      {modelAndCategory}
                    </span>
                  )}
                  {crewBadge.team && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-zinc-300">{crewBadge.team}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {crewProfiles.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {crewProfiles.map((profile) => {
                  const isActive = profile.id === activeCrewProfileId;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => onSelectCrewProfile(profile.id)}
                      className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition whitespace-nowrap ${
                        isActive
                          ? 'border-[#DC2626] bg-[#DC2626]/15 text-white'
                          : 'border-white/10 bg-zinc-950 text-zinc-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <FlagSvg flag={profile.crew.flag} className="h-3.5 w-5 shrink-0" />
                      <span className="font-mono-tabular font-bold text-[#FACC15]">
                        #{profile.crew.carNumber || '00'}
                      </span>
                      <span className="truncate max-w-[140px]">
                        {profile.crew.driver || 'Dupla'}
                      </span>
                      {isActive && <Check className="h-4 w-4 shrink-0 text-[#DC2626]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* AUTOMATIC EVENT WATERMARK (SINGLE SOURCE OF TRUTH, AUTO-SYNCED) */}
          <section className="rounded-2xl border border-white/10 bg-[#111114] p-4 space-y-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2 border-b border-white/8 pb-3">
              <div className="flex items-center gap-2">
                <Stamp className="h-5 w-5 text-[#DC2626]" />
                <h2 className="text-sm font-bold text-white">
                  Marca d&apos;Água do Evento
                </h2>
              </div>
              <label className="inline-flex min-h-[40px] items-center gap-2 text-xs font-semibold text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={eventWatermark.enabled}
                  onChange={(e) => onUpdateEventWatermark({ enabled: e.target.checked })}
                  className="h-4 w-4 accent-[#DC2626] rounded"
                />
                <span>Ativar</span>
              </label>
            </div>

            <div className="flex items-center gap-3.5">
              <div className="studio-checkerboard flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15">
                {eventWatermark.src ? (
                  <canvas
                    ref={wmPreviewCanvasRef}
                    width={80}
                    height={80}
                    className="h-full w-full"
                  />
                ) : (
                  <Stamp className="h-7 w-7 text-zinc-600" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => wmInputRef.current?.click()}
                    className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-950 px-3 text-xs font-semibold text-zinc-100 hover:border-[#DC2626] transition whitespace-nowrap"
                  >
                    <ImagePlus className="h-4 w-4 shrink-0 text-[#DC2626]" />
                    <span>{eventWatermark.src ? 'Trocar Logo' : 'Subir Logo'}</span>
                  </button>
                  {eventWatermark.src && (
                    <button
                      type="button"
                      onClick={() => onUpdateEventWatermark({ src: null, enabled: false })}
                      aria-label="Remover marca d'água"
                      className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-white/12 bg-zinc-950 text-zinc-400 hover:text-[#DC2626] transition"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <p className="text-xs text-zinc-400 leading-snug">
                  Sincronizada automaticamente em todo o editor.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {WATERMARK_MODE_OPTIONS.map((m) => {
                const active = eventWatermark.mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onUpdateEventWatermark({ mode: m.id })}
                    className={`min-h-[40px] rounded-xl border px-2 text-xs font-semibold transition whitespace-nowrap ${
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

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-zinc-300 font-medium">Opacidade</span>
                <span className="font-mono-tabular font-semibold text-zinc-100">
                  {Math.round((eventWatermark.opacity ?? 0.45) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.15}
                max={1}
                step={0.05}
                value={eventWatermark.opacity ?? 0.45}
                onChange={(e) =>
                  onUpdateEventWatermark(
                    { opacity: Number.parseFloat(e.target.value) },
                    'wm-opacity'
                  )
                }
                className="studio-slider w-full"
              />
            </div>
          </section>
        </div>

        {/* OFFLINE SAVED DRAFTS MANAGER */}
        <section className="rounded-2xl border border-white/10 bg-[#111114] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-3">
            <div className="flex items-center gap-2">
              <FolderOpen className="h-5 w-5 text-[#DC2626]" />
              <h2 className="text-sm font-bold text-white">
                Meus Rascunhos Salvos · {drafts.length}/10
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onSaveCurrentDraft}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#DC2626] px-4 text-xs font-bold text-white hover:bg-[#B91C1C] transition whitespace-nowrap"
              >
                <Save className="h-4 w-4 shrink-0" />
                <span>Salvar Atual</span>
              </button>

              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-950 px-4 text-xs font-semibold text-zinc-200 hover:border-[#DC2626] hover:text-white transition whitespace-nowrap"
              >
                <Upload className="h-4 w-4 shrink-0 text-[#DC2626]" />
                <span>Importar .pitstop</span>
              </button>
            </div>
          </div>

          {drafts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-zinc-950/60 px-4 py-6 text-center text-xs text-zinc-400">
              Nenhum rascunho salvo ainda. Toque em <strong>Salvar Atual</strong> para guardar projetos offline ou importe um arquivo <strong>.pitstop</strong>.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {drafts.map((draft) => (
                <div
                  key={draft.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-zinc-950/80 p-4 hover:border-white/20 transition"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-display text-lg font-bold tracking-wide text-white truncate">
                          {draft.title || 'Projeto Rally'}
                        </div>
                        <div className="text-xs font-medium text-[#FACC15] truncate">
                          {draft.stageName}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono-tabular text-xs text-zinc-500">
                        {formatDraftDate(draft.savedAt)}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-400 truncate">{draft.crewSummary}</div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-white/8">
                    <button
                      type="button"
                      onClick={() => onOpenDraft(draft)}
                      className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#DC2626] px-3 text-xs font-bold text-white hover:bg-[#B91C1C] transition whitespace-nowrap"
                    >
                      <FolderOpen className="h-4 w-4 shrink-0" />
                      <span>Abrir</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDownloadDraftBackup(draft)}
                      title="Baixar Backup (.pitstop)"
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-zinc-900 px-3 text-xs font-semibold text-zinc-200 hover:border-white/30 hover:text-white transition whitespace-nowrap"
                    >
                      <Download className="h-4 w-4 text-[#FACC15]" />
                      <span>.pitstop</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDuplicateDraft(draft.id)}
                      title="Duplicar rascunho"
                      aria-label="Duplicar rascunho"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-zinc-900 text-zinc-300 hover:border-white/30 hover:text-white transition"
                    >
                      <Copy className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteDraft(draft.id)}
                      title="Excluir rascunho"
                      aria-label="Excluir rascunho"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-zinc-900 text-zinc-400 hover:text-[#DC2626] transition"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* FOOTER */}
      <footer className="mx-auto mt-6 flex w-full max-w-6xl flex-col sm:flex-row items-center justify-between gap-2 sm:gap-4 border-t border-white/8 pt-4 text-xs text-zinc-500 text-center sm:text-left">
        <div className="flex items-center gap-2">
          <img
            src="/app-icon.png"
            alt="Ícone PitStop Reels"
            className="h-6 w-6 rounded-md object-cover"
          />
          <span>PitStop Reels Studio</span>
        </div>
        <div className="text-xs font-medium text-zinc-400">
          Desenvolvido por Márlon Zill · PitStop-Sports
        </div>
        <div className="flex items-center gap-1.5">
          <Film className="h-4 w-4 text-[#DC2626]" />
          <span>9:16 Reels · 1080×1920 PNG · MP4</span>
        </div>
      </footer>

      {/* CREW PROFILE MODAL */}
      {showCrewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/15 bg-[#111114] p-4 sm:p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-[#DC2626]" />
                <h3 className="font-display text-2xl font-bold text-white">
                  Configurar Perfil da Dupla
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCrewModal(false)}
                aria-label="Fechar"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-900 hover:text-white transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Nº Carro</label>
                <input
                  type="text"
                  value={draftCrew.carNumber}
                  onChange={(e) => setDraftCrew((p) => ({ ...p, carNumber: e.target.value }))}
                  placeholder="46"
                  className={`${STD_INPUT_CLS} font-mono-tabular`}
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Categoria</label>
                <input
                  type="text"
                  value={draftCrew.category}
                  onChange={(e) => setDraftCrew((p) => ({ ...p, category: e.target.value }))}
                  placeholder="RC5/L"
                  className={STD_INPUT_CLS}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Piloto</label>
                <input
                  type="text"
                  value={draftCrew.driver}
                  onChange={(e) => setDraftCrew((p) => ({ ...p, driver: e.target.value }))}
                  placeholder="Anderson Graeff"
                  className={STD_INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Navegador</label>
                <input
                  type="text"
                  value={draftCrew.coDriver}
                  onChange={(e) => setDraftCrew((p) => ({ ...p, coDriver: e.target.value }))}
                  placeholder="Marlon Zill"
                  className={STD_INPUT_CLS}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Bandeira Piloto
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-white/12 bg-zinc-950">
                    <FlagSvg flag={draftCrew.flag} className="h-5 w-7" />
                  </div>
                  <div className="relative flex-1">
                    <select
                      aria-label="Bandeira do Piloto"
                      value={draftCrew.flag}
                      onChange={(e) =>
                        setDraftCrew((p) => ({ ...p, flag: e.target.value as CrewFlagId }))
                      }
                      className={STD_SELECT_CLS}
                    >
                      {CREW_FLAG_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Bandeira Navegador
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-white/12 bg-zinc-950">
                    <FlagSvg flag={draftCrew.coDriverFlag} className="h-5 w-7" />
                  </div>
                  <div className="relative flex-1">
                    <select
                      aria-label="Bandeira do Navegador"
                      value={draftCrew.coDriverFlag}
                      onChange={(e) =>
                        setDraftCrew((p) => ({
                          ...p,
                          coDriverFlag: e.target.value as CrewFlagId,
                        }))
                      }
                      className={STD_SELECT_CLS}
                    >
                      {CREW_FLAG_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Marca do Carro
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-white/12 bg-zinc-950">
                    <CarBrandSvg brand={draftCrew.carBrand} className="h-6 w-6" />
                  </div>
                  <div className="relative flex-1">
                    <select
                      aria-label="Marca do Carro"
                      value={draftCrew.carBrand}
                      onChange={(e) =>
                        setDraftCrew((p) => ({ ...p, carBrand: e.target.value as CarBrandId }))
                      }
                      className={STD_SELECT_CLS}
                    >
                      {CAR_BRAND_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id} className="bg-zinc-950 text-white">
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  </div>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Modelo do Carro
                </label>
                <input
                  type="text"
                  value={draftCrew.carModel}
                  onChange={(e) => setDraftCrew((p) => ({ ...p, carModel: e.target.value }))}
                  placeholder="Fiat Palio"
                  className={STD_INPUT_CLS}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Equipe (opcional)
                </label>
                <input
                  type="text"
                  value={draftCrew.team}
                  onChange={(e) => setDraftCrew((p) => ({ ...p, team: e.target.value }))}
                  placeholder="Opcional"
                  className={STD_INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  @Instagram (opcional)
                </label>
                <input
                  type="text"
                  value={draftCrew.instagram}
                  onChange={(e) => setDraftCrew((p) => ({ ...p, instagram: e.target.value }))}
                  placeholder="Opcional (@dupla)"
                  className={STD_INPUT_CLS}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  onSaveCrewProfileChanges(draftCrew, false);
                  setShowCrewModal(false);
                }}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-xs font-bold text-white hover:bg-[#B91C1C] transition whitespace-nowrap"
              >
                <Check className="h-4 w-4" />
                <span>Salvar Alterações</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSaveCrewProfileChanges(draftCrew, true);
                  setShowCrewModal(false);
                }}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-4 text-xs font-semibold text-white hover:border-[#DC2626] transition whitespace-nowrap"
              >
                <UserPlus className="h-4 w-4 text-[#FACC15]" />
                <span>Salvar como Novo</span>
              </button>

              {crewProfiles.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteCrewProfile(activeCrewProfileId);
                    setShowCrewModal(false);
                  }}
                  aria-label="Excluir perfil atual"
                  className="flex h-11 w-full sm:w-11 items-center justify-center rounded-xl border border-white/12 bg-zinc-950 text-zinc-400 hover:text-[#DC2626] transition"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* iOS Safari Add to Home Screen Modal */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#111114] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-bold text-white">
                Instalar no iPhone / iPad
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Fechar"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ol className="space-y-2 text-sm text-zinc-300 list-decimal list-inside">
              <li>Toque no botão <strong>Compartilhar</strong> na barra do Safari.</li>
              <li>Role e toque em <strong>Adicionar à Tela de Início</strong>.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="min-h-[44px] w-full rounded-xl bg-[#DC2626] text-xs font-bold text-white hover:bg-[#B91C1C] transition"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

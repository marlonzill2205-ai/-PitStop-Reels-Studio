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
  Layers,
  Plus,
  Save,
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
  SavedCrewProfile,
} from '../types/studio';
import type { OfflineDraftItem } from '../utils/draftsStorage';
import { CREW_FLAG_OPTIONS, normalizeCrewBadge } from '../utils/storage';
import {
  CAR_BRAND_OPTIONS,
  CarBrandSvg,
  FlagSvg,
} from './RallyGraphics';

const HORIZONTAL_LOGO_SRC =
  './assets/aistudio/seedream-5.0-flash_Using_this_exact_PITSTOP_SPORTS_logo_as_reference_para_criar_um_novo_produto_Pit-0__1__d0965a94.jpg';

interface HomeScreenProps {
  crewBadge: CrewBadgeConfig;
  crewProfiles: SavedCrewProfile[];
  activeCrewProfileId: string;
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
  onSaveCurrentDraft: () => void;
  onOpenDraft: (draft: OfflineDraftItem) => void;
  onDownloadDraftBackup: (draft: OfflineDraftItem) => void;
  onDuplicateDraft: (id: string) => void;
  onDeleteDraft: (id: string) => void;
  onImportBackupFile: (file: File) => void;
}

const STD_INPUT_CLS =
  'w-full h-[44px] rounded-xl border border-white/12 bg-zinc-950 px-3 text-base md:text-sm text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none transition';

const STD_SELECT_CLS =
  'w-full h-[44px] appearance-none rounded-xl border border-white/12 bg-zinc-950 pl-3 pr-8 text-base md:text-sm font-medium text-white focus:border-[#DC2626] focus:outline-none cursor-pointer transition';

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
  onSaveCurrentDraft,
  onOpenDraft,
  onDownloadDraftBackup,
  onDuplicateDraft,
  onDeleteDraft,
  onImportBackupFile,
}) => {
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const [logoFailed, setLogoFailed] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showCrewModal, setShowCrewModal] = useState(false);
  const [draftCrew, setDraftCrew] = useState<CrewBadgeConfig>(() => normalizeCrewBadge(crewBadge));

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  useEffect(() => {
    setDraftCrew(normalizeCrewBadge(crewBadge));
  }, [crewBadge]);

  const modelAndCategory = [crewBadge.carModel?.trim(), crewBadge.category?.trim()]
    .filter(Boolean)
    .join(' · ')
    .toUpperCase();

  return (
    <div className="studio-carbon-bg relative flex min-h-full w-full flex-col justify-between px-3.5 py-3 sm:p-6">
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

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-3.5 sm:gap-5">
        {/* HERO COMPACTO: LOGO + AÇÕES PRINCIPAIS ABOVE THE FOLD NO CELULAR */}
        <div className="flex flex-col gap-3 sm:gap-5 lg:grid lg:grid-cols-12 lg:items-center lg:gap-8">
          <div className="flex flex-col items-center text-center lg:col-span-5 lg:items-start lg:text-left">
            <div className="w-full max-w-[205px] sm:max-w-[295px] lg:max-w-[330px] aspect-[2.75/1] overflow-hidden flex items-center justify-center">
              {!logoFailed ? (
                <img
                  src={HORIZONTAL_LOGO_SRC}
                  alt="PitStop Reels Studio"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="h-full w-full scale-[1.32] object-cover object-center mix-blend-lighten select-none"
                />
              ) : (
                <div className="flex items-center gap-2.5 px-3 py-1.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#DC2626] font-display text-2xl font-extrabold text-white">
                    P
                  </div>
                  <div className="text-left">
                    <div className="font-display text-2xl font-extrabold tracking-wide text-white leading-none">
                      PITSTOP REELS
                    </div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
                      Studio 9:16
                    </div>
                  </div>
                </div>
              )}
            </div>

            <p className="mt-1 max-w-md text-xs sm:text-sm text-zinc-400 leading-snug [text-wrap:balance]">
              Vídeos 9:16, traçado .KML, cards de telemetria e exportação limpa em PNG ou MP4.
            </p>
          </div>

          <div className="mx-auto flex w-full max-w-xl flex-col gap-2.5 lg:col-span-7 lg:max-w-none">
            <button
              type="button"
              onClick={onCreateFullVideo}
              className="group flex min-h-[64px] sm:min-h-[70px] w-full items-center gap-3.5 rounded-2xl bg-[#DC2626] px-4 py-3 text-left text-white shadow-lg shadow-[#DC2626]/20 hover:bg-[#B91C1C] active:scale-[0.99] transition"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black/25">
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
              className="group flex min-h-[60px] sm:min-h-[66px] w-full items-center gap-3.5 rounded-2xl border border-white/15 bg-[#111114] px-4 py-3 text-left text-zinc-100 hover:border-[#DC2626]/70 hover:bg-zinc-900 active:scale-[0.99] transition"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-zinc-950">
                <Layers className="h-5 w-5 text-[#DC2626]" />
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

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onResumeCurrentSession}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#111114] px-3 text-xs font-semibold text-zinc-200 hover:border-white/25 hover:text-white transition whitespace-nowrap overflow-hidden"
              >
                <History className="h-4 w-4 shrink-0 text-[#DC2626]" />
                <span className="truncate">
                  {hasSavedSession
                    ? `Continuar: ${activeStageName || 'Último'}`
                    : 'Continuar último'}
                </span>
              </button>
              <button
                type="button"
                onClick={onStartNewProject}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#111114] px-3 text-xs font-semibold text-zinc-200 hover:border-white/25 hover:text-white transition whitespace-nowrap"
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
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-zinc-950 px-4 text-xs font-semibold text-zinc-200 hover:border-white/25 hover:text-white transition whitespace-nowrap"
              >
                <Download className="h-4 w-4 text-[#DC2626]" />
                <span>
                  {isInstallable ? 'Instalar PitStop Reels' : 'Instalar no iPhone / iPad'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* PERFIL DA DUPLA (NOMES COMPLETOS EM 2 LINHAS + TROCAR / EDITAR À DIREITA) */}
        <section className="rounded-2xl border border-white/10 bg-[#111114] p-3 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              {/* Car Number Plate */}
              <div className="flex h-[52px] w-[46px] shrink-0 flex-col overflow-hidden rounded-lg border border-white/85 bg-gradient-to-b from-white to-zinc-200 shadow-sm">
                <div className="flex h-3.5 w-full items-center justify-center bg-[#DC2626] px-1">
                  <span className="text-[7px] font-extrabold uppercase tracking-wider text-white">
                    N°
                  </span>
                </div>
                <div className="flex flex-1 items-center justify-center px-1">
                  <span className="font-display text-xl font-extrabold leading-none text-zinc-950 tabular-nums">
                    {crewBadge.carNumber || '00'}
                  </span>
                </div>
              </div>

              {/* Driver & Co-Driver stacked on 2 full-legibility lines */}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <FlagSvg flag={crewBadge.flag} className="h-3.5 w-5 shrink-0" />
                  <span className="text-sm font-bold text-white leading-tight break-words">
                    {crewBadge.driver || 'Piloto'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 min-w-0">
                  <FlagSvg flag={crewBadge.coDriverFlag} className="h-3.5 w-5 shrink-0" />
                  <span className="text-xs sm:text-sm font-semibold text-zinc-300 leading-tight break-words">
                    {crewBadge.coDriver || 'Navegador'}
                  </span>
                </div>
              </div>
            </div>

            {/* Right-aligned single action button */}
            <button
              type="button"
              onClick={() => {
                setDraftCrew(normalizeCrewBadge(crewBadge));
                setShowCrewModal(true);
              }}
              className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-950 px-2.5 sm:px-3.5 text-[11px] sm:text-xs font-semibold text-zinc-100 hover:border-[#DC2626] hover:bg-zinc-900 transition whitespace-nowrap"
            >
              <Edit3 className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" />
              <span>Trocar / Editar</span>
            </button>
          </div>

          {(modelAndCategory || crewBadge.team) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-white/8 pt-2 text-xs text-zinc-400">
              <CarBrandSvg brand={crewBadge.carBrand} className="h-3.5 w-3.5 shrink-0" />
              {modelAndCategory && (
                <span className="font-display text-xs font-bold uppercase tracking-wide text-[#FACC15]">
                  {modelAndCategory}
                </span>
              )}
              {crewBadge.team && (
                <>
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <span className="text-zinc-300">{crewBadge.team}</span>
                </>
              )}
              {crewProfiles.length > 1 && (
                <span className="ml-auto text-[11px] font-medium text-zinc-500">
                  {crewProfiles.length} perfis salvos
                </span>
              )}
            </div>
          )}
        </section>

        {/* MEUS RASCUNHOS SALVOS (COMPACTO E COM BOTÕES LADO A LADO) */}
        <section className="rounded-2xl border border-white/10 bg-[#111114] p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-b border-white/8 pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FolderOpen className="h-4 w-4 sm:h-5 sm:w-5 text-[#DC2626] shrink-0" />
                <h2 className="text-sm font-bold text-white">Meus Rascunhos Salvos</h2>
              </div>
              <span className="font-mono-tabular text-xs font-semibold text-zinc-400">
                {drafts.length}/10
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center">
              <button
                type="button"
                onClick={onSaveCurrentDraft}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#DC2626] px-3.5 text-xs font-bold text-white hover:bg-[#B91C1C] transition whitespace-nowrap"
              >
                <Save className="h-4 w-4 shrink-0" />
                <span>Salvar Atual</span>
              </button>

              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-zinc-950 px-3.5 text-xs font-semibold text-zinc-200 hover:border-[#DC2626] hover:text-white transition whitespace-nowrap"
              >
                <Upload className="h-4 w-4 shrink-0 text-[#DC2626]" />
                <span>Importar .pitstop</span>
              </button>
            </div>
          </div>

          {drafts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-zinc-950/60 px-3.5 py-3.5 text-center text-xs text-zinc-400 leading-relaxed">
              Nenhum rascunho salvo ainda. Toque em <strong>Salvar Atual</strong> para guardar offline ou importe um arquivo <strong>.pitstop</strong>.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {drafts.map((draft) => (
                <div
                  key={draft.id}
                  className="flex flex-col justify-between gap-2.5 rounded-xl border border-white/10 bg-zinc-950/80 p-3 hover:border-white/20 transition"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-display text-base sm:text-lg font-bold tracking-wide text-white truncate">
                          {draft.title || 'Projeto Rally'}
                        </div>
                        <div className="text-xs font-medium text-[#FACC15] truncate">
                          {draft.stageName}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono-tabular text-[11px] text-zinc-500">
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
                      className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-white/12 bg-zinc-900 text-zinc-300 hover:border-white/30 hover:text-white transition"
                    >
                      <Copy className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteDraft(draft.id)}
                      title="Excluir rascunho"
                      aria-label="Excluir rascunho"
                      className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-white/12 bg-zinc-900 text-zinc-400 hover:text-[#DC2626] transition"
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
      <footer className="mx-auto mt-5 flex w-full max-w-6xl flex-col sm:flex-row items-center justify-between gap-2 sm:gap-4 border-t border-white/8 pt-3.5 text-xs text-zinc-500 text-center sm:text-left">
        <div className="flex items-center gap-2">
          <img
            src="./app-icon.png"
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

            {crewProfiles.length > 1 && (
              <div className="space-y-2 rounded-xl border border-white/10 bg-zinc-950/70 p-3">
                <div className="text-xs font-semibold text-zinc-300">
                  Trocar Perfil Rápido
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {crewProfiles.map((profile) => {
                    const isActive = profile.id === activeCrewProfileId;
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => {
                          onSelectCrewProfile(profile.id);
                          setShowCrewModal(false);
                        }}
                        className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition whitespace-nowrap ${
                          isActive
                            ? 'border-[#DC2626] bg-[#DC2626]/15 text-white'
                            : 'border-white/10 bg-zinc-900 text-zinc-300 hover:border-white/25 hover:text-white'
                        }`}
                      >
                        <FlagSvg flag={profile.crew.flag} className="h-3.5 w-5 shrink-0" />
                        <span className="font-mono-tabular font-bold text-[#FACC15]">
                          #{profile.crew.carNumber || '00'}
                        </span>
                        <span className="truncate max-w-[160px]">
                          {profile.crew.driver || 'Dupla'}
                        </span>
                        {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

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

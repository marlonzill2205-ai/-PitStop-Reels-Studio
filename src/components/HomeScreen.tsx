import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  Check,
  ChevronDown,
  Copy,
  Download,
  Edit3,
  FolderOpen,
  Gauge,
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

const HORIZONTAL_LOGO_SRC = './app-icon.png';

interface HomeScreenProps {
  crewBadge: CrewBadgeConfig;
  crewProfiles: SavedCrewProfile[];
  activeCrewProfileId: string;
  hasActiveProject: boolean;
  drafts: OfflineDraftItem[];
  onStartNewProject: () => void;
  onCreateProjectWithFiles: (files: FileList | File[]) => void;
  onSelectCrewProfile: (id: string) => void;
  onSaveCrewProfileChanges: (crew: CrewBadgeConfig, asNew: boolean) => void;
  onDeleteCrewProfile: (id: string) => void;
  onSaveCurrentDraft: () => void;
  onOpenDraft: (draft: OfflineDraftItem) => void;
  onDownloadDraftBackup: (draft: OfflineDraftItem) => void;
  onDuplicateDraft: (id: string) => void;
  onDeleteDraft: (id: string) => void;
  onImportBackupOrTelemetryFile: (file: File) => void;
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
  hasActiveProject,
  drafts,
  onStartNewProject,
  onCreateProjectWithFiles,
  onSelectCrewProfile,
  onSaveCrewProfileChanges,
  onDeleteCrewProfile,
  onSaveCurrentDraft,
  onOpenDraft,
  onDownloadDraftBackup,
  onDuplicateDraft,
  onDeleteDraft,
  onImportBackupOrTelemetryFile,
}) => {
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const videoOnlyInputRef = useRef<HTMLInputElement | null>(null);
  const photoOnlyInputRef = useRef<HTMLInputElement | null>(null);

  const [logoFailed, setLogoFailed] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showCrewModal, setShowCrewModal] = useState(false);
  const [draftCrew, setDraftCrew] = useState<CrewBadgeConfig>(() => normalizeCrewBadge(crewBadge));

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  useEffect(() => {
    setDraftCrew(normalizeCrewBadge(crewBadge));
  }, [crewBadge]);

  // Desktop Ctrl+O / Cmd+O shortcut to open video/photo picker directly from Home
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showCrewModal || showIOSGuide) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        mediaInputRef.current?.click();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCrewModal, showIOSGuide]);

  const attachElectronPathsAndCreate = (files: File[]) => {
    const api = typeof window !== 'undefined' ? window.electronAPI || window.pitstopElectron : undefined;
    for (const f of files) {
      const target = f as File & { path?: string; localFilePath?: string };
      const resolved = api?.getFilePath?.(f) || target.path;
      if (resolved) {
        target.localFilePath = resolved;
      }
    }
    onCreateProjectWithFiles(files);
  };

  const handleDroppedFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const allFiles = Array.from(files);
    const mediaFiles = allFiles.filter(
      (f) =>
        f.type.startsWith('video/') ||
        f.type.startsWith('image/') ||
        /\.(mp4|mov|webm|jpe?g|png|webp)$/i.test(f.name)
    );
    if (mediaFiles.length > 0) {
      attachElectronPathsAndCreate(mediaFiles);
      return;
    }
    const projectOrTrack = allFiles.find((f) => /\.(pitstop|json|kml|xml)$/i.test(f.name));
    if (projectOrTrack) {
      onImportBackupOrTelemetryFile(projectOrTrack);
    }
  };

  const modelAndCategory = [crewBadge.carModel?.trim(), crewBadge.category?.trim()]
    .filter(Boolean)
    .join(' - ')
    .toUpperCase();

  return (
    <div className="relative flex min-h-full w-full flex-col justify-between overflow-x-hidden bg-[#080B10] px-4 py-5 sm:px-8 sm:py-7 bg-[radial-gradient(ellipse_at_center,rgba(220,38,38,0.12)_0%,transparent_62%),linear-gradient(to_right,rgba(255,255,255,0.025)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.025)_1px,transparent_1px)] [background-size:100%_100%,32px_32px,32px_32px]">
      <input
        ref={backupInputRef}
        type="file"
        accept=".pitstop,.json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportBackupOrTelemetryFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={mediaInputRef}
        type="file"
        accept="video/*,image/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            attachElectronPathsAndCreate(Array.from(e.target.files));
          }
          e.target.value = '';
        }}
      />
      <input
        ref={videoOnlyInputRef}
        type="file"
        accept="video/*,.mp4,.mov,.webm"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            attachElectronPathsAndCreate(Array.from(e.target.files));
          }
          e.target.value = '';
        }}
      />
      <input
        ref={photoOnlyInputRef}
        type="file"
        accept="image/*,.jpg,.jpeg,.png,.webp"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            attachElectronPathsAndCreate(Array.from(e.target.files));
          }
          e.target.value = '';
        }}
      />

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-between gap-6">
        {/* TOP HEADER ROW: 44px LOGO + TITLE + MOTORSPORT EDITION LEFT | CREW PROFILE PILL RIGHT */}
        <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3.5 min-w-0">
            {!logoFailed ? (
              <img
                src={HORIZONTAL_LOGO_SRC}
                alt="PitStop Reels Studio"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-[44px] w-[44px] shrink-0 rounded-xl border border-white/10 object-cover select-none"
              />
            ) : (
              <div className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl bg-[#DC2626] font-display text-xl font-extrabold text-white">
                PS
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h1 className="font-display text-2xl sm:text-[26px] font-extrabold tracking-wide text-white leading-none truncate">
                  PitStop Reels Studio
                </h1>
                <span className="font-mono-tabular text-[10px] font-bold tracking-[0.22em] text-[#DC2626] uppercase whitespace-nowrap">
                  MOTORSPORT EDITION
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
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
                className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-white/10 bg-[#0F141D]/90 px-3.5 text-xs font-semibold text-zinc-200 hover:border-[#DC2626] hover:text-white transition whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-[#DC2626]" />
                <span>{isInstallable ? 'Instalar App' : 'Instalar iOS'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setDraftCrew(normalizeCrewBadge(crewBadge));
                setShowCrewModal(true);
              }}
              title="Editar Perfil da Dupla e Carro"
              className="group inline-flex max-w-full items-center gap-2.5 rounded-full border border-white/10 bg-[#0F141D]/95 py-1.5 pl-2 pr-3.5 text-left hover:border-[#DC2626]/70 hover:bg-[#131926] transition"
            >
              <span className="inline-flex h-7 min-w-[36px] shrink-0 items-center justify-center rounded-full bg-[#DC2626] px-2 font-mono-tabular text-xs font-extrabold text-white">
                #{crewBadge.carNumber || '00'}
              </span>
              <span className="truncate text-xs text-zinc-200">
                <strong className="font-bold text-white">
                  {crewBadge.driver || 'Piloto'} / {crewBadge.coDriver || 'Navegador'}
                </strong>
                {(modelAndCategory || crewBadge.category) && (
                  <span className="text-[#FACC15] font-semibold">
                    {' · '}
                    {modelAndCategory || crewBadge.category}
                  </span>
                )}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 border-l border-white/15 pl-2.5 text-[11px] font-bold text-zinc-300 group-hover:text-white">
                <Edit3 className="h-3 w-3 text-[#DC2626]" />
                <span>Editar</span>
              </span>
            </button>
          </div>
        </header>

        {/* CENTER WORKSPACE: COCKPIT COMMAND PANEL + COMPACT DRAFTS STRIP */}
        <main className="mx-auto my-auto flex w-full max-w-4xl flex-col gap-4 py-2">
          {/* CENTRAL COMMAND PANEL (SPEED DROPZONE) */}
          <section
            role="button"
            tabIndex={0}
            aria-label="Painel central para criar novo projeto ou soltar vídeo GoPro ou foto"
            onClick={() => mediaInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                mediaInputRef.current?.click();
              }
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragActive(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!isDragActive) setIsDragActive(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.currentTarget === e.target) {
                setIsDragActive(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragActive(false);
              handleDroppedFiles(e.dataTransfer.files);
            }}
            className={`group relative overflow-hidden rounded-2xl border p-6 sm:p-8 cursor-pointer transition select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626] ${
              isDragActive
                ? 'border-[#DC2626] bg-[#141118]/95 shadow-[0_0_45px_rgba(220,38,38,0.22)]'
                : 'border-white/10 bg-[#0D1119]/95 shadow-2xl hover:border-[#DC2626]/55'
            }`}
          >
            {/* Subtle Track Curve & Telemetry Waveform Vector Background */}
            <svg
              aria-hidden="true"
              viewBox="0 0 800 320"
              fill="none"
              className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
              preserveAspectRatio="none"
            >
              <path
                d="M-20 260 C 120 250, 175 115, 310 130 C 425 142, 465 235, 590 190 C 685 156, 735 72, 830 48"
                stroke="#DC2626"
                strokeWidth="2.5"
                strokeOpacity="0.65"
              />
              <path
                d="M-20 288 C 145 275, 225 182, 345 192 C 470 202, 515 268, 640 228 C 725 202, 770 120, 830 96"
                stroke="#DC2626"
                strokeWidth="1.25"
                strokeDasharray="6 6"
                strokeOpacity="0.45"
              />
              <path
                d="M 40 64 L 140 64 L 180 42 L 265 88 L 340 50 L 420 50 L 465 26 L 560 72 L 660 36 L 770 36"
                stroke="#DC2626"
                strokeWidth="1.2"
                strokeOpacity="0.3"
              />
            </svg>

            <div className="relative z-10 flex flex-col items-center text-center">
              <div
                className={`mb-4 flex h-12 w-12 items-center justify-center rounded-xl border transition ${
                  isDragActive
                    ? 'border-[#DC2626] bg-[#DC2626]/25 text-white'
                    : 'border-[#DC2626]/35 bg-[#DC2626]/10 text-[#DC2626]'
                }`}
              >
                <Upload className="h-5 w-5" />
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onStartNewProject();
                }}
                className="inline-flex min-h-[54px] items-center justify-center gap-2.5 rounded-xl bg-[#DC2626] px-8 py-3 text-white shadow-[0_10px_28px_rgba(220,38,38,0.3)] hover:bg-[#B91C1C] hover:shadow-[0_12px_34px_rgba(220,38,38,0.48)] active:scale-[0.98] transition"
              >
                <Plus className="h-5 w-5 shrink-0" />
                <span className="font-display text-lg sm:text-xl font-extrabold tracking-wider uppercase whitespace-nowrap">
                  NOVO PROJETO
                </span>
              </button>

              <p className="mt-4 text-sm text-zinc-300">
                Arraste seu vídeo GoPro ou foto para cá, ou pressione{' '}
                <kbd className="mx-0.5 rounded border border-white/15 bg-[#080B10] px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-zinc-200">
                  Ctrl + O
                </kbd>
              </p>

              {/* 3 QUICK ENTRY SHORTCUTS */}
              <div className="mt-7 grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-3">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    videoOnlyInputRef.current?.click();
                  }}
                  className="group/item flex items-start gap-3 rounded-xl border border-white/10 bg-[#080B10]/85 p-3.5 hover:border-[#DC2626]/70 hover:bg-[#111722] transition"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/12 text-[#DC2626]">
                    <Gauge className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white group-hover/item:text-[#DC2626] transition">
                      Onboard + Telemetria
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">
                      Vídeo GoPro com velocímetro e traçado GPS
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    photoOnlyInputRef.current?.click();
                  }}
                  className="group/item flex items-start gap-3 rounded-xl border border-white/10 bg-[#080B10]/85 p-3.5 hover:border-[#DC2626]/70 hover:bg-[#111722] transition"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-400/25 bg-amber-400/10 text-[#FACC15]">
                    <Award className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white group-hover/item:text-[#FACC15] transition">
                      Foto / Card de Pódio
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">
                      Arte oficial de etapa e classificação
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    backupInputRef.current?.click();
                  }}
                  className="group/item flex items-start gap-3 rounded-xl border border-white/10 bg-[#080B10]/85 p-3.5 hover:border-[#DC2626]/70 hover:bg-[#111722] transition"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-zinc-900 text-zinc-200">
                    <FolderOpen className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white group-hover/item:text-white transition">
                      Importar Projeto
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">
                      Abrir rascunho .pitstop ou sessão .json
                    </p>
                  </div>
                </button>
              </div>
            </div>
          </section>

          {/* COMPACT SAVED DRAFTS STRIP */}
          {drafts.length === 0 ? (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0D1119]/85 px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FolderOpen className="h-4 w-4 text-[#DC2626] shrink-0" />
                <span className="text-xs font-bold text-white whitespace-nowrap">
                  Rascunhos Salvos
                </span>
                <span className="font-mono-tabular text-xs text-zinc-500">0/10</span>
                <span className="hidden sm:inline text-zinc-600" aria-hidden="true">
                  ·
                </span>
                <span className="truncate text-xs text-zinc-400">
                  Nenhum rascunho salvo offline · Seus projetos aparecerão aqui
                </span>
              </div>

              {hasActiveProject && (
                <button
                  type="button"
                  onClick={onSaveCurrentDraft}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/15 bg-[#080B10] px-3 text-xs font-semibold text-zinc-200 hover:border-[#DC2626] hover:text-white transition whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5 text-[#DC2626]" />
                  <span>Salvar Atual</span>
                </button>
              )}
            </section>
          ) : (
            <section className="rounded-xl border border-white/10 bg-[#0D1119]/90 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                <div className="flex items-center gap-2">
                  <FolderOpen className="h-4 w-4 text-[#DC2626] shrink-0" />
                  <h2 className="text-sm font-bold text-white">Rascunhos Salvos</h2>
                  <span className="font-mono-tabular text-xs font-semibold text-zinc-400">
                    {drafts.length}/10
                  </span>
                </div>

                {hasActiveProject && (
                  <button
                    type="button"
                    onClick={onSaveCurrentDraft}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-[#080B10] px-3 text-xs font-semibold text-zinc-200 hover:border-[#DC2626] hover:text-white transition whitespace-nowrap"
                  >
                    <Save className="h-3.5 w-3.5 text-[#DC2626]" />
                    <span>Salvar Atual</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {drafts.map((draft) => (
                  <div
                    key={draft.id}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-white/10 bg-[#080B10] p-3 hover:border-white/20 transition"
                  >
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-display text-base font-bold tracking-wide text-white truncate">
                          {draft.title || 'Projeto Rally'}
                        </div>
                        <span className="shrink-0 font-mono-tabular text-[11px] text-zinc-500">
                          {formatDraftDate(draft.savedAt)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs font-medium text-[#FACC15] truncate">
                        {draft.stageName} · <span className="text-zinc-400">{draft.crewSummary}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1.5 border-t border-white/8">
                      <button
                        type="button"
                        onClick={() => onOpenDraft(draft)}
                        className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#DC2626] px-3 text-xs font-bold text-white hover:bg-[#B91C1C] transition whitespace-nowrap"
                      >
                        <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                        <span>Abrir</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDownloadDraftBackup(draft)}
                        title="Baixar Backup (.pitstop)"
                        className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-zinc-900 px-2.5 text-xs font-semibold text-zinc-200 hover:border-white/30 hover:text-white transition whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5 text-[#FACC15]" />
                        <span>.pitstop</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDuplicateDraft(draft.id)}
                        title="Duplicar rascunho"
                        aria-label="Duplicar rascunho"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/12 bg-zinc-900 text-zinc-300 hover:border-white/30 hover:text-white transition"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteDraft(draft.id)}
                        title="Excluir rascunho"
                        aria-label="Excluir rascunho"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/12 bg-zinc-900 text-zinc-400 hover:text-[#DC2626] transition"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </main>

        {/* MINIMALIST CENTERED FOOTER */}
        <footer className="w-full border-t border-white/8 pt-3.5 text-center">
          <span className="text-xs font-medium text-zinc-400">
            Desenvolvido por Márlon Zill · PitStop-Sports
          </span>
        </footer>
      </div>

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

import React, { useRef, useState } from 'react';
import {
  ChevronRight,
  Download,
  Film,
  History,
  Image as ImageIcon,
  Layers,
  Upload,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { CrewBadgeConfig } from '../types/studio';
import { CREW_FLAG_OPTIONS } from '../utils/storage';

const HORIZONTAL_LOGO_SRC =
  '/assets/aistudio/seedream-5.0-flash_Using_this_exact_PITSTOP_SPORTS_logo_as_reference_para_criar_um_novo_produto_Pit-0__1__d0965a94.jpg';

interface HomeScreenProps {
  crewBadge: CrewBadgeConfig;
  hasSavedSession: boolean;
  activeStageName: string;
  onStartNewWithKml: (file: File) => void;
  onContinueLastEdit: () => void;
  onQuickMediaEdit: () => void;
  onEditCrewProfile: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  crewBadge,
  hasSavedSession,
  activeStageName,
  onStartNewWithKml,
  onContinueLastEdit,
  onQuickMediaEdit,
  onEditCrewProfile,
}) => {
  const kmlInputRef = useRef<HTMLInputElement | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const flagOption = CREW_FLAG_OPTIONS.find((f) => f.id === crewBadge.flag);
  const flagEmoji = flagOption?.emoji || '';

  return (
    <div className="studio-carbon-bg relative flex min-h-dvh w-full flex-col justify-between overflow-y-auto px-4 py-6 sm:px-8 sm:py-10">
      <input
        ref={kmlInputRef}
        type="file"
        accept=".kml,application/vnd.google-earth.kml+xml,text/xml"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onStartNewWithKml(file);
          e.target.value = '';
        }}
      />

      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-8 lg:grid lg:grid-cols-12 lg:items-center lg:gap-12">
        {/* LEFT COLUMN: HERO LOGO + CACHED CREW PROFILE */}
        <div className="flex flex-col items-center text-center lg:col-span-6 lg:items-start lg:text-left space-y-5">
          {/* Official Horizontal Logo */}
          <div className="w-full max-w-[360px] sm:max-w-[430px] aspect-[2.38/1] overflow-hidden flex items-center justify-center">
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
                  <div className="text-xs font-semibold uppercase tracking-[0.22em] text-zinc-400">
                    Studio 9:16
                  </div>
                </div>
              </div>
            )}
          </div>

          <p className="max-w-md text-sm text-zinc-400 leading-relaxed">
            Estúdio vertical 9:16 para fotos 1080×1920 e vídeos animados de Rally e Automobilismo direto do traçado .KML.
          </p>

          {/* Compact Saved Crew Profile Card */}
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111114]/90 p-4 text-left shadow-xl">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/8">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Perfil da Dupla em Cache
              </span>
              <button
                type="button"
                onClick={onEditCrewProfile}
                className="inline-flex min-h-[32px] items-center gap-1 text-xs font-semibold text-[#DC2626] hover:text-red-400 transition whitespace-nowrap"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Editar Dupla</span>
              </button>
            </div>

            <div className="mt-3 flex items-center gap-3.5">
              {/* Official Rally Door Plate */}
              <div className="flex h-[70px] w-[62px] shrink-0 flex-col overflow-hidden rounded-lg border-2 border-white/90 bg-gradient-to-b from-white to-zinc-200 shadow-md">
                <div className="flex h-4 w-full items-center justify-center bg-gradient-to-r from-[#DC2626] to-[#B91C1C] border-b border-zinc-900">
                  <span className="text-[8px] font-extrabold uppercase tracking-wider text-white">
                    CAR · Nº
                  </span>
                </div>
                <div className="flex flex-1 items-center justify-center">
                  <span className="font-display text-3xl font-extrabold leading-none text-zinc-950">
                    {crewBadge.carNumber || '00'}
                  </span>
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1.5 text-base font-bold text-white truncate">
                  {flagEmoji && <span aria-hidden="true">{flagEmoji}</span>}
                  <span className="truncate">{crewBadge.driver || 'Piloto'}</span>
                </div>
                <div className="text-xs font-medium text-zinc-300 truncate">
                  Nav. {crewBadge.coDriver || 'Navegador'}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate pt-0.5">
                  {crewBadge.carModel && (
                    <>
                      <span className="font-display text-sm font-bold uppercase tracking-wide text-zinc-200 truncate">
                        {crewBadge.carModel}
                      </span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span className="truncate">{crewBadge.team || 'Equipe Rally'}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: 3 PRIMARY LAUNCH ACTIONS */}
        <div className="mx-auto flex w-full max-w-md flex-col gap-3 lg:col-span-6 lg:max-w-none">
          {/* Action 1: Novo Story / Reels com KML */}
          <button
            type="button"
            onClick={() => kmlInputRef.current?.click()}
            className="group flex min-h-[76px] w-full items-center gap-4 rounded-2xl bg-[#DC2626] px-5 py-4 text-left text-white shadow-lg shadow-[#DC2626]/20 hover:bg-[#B91C1C] active:scale-[0.99] transition"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-black/25">
              <Upload className="h-6 w-6 text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-display text-xl font-extrabold tracking-wide uppercase">
                Novo Story / Reels com KML
              </div>
              <div className="text-xs text-white/85 truncate">
                Importar novo arquivo .KML e abrir o estúdio
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-white/80 group-hover:translate-x-0.5 transition-transform" />
          </button>

          {/* Action 2: Continuar Última Edição */}
          <button
            type="button"
            onClick={onContinueLastEdit}
            className="group flex min-h-[74px] w-full items-center gap-4 rounded-2xl border border-white/15 bg-[#111114]/95 px-5 py-4 text-left text-zinc-100 hover:border-[#DC2626]/70 hover:bg-zinc-900 active:scale-[0.99] transition"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-zinc-950">
              <History className="h-5 w-5 text-[#DC2626]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-display text-xl font-bold tracking-wide text-white">
                Continuar Última Edição
              </div>
              <div className="text-xs text-zinc-400 truncate">
                {hasSavedSession
                  ? `Retomar: ${activeStageName || 'Último projeto salvo'}`
                  : `Abrir projeto atual: ${activeStageName || 'Pista pré-carregada'}`}
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-zinc-500 group-hover:text-white group-hover:translate-x-0.5 transition" />
          </button>

          {/* Action 3: Editar Foto / Vídeo Rápido */}
          <button
            type="button"
            onClick={onQuickMediaEdit}
            className="group flex min-h-[74px] w-full items-center gap-4 rounded-2xl border border-white/12 bg-[#111114]/95 px-5 py-4 text-left text-zinc-100 hover:border-white/30 hover:bg-zinc-900 active:scale-[0.99] transition"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-zinc-950">
              <ImageIcon className="h-5 w-5 text-zinc-200" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-display text-xl font-bold tracking-wide text-white">
                Editar Foto / Vídeo Rápido
              </div>
              <div className="text-xs text-zinc-400 truncate">
                Subir foto ou vídeo direto usando último KML ou só cards
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-zinc-500 group-hover:text-white group-hover:translate-x-0.5 transition" />
          </button>

          {/* PWA Install Button (only visible when installable on mobile/desktop browser or iOS) */}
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
              className="mt-1 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-zinc-950/70 px-4 py-2 text-xs font-semibold text-zinc-300 hover:border-white/25 hover:text-white transition"
            >
              <Download className="h-4 w-4 text-[#DC2626]" />
              <span>
                {isInstallable ? 'Instalar PitStop Reels no Dispositivo' : 'Instalar no iPhone / iPad'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Subtle footer info */}
      <footer className="mx-auto mt-6 flex w-full max-w-5xl flex-col sm:flex-row items-center justify-between gap-2 sm:gap-4 border-t border-white/8 pt-4 text-xs text-zinc-500 text-center sm:text-left">
        <div className="flex items-center gap-2">
          <img
            src="/app-icon.png"
            alt="Ícone PitStop Reels"
            className="h-6 w-6 rounded-md object-cover"
          />
          <span>PitStop Reels Studio</span>
        </div>
        <div className="text-[11px] font-medium text-zinc-400">
          Desenvolvido por Márlon Zill · PitStop-Sports
        </div>
        <div className="flex items-center gap-1.5">
          <Film className="h-3.5 w-3.5 text-[#DC2626]" />
          <span>9:16 Reels · 1080×1920 PNG · MP4</span>
        </div>
      </footer>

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
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="space-y-2 text-sm text-zinc-300 list-decimal list-inside">
              <li>Toque no botão <strong>Compartilhar</strong> na barra do Safari.</li>
              <li>Role e toque em <strong>Adicionar à Tela de Início</strong>.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="h-11 w-full rounded-xl bg-[#DC2626] text-xs font-semibold text-white hover:bg-[#B91C1C] transition"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

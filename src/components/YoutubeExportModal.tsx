import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Film,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  LogOut,
  Trash2,
  Upload,
  X,
  Youtube,
} from 'lucide-react';
import type { YoutubePrivacyStatus } from '../types/electron';
import type { StudioState } from '../types/studio';
import {
  buildDefaultYoutubeMetadata,
  loadYoutubeConnection,
  loadYoutubeCredentials,
  saveYoutubeConnection,
  saveYoutubeCredentials,
  type YoutubeConnectionState,
} from '../utils/youtubeStorage';
import { generateYoutubeThumbnail1920x1080 } from '../utils/youtubeThumbnail';

import type { ExportFpsOption } from '../utils/exporter';

export interface ExportLaunchOptions {
  target: 'local' | 'youtube';
  action: 'now' | 'queue';
  instagramHighRes?: boolean;
  youtube?: {
    clientId: string;
    clientSecret: string;
    connection: YoutubeConnectionState;
    title: string;
    description: string;
    privacyStatus: YoutubePrivacyStatus;
    deleteAfterUpload: boolean;
    generateThumbnail: boolean;
  };
}

interface YoutubeExportModalProps {
  isOpen: boolean;
  state: StudioState;
  currentTime: number;
  mediaMap: Map<string, HTMLImageElement | HTMLVideoElement>;
  logoEl: HTMLImageElement | null;
  exportWidth: number;
  exportHeight: number;
  exportFps?: ExportFpsOption;
  is4K: boolean;
  isElectron: boolean;
  onClose: () => void;
  onStartExport: (options: ExportLaunchOptions) => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

export const YoutubeExportModal: React.FC<YoutubeExportModalProps> = ({
  isOpen,
  state,
  currentTime,
  mediaMap,
  logoEl,
  exportWidth,
  exportHeight,
  exportFps = 30,
  is4K,
  isElectron,
  onClose,
  onStartExport,
  onToast,
}) => {
  const [mode, setMode] = useState<'local' | 'youtube'>('local');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [connection, setConnection] = useState<YoutubeConnectionState | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);

  const [ytTitle, setYtTitle] = useState('');
  const [ytDescription, setYtDescription] = useState('');
  const [ytPrivacy, setYtPrivacy] = useState<YoutubePrivacyStatus>('unlisted');
  const [deleteAfterUpload, setDeleteAfterUpload] = useState(false);
  const [generateThumbnail, setGenerateThumbnail] = useState(true);
  const [instagramHighRes, setInstagramHighRes] = useState(false);
  const [thumbPreviewUrl, setThumbPreviewUrl] = useState<string | null>(null);
  const [isGeneratingThumbPreview, setIsGeneratingThumbPreview] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const creds = loadYoutubeCredentials();
    setClientId(creds.clientId);
    setClientSecret(creds.clientSecret);
    setConnection(loadYoutubeConnection());
    setInstagramHighRes(state.aspectRatio === '9:16' && exportWidth === 1080);

    const defaults = buildDefaultYoutubeMetadata(state, is4K);
    setYtTitle(defaults.title);
    setYtDescription(defaults.description);
  }, [isOpen, state, is4K, exportWidth]);

  useEffect(() => {
    if (!isOpen || mode !== 'youtube' || !generateThumbnail) {
      return;
    }
    let cancelled = false;
    setIsGeneratingThumbPreview(true);
    void generateYoutubeThumbnail1920x1080(state, currentTime, mediaMap, logoEl)
      .then((res) => {
        if (!cancelled) {
          setThumbPreviewUrl(res.previewDataUrl);
        }
      })
      .catch(() => {
        if (!cancelled) setThumbPreviewUrl(null);
      })
      .finally(() => {
        if (!cancelled) setIsGeneratingThumbPreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, mode, generateThumbnail, state, currentTime, mediaMap, logoEl]);

  if (!isOpen) return null;

  const bridge =
    typeof window !== 'undefined' ? window.electronAPI || window.pitstopElectron : undefined;

  const handleSaveCreds = (nextId: string, nextSecret: string) => {
    setClientId(nextId);
    setClientSecret(nextSecret);
    saveYoutubeCredentials(nextId, nextSecret);
  };

  const handleConnectYoutube = async () => {
    const cleanId = clientId.trim();
    const cleanSecret = clientSecret.trim();
    if (!cleanId || !cleanSecret) {
      onToast('Informe o Google OAuth Client ID e Client Secret para conectar.', 'error');
      return;
    }
    saveYoutubeCredentials(cleanId, cleanSecret);

    if (!bridge?.connectYoutubeOAuth) {
      onToast(
        'O fluxo OAuth Desktop nativo funciona dentro do aplicativo Windows (.exe).',
        'error'
      );
      return;
    }

    setIsConnecting(true);
    try {
      const res = await bridge.connectYoutubeOAuth({
        clientId: cleanId,
        clientSecret: cleanSecret,
      });
      if (!res.ok || !res.tokens) {
        onToast(res.error || 'Não foi possível autorizar a conta do YouTube.', 'error');
        return;
      }
      const nextConn: YoutubeConnectionState = {
        tokens: res.tokens,
        channelTitle: res.channelTitle || 'Canal Conectado',
        channelId: res.channelId || '',
        connectedAt: Date.now(),
      };
      saveYoutubeConnection(nextConn);
      setConnection(nextConn);
      onToast(`Canal "${nextConn.channelTitle}" conectado ao PitStop Reels Studio!`);
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Erro ao conectar conta do YouTube.',
        'error'
      );
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnectYoutube = () => {
    saveYoutubeConnection(null);
    setConnection(null);
    onToast('Conta do YouTube desconectada deste computador.');
  };

  const handleConfirmYoutubeUpload = (action: 'now' | 'queue') => {
    const cleanId = clientId.trim();
    const cleanSecret = clientSecret.trim();
    if (!cleanId || !cleanSecret || !connection) {
      onToast('Conecte sua conta do YouTube antes de enviar.', 'error');
      return;
    }
    if (!isElectron) {
      onToast(
        'O envio direto nativo para o YouTube está disponível no aplicativo Windows (.exe).',
        'error'
      );
      return;
    }
    if (!ytTitle.trim()) {
      onToast('Digite um título para o vídeo no YouTube.', 'error');
      return;
    }
    onStartExport({
      target: 'youtube',
      action,
      instagramHighRes: state.aspectRatio === '9:16' ? instagramHighRes : false,
      youtube: {
        clientId: cleanId,
        clientSecret: cleanSecret,
        connection,
        title: ytTitle.trim(),
        description: ytDescription.trim(),
        privacyStatus: ytPrivacy,
        deleteAfterUpload,
        generateThumbnail,
      },
    });
  };

  const displayWidth =
    state.aspectRatio === '9:16' && instagramHighRes && exportWidth === 720
      ? 1080
      : exportWidth;
  const displayHeight =
    state.aspectRatio === '9:16' && instagramHighRes && exportWidth === 720
      ? 1920
      : exportHeight;
  const profileBadge =
    state.aspectRatio === '9:16'
      ? displayWidth >= 2160
        ? '4K Vertical'
        : displayWidth >= 1080
        ? 'Full HD Vertical · 8 Mbps'
        : 'Instagram Reels / Stories · 6 Mbps'
      : state.aspectRatio === '4:5'
      ? displayWidth >= 1080
        ? 'Instagram Feed Full HD · 8 Mbps'
        : 'Instagram Feed Retrato · 6 Mbps'
      : state.aspectRatio === '1:1'
      ? displayWidth >= 1080
        ? 'Instagram Quadrado Full HD · 7.5 Mbps'
        : 'Instagram Feed Quadrado · 5 Mbps'
      : displayWidth >= 3840
      ? 'YouTube 4K UHD · 35 Mbps'
      : displayWidth >= 2560
      ? 'YouTube 2K QHD · 22 Mbps'
      : displayWidth >= 1920
      ? 'Full HD Rápido · 12 Mbps'
      : 'HD · 6 Mbps';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5 backdrop-blur-sm">
      <div className="flex max-h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#111114] shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
          <div className="min-w-0">
            <h3 className="font-display text-2xl font-extrabold tracking-wide text-white leading-none">
              Exportar MP4
            </h3>
            <p className="mt-1 font-mono-tabular text-[11px] font-semibold text-zinc-400">
              {profileBadge} · {displayWidth}×{displayHeight} · {exportFps} FPS
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de exportação"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-zinc-900 text-zinc-300 hover:text-white transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-2 border-b border-white/10 bg-zinc-950/60 p-3">
          <button
            type="button"
            onClick={() => setMode('local')}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition ${
              mode === 'local'
                ? 'border-[#DC2626] bg-[#DC2626] text-white shadow-sm'
                : 'border-white/10 bg-zinc-900 text-zinc-300 hover:text-white'
            }`}
          >
            <HardDrive className="h-4 w-4 shrink-0" />
            <span>Salvar MP4 no PC</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('youtube')}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition ${
              mode === 'youtube'
                ? 'border-[#DC2626] bg-[#DC2626] text-white shadow-sm'
                : 'border-white/10 bg-zinc-900 text-zinc-300 hover:text-white'
            }`}
          >
            <Youtube className="h-4 w-4 shrink-0" />
            <span>Exportar e Enviar ao YouTube</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {state.aspectRatio === '9:16' && exportWidth <= 1080 && (
            <label className="flex items-center justify-between gap-3 rounded-xl border border-white/12 bg-zinc-950/90 px-3.5 py-2.5 cursor-pointer">
              <div className="min-w-0">
                <span className="block text-xs font-bold text-white">
                  Alta Qualidade 9:16 (1080×1920)
                </span>
                <span className="block text-[10px] text-zinc-400">
                  Padrão ultra-rápido: 720×1280 · 6 Mbps (marque para 1080×1920 · 8 Mbps)
                </span>
              </div>
              <input
                type="checkbox"
                checked={instagramHighRes}
                onChange={(e) => setInstagramHighRes(e.target.checked)}
                className="h-4 w-4 accent-[#DC2626] rounded shrink-0"
              />
            </label>
          )}

          {mode === 'local' ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-white/10 bg-zinc-950/80 p-4 space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Film className="h-4 w-4 text-[#DC2626]" />
                  <span>
                    Renderização Direta em Disco ({displayWidth}×{displayHeight} · {exportFps} FPS)
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-zinc-300">
                  {isElectron
                    ? 'No aplicativo Windows, o FFmpeg nativo usa aceleração de GPU para renderizar com áudio AAC garantido e telemetria HUD nítida.'
                    : 'Renderiza quadro a quadro com áudio AAC 48 kHz Estéreo e salva o arquivo MP4 direto no dispositivo.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    onStartExport({
                      target: 'local',
                      action: 'now',
                      instagramHighRes: state.aspectRatio === '9:16' ? instagramHighRes : false,
                    })
                  }
                  className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-extrabold tracking-wide text-white shadow-lg shadow-[#DC2626]/25 hover:bg-[#B91C1C] transition"
                >
                  <Film className="h-4 w-4 shrink-0" />
                  <span>Exportar Agora</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onStartExport({
                      target: 'local',
                      action: 'queue',
                      instagramHighRes: state.aspectRatio === '9:16' ? instagramHighRes : false,
                    })
                  }
                  className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-4 text-sm font-bold text-white hover:border-[#DC2626] hover:bg-zinc-800 transition"
                >
                  <Layers className="h-4 w-4 shrink-0 text-[#DC2626]" />
                  <span>Adicionar à Fila</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {!isElectron && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
                  <span>
                    Você está na prévia web. Para autenticar via servidor local e enviar vídeos em blocos de 8 MB ao YouTube, abra o aplicativo Desktop Windows (.exe).
                  </span>
                </div>
              )}

              {/* Section 1: Integração YouTube (Client ID + Client Secret + Status) */}
              <div className="rounded-xl border border-white/12 bg-zinc-950/80 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Youtube className="h-4 w-4 text-[#DC2626]" />
                    <span className="text-xs font-extrabold uppercase tracking-wider text-white">
                      Integração YouTube
                    </span>
                  </div>
                  {connection ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Canal Conectado: {connection.channelTitle}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-zinc-400">
                      <span>Desconectado</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-300 mb-1">
                      Google OAuth Client ID (App para Computador)
                    </label>
                    <input
                      type="text"
                      value={clientId}
                      onChange={(e) => handleSaveCreds(e.target.value, clientSecret)}
                      placeholder="1234567890-xxxxx.apps.googleusercontent.com"
                      className="h-10 w-full rounded-xl border border-white/12 bg-[#0B0E14] px-3 font-mono-tabular text-xs text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-300 mb-1">
                      Google OAuth Client Secret
                    </label>
                    <div className="relative">
                      <input
                        type={showSecret ? 'text' : 'password'}
                        value={clientSecret}
                        onChange={(e) => handleSaveCreds(clientId, e.target.value)}
                        placeholder="GOCSPX-..."
                        className="h-10 w-full rounded-xl border border-white/12 bg-[#0B0E14] pl-3 pr-10 font-mono-tabular text-xs text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSecret((v) => !v)}
                        aria-label={showSecret ? 'Ocultar Client Secret' : 'Mostrar Client Secret'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-white"
                      >
                        {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={isConnecting}
                    onClick={handleConnectYoutube}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#DC2626]/60 bg-[#DC2626]/20 px-3 text-xs font-bold text-white hover:bg-[#DC2626] disabled:opacity-50 transition whitespace-nowrap"
                  >
                    {isConnecting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Link2 className="h-4 w-4" />
                    )}
                    <span>
                      {isConnecting
                        ? 'Aguardando login no navegador...'
                        : connection
                        ? 'Reconectar Conta YouTube'
                        : 'Conectar Conta YouTube'}
                    </span>
                  </button>

                  {connection && (
                    <button
                      type="button"
                      onClick={handleDisconnectYoutube}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-3 text-xs font-semibold text-zinc-300 hover:border-[#DC2626] hover:text-white transition whitespace-nowrap"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Desconectar</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Section 2: Opções de Publicação */}
              <div className="rounded-xl border border-white/12 bg-zinc-950/80 p-3.5 space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-300 mb-1">
                    Título do Vídeo no YouTube
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={ytTitle}
                    onChange={(e) => setYtTitle(e.target.value)}
                    placeholder="SS1 - #46 Piloto / Navegador | Rally Onboard 4K"
                    className="h-10 w-full rounded-xl border border-white/12 bg-[#0B0E14] px-3 text-xs font-medium text-white placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-zinc-300 mb-1">
                    Descrição (Resumo da Especial, Telemetria e Créditos)
                  </label>
                  <textarea
                    rows={4}
                    maxLength={5000}
                    value={ytDescription}
                    onChange={(e) => setYtDescription(e.target.value)}
                    className="w-full rounded-xl border border-white/12 bg-[#0B0E14] p-2.5 text-xs leading-relaxed text-zinc-200 placeholder-zinc-500 focus:border-[#DC2626] focus:outline-none resize-y"
                  />
                </div>

                <div>
                  <span className="block text-[11px] font-semibold text-zinc-300 mb-1.5">
                    Visibilidade
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'unlisted', label: 'Não Listado' },
                        { id: 'private', label: 'Privado' },
                        { id: 'public', label: 'Público' },
                      ] as Array<{ id: YoutubePrivacyStatus; label: string }>
                    ).map((opt) => {
                      const active = ytPrivacy === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setYtPrivacy(opt.id)}
                          className={`min-h-[38px] rounded-xl border text-xs font-bold transition ${
                            active
                              ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                              : 'border-white/10 bg-[#0B0E14] text-zinc-400 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Capa Automática YouTube (1920x1080 PNG) */}
                <div className="rounded-xl border border-white/10 bg-[#0B0E14] p-3 space-y-2.5">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={generateThumbnail}
                      onChange={(e) => setGenerateThumbnail(e.target.checked)}
                      className="h-4 w-4 accent-[#DC2626] rounded shrink-0"
                    />
                    <ImageIcon className="h-4 w-4 text-[#FACC15] shrink-0" />
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-white">
                        Gerar e Enviar Capa (Thumbnail) Automática
                      </span>
                      <span className="block text-[10px] text-zinc-400">
                        1920×1080 PNG com o frame atual + Especial, Tempo, Vel. Máxima e Dupla
                      </span>
                    </div>
                  </label>

                  {generateThumbnail && (
                    <div className="overflow-hidden rounded-lg border border-white/12 bg-black">
                      {thumbPreviewUrl ? (
                        <img
                          src={thumbPreviewUrl}
                          alt="Prévia da Capa 1920x1080 do YouTube"
                          className="w-full aspect-video object-cover"
                        />
                      ) : (
                        <div className="flex aspect-video w-full items-center justify-center text-[11px] text-zinc-400 gap-2">
                          {isGeneratingThumbPreview && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>Gerando prévia 1920×1080 da capa...</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#0B0E14] px-3 py-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteAfterUpload}
                    onChange={(e) => setDeleteAfterUpload(e.target.checked)}
                    className="h-4 w-4 accent-[#DC2626] rounded shrink-0"
                  />
                  <Trash2 className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                  <span className="text-xs text-zinc-200">
                    Apagar arquivo temporário do PC após concluir o envio ao YouTube
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!connection}
                  onClick={() => handleConfirmYoutubeUpload('now')}
                  className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-extrabold tracking-wide text-white shadow-lg shadow-[#DC2626]/25 hover:bg-[#B91C1C] disabled:opacity-45 transition"
                >
                  <Upload className="h-4 w-4 shrink-0" />
                  <span>Exportar Agora</span>
                </button>

                <button
                  type="button"
                  disabled={!connection}
                  onClick={() => handleConfirmYoutubeUpload('queue')}
                  className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-4 text-sm font-bold text-white hover:border-[#DC2626] hover:bg-zinc-800 disabled:opacity-45 transition"
                >
                  <Layers className="h-4 w-4 shrink-0 text-[#DC2626]" />
                  <span>Adicionar à Fila</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

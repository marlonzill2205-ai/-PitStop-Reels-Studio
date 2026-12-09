import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  Square,
  Trash2,
  X,
  Youtube,
} from 'lucide-react';
import type { BatchQueueItem } from '../utils/batchQueue';

interface BatchQueueBarProps {
  items: BatchQueueItem[];
  isProcessing: boolean;
  onProcessAll: () => void;
  onCancelBatch: () => void;
  onRemoveItem: (id: string) => void;
  onClearDone: () => void;
  onOpenUrl: (url: string) => void;
}

export const BatchQueueBar: React.FC<BatchQueueBarProps> = ({
  items,
  isProcessing,
  onProcessAll,
  onCancelBatch,
  onRemoveItem,
  onClearDone,
  onOpenUrl,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) return null;

  const pendingCount = items.filter((i) => i.status === 'pending').length;
  const doneCount = items.filter((i) => i.status === 'done').length;
  const activeItem = items.find((i) => i.status === 'rendering' || i.status === 'uploading');

  return (
    <div className="shrink-0 border-b border-white/10 bg-[#141418] px-3 sm:px-4 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2 text-left rounded-lg px-1.5 py-1 hover:bg-white/5 transition min-w-0"
        >
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#DC2626]/20 border border-[#DC2626]/40">
            {isProcessing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#DC2626]" />
            ) : (
              <Layers className="h-3.5 w-3.5 text-[#DC2626]" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold text-white whitespace-nowrap">
                Fila de Exportação ({items.length} {items.length === 1 ? 'vídeo' : 'vídeos'})
              </span>
              {activeItem && (
                <span className="hidden sm:inline-block truncate max-w-[280px] font-mono-tabular text-[11px] font-semibold text-amber-300">
                  {activeItem.progressPercent}% · {activeItem.label}
                </span>
              )}
              {!activeItem && doneCount > 0 && (
                <span className="font-mono-tabular text-[11px] font-semibold text-emerald-400">
                  {doneCount}/{items.length} concluído(s)
                </span>
              )}
            </div>
          </div>
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-zinc-400 shrink-0" />
          ) : (
            <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
          )}
        </button>

        <div className="flex items-center gap-2">
          {doneCount > 0 && !isProcessing && (
            <button
              type="button"
              onClick={onClearDone}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/12 bg-zinc-900 px-2.5 text-[11px] font-semibold text-zinc-300 hover:text-white transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Limpar Concluídos</span>
            </button>
          )}

          {isProcessing ? (
            <button
              type="button"
              onClick={onCancelBatch}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 text-xs font-bold text-red-200 hover:bg-red-500/25 transition whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Cancelar Fila</span>
            </button>
          ) : (
            pendingCount > 0 && (
              <button
                type="button"
                onClick={onProcessAll}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#DC2626] px-3 text-xs font-extrabold text-white shadow-sm hover:bg-[#B91C1C] transition whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Processar Fila Completa ({pendingCount})</span>
              </button>
            )
          )}
        </div>
      </div>

      {expanded && (
        <div className="mt-2.5 max-h-56 overflow-y-auto space-y-1.5 pr-1">
          {items.map((item, idx) => {
            const isWorking = item.status === 'rendering' || item.status === 'uploading';
            return (
              <div
                key={item.id}
                className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                  isWorking
                    ? 'border-[#DC2626]/50 bg-[#DC2626]/10'
                    : item.status === 'done'
                    ? 'border-emerald-500/30 bg-emerald-500/5'
                    : item.status === 'error'
                    ? 'border-red-500/35 bg-red-500/10'
                    : 'border-white/10 bg-zinc-950/80'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span className="font-mono-tabular text-[11px] font-bold text-zinc-400 w-5 shrink-0">
                    #{idx + 1}
                  </span>
                  {item.target === 'youtube' ? (
                    <Youtube className="h-4 w-4 text-[#DC2626] shrink-0" />
                  ) : (
                    <HardDrive className="h-4 w-4 text-sky-400 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-bold text-white">{item.label}</span>
                      {item.youtube?.generateThumbnail && (
                        <span
                          title="Capa 1920x1080 automática incluída"
                          className="inline-flex items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200 shrink-0"
                        >
                          <ImageIcon className="h-2.5 w-2.5" />
                          Capa
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400 truncate">
                      <span>{item.stageName}</span>
                      {item.passLabel && <span>· {item.passLabel}</span>}
                      <span>· {item.statusText}</span>
                    </div>
                    {isWorking && (
                      <div className="mt-1 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-zinc-800">
                        <div
                          className="h-full bg-[#DC2626] transition-all duration-150"
                          style={{ width: `${item.progressPercent}%` }}
                        />
                      </div>
                    )}
                    {item.status === 'error' && item.errorMessage && (
                      <p className="mt-0.5 text-[11px] text-red-300 truncate">{item.errorMessage}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.status === 'done' && item.resultWatchUrl && (
                    <button
                      type="button"
                      onClick={() => onOpenUrl(item.resultWatchUrl!)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-500/15 px-2 text-[11px] font-bold text-sky-300 hover:bg-sky-500/25 transition"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>YouTube</span>
                    </button>
                  )}
                  {item.status === 'done' && (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  )}
                  {item.status === 'error' && (
                    <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
                  )}
                  {isWorking && (
                    <span className="font-mono-tabular text-[11px] font-bold text-amber-300">
                      {item.progressPercent}%
                    </span>
                  )}
                  {!isWorking && (
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      aria-label={`Remover ${item.label} da fila`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-zinc-900 text-zinc-400 hover:text-white transition"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

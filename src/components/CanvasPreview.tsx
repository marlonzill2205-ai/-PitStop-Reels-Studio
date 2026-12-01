import React, { useEffect, useRef, useState } from 'react';
import { EyeOff, Layers, Minus, Plus } from 'lucide-react';
import type { OverlayId, OverlayRect, StudioState } from '../types/studio';
import { CANVAS_H, CANVAS_W, getOverlayRect, renderStudioFrame } from '../utils/canvasRenderer';

interface CanvasPreviewProps {
  state: StudioState;
  currentTime: number;
  isPlaying: boolean;
  selectedOverlay: OverlayId | null;
  showInstagramGuides: boolean;
  isFullscreen?: boolean;
  mediaEl: HTMLImageElement | HTMLVideoElement | null;
  logoEl: HTMLImageElement | null;
  onSelectOverlay: (id: OverlayId | null) => void;
  onMoveOverlay: (id: OverlayId, x: number, y: number) => void;
  onResizeOverlay: (id: OverlayId, delta: number) => void;
  onToggleOverlayBg: (id: OverlayId) => void;
  onHideOverlay: (id: OverlayId) => void;
  onPanMedia: (panX: number, panY: number) => void;
  onZoomMedia: (zoom: number) => void;
}

const OVERLAY_LABELS: Record<OverlayId, string> = {
  eventHeader: 'Topo',
  minimap: 'Mapa',
  stageStats: 'Especial',
  crewBadge: 'Pódio',
  elevationChart: 'Perfil',
};

export const CanvasPreview: React.FC<CanvasPreviewProps> = ({
  state,
  currentTime,
  isPlaying,
  selectedOverlay,
  showInstagramGuides,
  isFullscreen = false,
  mediaEl,
  logoEl,
  onSelectOverlay,
  onMoveOverlay,
  onResizeOverlay,
  onToggleOverlayBg,
  onHideOverlay,
  onPanMedia,
  onZoomMedia,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rectsRef = useRef<OverlayRect[]>([]);
  const [fitSize, setFitSize] = useState<{ width: number; height: number } | null>(null);

  // Latest render inputs ref for one-shot font-ready re-paint
  const latestRenderRef = useRef({ state, currentTime, mediaEl, logoEl });
  latestRenderRef.current = { state, currentTime, mediaEl, logoEl };

  // Pointer & multi-touch state
  const activePointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragMode = useRef<
    | { type: 'none' }
    | { type: 'overlay'; id: OverlayId; startCanvasX: number; startCanvasY: number; origX: number; origY: number }
    | { type: 'media'; startClientX: number; startClientY: number; origPanX: number; origPanY: number }
    | { type: 'pinch'; initialDist: number; initialZoom: number }
  >({ type: 'none' });

  // Render canvas frame purely into <canvas> (no setState inside useEffect)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rects = renderStudioFrame(ctx, state, currentTime, mediaEl, logoEl);
    rectsRef.current = rects;
  }, [state, currentTime, mediaEl, logoEl, isPlaying]);

  // Re-paint once Google Fonts finish loading so custom fonts appear crisply on Canvas
  useEffect(() => {
    let mounted = true;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!mounted) return;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!ctx) return;
        const cur = latestRenderRef.current;
        const rects = renderStudioFrame(ctx, cur.state, cur.currentTime, cur.mediaEl, cur.logoEl);
        rectsRef.current = rects;
      });
    }
    return () => {
      mounted = false;
    };
  }, []);

  // Fit 9:16 canvas tightly to available parent stage (expands smoothly when drawer collapses or fullscreen activates)
  useEffect(() => {
    const el = stageWrapRef.current;
    if (!el) return;

    const computeSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const w = Math.max(120, Math.floor(Math.min(rect.width, (rect.height * 9) / 16)));
      const h = Math.floor((w * 16) / 9);
      setFitSize((prev) =>
        prev && prev.width === w && prev.height === h ? prev : { width: w, height: h }
      );
    };

    computeSize();
    const observer = new ResizeObserver(computeSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const toCanvasCoords = (clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return { cx: 0, cy: 0 };
    const box = el.getBoundingClientRect();
    const scaleX = CANVAS_W / box.width;
    const scaleY = CANVAS_H / box.height;
    return {
      cx: (clientX - box.left) * scaleX,
      cy: (clientY - box.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-floating-toolbar="true"]')) {
      return;
    }

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.current.size === 2) {
      const pts = Array.from(activePointers.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      dragMode.current = {
        type: 'pinch',
        initialDist: Math.max(dist, 1),
        initialZoom: state.media.zoom,
      };
      return;
    }

    if (isFullscreen) {
      onSelectOverlay(null);
      dragMode.current = { type: 'none' };
      return;
    }

    const { cx, cy } = toCanvasCoords(e.clientX, e.clientY);

    const rects = rectsRef.current;
    let hit: OverlayRect | null = null;
    for (let i = rects.length - 1; i >= 0; i--) {
      const r = rects[i];
      if (cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height) {
        hit = r;
        break;
      }
    }

    if (hit) {
      onSelectOverlay(hit.id);
      const tr = state.overlays[hit.id];
      dragMode.current = {
        type: 'overlay',
        id: hit.id,
        startCanvasX: cx,
        startCanvasY: cy,
        origX: tr.x,
        origY: tr.y,
      };
    } else {
      onSelectOverlay(null);
      dragMode.current = {
        type: 'media',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: state.media.panX,
        origPanY: state.media.panY,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointers.current.has(e.pointerId)) return;
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.current.size === 2 && dragMode.current.type === 'pinch') {
      const pts = Array.from(activePointers.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const ratio = dist / dragMode.current.initialDist;
      const nextZoom = Math.max(1, Math.min(3, dragMode.current.initialZoom * ratio));
      onZoomMedia(Number(nextZoom.toFixed(2)));
      return;
    }

    const mode = dragMode.current;
    if (mode.type === 'overlay') {
      const { cx, cy } = toCanvasCoords(e.clientX, e.clientY);
      const dxNorm = (cx - mode.startCanvasX) / CANVAS_W;
      const dyNorm = (cy - mode.startCanvasY) / CANVAS_H;
      const nx = Math.max(0.06, Math.min(0.94, mode.origX + dxNorm));
      const ny = Math.max(0.05, Math.min(0.95, mode.origY + dyNorm));
      onMoveOverlay(mode.id, nx, ny);
    } else if (mode.type === 'media') {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box) return;
      const dx = (e.clientX - mode.startClientX) / (box.width * 0.45);
      const dy = (e.clientY - mode.startClientY) / (box.height * 0.45);
      const nextX = Math.max(-1.25, Math.min(1.25, mode.origPanX + dx));
      const nextY = Math.max(-1.25, Math.min(1.25, mode.origPanY + dy));
      onPanMedia(nextX, nextY);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointers.current.delete(e.pointerId);
    if (activePointers.current.size < 2 && dragMode.current.type === 'pinch') {
      dragMode.current = { type: 'none' };
    } else if (activePointers.current.size === 0) {
      dragMode.current = { type: 'none' };
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.08 : -0.08;
    const nextZoom = Math.max(1, Math.min(3, state.media.zoom + step));
    onZoomMedia(Number(nextZoom.toFixed(2)));
  };

  const selectedRect =
    !isFullscreen && selectedOverlay ? getOverlayRect(selectedOverlay, state) : null;
  const selectedTransform =
    !isFullscreen && selectedOverlay ? state.overlays[selectedOverlay] : null;

  return (
    <div
      ref={stageWrapRef}
      className="flex h-full w-full min-h-0 min-w-0 items-center justify-center"
    >
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        style={
          fitSize
            ? { width: `${fitSize.width}px`, height: `${fitSize.height}px` }
            : undefined
        }
        className={`relative aspect-[9/16] select-none overflow-hidden rounded-2xl border border-white/10 bg-[#09090B] shadow-2xl shadow-black/70 touch-none ${
          fitSize ? '' : 'h-full w-auto max-w-full'
        } ${isFullscreen ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'}`}
      >
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="block h-full w-full pointer-events-none"
        />

      {/* Instagram Reels Safe-Zone Guides (never exported) */}
      {showInstagramGuides && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between">
          <div className="h-[11%] w-full border-b border-dashed border-amber-400/50 bg-amber-500/10 px-3 pt-2 flex items-start justify-between">
            <span className="text-[10px] font-medium text-amber-300/90">Área Superior Reels</span>
            <span className="text-[10px] font-medium text-amber-300/90">Câmera / Áudio</span>
          </div>

          <div className="relative flex-1">
            <div className="absolute right-2 bottom-[22%] flex flex-col items-center gap-3 rounded-lg border border-dashed border-amber-400/50 bg-amber-500/10 px-1.5 py-2.5">
              <div className="h-5 w-5 rounded-full border border-amber-300/70" />
              <div className="h-5 w-5 rounded-full border border-amber-300/70" />
              <div className="h-5 w-5 rounded-full border border-amber-300/70" />
              <div className="h-4 w-4 rounded border border-amber-300/70" />
              <span className="text-[9px] font-medium text-amber-300/90">Reels</span>
            </div>
          </div>

          <div className="h-[20%] w-full border-t border-dashed border-amber-400/50 bg-amber-500/10 px-3 py-2 flex flex-col justify-between">
            <span className="text-[10px] font-medium text-amber-300/90">
              Zona da Legenda, @Autor e Música (Evite cobrir)
            </span>
            <div className="space-y-1.5 opacity-60">
              <div className="h-2.5 w-28 rounded bg-amber-300/40" />
              <div className="h-2 w-44 rounded bg-amber-300/30" />
            </div>
          </div>
        </div>
      )}

      {/* Selected Overlay Bounding Frame & Floating Action Bar */}
      {selectedRect && selectedOverlay && selectedTransform && (
        <>
          <div
            className="pointer-events-none absolute z-20 rounded-xl border-2 border-[#DC2626] shadow-[0_0_0_1px_rgba(255,255,255,0.4)]"
            style={{
              left: `${(selectedRect.x / CANVAS_W) * 100}%`,
              top: `${(selectedRect.y / CANVAS_H) * 100}%`,
              width: `${(selectedRect.width / CANVAS_W) * 100}%`,
              height: `${(selectedRect.height / CANVAS_H) * 100}%`,
            }}
          />

          <div
            data-floating-toolbar="true"
            className="absolute z-30 flex max-w-[calc(100%-8px)] items-center gap-0.5 sm:gap-1 rounded-xl border border-white/15 bg-zinc-950/95 p-0.5 sm:p-1 shadow-xl backdrop-blur-md"
            style={{
              left: '50%',
              transform: 'translateX(-50%)',
              top:
                selectedRect.y / CANVAS_H > 0.22
                  ? `max(6px, calc(${(selectedRect.y / CANVAS_H) * 100}% - 40px))`
                  : `min(calc(100% - 40px), calc(${((selectedRect.y + selectedRect.height) / CANVAS_H) * 100}% + 6px))`,
            }}
          >
            <span className="px-1 sm:px-1.5 text-[10px] sm:text-[11px] font-semibold text-zinc-300 whitespace-nowrap truncate max-w-[54px] sm:max-w-none">
              {OVERLAY_LABELS[selectedOverlay]}
            </span>

            <button
              type="button"
              onClick={() => onResizeOverlay(selectedOverlay, -0.1)}
              title="Diminuir"
              aria-label="Diminuir"
              className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-800/90 text-zinc-100 hover:bg-zinc-700 active:scale-95 transition"
            >
              <Minus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onResizeOverlay(selectedOverlay, 0.1)}
              title="Aumentar"
              aria-label="Aumentar"
              className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-800/90 text-zinc-100 hover:bg-zinc-700 active:scale-95 transition"
            >
              <Plus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onToggleOverlayBg(selectedOverlay)}
              title="Alternar estilo de fundo"
              className="flex h-7 sm:h-8 shrink-0 items-center gap-1 rounded-lg bg-zinc-800/90 px-1.5 sm:px-2.5 text-[10px] sm:text-[11px] font-medium text-zinc-100 hover:bg-zinc-700 active:scale-95 transition whitespace-nowrap"
            >
              <Layers className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-[#DC2626]" />
              <span>{selectedTransform.bgStyle === 'card' ? 'Card' : 'Limpo'}</span>
            </button>

            <button
              type="button"
              onClick={() => onHideOverlay(selectedOverlay)}
              title="Ocultar card"
              aria-label="Ocultar card"
              className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-800/90 text-zinc-300 hover:bg-[#DC2626] hover:text-white active:scale-95 transition"
            >
              <EyeOff className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
            </button>
          </div>
        </>
      )}
      </div>
    </div>
  );
};

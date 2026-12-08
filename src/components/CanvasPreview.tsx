import React, { useEffect, useRef, useState } from 'react';
import { AlignCenterHorizontal, Edit3, EyeOff, Minus, Plus, X } from 'lucide-react';
import type { OverlayId, OverlayRect, SelectedElement, StudioState } from '../types/studio';
import {
  getCanvasDimensions,
  getFreeTextRect,
  getOverlayRect,
  renderStudioFrame,
} from '../utils/canvasRenderer';
import { resolveClipAtTime } from '../utils/timeline';

interface CanvasPreviewProps {
  state: StudioState;
  currentTime: number;
  isPlaying: boolean;
  playheadRef?: React.MutableRefObject<number>;
  subscribePlaybackFrame?: (cb: (timeSec: number) => void) => () => void;
  selectedElement: SelectedElement;
  showInstagramGuides: boolean;
  isFullscreen?: boolean;
  hideFloatingToolbar?: boolean;
  hideOverlays?: boolean;
  mediaMap: Map<string, HTMLImageElement | HTMLVideoElement>;
  mediaVersion: number;
  logoEl: HTMLImageElement | null;
  watermarkEl?: HTMLCanvasElement | HTMLImageElement | null;
  sponsorCanvases?: Map<string, HTMLCanvasElement | HTMLImageElement>;
  onSelectElement: (sel: SelectedElement) => void;
  onMoveElement: (sel: NonNullable<SelectedElement>, x: number, y: number) => void;
  onResizeElement: (sel: NonNullable<SelectedElement>, delta: number) => void;
  onSetElementScale?: (sel: NonNullable<SelectedElement>, scale: number) => void;
  onSetOverlayBgStyle?: (id: OverlayId, bgStyle: 'clean' | 'card') => void;
  onToggleElementStyle: (sel: NonNullable<SelectedElement>) => void;
  onHideElement: (sel: NonNullable<SelectedElement>) => void;
  onEditElement?: (sel: NonNullable<SelectedElement>) => void;
  onPanClip: (clipId: string, panX: number, panY: number) => void;
  onZoomClip: (clipId: string, zoom: number) => void;
  onPanSplitSecondary?: (panX: number, panY: number) => void;
  onZoomSplitSecondary?: (zoom: number) => void;
  onFullscreenTap?: () => void;
}

export const ELEMENT_LABELS: Record<OverlayId, string> = {
  eventHeader: 'Cabeçalho',
  minimap: 'Minimapa',
  stageStats: 'Especial & Tempo',
  crewBadge: 'Badge da Dupla',
  podiumSeal: 'Pódio / Troféu',
  elevationChart: 'Altimetria',
  gpsLocation: 'GPS WRC',
  stageSchedule: 'Cronograma',
  stageIntro: 'Apresentação',
  broadcastBar: 'Barra TV',
  interviewHeadline: 'Manchete Entrevista',
  hudFooter: 'Rodapé HUD',
  hudSpeedometer: 'Velocímetro',
  hudGForce: 'Força G',
  hudTimeDelta: 'Tempo & Delta',
  eventWatermark: "Marca d'Água",
  eventSummary: 'Resumo da Prova',
};

export const CanvasPreview: React.FC<CanvasPreviewProps> = ({
  state,
  currentTime,
  isPlaying,
  playheadRef,
  subscribePlaybackFrame,
  selectedElement,
  showInstagramGuides,
  isFullscreen = false,
  hideFloatingToolbar = false,
  hideOverlays = false,
  mediaMap,
  mediaVersion,
  logoEl,
  watermarkEl = null,
  sponsorCanvases,
  onSelectElement,
  onMoveElement,
  onResizeElement,
  onSetElementScale,
  onSetOverlayBgStyle,
  onToggleElementStyle,
  onHideElement,
  onEditElement,
  onPanClip,
  onZoomClip,
  onPanSplitSecondary,
  onZoomSplitSecondary,
  onFullscreenTap,
}) => {
  const dims = getCanvasDimensions(state.aspectRatio);
  const canvasW = dims.width;
  const canvasH = dims.height;
  const previewW = dims.previewW;
  const previewH = dims.previewH;
  const previewScale = dims.previewScale;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rectsRef = useRef<OverlayRect[]>([]);
  const [fitSize, setFitSize] = useState<{ width: number; height: number } | null>(null);

  const latestRenderRef = useRef({
    state,
    currentTime,
    mediaMap,
    logoEl,
    watermarkEl,
    sponsorCanvases,
    hideOverlays,
  });
  latestRenderRef.current = {
    state,
    currentTime,
    mediaMap,
    logoEl,
    watermarkEl,
    sponsorCanvases,
    hideOverlays,
  };

  const activeClip =
    resolveClipAtTime(state.clips, currentTime)?.segment.clip || state.clips[0] || null;

  const activePointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const rafMoveId = useRef<number | null>(null);
  const pendingMoveTask = useRef<(() => void) | null>(null);

  const scheduleRafMove = (task: () => void) => {
    pendingMoveTask.current = task;
    if (rafMoveId.current !== null) return;
    rafMoveId.current = window.requestAnimationFrame(() => {
      rafMoveId.current = null;
      const fn = pendingMoveTask.current;
      pendingMoveTask.current = null;
      if (fn) fn();
    });
  };

  const flushOrCancelRafMove = (flush = false) => {
    if (rafMoveId.current !== null) {
      window.cancelAnimationFrame(rafMoveId.current);
      rafMoveId.current = null;
    }
    const fn = pendingMoveTask.current;
    pendingMoveTask.current = null;
    if (flush && fn) fn();
  };

  useEffect(() => {
    return () => {
      flushOrCancelRafMove(false);
    };
  }, []);

  const [snapGuide, setSnapGuide] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const pointerDownInfo = useRef<{ x: number; y: number; wasEmptyTap: boolean } | null>(null);

  const dragMode = useRef<
    | { type: 'none' }
    | {
        type: 'element';
        target: NonNullable<SelectedElement>;
        startCanvasX: number;
        startCanvasY: number;
        origX: number;
        origY: number;
      }
    | {
        type: 'scale-handle';
        target: NonNullable<SelectedElement>;
        centerCanvasX: number;
        centerCanvasY: number;
        initialDist: number;
        initialScale: number;
      }
    | {
        type: 'media';
        target: 'clip' | 'split-secondary';
        clipId: string;
        startClientX: number;
        startClientY: number;
        origPanX: number;
        origPanY: number;
      }
    | {
        type: 'pinch-media';
        target: 'clip' | 'split-secondary';
        clipId: string;
        initialDist: number;
        initialZoom: number;
      }
    | {
        type: 'pinch-element';
        target: NonNullable<SelectedElement>;
        initialDist: number;
        initialScale: number;
      }
  >({ type: 'none' });

  const drawPreviewAt = (tSec: number, disableBgCache: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cur = latestRenderRef.current;
    const d = getCanvasDimensions(cur.state.aspectRatio);
    ctx.setTransform(d.previewScale, 0, 0, d.previewScale, 0, 0);
    const rects = renderStudioFrame(ctx, cur.state, tSec, null, cur.logoEl, {
      mediaMap: cur.mediaMap,
      watermarkCanvas: cur.watermarkEl,
      sponsorCanvases: cur.sponsorCanvases,
      hideOverlays: cur.hideOverlays,
      previewMode: true,
      disableBgCache,
    });
    rectsRef.current = rects;
  };

  // Subscribe directly to 60 FPS playback frames without waiting for throttled React state
  useEffect(() => {
    if (!isPlaying || !subscribePlaybackFrame) return;
    drawPreviewAt(playheadRef?.current ?? latestRenderRef.current.currentTime, true);
    return subscribePlaybackFrame((tSec) => {
      drawPreviewAt(tSec, true);
    });
  }, [isPlaying, subscribePlaybackFrame, playheadRef]);

  // Redraw when scene/overlays/media props change
  useEffect(() => {
    const tSec = isPlaying
      ? playheadRef?.current ?? latestRenderRef.current.currentTime
      : latestRenderRef.current.currentTime;
    drawPreviewAt(tSec, isPlaying);
  }, [
    state,
    mediaMap,
    mediaVersion,
    logoEl,
    watermarkEl,
    sponsorCanvases,
    hideOverlays,
    isPlaying,
    playheadRef,
  ]);

  // Redraw on manual scrubbing / paused seeks (skipped during playback to avoid duplicate work)
  useEffect(() => {
    if (isPlaying) return;
    drawPreviewAt(currentTime, false);
  }, [currentTime, isPlaying]);

  useEffect(() => {
    let mounted = true;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!mounted) return;
        const tSec = playheadRef?.current ?? latestRenderRef.current.currentTime;
        drawPreviewAt(tSec, false);
      });
    }
    return () => {
      mounted = false;
    };
  }, [playheadRef]);

  useEffect(() => {
    const el = stageWrapRef.current;
    if (!el) return;

    const computeSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const ratio = canvasW / canvasH;
      const w = Math.max(120, Math.floor(Math.min(rect.width, rect.height * ratio)));
      const h = Math.floor(w / ratio);
      setFitSize((prev) =>
        prev && prev.width === w && prev.height === h ? prev : { width: w, height: h }
      );
    };

    computeSize();
    const observer = new ResizeObserver(computeSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [canvasW, canvasH]);

  const toCanvasCoords = (clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return { cx: 0, cy: 0 };
    const box = el.getBoundingClientRect();
    const scaleX = canvasW / box.width;
    const scaleY = canvasH / box.height;
    return {
      cx: (clientX - box.left) * scaleX,
      cy: (clientY - box.top) * scaleY,
    };
  };

  const isPointInSplitSecondary = (cx: number, cy: number): boolean => {
    const split = state.splitScreen;
    if (!split || split.mode === 'none' || !split.secondaryMedia) return false;
    if (split.mode === 'top-bottom') return cy >= canvasH / 2;
    if (split.mode === 'left-right') return cx >= canvasW / 2;
    return false;
  };

  const getCurrentElementScale = (sel: NonNullable<SelectedElement>): number => {
    if (sel.kind === 'overlay') return state.overlays[sel.id].scale;
    const txt = state.freeTexts.find((t) => t.id === sel.id);
    return txt ? txt.scale : 1;
  };

  const handleScaleHandlePointerDown = (
    sel: NonNullable<SelectedElement>,
    rect: OverlayRect,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    const container = containerRef.current;
    if (!container) return;
    container.setPointerCapture(e.pointerId);
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const { cx, cy } = toCanvasCoords(e.clientX, e.clientY);
    const centerCanvasX = rect.x + rect.width / 2;
    const centerCanvasY = rect.y + rect.height / 2;
    const initialDist = Math.max(24, Math.hypot(cx - centerCanvasX, cy - centerCanvasY));
    pointerDownInfo.current = { x: e.clientX, y: e.clientY, wasEmptyTap: false };
    dragMode.current = {
      type: 'scale-handle',
      target: sel,
      centerCanvasX,
      centerCanvasY,
      initialDist,
      initialScale: getCurrentElementScale(sel),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-floating-toolbar="true"]')) {
      return;
    }

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.current.size === 2) {
      pointerDownInfo.current = null;
      const pts = Array.from(activePointers.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (selectedElement && !hideOverlays) {
        dragMode.current = {
          type: 'pinch-element',
          target: selectedElement,
          initialDist: Math.max(dist, 1),
          initialScale: getCurrentElementScale(selectedElement),
        };
        return;
      }
      if (state.media.backgroundMode !== 'transparent' && activeClip) {
        const midClientX = (pts[0].x + pts[1].x) / 2;
        const midClientY = (pts[0].y + pts[1].y) / 2;
        const midCanvas = toCanvasCoords(midClientX, midClientY);
        const hitSecondary = isPointInSplitSecondary(midCanvas.cx, midCanvas.cy);
        const secMedia = state.splitScreen?.secondaryMedia;
        if (hitSecondary && secMedia && onZoomSplitSecondary) {
          dragMode.current = {
            type: 'pinch-media',
            target: 'split-secondary',
            clipId: 'split-secondary',
            initialDist: Math.max(dist, 1),
            initialZoom: secMedia.zoom,
          };
          return;
        }
        dragMode.current = {
          type: 'pinch-media',
          target: 'clip',
          clipId: activeClip.id,
          initialDist: Math.max(dist, 1),
          initialZoom: activeClip.zoom,
        };
        return;
      }
    }

    const { cx, cy } = toCanvasCoords(e.clientX, e.clientY);

    const rects = hideOverlays ? [] : rectsRef.current;
    let hit: OverlayRect | null = null;
    for (let i = rects.length - 1; i >= 0; i--) {
      const r = rects[i];
      if (cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height) {
        hit = r;
        break;
      }
    }

    if (hit) {
      pointerDownInfo.current = { x: e.clientX, y: e.clientY, wasEmptyTap: false };
      if (hit.kind === 'text') {
        const textItem = state.freeTexts.find((t) => t.id === hit!.id);
        if (textItem) {
          const target: NonNullable<SelectedElement> = { kind: 'text', id: textItem.id };
          onSelectElement(target);
          dragMode.current = {
            type: 'element',
            target,
            startCanvasX: cx,
            startCanvasY: cy,
            origX: textItem.x,
            origY: textItem.y,
          };
          return;
        }
      } else {
        const overlayId = hit.id as OverlayId;
        const tr = state.overlays[overlayId];
        if (tr) {
          const target: NonNullable<SelectedElement> = { kind: 'overlay', id: overlayId };
          onSelectElement(target);
          dragMode.current = {
            type: 'element',
            target,
            startCanvasX: cx,
            startCanvasY: cy,
            origX: tr.x,
            origY: tr.y,
          };
          return;
        }
      }
    }

    onSelectElement(null);
    pointerDownInfo.current = { x: e.clientX, y: e.clientY, wasEmptyTap: true };
    if (state.media.backgroundMode === 'transparent' || !activeClip) {
      dragMode.current = { type: 'none' };
      return;
    }
    const hitSecondary = isPointInSplitSecondary(cx, cy);
    const secMedia = state.splitScreen?.secondaryMedia;
    if (hitSecondary && secMedia && onPanSplitSecondary) {
      dragMode.current = {
        type: 'media',
        target: 'split-secondary',
        clipId: 'split-secondary',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: secMedia.panX,
        origPanY: secMedia.panY,
      };
      return;
    }
    dragMode.current = {
      type: 'media',
      target: 'clip',
      clipId: activeClip.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: activeClip.panX,
      origPanY: activeClip.panY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointers.current.has(e.pointerId)) return;
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.current.size === 2) {
      const pts = Array.from(activePointers.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (dragMode.current.type === 'pinch-element') {
        const snapshot = dragMode.current;
        const ratio = dist / snapshot.initialDist;
        const maxScale = snapshot.target.kind === 'text' ? 2.2 : 1.8;
        const nextScale = Number(
          Math.max(0.6, Math.min(maxScale, snapshot.initialScale * ratio)).toFixed(2)
        );
        scheduleRafMove(() => {
          if (onSetElementScale) {
            onSetElementScale(snapshot.target, nextScale);
          } else {
            const delta = nextScale - getCurrentElementScale(snapshot.target);
            if (Math.abs(delta) >= 0.02) onResizeElement(snapshot.target, delta);
          }
        });
        return;
      }
      if (dragMode.current.type === 'pinch-media') {
        const snapshot = dragMode.current;
        const ratio = dist / snapshot.initialDist;
        const nextZoom = Number(Math.max(1, Math.min(3, snapshot.initialZoom * ratio)).toFixed(2));
        scheduleRafMove(() => {
          if (snapshot.target === 'split-secondary' && onZoomSplitSecondary) {
            onZoomSplitSecondary(nextZoom);
          } else {
            onZoomClip(snapshot.clipId, nextZoom);
          }
        });
        return;
      }
    }

    const mode = dragMode.current;
    if (mode.type === 'element') {
      const { cx, cy } = toCanvasCoords(e.clientX, e.clientY);
      const dxNorm = (cx - mode.startCanvasX) / canvasW;
      const dyNorm = (cy - mode.startCanvasY) / canvasH;
      const rawNx = Math.max(0.06, Math.min(0.94, mode.origX + dxNorm));
      const rawNy = Math.max(0.04, Math.min(0.96, mode.origY + dyNorm));

      // Magnetic center snap (especially helpful with alignment grid & fullscreen)
      const SNAP_THRESHOLD = 0.026;
      const snappedX = Math.abs(rawNx - 0.5) < SNAP_THRESHOLD;
      const snappedY = Math.abs(rawNy - 0.5) < SNAP_THRESHOLD;
      const nx = snappedX ? 0.5 : rawNx;
      const ny = snappedY ? 0.5 : rawNy;

      setSnapGuide((prev) =>
        prev.x === snappedX && prev.y === snappedY ? prev : { x: snappedX, y: snappedY }
      );

      const target = mode.target;
      scheduleRafMove(() => {
        onMoveElement(target, nx, ny);
      });
    } else if (mode.type === 'scale-handle') {
      const snapshot = mode;
      const { cx, cy } = toCanvasCoords(e.clientX, e.clientY);
      const dist = Math.max(16, Math.hypot(cx - snapshot.centerCanvasX, cy - snapshot.centerCanvasY));
      const ratio = dist / snapshot.initialDist;
      const maxScale = snapshot.target.kind === 'text' ? 2.2 : 1.8;
      const nextScale = Number(
        Math.max(0.6, Math.min(maxScale, snapshot.initialScale * ratio)).toFixed(2)
      );
      scheduleRafMove(() => {
        if (onSetElementScale) {
          onSetElementScale(snapshot.target, nextScale);
        } else {
          const delta = nextScale - getCurrentElementScale(snapshot.target);
          if (Math.abs(delta) >= 0.02) onResizeElement(snapshot.target, delta);
        }
      });
    } else if (mode.type === 'media') {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box) return;
      const dx = (e.clientX - mode.startClientX) / (box.width * 0.45);
      const dy = (e.clientY - mode.startClientY) / (box.height * 0.45);
      const nextX = Math.max(-1.25, Math.min(1.25, mode.origPanX + dx));
      const nextY = Math.max(-1.25, Math.min(1.25, mode.origPanY + dy));
      const clipId = mode.clipId;
      const mediaTarget = mode.target;
      scheduleRafMove(() => {
        if (mediaTarget === 'split-secondary' && onPanSplitSecondary) {
          onPanSplitSecondary(nextX, nextY);
        } else {
          onPanClip(clipId, nextX, nextY);
        }
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    flushOrCancelRafMove(true);
    setSnapGuide({ x: false, y: false });
    const down = pointerDownInfo.current;
    if (
      isFullscreen &&
      down?.wasEmptyTap &&
      activePointers.current.size <= 1 &&
      Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6
    ) {
      onFullscreenTap?.();
    }
    pointerDownInfo.current = null;
    activePointers.current.delete(e.pointerId);
    if (
      activePointers.current.size < 2 &&
      (dragMode.current.type === 'pinch-media' || dragMode.current.type === 'pinch-element')
    ) {
      dragMode.current = { type: 'none' };
    } else if (activePointers.current.size === 0) {
      dragMode.current = { type: 'none' };
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (selectedElement && !hideOverlays) {
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.06 : -0.06;
      onResizeElement(selectedElement, step);
      return;
    }
    if (state.media.backgroundMode === 'transparent' || !activeClip) return;
    e.preventDefault();
    const { cx, cy } = toCanvasCoords(e.clientX, e.clientY);
    const step = e.deltaY < 0 ? 0.08 : -0.08;
    const secMedia = state.splitScreen?.secondaryMedia;
    if (isPointInSplitSecondary(cx, cy) && secMedia && onZoomSplitSecondary) {
      const nextZoom = Math.max(1, Math.min(3, secMedia.zoom + step));
      onZoomSplitSecondary(Number(nextZoom.toFixed(2)));
      return;
    }
    const nextZoom = Math.max(1, Math.min(3, activeClip.zoom + step));
    onZoomClip(activeClip.id, Number(nextZoom.toFixed(2)));
  };

  let selectedRect: OverlayRect | null = null;
  let selectedLabel = '';
  let selectedScale = 1;
  let overlayBgStyle: 'clean' | 'card' | null = null;
  let textStyleLabel = '';

  if (!hideOverlays && selectedElement) {
    if (selectedElement.kind === 'overlay') {
      selectedRect = getOverlayRect(selectedElement.id, state);
      selectedLabel = ELEMENT_LABELS[selectedElement.id];
      const tr = state.overlays[selectedElement.id];
      selectedScale = tr.scale;
      overlayBgStyle = tr.bgStyle;
    } else {
      const txt = state.freeTexts.find((t) => t.id === selectedElement.id);
      if (txt) {
        selectedRect = getFreeTextRect(txt, state.aspectRatio);
        selectedLabel = txt.text.trim() ? txt.text.slice(0, 16) : 'Texto Livre';
        selectedScale = txt.scale;
        textStyleLabel =
          txt.style === 'clean-outline'
            ? 'Contorno'
            : txt.style === 'red-banner'
            ? 'Faixa'
            : 'Caixa';
      }
    }
  }

  const isTransparentMode = state.media.backgroundMode === 'transparent';

  const renderContextualToolbarContent = () => {
    if (!selectedElement || !selectedRect) return null;
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Element identity + Scale controls */}
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="px-1.5 text-xs font-bold text-white truncate max-w-[125px]">
            {selectedLabel}
          </span>
          <button
            type="button"
            onClick={() => onResizeElement(selectedElement, -0.1)}
            title="Diminuir tamanho"
            aria-label="Diminuir tamanho"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-zinc-900 text-white hover:border-white/30 active:scale-95 transition"
          >
            <Minus className="h-4 w-4" />
          </button>
          <span className="w-10 text-center font-mono-tabular text-xs font-bold text-white">
            {Math.round(selectedScale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => onResizeElement(selectedElement, 0.1)}
            title="Aumentar tamanho"
            aria-label="Aumentar tamanho"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-zinc-900 text-white hover:border-white/30 active:scale-95 transition"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {/* Unified [Fundo Limpo | Card Escuro] + Editar Texto/Dados + Ocultar */}
        <div className="flex flex-wrap items-center gap-1.5 ml-auto">
          {selectedElement.kind === 'overlay' && overlayBgStyle !== null ? (
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-zinc-950 p-1">
              <button
                type="button"
                onClick={() => {
                  if (onSetOverlayBgStyle) {
                    onSetOverlayBgStyle(selectedElement.id, 'clean');
                  } else if (overlayBgStyle !== 'clean') {
                    onToggleElementStyle(selectedElement);
                  }
                }}
                className={`h-8 rounded-lg px-2.5 text-xs font-semibold transition whitespace-nowrap ${
                  overlayBgStyle === 'clean'
                    ? 'bg-zinc-800 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Transparente
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onSetOverlayBgStyle) {
                    onSetOverlayBgStyle(selectedElement.id, 'card');
                  } else if (overlayBgStyle !== 'card') {
                    onToggleElementStyle(selectedElement);
                  }
                }}
                className={`h-8 rounded-lg px-2.5 text-xs font-semibold transition whitespace-nowrap ${
                  overlayBgStyle === 'card'
                    ? 'bg-zinc-800 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Card Escuro
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onToggleElementStyle(selectedElement)}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-3 text-xs font-semibold text-white hover:border-white/30 transition whitespace-nowrap"
            >
              <span>Estilo: {textStyleLabel}</span>
            </button>
          )}

          {onEditElement && (
            <button
              type="button"
              onClick={() => onEditElement(selectedElement)}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#DC2626] px-3 text-xs font-bold text-white hover:bg-[#B91C1C] transition whitespace-nowrap"
            >
              <Edit3 className="h-4 w-4 shrink-0" />
              <span>{isFullscreen ? 'Editar Texto' : 'Editar Dados'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const curY =
                selectedElement.kind === 'overlay'
                  ? state.overlays[selectedElement.id].y
                  : state.freeTexts.find((t) => t.id === selectedElement.id)?.y ?? 0.5;
              onMoveElement(selectedElement, 0.5, curY);
            }}
            title="Centralizar na tela"
            aria-label="Centralizar na tela"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-zinc-900 text-slate-200 hover:border-white/30 hover:text-white transition"
          >
            <AlignCenterHorizontal className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => onHideElement(selectedElement)}
            title="Ocultar elemento"
            aria-label="Ocultar elemento"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-zinc-900 text-slate-200 hover:bg-[#DC2626] hover:text-white transition"
          >
            <EyeOff className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => onSelectElement(null)}
            title="Fechar seleção"
            aria-label="Fechar seleção"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-zinc-950 text-slate-300 hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full w-full min-h-0 min-w-0 flex-col items-center justify-center gap-2">
      <div
        ref={stageWrapRef}
        className="relative flex flex-1 w-full min-h-0 min-w-0 items-center justify-center"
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
              : { aspectRatio: dims.cssAspect }
          }
          className={`relative select-none overflow-hidden shadow-2xl shadow-black/70 touch-none ${
            isFullscreen ? 'rounded-xl border border-white/10' : 'rounded-2xl border border-white/10'
          } ${isTransparentMode ? 'studio-checkerboard' : 'bg-[#09090B]'} ${
            fitSize ? '' : 'h-full w-auto max-w-full'
          } cursor-grab active:cursor-grabbing`}
        >
          <canvas
            ref={canvasRef}
            width={previewW}
            height={previewH}
            className="block h-full w-full pointer-events-none"
          />

          {/* Alignment Grid + Instagram Format-Aware Safe-Zone Guides (UI overlay only — never baked into exports) */}
          {showInstagramGuides && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between">
              {/* Rule-of-thirds & center alignment grid */}
              <div className="absolute inset-0">
                <div className="absolute top-0 bottom-0 left-1/3 w-px bg-white/15" />
                <div className="absolute top-0 bottom-0 left-2/3 w-px bg-white/15" />
                <div className="absolute left-0 right-0 top-1/3 h-px bg-white/15" />
                <div className="absolute left-0 right-0 top-2/3 h-px bg-white/15" />
                <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-px border-l border-dashed border-cyan-400/55" />
                <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-px border-t border-dashed border-cyan-400/55" />
              </div>

              {dims.id === '9:16' ? (
                <>
                  <div className="relative h-[11%] w-full border-b border-dashed border-amber-400/75 bg-amber-500/10 px-3 pt-2 flex items-start justify-between">
                    <span className="rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                      Topo Reels
                    </span>
                    <span className="rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                      Câmera / Áudio
                    </span>
                  </div>

                  <div className="relative flex-1 mx-[4.5%] border-x border-dashed border-amber-400/35">
                    <div className="absolute right-0 bottom-[6%] flex flex-col items-center gap-2.5 rounded-lg border border-dashed border-amber-400/75 bg-amber-500/12 px-1.5 py-2.5">
                      <div className="h-4 w-4 rounded-full border border-amber-300/80" />
                      <div className="h-4 w-4 rounded-full border border-amber-300/80" />
                      <div className="h-4 w-4 rounded-full border border-amber-300/80" />
                      <div className="h-3.5 w-3.5 rounded border border-amber-300/80" />
                      <span className="text-[9px] font-semibold text-amber-200">Ações</span>
                    </div>
                  </div>

                  <div className="relative h-[20%] w-full border-t border-dashed border-amber-400/75 bg-amber-500/12 px-3 py-2 flex flex-col justify-between">
                    <span className="inline-block w-fit rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                      Zona Legenda & Música (Evite cobrir)
                    </span>
                    <div className="space-y-1.5 opacity-65">
                      <div className="h-2.5 w-28 rounded bg-amber-300/45" />
                      <div className="h-2 w-44 rounded bg-amber-300/35" />
                    </div>
                  </div>
                </>
              ) : dims.id === '4:5' || dims.id === '1:1' ? (
                <div className="relative flex-1 m-[4.5%] rounded-xl border border-dashed border-amber-400/70 bg-amber-500/[0.04] p-2.5 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                      Margem Segura Feed ({dims.shortLabel})
                    </span>
                    <span className="rounded bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                      {dims.id === '4:5' ? '1080×1350' : '1080×1080'}
                    </span>
                  </div>
                  <span className="w-fit rounded bg-black/70 px-2 py-0.5 text-[10px] font-medium text-amber-200">
                    Carrossel / Feed Instagram (sem corte nas bordas)
                  </span>
                </div>
              ) : null}
            </div>
          )}

          {/* Magnetic Center Snap Active Crosshair Guides */}
          {snapGuide.x && (
            <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 z-15 w-0.5 -translate-x-1/2 bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.95)]" />
          )}
          {snapGuide.y && (
            <div className="pointer-events-none absolute left-0 right-0 top-1/2 z-15 h-0.5 -translate-y-1/2 bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.95)]" />
          )}

          {/* Selected Element Highlight Frame (#DC2626) + Interactive Corner Scale Handle */}
          {selectedRect && selectedElement && (
            <div
              className="pointer-events-none absolute z-20 rounded-xl border-2 border-[#DC2626] shadow-[0_0_0_1px_rgba(255,255,255,0.45)] will-change-transform"
              style={{
                left: `${(selectedRect.x / canvasW) * 100}%`,
                top: `${(selectedRect.y / canvasH) * 100}%`,
                width: `${(selectedRect.width / canvasW) * 100}%`,
                height: `${(selectedRect.height / canvasH) * 100}%`,
              }}
            >
              <span className="absolute -top-1.5 -left-1.5 h-2.5 w-2.5 rounded-sm bg-[#DC2626] border border-white" />
              <span className="absolute -top-1.5 -right-1.5 h-2.5 w-2.5 rounded-sm bg-[#DC2626] border border-white" />
              <span className="absolute -bottom-1.5 -left-1.5 h-2.5 w-2.5 rounded-sm bg-[#DC2626] border border-white" />
              <div
                onPointerDown={(e) => handleScaleHandlePointerDown(selectedElement, selectedRect!, e)}
                title="Arrastar para redimensionar"
                className="pointer-events-auto absolute -bottom-2.5 -right-2.5 flex h-6 w-6 cursor-nwse-resize items-center justify-center rounded-full bg-[#DC2626] border-2 border-white shadow-lg touch-none"
              >
                <div className="h-2 w-2 rounded-xs bg-white/90" />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* UNIFIED CONTEXTUAL FLOATING BAR (Normal Mode) */}
      {!isFullscreen && !hideOverlays && !hideFloatingToolbar && selectedElement && selectedRect && (
        <div
          data-floating-toolbar="true"
          className="w-full max-w-[540px] shrink-0 rounded-2xl border border-[#DC2626]/50 bg-[#111114]/95 p-2 shadow-xl backdrop-blur-md"
        >
          {renderContextualToolbarContent()}
        </div>
      )}

      {/* FULLSCREEN STUDIO CONTEXTUAL BAR (Docked cleanly above floating time bar) */}
      {isFullscreen && !hideOverlays && !hideFloatingToolbar && selectedElement && selectedRect && (
        <div
          data-floating-toolbar="true"
          className="fixed bottom-[76px] left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-24px)] max-w-[540px] rounded-2xl border border-[#DC2626]/60 bg-[#111114]/92 p-2.5 shadow-2xl backdrop-blur-md"
        >
          {renderContextualToolbarContent()}
        </div>
      )}
    </div>
  );
};

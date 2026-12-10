import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Copy,
  Film,
  Image as ImageIcon,
  Layers,
  Scissors,
  Sparkles,
  Trash2,
  Type,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ClipSpeed,
  ClipTransitionType,
  OverlayId,
  SelectedElement,
  StudioState,
  TimelineClip,
} from '../types/studio';
import { getClipSegments, getTotalTimelineDuration } from '../utils/timeline';
import { ELEMENT_LABELS } from './CanvasPreview';

interface TimelineStudioProps {
  state: StudioState;
  currentTime: number;
  selectedClipId: string;
  selectedElement: SelectedElement;
  compactMode?: boolean;
  videoOnlyMode?: boolean;
  isCollapsed?: boolean;
  subscribePlaybackFrame?: (cb: (timeSec: number) => void) => () => void;
  onToggleCollapse?: () => void;
  onSeek: (timeSec: number) => void;
  onAddClips?: (files: FileList | File[]) => void;
  onSelectClip: (clipId: string) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>, coalesceKey?: string) => void;
  onMoveClip: (clipId: string, dir: -1 | 1) => void;
  onSplitClipAtPlayhead: () => void;
  onDuplicateClip: (clipId: string) => void;
  onDeleteClip: (clipId: string) => void;
  onSelectElement: (sel: SelectedElement) => void;
  onUpdateOverlayTiming: (id: OverlayId, startTime: number, endTime: number | null, coalesceKey?: string) => void;
  onUpdateFreeTextTiming: (id: string, startTime: number, endTime: number | null, coalesceKey?: string) => void;
}

const TRANSITION_LABELS: Record<ClipTransitionType, string> = {
  cut: 'Corte',
  'cross-dissolve': 'Dissolve',
  fade: 'Fade Preto',
  'whip-pan': 'Chicote',
  'zoom-through': 'Zoom',
  'racing-wipe': 'Racing',
  flash: 'Flash',
};

const TRANSITION_OPTIONS: Array<{ id: ClipTransitionType; label: string; title: string }> = [
  { id: 'cut', label: 'Corte Seco', title: 'Corte Seco instantâneo' },
  {
    id: 'cross-dissolve',
    label: 'Cross Dissolve (0.5s)',
    title: 'Fusão suave entre clipes em 0.5 segundo',
  },
  { id: 'fade', label: 'Fade Preto (0.5s)', title: 'Escurecimento para preto em 0.5 segundo' },
  { id: 'whip-pan', label: 'Chicote Lateral', title: 'Chicote Lateral (Whip Pan)' },
  { id: 'zoom-through', label: 'Zoom Impacto', title: 'Zoom Impacto (Zoom Through)' },
  { id: 'racing-wipe', label: 'Barrido Racing', title: 'Barrido Racing (Faixa Vermelha)' },
  { id: 'flash', label: 'Flash Branco', title: 'Flash Branco rápido' },
];

function formatTimelineReadout(sec: number, totalDuration: number): string {
  if (totalDuration >= 60) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${sec.toFixed(1)}s`;
}

function formatRulerTick(sec: number, totalDuration: number): string {
  if (totalDuration >= 60) {
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${Number(sec.toFixed(1))}s`;
}

function formatClipDurationLabel(sec: number, showDecimal = true): string {
  if (sec >= 60) {
    const whole = Math.floor(sec);
    const m = Math.floor(whole / 60);
    const s = whole % 60;
    if (showDecimal) {
      const dec = Math.floor((sec - whole) * 10);
      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${dec}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${sec.toFixed(1)}s`;
}

function getResolutionBadge(clip: TimelineClip): string | null {
  if (clip.type !== 'video' || !clip.sourceWidth || !clip.sourceHeight) return null;
  const maxDim = Math.max(clip.sourceWidth, clip.sourceHeight);
  const minDim = Math.min(clip.sourceWidth, clip.sourceHeight);
  if (maxDim >= 3840 || minDim >= 2160) return '4K';
  if (maxDim >= 2560 || minDim >= 1440) return '2.7K';
  if (maxDim >= 1920 || minDim >= 1080) return '1080p';
  if (maxDim >= 1280 || minDim >= 720) return '720p';
  return `${clip.sourceWidth}×${clip.sourceHeight}`;
}

export const TimelineStudio: React.FC<TimelineStudioProps> = ({
  state,
  currentTime,
  selectedClipId,
  selectedElement,
  compactMode = false,
  videoOnlyMode = false,
  isCollapsed = false,
  subscribePlaybackFrame,
  onToggleCollapse,
  onSeek,
  onSelectClip,
  onUpdateClip,
  onMoveClip,
  onSplitClipAtPlayhead,
  onDuplicateClip,
  onDeleteClip,
  onSelectElement,
  onUpdateOverlayTiming,
  onUpdateFreeTextTiming,
}) => {
  const rulerTrackRef = useRef<HTMLDivElement | null>(null);
  const trimBarRef = useRef<HTMLDivElement | null>(null);
  const rulerHandleRef = useRef<HTMLDivElement | null>(null);
  const needleLineRef = useRef<HTMLDivElement | null>(null);
  const [showOverlayTracks, setShowOverlayTracks] = useState(true);
  const [showClipInspector, setShowClipInspector] = useState(compactMode || !videoOnlyMode);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [openJunctionClipId, setOpenJunctionClipId] = useState<string | null>(null);

  useEffect(() => {
    if (!openJunctionClipId) return;
    const close = () => setOpenJunctionClipId(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [openJunctionClipId]);

  const totalDuration = useMemo(() => getTotalTimelineDuration(state), [state]);
  const segments = useMemo(() => getClipSegments(state.clips), [state.clips]);
  const selectedClip =
    state.clips.find((c) => c.id === selectedClipId) || state.clips[0] || null;
  const selectedSeg = segments.find((s) => s.clip.id === selectedClip?.id) || segments[0] || null;

  // Compute adaptive ruler ticks based on total duration and zoom factor
  const effectiveSpan = totalDuration / Math.max(1, timelineZoom);
  const rulerStep =
    effectiveSpan <= 12
      ? 1
      : effectiveSpan <= 30
      ? 2
      : effectiveSpan <= 60
      ? 5
      : effectiveSpan <= 150
      ? 10
      : effectiveSpan <= 300
      ? 15
      : effectiveSpan <= 600
      ? 30
      : effectiveSpan <= 1200
      ? 60
      : 120;

  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let t = 0; t <= totalDuration + 0.01; t += rulerStep) {
      arr.push(Number(t.toFixed(1)));
    }
    return arr;
  }, [totalDuration, rulerStep]);

  useEffect(() => {
    if (!subscribePlaybackFrame) return;
    return subscribePlaybackFrame((tSec) => {
      const pct = Math.max(0, Math.min(100, (tSec / Math.max(0.1, totalDuration)) * 100));
      const leftVal = `${pct}%`;
      if (rulerHandleRef.current) rulerHandleRef.current.style.left = leftVal;
      if (needleLineRef.current) needleLineRef.current.style.left = leftVal;
    });
  }, [subscribePlaybackFrame, totalDuration]);

  const scrubFromClientX = (clientX: number) => {
    const el = rulerTrackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeek(Number((ratio * totalDuration).toFixed(2)));
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    scrubFromClientX(e.clientX);
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons === 0 && e.pointerType === 'mouse') return;
    if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return;
    scrubFromClientX(e.clientX);
  };

  // Dragging handles inside Trim Bar for selected clip
  const dragTrimHandle = useRef<'in' | 'out' | null>(null);
  const handleTrimPointerDown = (handle: 'in' | 'out', e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragTrimHandle.current = handle;
  };

  const handleTrimPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragTrimHandle.current || !selectedClip || !trimBarRef.current) return;
    const rect = trimBarRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const maxDur = Math.max(1, selectedClip.rawDuration);
    const targetSec = Number((ratio * maxDur).toFixed(2));

    if (dragTrimHandle.current === 'in') {
      const clampedIn = Math.max(0, Math.min(targetSec, selectedClip.trimEnd - 0.5));
      onUpdateClip(selectedClip.id, { trimStart: clampedIn }, `trim-${selectedClip.id}`);
      if (selectedSeg) {
        onSeek(selectedSeg.startSec);
      }
    } else {
      const clampedOut = Math.max(selectedClip.trimStart + 0.5, Math.min(targetSec, maxDur));
      onUpdateClip(selectedClip.id, { trimEnd: clampedOut }, `trim-${selectedClip.id}`);
      if (selectedSeg) {
        const outTimeline =
          selectedSeg.startSec +
          Math.max(0.1, (clampedOut - selectedClip.trimStart) / (selectedClip.speed || 1) - 0.05);
        onSeek(Math.min(totalDuration, outTimeline));
      }
    }
  };

  const handleTrimPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragTrimHandle.current) {
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    dragTrimHandle.current = null;
  };

  // Build list of visible overlay tracks (cards + free texts)
  const overlayTracks = useMemo(() => {
    const list: Array<{
      sel: NonNullable<SelectedElement>;
      label: string;
      startTime: number;
      endTime: number | null;
      colorClass: string;
      isText: boolean;
    }> = [];

    state.freeTexts.forEach((txt, idx) => {
      if (!txt.visible) return;
      list.push({
        sel: { kind: 'text', id: txt.id },
        label: txt.text.trim() ? `Texto #${idx + 1}: ${txt.text.trim()}` : `Texto #${idx + 1}`,
        startTime: txt.startTime ?? 0,
        endTime: txt.endTime ?? null,
        colorClass: 'bg-amber-500/25 border-amber-400/60 text-amber-200',
        isText: true,
      });
    });

    (Object.keys(state.overlays) as OverlayId[]).forEach((id) => {
      const ov = state.overlays[id];
      if (!ov.visible) return;
      list.push({
        sel: { kind: 'overlay', id },
        label: ELEMENT_LABELS[id],
        startTime: ov.startTime ?? 0,
        endTime: ov.endTime ?? null,
        colorClass:
          id === 'minimap'
            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
            : 'bg-[#DC2626]/20 border-[#DC2626]/60 text-red-100',
        isText: false,
      });
    });

    return list;
  }, [state.freeTexts, state.overlays]);

  // Overlay edge drag state
  const overlayDragRef = useRef<{
    sel: NonNullable<SelectedElement>;
    mode: 'start' | 'end' | 'move';
    startClientX: number;
    origStart: number;
    origEnd: number;
  } | null>(null);

  const handleOverlayBarPointerDown = (
    sel: NonNullable<SelectedElement>,
    mode: 'start' | 'end' | 'move',
    origStart: number,
    origEnd: number,
    e: React.PointerEvent<HTMLElement>
  ) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onSelectElement(sel);
    overlayDragRef.current = {
      sel,
      mode,
      startClientX: e.clientX,
      origStart,
      origEnd,
    };
  };

  const handleOverlayBarPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = overlayDragRef.current;
    const trackEl = rulerTrackRef.current;
    if (!drag || !trackEl) return;
    const rect = trackEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const deltaSec = ((e.clientX - drag.startClientX) / rect.width) * totalDuration;

    let nextStart = drag.origStart;
    let nextEnd = drag.origEnd;

    if (drag.mode === 'start') {
      nextStart = Math.max(0, Math.min(drag.origEnd - 0.3, drag.origStart + deltaSec));
    } else if (drag.mode === 'end') {
      nextEnd = Math.min(totalDuration, Math.max(drag.origStart + 0.3, drag.origEnd + deltaSec));
    } else {
      const span = drag.origEnd - drag.origStart;
      nextStart = Math.max(0, Math.min(totalDuration - span, drag.origStart + deltaSec));
      nextEnd = nextStart + span;
    }

    nextStart = Number(nextStart.toFixed(1));
    nextEnd = Number(nextEnd.toFixed(1));
    const endVal = Math.abs(nextEnd - totalDuration) < 0.15 ? null : nextEnd;
    const key = `ov-time-${drag.sel.kind}-${drag.sel.id}`;

    if (drag.sel.kind === 'overlay') {
      onUpdateOverlayTiming(drag.sel.id, nextStart, endVal, key);
    } else {
      onUpdateFreeTextTiming(drag.sel.id, nextStart, endVal, key);
    }
  };

  const handleOverlayBarPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (overlayDragRef.current) {
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    overlayDragRef.current = null;
  };

  const activeSelectedTrack = selectedElement
    ? overlayTracks.find(
        (t) => t.sel.kind === selectedElement.kind && t.sel.id === selectedElement.id
      ) || null
    : null;

  const needlePct = Math.max(0, Math.min(100, (currentTime / Math.max(0.1, totalDuration)) * 100));
  const selectedClipIdx = selectedClip
    ? state.clips.findIndex((c) => c.id === selectedClip.id)
    : -1;

  const isTransparent = state.media.backgroundMode === 'transparent';

  return (
    <div className="flex flex-col bg-[#111114] text-zinc-100 select-none">
      {/* COMPACT TIMELINE HEADER BAR */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-1 bg-zinc-950/75">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-zinc-200">
            <Film className="h-3.5 w-3.5 text-[#DC2626] shrink-0" />
            <span>Linha do Tempo</span>
            <span className="font-mono-tabular text-[11px] font-medium text-zinc-400">
              ({state.clips.length} {state.clips.length === 1 ? 'clipe' : 'clipes'})
            </span>
          </div>

          {!videoOnlyMode && (
            <button
              type="button"
              onClick={() => setShowOverlayTracks((v) => !v)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-semibold transition whitespace-nowrap ${
                showOverlayTracks
                  ? 'border-white/20 bg-zinc-900 text-zinc-100'
                  : 'border-white/10 bg-zinc-950 text-zinc-400'
              }`}
            >
              <Layers className="h-3.5 w-3.5 text-[#DC2626]" />
              <span>Overlays ({overlayTracks.length})</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap justify-end">
          {/* Timeline Zoom Controls for long videos up to 30 min */}
          <div className="hidden sm:flex items-center gap-1 rounded-lg border border-white/10 bg-zinc-900/90 px-1.5 py-0.5">
            <button
              type="button"
              onClick={() => setTimelineZoom((z) => Math.max(1, Number((z - 1).toFixed(1))))}
              title="Diminuir zoom da timeline"
              aria-label="Diminuir zoom da timeline"
              className="flex h-5 w-5 items-center justify-center rounded text-zinc-400 hover:text-white transition"
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <input
              type="range"
              min={1}
              max={30}
              step={0.5}
              value={timelineZoom}
              onChange={(e) => setTimelineZoom(Number.parseFloat(e.target.value) || 1)}
              aria-label="Zoom da linha do tempo"
              className="studio-slider w-16"
            />
            <button
              type="button"
              onClick={() => setTimelineZoom((z) => Math.min(30, Number((z + 1).toFixed(1))))}
              title="Aumentar zoom da timeline"
              aria-label="Aumentar zoom da timeline"
              className="flex h-5 w-5 items-center justify-center rounded text-zinc-400 hover:text-white transition"
            >
              <ZoomIn className="h-3 w-3" />
            </button>
            {timelineZoom > 1 && (
              <button
                type="button"
                onClick={() => setTimelineZoom(1)}
                title="Ajustar timeline na tela (1x)"
                className="rounded px-1 font-mono-tabular text-[10px] font-bold text-[#FACC15] hover:bg-white/10 transition"
              >
                {timelineZoom.toFixed(timelineZoom % 1 === 0 ? 0 : 1)}x
              </button>
            )}
          </div>

          <span className="font-mono-tabular text-[11px] font-semibold text-zinc-200 whitespace-nowrap">
            {formatTimelineReadout(currentTime, totalDuration)}{' '}
            <span className="text-zinc-500">/</span>{' '}
            {formatTimelineReadout(totalDuration, totalDuration)}
          </span>

          {videoOnlyMode && !compactMode && selectedClip && !isTransparent && (
            <button
              type="button"
              onClick={() => setShowClipInspector((v) => !v)}
              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition whitespace-nowrap ${
                showClipInspector
                  ? 'border-[#DC2626] bg-[#DC2626]/20 text-white'
                  : 'border-white/12 bg-zinc-900 text-zinc-300 hover:text-white'
              }`}
            >
              <Scissors className="h-3 w-3 text-[#DC2626]" />
              <span>{showClipInspector ? 'Ocultar Ajustes' : 'Ajustar Clipe'}</span>
            </button>
          )}

          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title={isCollapsed ? 'Expandir Timeline' : 'Recolher Timeline'}
              aria-label={isCollapsed ? 'Expandir Timeline' : 'Recolher Timeline'}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/12 bg-zinc-900 text-zinc-300 hover:text-white transition"
            >
              {isCollapsed ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {!isCollapsed && (
        <div
          className={`space-y-1.5 px-2.5 py-2 ${
            compactMode
              ? ''
              : showClipInspector
              ? 'max-h-[195px] overflow-y-auto studio-scroll'
              : 'max-h-[125px] overflow-y-auto studio-scroll'
          }`}
        >
          {/* RULER + TRACKS CANVAS (SCROLLABLE WHEN ZOOMED FOR LONG 30-MIN VIDEOS) */}
          <div className="relative rounded-xl border border-white/10 bg-zinc-950/90 p-1.5 pt-1 overflow-x-auto studio-scroll">
            <div style={{ width: `${timelineZoom * 100}%`, minWidth: '100%' }}>
              {/* Adaptive Time Ruler */}
              <div
                ref={rulerTrackRef}
                onPointerDown={handleRulerPointerDown}
                onPointerMove={handleRulerPointerMove}
                className="relative h-5 w-full cursor-ew-resize touch-none border-b border-white/10"
              >
                {ticks.map((t) => {
                  const pct = (t / Math.max(0.1, totalDuration)) * 100;
                  const alignClass =
                    pct < 2
                      ? 'translate-x-0 items-start'
                      : pct > 97
                      ? '-translate-x-full items-end'
                      : '-translate-x-1/2 items-center';
                  return (
                    <div
                      key={t}
                      style={{ left: `${pct}%` }}
                      className={`pointer-events-none absolute top-0 flex flex-col ${alignClass}`}
                    >
                      <span className="font-mono-tabular text-[9px] font-medium text-zinc-400">
                        {formatRulerTick(t, totalDuration)}
                      </span>
                      <span className="h-1 w-px bg-zinc-600" />
                    </div>
                  );
                })}

                {/* Playhead Handle on Ruler */}
                <div
                  ref={rulerHandleRef}
                  style={{ left: `${needlePct}%` }}
                  className="pointer-events-none absolute top-0 bottom-0 z-30 -translate-x-1/2"
                >
                  <div className="h-2.5 w-2.5 -translate-y-0.5 rounded-sm bg-[#DC2626] ring-2 ring-white/80 rotate-45 mx-auto" />
                </div>
              </div>

              {/* Vertical Red Playhead Line across tracks */}
              <div className="relative mt-1 space-y-1">
                <div
                  ref={needleLineRef}
                  style={{ left: `${needlePct}%` }}
                  className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5 -translate-x-1/2 bg-[#DC2626] shadow-[0_0_8px_rgba(220,38,38,0.9)]"
                />

                {/* TRACK 1: MULTI-CLIP VIDEO / PHOTO SEQUENCE */}
                {isTransparent ? (
                  <div className="flex h-9 items-center justify-center rounded-lg border border-dashed border-amber-400/30 bg-amber-500/5 text-[11px] font-medium text-amber-300">
                    Modo Fundo Transparente (Strava) ativo — trilha de fundo desativada
                  </div>
                ) : (
                  <div className="flex h-10 w-full items-stretch gap-0.5 rounded-lg bg-zinc-900/70 p-0.5">
                    {segments.map((seg, idx) => {
                      const widthPct = (seg.durationSec / Math.max(0.1, totalDuration)) * 100;
                      const isSel = seg.clip.id === selectedClip?.id;
                      const resBadge = getResolutionBadge(seg.clip);

                      return (
                        <div
                          key={seg.clip.id}
                          style={{ width: `${Math.max(4, widthPct)}%` }}
                          onClick={() => {
                            onSelectClip(seg.clip.id);
                            if (currentTime < seg.startSec || currentTime > seg.endSec) {
                              onSeek(Number((seg.startSec + 0.05).toFixed(2)));
                            }
                          }}
                          className={`relative flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 transition ${
                            openJunctionClipId === seg.clip.id ? 'z-30 overflow-visible' : 'overflow-hidden'
                          } ${
                            isSel
                              ? 'border-white bg-zinc-800 ring-1 ring-[#DC2626]'
                              : 'border-white/15 bg-zinc-900 hover:border-white/35'
                          }`}
                        >
                          {idx > 0 && state.clips.length > 1 && (
                            <div
                              className="relative shrink-0"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenJunctionClipId((cur) =>
                                    cur === seg.clip.id ? null : seg.clip.id
                                  );
                                }}
                                title="Escolher transição na junção"
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase border transition whitespace-nowrap ${
                                  seg.clip.transitionIn !== 'cut'
                                    ? 'bg-[#DC2626]/25 border-[#DC2626]/70 text-amber-200'
                                    : 'bg-zinc-950/90 border-white/15 text-amber-300 hover:border-[#DC2626]'
                                }`}
                              >
                                {TRANSITION_LABELS[seg.clip.transitionIn] || 'Corte'}
                              </button>

                              {openJunctionClipId === seg.clip.id && (
                                <div className="absolute left-0 top-7 z-40 w-48 rounded-xl border border-white/15 bg-zinc-950/95 p-1.5 shadow-2xl backdrop-blur-md">
                                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                                    Transição na Junção
                                  </div>
                                  {TRANSITION_OPTIONS.map((opt) => {
                                    const active = seg.clip.transitionIn === opt.id;
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => {
                                          onUpdateClip(seg.clip.id, { transitionIn: opt.id });
                                          setOpenJunctionClipId(null);
                                        }}
                                        className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold transition ${
                                          active
                                            ? 'bg-[#DC2626] text-white'
                                            : 'text-zinc-200 hover:bg-zinc-800'
                                        }`}
                                      >
                                        <span className="truncate">{opt.label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                          {seg.clip.type === 'video' ? (
                            <Film className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" />
                          ) : (
                            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[11px] font-bold text-white">
                              {idx + 1}. {seg.clip.fileName}
                            </div>
                            <div className="flex items-center gap-1.5 font-mono-tabular text-[9px] text-zinc-400">
                              <span>{formatClipDurationLabel(seg.durationSec, false)}</span>
                              {resBadge && (
                                <span className="rounded bg-white/10 px-1 font-bold text-zinc-200">
                                  {resBadge}
                                </span>
                              )}
                              {seg.clip.type === 'video' && seg.clip.speed !== 1 && (
                                <span className="text-[#FACC15] font-bold">{seg.clip.speed}x</span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* TRACKS 2+: OVERLAYS & FREE TEXTS IN/OUT BARS */}
                {!videoOnlyMode && showOverlayTracks && overlayTracks.length > 0 && (
                  <div className="space-y-1 pt-0.5 max-h-[120px] overflow-y-auto studio-scroll pr-0.5">
                    {overlayTracks.map((track) => {
                      const effEnd =
                        track.endTime !== null
                          ? Math.min(totalDuration, Math.max(track.startTime + 0.2, track.endTime))
                          : totalDuration;
                      const leftPct = (track.startTime / Math.max(0.1, totalDuration)) * 100;
                      const widthPct = Math.max(
                        4,
                        ((effEnd - track.startTime) / Math.max(0.1, totalDuration)) * 100
                      );
                      const isSel =
                        selectedElement?.kind === track.sel.kind &&
                        selectedElement?.id === track.sel.id;

                      return (
                        <div
                          key={`${track.sel.kind}-${track.sel.id}`}
                          className="relative h-7 w-full rounded bg-zinc-900/50"
                        >
                          <div
                            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                            onPointerDown={(e) =>
                              handleOverlayBarPointerDown(
                                track.sel,
                                'move',
                                track.startTime,
                                effEnd,
                                e
                              )
                            }
                            onPointerMove={handleOverlayBarPointerMove}
                            onPointerUp={handleOverlayBarPointerUp}
                            className={`absolute top-0.5 bottom-0.5 flex items-center justify-between rounded border px-1.5 cursor-grab active:cursor-grabbing touch-none transition ${
                              track.colorClass
                            } ${isSel ? 'ring-1 ring-white' : ''}`}
                          >
                            {/* Left Trim In Handle */}
                            <div
                              onPointerDown={(e) =>
                                handleOverlayBarPointerDown(
                                  track.sel,
                                  'start',
                                  track.startTime,
                                  effEnd,
                                  e
                                )
                              }
                              onPointerMove={handleOverlayBarPointerMove}
                              onPointerUp={handleOverlayBarPointerUp}
                              title="Arrastar Entrada (In)"
                              className="h-full w-2.5 shrink-0 cursor-ew-resize rounded-l bg-white/30 hover:bg-white"
                            />

                            <div className="flex min-w-0 flex-1 items-center gap-1 px-1 text-[10px] font-bold truncate">
                              {track.isText && <Type className="h-2.5 w-2.5 shrink-0" />}
                              <span className="truncate">{track.label}</span>
                              <span className="ml-auto font-mono-tabular text-[9px] opacity-85 shrink-0">
                                {formatClipDurationLabel(track.startTime, false)}–{formatClipDurationLabel(effEnd, false)}
                              </span>
                            </div>

                            {/* Right Trim Out Handle */}
                            <div
                              onPointerDown={(e) =>
                                handleOverlayBarPointerDown(
                                  track.sel,
                                  'end',
                                  track.startTime,
                                  effEnd,
                                  e
                                )
                              }
                              onPointerMove={handleOverlayBarPointerMove}
                              onPointerUp={handleOverlayBarPointerUp}
                              title="Arrastar Saída (Out)"
                              className="h-full w-2.5 shrink-0 cursor-ew-resize rounded-r bg-white/30 hover:bg-white"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* SELECTED OVERLAY / FREE TEXT IN & OUT QUICK CONTROLS */}
          {!videoOnlyMode && activeSelectedTrack && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-zinc-950/90 px-3 py-2 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-amber-300 truncate max-w-[180px]">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{activeSelectedTrack.label}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="flex items-center gap-1 text-[11px] text-zinc-400">
                  <span>In:</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, totalDuration - 0.3)}
                    step={0.1}
                    value={activeSelectedTrack.startTime}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(totalDuration - 0.3, Number(e.target.value) || 0));
                      const endEff = activeSelectedTrack.endTime ?? totalDuration;
                      const clampedEnd = endEff <= val + 0.2 ? Math.min(totalDuration, val + 0.5) : activeSelectedTrack.endTime;
                      if (activeSelectedTrack.sel.kind === 'overlay') {
                        onUpdateOverlayTiming(activeSelectedTrack.sel.id, val, clampedEnd);
                      } else {
                        onUpdateFreeTextTiming(activeSelectedTrack.sel.id, val, clampedEnd);
                      }
                    }}
                    className="h-9 w-16 rounded-lg border border-white/15 bg-zinc-900 px-1.5 text-center font-mono-tabular text-xs text-white"
                  />
                </label>

                <label className="flex items-center gap-1 text-[11px] text-zinc-400">
                  <span>Out:</span>
                  <input
                    type="number"
                    min={0.3}
                    max={totalDuration}
                    step={0.1}
                    value={activeSelectedTrack.endTime ?? totalDuration}
                    onChange={(e) => {
                      const val = Math.max(activeSelectedTrack.startTime + 0.3, Math.min(totalDuration, Number(e.target.value) || totalDuration));
                      const endVal = Math.abs(val - totalDuration) < 0.05 ? null : Number(val.toFixed(1));
                      if (activeSelectedTrack.sel.kind === 'overlay') {
                        onUpdateOverlayTiming(activeSelectedTrack.sel.id, activeSelectedTrack.startTime, endVal);
                      } else {
                        onUpdateFreeTextTiming(activeSelectedTrack.sel.id, activeSelectedTrack.startTime, endVal);
                      }
                    }}
                    className="h-9 w-16 rounded-lg border border-white/15 bg-zinc-900 px-1.5 text-center font-mono-tabular text-xs text-white"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => {
                    const start = Number(Math.max(0, Math.min(totalDuration - 0.4, currentTime)).toFixed(1));
                    const curEnd = activeSelectedTrack.endTime;
                    const nextEnd = curEnd !== null && curEnd <= start + 0.3 ? null : curEnd;
                    if (activeSelectedTrack.sel.kind === 'overlay') {
                      onUpdateOverlayTiming(activeSelectedTrack.sel.id, start, nextEnd);
                    } else {
                      onUpdateFreeTextTiming(activeSelectedTrack.sel.id, start, nextEnd);
                    }
                  }}
                  className="min-h-[38px] rounded-lg border border-white/10 bg-zinc-900 px-2.5 text-[11px] font-semibold text-zinc-200 hover:border-[#DC2626] whitespace-nowrap"
                >
                  In = Agulha
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const end = Number(Math.max(activeSelectedTrack.startTime + 0.3, Math.min(totalDuration, currentTime)).toFixed(1));
                    const endVal = Math.abs(end - totalDuration) < 0.05 ? null : end;
                    if (activeSelectedTrack.sel.kind === 'overlay') {
                      onUpdateOverlayTiming(activeSelectedTrack.sel.id, activeSelectedTrack.startTime, endVal);
                    } else {
                      onUpdateFreeTextTiming(activeSelectedTrack.sel.id, activeSelectedTrack.startTime, endVal);
                    }
                  }}
                  className="min-h-[38px] rounded-lg border border-white/10 bg-zinc-900 px-2.5 text-[11px] font-semibold text-zinc-200 hover:border-[#DC2626] whitespace-nowrap"
                >
                  Out = Agulha
                </button>
              </div>
            </div>
          )}

          {/* SELECTED CLIP QUICK BAR & EXPANDABLE TRIM/SPEED/TRANSITION INSPECTOR */}
          {!isTransparent && selectedClip && (
            <div className="space-y-2 rounded-xl border border-white/10 bg-zinc-900/50 px-2.5 py-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Scissors className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" />
                  <span className="truncate text-xs font-bold text-white max-w-[190px]">
                    Clipe {selectedClipIdx + 1}: {selectedClip.fileName}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={selectedClipIdx <= 0}
                    onClick={() => onMoveClip(selectedClip.id, -1)}
                    title="Mover para esquerda"
                    aria-label="Mover para esquerda"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/12 bg-zinc-950 text-zinc-200 disabled:opacity-35 hover:border-white/25 transition"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={selectedClipIdx >= state.clips.length - 1}
                    onClick={() => onMoveClip(selectedClip.id, 1)}
                    title="Mover para direita"
                    aria-label="Mover para direita"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/12 bg-zinc-950 text-zinc-200 disabled:opacity-35 hover:border-white/25 transition"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onSplitClipAtPlayhead}
                    title="Dividir clipe exatamente na posição da agulha"
                    className="flex h-7 items-center gap-1.5 rounded-lg border border-[#DC2626]/45 bg-[#DC2626]/15 px-2.5 text-[11px] font-bold text-white hover:bg-[#DC2626]/30 transition whitespace-nowrap"
                  >
                    <Scissors className="h-3 w-3 text-[#DC2626]" />
                    <span>Dividir</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicateClip(selectedClip.id)}
                    title="Duplicar clipe para criar replay"
                    className="flex h-7 items-center gap-1.5 rounded-lg border border-white/12 bg-zinc-950 px-2.5 text-[11px] font-semibold text-zinc-200 hover:border-white/25 transition whitespace-nowrap"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Replay</span>
                  </button>
                  <button
                    type="button"
                    disabled={state.clips.length <= 1}
                    onClick={() => onDeleteClip(selectedClip.id)}
                    title="Excluir clipe"
                    aria-label="Excluir clipe"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/12 bg-zinc-950 text-zinc-300 disabled:opacity-35 hover:border-[#DC2626] hover:text-[#DC2626] transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Trim In / Trim Out Dual Handle Bar */}
              {showClipInspector && (
                <>
                  {selectedClip.type === 'video' ? (
                <div className="space-y-1.5">
                  {(() => {
                    const nudgeStep = selectedClip.rawDuration > 120 ? 1.0 : 0.2;
                    const nudgeLabel = nudgeStep >= 1 ? '1s' : '0.2s';
                    return (
                      <>
                        <div className="flex items-center justify-between text-xs font-mono-tabular text-zinc-300">
                          <span>In: {formatClipDurationLabel(selectedClip.trimStart)}</span>
                          <span className="font-bold text-white">
                            Corte: {formatClipDurationLabel(selectedSeg?.durationSec ?? 0)} (Orig{' '}
                            {formatClipDurationLabel(selectedClip.rawDuration)})
                          </span>
                          <span>Out: {formatClipDurationLabel(selectedClip.trimEnd)}</span>
                        </div>

                        <div
                          ref={trimBarRef}
                          onPointerMove={handleTrimPointerMove}
                          onPointerUp={handleTrimPointerUp}
                          onPointerCancel={handleTrimPointerUp}
                          className="relative h-8 w-full rounded-xl border border-white/15 bg-zinc-950 touch-none"
                        >
                          <div
                            style={{
                              left: `${(selectedClip.trimStart / Math.max(0.5, selectedClip.rawDuration)) * 100}%`,
                              width: `${Math.max(
                                4,
                                ((selectedClip.trimEnd - selectedClip.trimStart) /
                                  Math.max(0.5, selectedClip.rawDuration)) *
                                  100
                              )}%`,
                            }}
                            className="absolute top-0.5 bottom-0.5 rounded-lg bg-[#DC2626]/30 border-y-2 border-[#DC2626]"
                          >
                            <div
                              onPointerDown={(e) => handleTrimPointerDown('in', e)}
                              className="absolute -left-2.5 top-0 bottom-0 w-5 cursor-ew-resize rounded-l-lg bg-[#DC2626] flex items-center justify-center shadow"
                            >
                              <div className="h-4 w-0.5 bg-white rounded-full" />
                            </div>
                            <div
                              onPointerDown={(e) => handleTrimPointerDown('out', e)}
                              className="absolute -right-2.5 top-0 bottom-0 w-5 cursor-ew-resize rounded-r-lg bg-[#DC2626] flex items-center justify-center shadow"
                            >
                              <div className="h-4 w-0.5 bg-white rounded-full" />
                            </div>
                          </div>
                        </div>

                        {/* Fine Touch Nudge Buttons */}
                        <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateClip(selectedClip.id, {
                                trimStart: Math.max(
                                  0,
                                  Number((selectedClip.trimStart - nudgeStep).toFixed(1))
                                ),
                              })
                            }
                            className="min-h-[40px] rounded-xl border border-white/10 bg-zinc-950 px-2 text-xs font-semibold text-zinc-300 hover:border-white/25 whitespace-nowrap"
                          >
                            In -{nudgeLabel}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateClip(selectedClip.id, {
                                trimStart: Math.min(
                                  selectedClip.trimEnd - 0.5,
                                  Number((selectedClip.trimStart + nudgeStep).toFixed(1))
                                ),
                              })
                            }
                            className="min-h-[40px] rounded-xl border border-white/10 bg-zinc-950 px-2 text-xs font-semibold text-zinc-300 hover:border-white/25 whitespace-nowrap"
                          >
                            In +{nudgeLabel}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateClip(selectedClip.id, {
                                trimEnd: Math.max(
                                  selectedClip.trimStart + 0.5,
                                  Number((selectedClip.trimEnd - nudgeStep).toFixed(1))
                                ),
                              })
                            }
                            className="min-h-[40px] rounded-xl border border-white/10 bg-zinc-950 px-2 text-xs font-semibold text-zinc-300 hover:border-white/25 whitespace-nowrap"
                          >
                            Out -{nudgeLabel}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateClip(selectedClip.id, {
                                trimEnd: Math.min(
                                  selectedClip.rawDuration,
                                  Number((selectedClip.trimEnd + nudgeStep).toFixed(1))
                                ),
                              })
                            }
                            className="min-h-[40px] rounded-xl border border-white/10 bg-zinc-950 px-2 text-xs font-semibold text-zinc-300 hover:border-white/25 whitespace-nowrap"
                          >
                            Out +{nudgeLabel}
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : (
                /* Photo clip duration control */
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300 font-medium">Duração da Foto na Timeline</span>
                    <span className="font-mono-tabular font-bold text-white">
                      {selectedClip.trimEnd.toFixed(1)}s
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {[3, 5, 8, 12, 15].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onUpdateClip(selectedClip.id, { trimStart: 0, trimEnd: sec })}
                        className={`min-h-[40px] flex-1 rounded-xl text-xs font-bold font-mono-tabular transition ${
                          Math.abs(selectedClip.trimEnd - sec) < 0.2
                            ? 'bg-[#DC2626] text-white'
                            : 'border border-white/10 bg-zinc-950 text-zinc-300'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Speed, Transition & Original Volume (Single place for clip playback properties) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-0.5">
                {selectedClip.type === 'video' && (
                  <div className="space-y-1.5">
                    <span className="block text-xs font-medium text-zinc-300">
                      Velocidade do Clipe
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {([0.5, 1, 1.5] as ClipSpeed[]).map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => onUpdateClip(selectedClip.id, { speed: spd })}
                          className={`min-h-[40px] rounded-xl text-xs font-bold transition whitespace-nowrap ${
                            selectedClip.speed === spd
                              ? 'bg-[#DC2626] text-white'
                              : 'border border-white/10 bg-zinc-950 text-zinc-300'
                          }`}
                        >
                          {spd === 0.5 ? '0.5x' : spd === 1 ? '1.0x' : '1.5x'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className={`space-y-1.5 ${selectedClip.type !== 'video' ? 'sm:col-span-2' : ''}`}>
                  <span className="block text-xs font-medium text-zinc-300">
                    Transição de Entrada
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {TRANSITION_OPTIONS.map((tr) => (
                      <button
                        key={tr.id}
                        type="button"
                        title={tr.title}
                        onClick={() => onUpdateClip(selectedClip.id, { transitionIn: tr.id })}
                        className={`min-h-[40px] rounded-xl px-2 text-xs font-bold transition whitespace-nowrap ${
                          selectedClip.transitionIn === tr.id
                            ? 'bg-[#DC2626] text-white'
                            : 'border border-white/10 bg-zinc-950 text-zinc-300 hover:border-white/25'
                        }`}
                      >
                        {tr.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

                  {selectedClip.type === 'video' && (
                    <div className="flex items-center gap-3 pt-1">
                      <Volume2 className="h-4 w-4 shrink-0 text-[#DC2626]" />
                      <span className="text-xs font-medium text-zinc-300 shrink-0">Áudio Original</span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.02}
                        value={selectedClip.volume}
                        onChange={(e) =>
                          onUpdateClip(
                            selectedClip.id,
                            { volume: Number.parseFloat(e.target.value) },
                            `vol-${selectedClip.id}`
                          )
                        }
                        className="studio-slider flex-1"
                      />
                      <span className="font-mono-tabular text-xs font-semibold text-zinc-200 w-10 text-right">
                        {Math.round(selectedClip.volume * 100)}%
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

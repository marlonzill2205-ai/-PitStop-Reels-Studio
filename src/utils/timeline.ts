import type { ClipTransitionType, StudioState, TimelineClip } from '../types/studio';

export const TRANSITION_DURATION_SEC = 0.42;

export interface ClipSegment {
  index: number;
  clip: TimelineClip;
  startSec: number;
  endSec: number;
  durationSec: number;
}

export interface ResolvedTimelineFrame {
  segment: ClipSegment;
  prevSegment: ClipSegment | null;
  localTime: number;
  sourceTime: number;
  prevSourceTime: number | null;
  transitionType: ClipTransitionType;
  transitionProgress: number; // 0..1 across transition window
  flashAlpha: number;
}

export function getClipOutputDuration(clip: TimelineClip): number {
  const span = Math.max(0.4, clip.trimEnd - clip.trimStart);
  if (clip.type === 'image') {
    return span;
  }
  const speed = clip.speed || 1;
  return Math.max(0.4, span / speed);
}

export function getClipSegments(clips: TimelineClip[]): ClipSegment[] {
  const segments: ClipSegment[] = [];
  let cursor = 0;
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const durationSec = getClipOutputDuration(clip);
    segments.push({
      index: i,
      clip,
      startSec: cursor,
      endSec: cursor + durationSec,
      durationSec,
    });
    cursor += durationSec;
  }
  return segments;
}

export function getTotalTimelineDuration(state: StudioState): number {
  if (state.media.backgroundMode === 'transparent' || state.clips.length === 0) {
    return Math.max(3, state.durationSec || 15);
  }
  const segs = getClipSegments(state.clips);
  const sum = segs.length > 0 ? segs[segs.length - 1].endSec : 15;
  return Math.max(1, Number(sum.toFixed(2)));
}

export function resolveClipAtTime(
  clips: TimelineClip[],
  timeSec: number
): ResolvedTimelineFrame | null {
  if (clips.length === 0) return null;
  const segments = getClipSegments(clips);
  const total = segments[segments.length - 1].endSec;
  const t = Math.max(0, Math.min(timeSec, Math.max(0, total - 0.0001)));

  let idx = segments.findIndex((seg) => t >= seg.startSec && t < seg.endSec);
  if (idx < 0) idx = segments.length - 1;

  const segment = segments[idx];
  const prevSegment = idx > 0 ? segments[idx - 1] : null;
  const localTime = Math.max(0, t - segment.startSec);
  const speed = segment.clip.type === 'video' ? segment.clip.speed || 1 : 1;
  const sourceTime =
    segment.clip.type === 'video'
      ? Math.min(segment.clip.trimEnd, segment.clip.trimStart + localTime * speed)
      : localTime;

  let flashAlpha = 0;
  let transitionProgress = 1;
  let transitionType: ClipTransitionType = 'cut';
  let prevSourceTime: number | null = null;

  const baseTransDur =
    segment.clip.transitionIn === 'cross-dissolve' || segment.clip.transitionIn === 'fade'
      ? 0.5
      : TRANSITION_DURATION_SEC;
  const transDur = Math.min(baseTransDur, segment.durationSec * 0.45);

  // Incoming transition at start of clip
  if (segment.clip.transitionIn !== 'cut' && localTime < transDur && transDur > 0.02) {
    transitionType = segment.clip.transitionIn;
    transitionProgress = Math.max(0, Math.min(1, localTime / transDur));

    if (transitionType === 'flash') {
      flashAlpha = (1 - transitionProgress) * 0.94;
    }

    if (prevSegment) {
      const prevSpeed = prevSegment.clip.type === 'video' ? prevSegment.clip.speed || 1 : 1;
      prevSourceTime =
        prevSegment.clip.type === 'video'
          ? Math.max(
              prevSegment.clip.trimStart,
              prevSegment.clip.trimEnd - (transDur - localTime) * prevSpeed * 0.25
            )
          : prevSegment.durationSec;
    }
  } else if (idx < segments.length - 1) {
    // Subtle pre-flash ramp on last 0.14s before next clip if next clip uses 'flash'
    const nextSeg = segments[idx + 1];
    const timeToEnd = segment.endSec - t;
    if (nextSeg.clip.transitionIn === 'flash' && timeToEnd < 0.14 && segment.durationSec > 0.4) {
      flashAlpha = Math.max(flashAlpha, (1 - timeToEnd / 0.14) * 0.85);
    }
  }

  return {
    segment,
    prevSegment,
    localTime,
    sourceTime,
    prevSourceTime,
    transitionType,
    transitionProgress,
    flashAlpha,
  };
}

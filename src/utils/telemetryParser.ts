import type {
  EventSummaryConfig,
  RallyStage,
  TelemetryPass,
  TelemetryPoint,
  TelemetrySample,
  TelemetrySyncConfig,
  TelemetryTrack,
  TelemetryTrap,
  TrackPoint,
} from '../types/studio';
import {
  buildEventSummaryFromStages,
  haversineKm,
  type ParsedKmlDocument,
} from './kmlParser';

const GRAVITY_MS2 = 9.80665;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function toNumber(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function computeBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLam = toRad(lon2 - lon1);
  const y = Math.sin(dLam) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
  const deg = (toDeg(Math.atan2(y, x)) + 360) % 360;
  return Number.isFinite(deg) ? deg : 0;
}

function shortestAngleDiffDeg(fromDeg: number, toDeg: number): number {
  let diff = ((toDeg - fromDeg + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return diff;
}

function lerpAngleDeg(a: number, b: number, t: number): number {
  return (a + shortestAngleDiffDeg(a, b) * t + 360) % 360;
}

export function formatTelemetryClock(ms: number, includeTenths = true): string {
  const clampedMs = Math.max(0, Math.round(ms));
  const totalSec = Math.floor(clampedMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (!includeTenths) {
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  const tenths = Math.floor((clampedMs % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function formatClockFromValue(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Heuristic: epoch ms (> 1e12) or epoch sec (> 1e9)
    const epochMs = raw > 1e12 ? raw : raw > 1e9 ? raw * 1000 : NaN;
    if (Number.isFinite(epochMs)) {
      const d = new Date(epochMs);
      if (!Number.isNaN(d.getTime())) {
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
      }
    }
    return undefined;
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    // Direct HH:MM:SS or HH:MMh match
    const hhmmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?h?$/i);
    if (hhmmMatch) {
      const hh = hhmmMatch[1].padStart(2, '0');
      const mm = hhmmMatch[2];
      const ss = hhmmMatch[3];
      return ss ? `${hh}:${mm}:${ss}` : `${hh}:${mm}`;
    }
    // ISO date string or timestamp string
    const parsedMs = Date.parse(trimmed);
    if (Number.isFinite(parsedMs)) {
      const d = new Date(parsedMs);
      if (!Number.isNaN(d.getTime())) {
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
      }
    }
  }
  return undefined;
}

export function isPitstopTelemetryJson(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return false;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return false;
    return (
      Array.isArray(parsed.velocityTracks) ||
      Array.isArray(parsed.tracks) ||
      Array.isArray(parsed.runs) ||
      Array.isArray(parsed.passes) ||
      Array.isArray(parsed.laps) ||
      (typeof parsed.app === 'string' && parsed.app.toLowerCase().includes('pitstop')) ||
      Array.isArray(parsed.baseTrace)
    );
  } catch {
    return false;
  }
}

interface RawTracePoint {
  lat?: unknown;
  latitude?: unknown;
  lon?: unknown;
  lng?: unknown;
  longitude?: unknown;
  speedKmh?: unknown;
  speed?: unknown;
  speedMs?: unknown;
  vel?: unknown;
  headingDeg?: unknown;
  heading?: unknown;
  bearing?: unknown;
  course?: unknown;
  altitudeM?: unknown;
  altitude?: unknown;
  ele?: unknown;
  stageElapsedMs?: unknown;
  elapsedMs?: unknown;
  timeMs?: unknown;
  timestampMs?: unknown;
  timestamp?: unknown;
  time?: unknown;
  recordedAt?: unknown;
  isoTime?: unknown;
  distKm?: unknown;
}

interface RawTrap {
  id?: unknown;
  name?: unknown;
  label?: unknown;
  type?: unknown;
  kind?: unknown;
  stageElapsedMs?: unknown;
  elapsedMs?: unknown;
  timeMs?: unknown;
  timeSec?: unknown;
  distKm?: unknown;
  distanceKm?: unknown;
  lat?: unknown;
  lon?: unknown;
  lng?: unknown;
  speedKmh?: unknown;
}

interface RawRun {
  id?: unknown;
  name?: unknown;
  label?: unknown;
  title?: unknown;
  stageCode?: unknown;
  ssName?: unknown;
  passNumber?: unknown;
  lapNumber?: unknown;
  trackId?: unknown;
  stageId?: unknown;
  trackName?: unknown;
  stageName?: unknown;
  startTime?: unknown;
  startedAt?: unknown;
  startTimestamp?: unknown;
  startTimeMs?: unknown;
  startClock?: unknown;
  largada?: unknown;
  horario?: unknown;
  createdAt?: unknown;
  recordedAt?: unknown;
  timestamp?: unknown;
  date?: unknown;
  durationMs?: unknown;
  elapsedMs?: unknown;
  totalTimeMs?: unknown;
  referenceDistanceKm?: unknown;
  distanceKm?: unknown;
  trace?: RawTracePoint[];
  points?: RawTracePoint[];
  samples?: RawTracePoint[];
  telemetry?: RawTracePoint[];
  gpsPoints?: RawTracePoint[];
  coordinates?: RawTracePoint[];
  baseTrace?: RawTracePoint[];
  path?: RawTracePoint[];
  route?: RawTracePoint[];
  traps?: RawTrap[];
  splits?: RawTrap[];
  partials?: RawTrap[];
  checkpoints?: RawTrap[];
  parciais?: RawTrap[];
}

interface RawTrack extends RawRun {
  runs?: RawRun[];
  passes?: RawRun[];
  laps?: RawRun[];
  attempts?: RawRun[];
  sessions?: RawRun[];
  recordedRuns?: RawRun[];
  passages?: RawRun[];
  telemetryRuns?: RawRun[];
  records?: RawRun[];
  history?: RawRun[];
  voltas?: RawRun[];
  passadas?: RawRun[];
}

function classifyTrapKind(name: string, rawType: string, idx: number, total: number): 'start' | 'split' | 'finish' {
  const norm = `${rawType} ${name}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (norm.includes('start') || norm.includes('largada') || (idx === 0 && total > 1 && !norm.includes('p1'))) {
    return 'start';
  }
  if (norm.includes('finish') || norm.includes('chegada') || norm.includes('fim') || (idx === total - 1 && total > 1 && !norm.includes('p'))) {
    return 'finish';
  }
  return 'split';
}

function extractRawPointsFromRun(obj: RawRun): RawTracePoint[] {
  const candidates = [
    obj.trace,
    obj.points,
    obj.samples,
    obj.telemetry,
    obj.gpsPoints,
    obj.coordinates,
    obj.baseTrace,
    obj.path,
    obj.route,
  ];
  for (const c of candidates) {
    if (Array.isArray(c) && c.length >= 2) return c;
  }
  return [];
}

function extractRawTrapsFromRun(obj: RawRun, fallbackTraps?: RawTrap[]): RawTrap[] {
  const candidates = [
    obj.traps,
    obj.splits,
    obj.partials,
    obj.checkpoints,
    obj.parciais,
    fallbackTraps,
  ];
  for (const c of candidates) {
    if (Array.isArray(c) && c.length > 0) return c;
  }
  return [];
}

function extractStartTimeLabel(obj: RawRun, rawPts: RawTracePoint[]): string | undefined {
  const candidates = [
    obj.startTime,
    obj.startedAt,
    obj.startTimestamp,
    obj.startTimeMs,
    obj.startClock,
    obj.largada,
    obj.horario,
    obj.recordedAt,
    obj.createdAt,
    obj.timestamp,
    obj.date,
  ];
  for (const c of candidates) {
    const formatted = formatClockFromValue(c);
    if (formatted) return formatted;
  }
  const firstPt = rawPts[0];
  if (firstPt) {
    const ptCandidates = [
      firstPt.timestampMs,
      firstPt.timestamp,
      firstPt.recordedAt,
      firstPt.isoTime,
      firstPt.time,
    ];
    for (const c of ptCandidates) {
      const formatted = formatClockFromValue(c);
      if (formatted) return formatted;
    }
  }
  return undefined;
}

function parsePointTimestampMs(pt: RawTracePoint, fallbackIdx: number): {
  ms: number;
  hasExplicitTime: boolean;
} {
  const numCandidates = [pt.stageElapsedMs, pt.elapsedMs, pt.timeMs, pt.timestampMs];
  for (const cand of numCandidates) {
    if (cand !== undefined && cand !== null && cand !== '') {
      const n = Number(cand);
      if (Number.isFinite(n)) {
        return { ms: n, hasExplicitTime: true };
      }
    }
  }
  const strCandidates = [pt.timestamp, pt.recordedAt, pt.isoTime, pt.time];
  for (const cand of strCandidates) {
    if (typeof cand === 'number' && Number.isFinite(cand)) {
      return { ms: cand > 1e12 ? cand : cand * 1000, hasExplicitTime: true };
    }
    if (typeof cand === 'string' && cand.trim()) {
      const parsed = Date.parse(cand.trim());
      if (Number.isFinite(parsed)) {
        return { ms: parsed, hasExplicitTime: true };
      }
    }
  }
  return { ms: fallbackIdx * 200, hasExplicitTime: false };
}

interface ProcessedTraceResult {
  trace: TelemetryPoint[];
  traps: TelemetryTrap[];
  durationMs: number;
  distanceKm: number;
  maxSpeedKmh: number;
  maxGLat: number;
  maxGLon: number;
  hasRealSpeeds: boolean;
}

function findPointAtDistKm(trace: TelemetryPoint[], targetDistKm: number): TelemetryPoint {
  if (trace.length === 0) {
    return {
      lat: 0,
      lon: 0,
      speedKmh: 0,
      headingDeg: 0,
      altitudeM: 0,
      stageElapsedMs: 0,
      distKm: 0,
      gLat: 0,
      gLon: 0,
      gTotal: 0,
    };
  }
  let best = trace[0];
  let bestDiff = Math.abs(best.distKm - targetDistKm);
  for (let i = 1; i < trace.length; i++) {
    const diff = Math.abs(trace[i].distKm - targetDistKm);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = trace[i];
    }
  }
  return best;
}

function buildProcessedTraceAndMetrics(
  rawPts: RawTracePoint[],
  rawTrapsList: RawTrap[],
  refDistKmInput = 0,
  explicitDurationMs = 0
): ProcessedTraceResult | null {
  let explicitTimePointsCount = 0;
  let explicitSpeedPointsCount = 0;

  const sanitizedRaw = rawPts
    .map((pt, ptIdx) => {
      const lat = toNumber(pt.lat ?? pt.latitude, NaN);
      const lon = toNumber(pt.lon ?? pt.lng ?? pt.longitude, NaN);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

      let speedKmh = 0;
      if (pt.speedKmh !== undefined || pt.speed !== undefined || pt.vel !== undefined) {
        speedKmh = Math.max(0, toNumber(pt.speedKmh ?? pt.speed ?? pt.vel, 0));
        if (speedKmh > 0.5) explicitSpeedPointsCount++;
      } else if (pt.speedMs !== undefined) {
        speedKmh = Math.max(0, toNumber(pt.speedMs, 0) * 3.6);
        if (speedKmh > 0.5) explicitSpeedPointsCount++;
      }

      const hasHeading =
        pt.headingDeg !== undefined ||
        pt.heading !== undefined ||
        pt.bearing !== undefined ||
        pt.course !== undefined;
      const headingDeg = hasHeading
        ? (toNumber(pt.headingDeg ?? pt.heading ?? pt.bearing ?? pt.course, 0) % 360 + 360) % 360
        : NaN;
      const altitudeM = toNumber(pt.altitudeM ?? pt.altitude ?? pt.ele, 0);
      const { ms, hasExplicitTime } = parsePointTimestampMs(pt, ptIdx);
      if (hasExplicitTime) explicitTimePointsCount++;

      return {
        lat,
        lon,
        speedKmh,
        headingDeg,
        altitudeM,
        rawTimeMs: ms,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.rawTimeMs - b.rawTimeMs);

  if (sanitizedRaw.length < 2) return null;

  const baseMs = sanitizedRaw[0].rawTimeMs;
  const ptsWithDist: Array<{
    lat: number;
    lon: number;
    speedKmh: number;
    headingDeg: number;
    altitudeM: number;
    stageElapsedMs: number;
    distKm: number;
  }> = [];

  let cumDistKm = 0;
  for (let i = 0; i < sanitizedRaw.length; i++) {
    const cur = sanitizedRaw[i];
    let stepDistKm = 0;
    if (i > 0) {
      const prev = sanitizedRaw[i - 1];
      stepDistKm = haversineKm(prev.lat, prev.lon, cur.lat, cur.lon);
      cumDistKm += stepDistKm;
    }

    let speedKmh = cur.speedKmh;
    // Derive speed from GPS delta if timestamps exist but speed wasn't explicitly written
    if (explicitSpeedPointsCount === 0 && explicitTimePointsCount >= 2 && i > 0) {
      const dtHours = (cur.rawTimeMs - sanitizedRaw[i - 1].rawTimeMs) / 3600000;
      if (dtHours > 0.00005 && dtHours < 0.05) {
        speedKmh = clamp(stepDistKm / dtHours, 0, 240);
      }
    }

    let heading = cur.headingDeg;
    if (!Number.isFinite(heading)) {
      if (i < sanitizedRaw.length - 1) {
        heading = computeBearingDeg(
          cur.lat,
          cur.lon,
          sanitizedRaw[i + 1].lat,
          sanitizedRaw[i + 1].lon
        );
      } else if (i > 0) {
        heading = computeBearingDeg(
          sanitizedRaw[i - 1].lat,
          sanitizedRaw[i - 1].lon,
          cur.lat,
          cur.lon
        );
      } else {
        heading = 0;
      }
    }
    ptsWithDist.push({
      lat: cur.lat,
      lon: cur.lon,
      speedKmh,
      headingDeg: heading,
      altitudeM: cur.altitudeM,
      stageElapsedMs: Math.max(0, cur.rawTimeMs - baseMs),
      distKm: Number(cumDistKm.toFixed(4)),
    });
  }

  // Smooth derived speed slightly when speed was calculated from timestamps
  if (explicitSpeedPointsCount === 0 && explicitTimePointsCount >= 2) {
    const rawSpeeds = ptsWithDist.map((p) => p.speedKmh);
    for (let i = 0; i < ptsWithDist.length; i++) {
      const p0 = rawSpeeds[Math.max(0, i - 1)];
      const p1 = rawSpeeds[i];
      const p2 = rawSpeeds[Math.min(rawSpeeds.length - 1, i + 1)];
      ptsWithDist[i].speedKmh = Number(((p0 + p1 * 2 + p2) / 4).toFixed(1));
    }
  }

  // Compute raw lateral & longitudinal G-force from speedKmh & headingDeg changes
  const rawGLon: number[] = new Array(ptsWithDist.length).fill(0);
  const rawGLat: number[] = new Array(ptsWithDist.length).fill(0);

  for (let i = 1; i < ptsWithDist.length; i++) {
    const prev = ptsWithDist[i - 1];
    const cur = ptsWithDist[i];
    const dtSec = clamp((cur.stageElapsedMs - prev.stageElapsedMs) / 1000, 0.08, 3.0);
    const vPrevMs = prev.speedKmh / 3.6;
    const vCurMs = cur.speedKmh / 3.6;
    const vAvgMs = (vPrevMs + vCurMs) / 2;

    const aLon = (vCurMs - vPrevMs) / dtSec;
    const dHeadingRad =
      (shortestAngleDiffDeg(prev.headingDeg, cur.headingDeg) * Math.PI) / 180;
    const aLat = (vAvgMs * dHeadingRad) / dtSec;

    rawGLon[i] = clamp(aLon / GRAVITY_MS2, -2.5, 2.5);
    rawGLat[i] = clamp(aLat / GRAVITY_MS2, -2.5, 2.5);
  }

  let maxSpeedKmh = 0;
  let maxGLat = 0;
  let maxGLon = 0;

  const trace: TelemetryPoint[] = ptsWithDist.map((pt, i) => {
    const prevIdx = Math.max(0, i - 1);
    const nextIdx = Math.min(ptsWithDist.length - 1, i + 1);
    const gLon = Number(
      clamp((rawGLon[prevIdx] + rawGLon[i] * 2 + rawGLon[nextIdx]) / 4, -2.4, 2.4).toFixed(2)
    );
    const gLat = Number(
      clamp((rawGLat[prevIdx] + rawGLat[i] * 2 + rawGLat[nextIdx]) / 4, -2.4, 2.4).toFixed(2)
    );
    const gTotal = Number(Math.hypot(gLat, gLon).toFixed(2));

    if (pt.speedKmh > maxSpeedKmh) maxSpeedKmh = pt.speedKmh;
    if (Math.abs(gLat) > maxGLat) maxGLat = Math.abs(gLat);
    if (Math.abs(gLon) > maxGLon) maxGLon = Math.abs(gLon);

    return {
      ...pt,
      gLat,
      gLon,
      gTotal,
    };
  });

  const lastElapsed = trace[trace.length - 1].stageElapsedMs;
  const durationMs =
    explicitDurationMs > 0 && lastElapsed <= 0
      ? explicitDurationMs
      : lastElapsed;
  const totalDistKm =
    refDistKmInput > 0 ? Number(refDistKmInput.toFixed(2)) : Number(cumDistKm.toFixed(2));

  const hasRealSpeeds = maxSpeedKmh >= 2 && (explicitSpeedPointsCount > 0 || explicitTimePointsCount >= 2);

  // Extract Traps (Largada, Parciais P1..P4, Chegada)
  const traps: TelemetryTrap[] = rawTrapsList
    .map((tr, trIdx) => {
      const name =
        typeof tr.name === 'string' && tr.name.trim()
          ? tr.name.trim()
          : typeof tr.label === 'string' && tr.label.trim()
          ? tr.label.trim()
          : trIdx === 0
          ? 'Largada'
          : `P${trIdx}`;
      const rawType = typeof tr.type === 'string' ? tr.type : typeof tr.kind === 'string' ? tr.kind : '';
      const rawMs =
        tr.stageElapsedMs !== undefined || tr.elapsedMs !== undefined || tr.timeMs !== undefined
          ? (() => {
              const rawVal = toNumber(tr.stageElapsedMs ?? tr.elapsedMs ?? tr.timeMs, 0);
              // Handle both relative ms and absolute epoch ms
              return rawVal >= baseMs && baseMs > 1e9 ? rawVal - baseMs : Math.max(0, rawVal);
            })()
          : tr.timeSec !== undefined
          ? Math.max(0, toNumber(tr.timeSec, 0) * 1000)
          : Math.round((trIdx / Math.max(1, rawTrapsList.length - 1)) * durationMs);

      const snappedPt = findPointAtElapsedMs(trace, rawMs);
      const distKm = toNumber(tr.distKm ?? tr.distanceKm, snappedPt?.distKm ?? 0);
      const lat = toNumber(tr.lat, snappedPt?.lat ?? trace[0].lat);
      const lon = toNumber(tr.lon ?? tr.lng, snappedPt?.lon ?? trace[0].lon);
      const speedKmh = toNumber(tr.speedKmh, snappedPt?.speedKmh ?? 0);

      return {
        id: typeof tr.id === 'string' && tr.id ? tr.id : `trap-${trIdx}`,
        name,
        kind: classifyTrapKind(name, rawType, trIdx, rawTrapsList.length),
        stageElapsedMs: clamp(rawMs, 0, Math.max(1, durationMs)),
        distKm: Number(distKm.toFixed(2)),
        lat,
        lon,
        speedKmh: Math.round(speedKmh),
      };
    })
    .sort((a, b) => a.stageElapsedMs - b.stageElapsedMs);

  // Auto-generate Largada + P1..P4 + Chegada if run has real recorded telemetry without explicit traps
  if (traps.length === 0) {
    const first = trace[0];
    const last = trace[trace.length - 1];
    traps.push({
      id: 'trap-start',
      name: 'Largada',
      kind: 'start',
      stageElapsedMs: 0,
      distKm: 0,
      lat: first.lat,
      lon: first.lon,
      speedKmh: Math.round(first.speedKmh),
    });

    if (hasRealSpeeds && totalDistKm >= 0.4 && trace.length >= 6 && durationMs >= 3000) {
      const ratios = [0.2, 0.4, 0.6, 0.8];
      ratios.forEach((ratio, idx) => {
        const targetDist = totalDistKm * ratio;
        const pt = findPointAtDistKm(trace, targetDist);
        traps.push({
          id: `trap-p${idx + 1}`,
          name: `P${idx + 1}`,
          kind: 'split',
          stageElapsedMs: pt.stageElapsedMs,
          distKm: Number(pt.distKm.toFixed(2)),
          lat: pt.lat,
          lon: pt.lon,
          speedKmh: Math.round(pt.speedKmh),
        });
      });
    }

    traps.push({
      id: 'trap-finish',
      name: 'Chegada',
      kind: 'finish',
      stageElapsedMs: durationMs,
      distKm: totalDistKm,
      lat: last.lat,
      lon: last.lon,
      speedKmh: Math.round(last.speedKmh),
    });
  }

  return {
    trace,
    traps,
    durationMs,
    distanceKm: totalDistKm,
    maxSpeedKmh: Math.round(maxSpeedKmh),
    maxGLat: Number(maxGLat.toFixed(2)),
    maxGLon: Number(maxGLon.toFixed(2)),
    hasRealSpeeds,
  };
}

function collectRunsFromTrack(rawTrack: RawTrack): RawRun[] {
  const candidates = [
    rawTrack.runs,
    rawTrack.passes,
    rawTrack.laps,
    rawTrack.attempts,
    rawTrack.sessions,
    rawTrack.recordedRuns,
    rawTrack.passages,
    rawTrack.telemetryRuns,
    rawTrack.records,
    rawTrack.history,
    rawTrack.voltas,
    rawTrack.passadas,
  ];
  const collected: RawRun[] = [];
  for (const arr of candidates) {
    if (Array.isArray(arr) && arr.length > 0) {
      for (const item of arr) {
        if (item && typeof item === 'object') {
          collected.push(item);
        }
      }
    }
  }
  return collected;
}

function normalizeTrackMatchKey(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function applyPassToTelemetryTrack(
  track: TelemetryTrack,
  passId: string
): TelemetryTrack {
  const pass = track.passes?.find((p) => p.id === passId);
  if (!pass) return track;
  return {
    ...track,
    activePassId: pass.id,
    referenceDistanceKm: pass.distanceKm > 0 ? pass.distanceKm : track.referenceDistanceKm,
    durationMs: pass.durationMs,
    maxSpeedKmh: pass.maxSpeedKmh,
    maxGLat: pass.maxGLat,
    maxGLon: pass.maxGLon,
    baseTrace: pass.trace,
    traps: pass.traps,
  };
}

export interface ParsedPitstopTelemetry {
  appName: string;
  tracks: TelemetryTrack[];
  stages: RallyStage[];
  eventSummary: EventSummaryConfig;
}

export function parsePitstopTelemetryJson(
  rawText: string,
  fileName = 'telemetria.json'
): ParsedPitstopTelemetry {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('Arquivo .JSON inválido: não foi possível ler a estrutura.');
  }

  const appName =
    typeof parsed.app === 'string' && parsed.app.trim()
      ? parsed.app.trim()
      : 'PitStop-Sports';

  let rawTracks: RawTrack[] = [];
  if (Array.isArray(parsed.velocityTracks)) {
    rawTracks = parsed.velocityTracks as RawTrack[];
  } else if (Array.isArray(parsed.tracks)) {
    rawTracks = parsed.tracks as RawTrack[];
  } else if (Array.isArray(parsed.stages)) {
    rawTracks = parsed.stages as RawTrack[];
  } else if (
    Array.isArray(parsed.baseTrace) ||
    Array.isArray(parsed.trace) ||
    Array.isArray(parsed.runs) ||
    Array.isArray(parsed.passes) ||
    Array.isArray(parsed.laps)
  ) {
    rawTracks = [parsed as unknown as RawTrack];
  }

  if (rawTracks.length === 0) {
    throw new Error('Nenhuma pista com "velocityTracks" ou "baseTrace" encontrada no .JSON.');
  }

  // Optional top-level runs/passes/laps linked to tracks by trackId/stageId/trackName
  const rootRuns: RawRun[] = [];
  const rootRunArrays = [
    parsed.runs,
    parsed.passes,
    parsed.laps,
    parsed.sessions,
    parsed.recordedRuns,
    parsed.passages,
    parsed.voltas,
    parsed.passadas,
  ];
  for (const arr of rootRunArrays) {
    if (Array.isArray(arr)) {
      arr.forEach((r) => {
        if (r && typeof r === 'object') rootRuns.push(r as RawRun);
      });
    }
  }

  // Group RawTracks that share exact same normalized track ID/name when exported as repeated single-pass entries
  const groupedRawTracks: Array<{ primary: RawTrack; extras: RawTrack[] }> = [];
  const groupIndexByKey = new Map<string, number>();

  rawTracks.forEach((rt, idx) => {
    const rawName =
      typeof rt.name === 'string' && rt.name.trim()
        ? rt.name.trim()
        : typeof rt.stageName === 'string' && rt.stageName.trim()
        ? rt.stageName.trim()
        : `Especial ${idx + 1}`;
    const rawId = typeof rt.id === 'string' && rt.id.trim() ? rt.id.trim() : '';
    const key = normalizeTrackMatchKey(rawName) || rawId || `idx-${idx}`;

    const existingIdx = groupIndexByKey.get(key);
    const hasNestedRuns = collectRunsFromTrack(rt).length > 0;
    if (existingIdx !== undefined && !hasNestedRuns) {
      groupedRawTracks[existingIdx].extras.push(rt);
    } else {
      groupIndexByKey.set(key, groupedRawTracks.length);
      groupedRawTracks.push({ primary: rt, extras: [] });
    }
  });

  const tracks: TelemetryTrack[] = [];
  const stages: RallyStage[] = [];

  groupedRawTracks.forEach(({ primary: rawTrack, extras }, trackIdx) => {
    const trackName =
      typeof rawTrack.name === 'string' && rawTrack.name.trim()
        ? rawTrack.name.trim()
        : typeof rawTrack.stageName === 'string' && rawTrack.stageName.trim()
        ? rawTrack.stageName.trim()
        : `Especial ${trackIdx + 1}`;

    const trackId =
      typeof rawTrack.id === 'string' && rawTrack.id.trim()
        ? rawTrack.id.trim()
        : `json-track-${trackIdx + 1}-${Date.now().toString(36).slice(-4)}`;
    const stageId = `stage-${trackId}`;
    const refDistKm = toNumber(rawTrack.referenceDistanceKm ?? rawTrack.distanceKm, 0);

    // Collect nested runs + matching root runs + duplicate track entries as runs
    const matchingRootRuns = rootRuns.filter((rr) => {
      if (typeof rr.trackId === 'string' && rr.trackId === trackId) return true;
      if (typeof rr.stageId === 'string' && rr.stageId === trackId) return true;
      const runTrackKey = normalizeTrackMatchKey(rr.trackName ?? rr.stageName);
      return Boolean(runTrackKey && runTrackKey === normalizeTrackMatchKey(trackName));
    });

    const explicitRuns: RawRun[] = [
      ...collectRunsFromTrack(rawTrack),
      ...matchingRootRuns,
    ];

    // If duplicate velocityTrack entries exist with the same name, treat primary + extras as runs
    if (extras.length > 0) {
      explicitRuns.unshift(rawTrack, ...extras);
    }

    const recordedPasses: TelemetryPass[] = [];
    explicitRuns.forEach((runObj, runIdx) => {
      const pts = extractRawPointsFromRun(runObj);
      if (pts.length < 2) return;
      const runTraps = extractRawTrapsFromRun(runObj, rawTrack.traps);
      const runRefDist = toNumber(runObj.referenceDistanceKm ?? runObj.distanceKm, refDistKm);
      const runDuration = toNumber(runObj.durationMs ?? runObj.elapsedMs ?? runObj.totalTimeMs, 0);
      const processed = buildProcessedTraceAndMetrics(pts, runTraps, runRefDist, runDuration);
      if (!processed) return;

      const passNum = toNumber(runObj.passNumber ?? runObj.lapNumber, recordedPasses.length + 1);
      const rawCustomLabel =
        typeof runObj.label === 'string' && runObj.label.trim()
          ? runObj.label.trim()
          : typeof runObj.stageCode === 'string' && runObj.stageCode.trim()
          ? runObj.stageCode.trim()
          : typeof runObj.ssName === 'string' && runObj.ssName.trim()
          ? runObj.ssName.trim()
          : typeof runObj.name === 'string' &&
            runObj.name.trim() &&
            normalizeTrackMatchKey(runObj.name) !== normalizeTrackMatchKey(trackName)
          ? runObj.name.trim()
          : undefined;

      recordedPasses.push({
        id:
          typeof runObj.id === 'string' && runObj.id.trim()
            ? runObj.id.trim()
            : `${trackId}-pass-${runIdx + 1}`,
        name: `Passada ${recordedPasses.length + 1}`,
        subLabel: rawCustomLabel,
        passNumber: passNum,
        isBaseReference: false,
        hasRealSpeeds: processed.hasRealSpeeds,
        startTimeLabel: extractStartTimeLabel(runObj, pts),
        durationMs: processed.durationMs,
        distanceKm: processed.distanceKm,
        maxSpeedKmh: processed.maxSpeedKmh,
        maxGLat: processed.maxGLat,
        maxGLon: processed.maxGLon,
        trace: processed.trace,
        traps: processed.traps,
      });
    });

    // Also inspect baseTrace / primary trace when no explicit run array existed
    let baseReferencePass: TelemetryPass | null = null;
    const basePts = extractRawPointsFromRun(rawTrack);
    if (recordedPasses.length === 0 && basePts.length >= 2) {
      const processedBase = buildProcessedTraceAndMetrics(
        basePts,
        extractRawTrapsFromRun(rawTrack),
        refDistKm,
        toNumber(rawTrack.durationMs ?? rawTrack.elapsedMs ?? rawTrack.totalTimeMs, 0)
      );
      if (processedBase) {
        if (processedBase.hasRealSpeeds) {
          recordedPasses.push({
            id: `${trackId}-pass-1`,
            name: 'Passada 1',
            passNumber: 1,
            isBaseReference: false,
            hasRealSpeeds: true,
            startTimeLabel: extractStartTimeLabel(rawTrack, basePts),
            durationMs: processedBase.durationMs,
            distanceKm: processedBase.distanceKm,
            maxSpeedKmh: processedBase.maxSpeedKmh,
            maxGLat: processedBase.maxGLat,
            maxGLon: processedBase.maxGLon,
            trace: processedBase.trace,
            traps: processedBase.traps,
          });
        } else {
          baseReferencePass = {
            id: `${trackId}-base-ref`,
            name: 'Traçado Base de Referência',
            passNumber: 0,
            isBaseReference: true,
            hasRealSpeeds: false,
            startTimeLabel: extractStartTimeLabel(rawTrack, basePts),
            durationMs: processedBase.durationMs,
            distanceKm: processedBase.distanceKm,
            maxSpeedKmh: processedBase.maxSpeedKmh,
            maxGLat: processedBase.maxGLat,
            maxGLon: processedBase.maxGLon,
            trace: processedBase.trace,
            traps: processedBase.traps,
          };
        }
      }
    }

    const passes: TelemetryPass[] =
      recordedPasses.length > 0
        ? recordedPasses
        : baseReferencePass
        ? [baseReferencePass]
        : [];

    if (passes.length === 0) {
      return;
    }

    const activePass = passes[0];
    const hasRecordedPasses = recordedPasses.length > 0;

    tracks.push({
      id: trackId,
      stageId,
      name: trackName,
      referenceDistanceKm: activePass.distanceKm,
      durationMs: activePass.durationMs,
      maxSpeedKmh: activePass.maxSpeedKmh,
      maxGLat: activePass.maxGLat,
      maxGLon: activePass.maxGLon,
      baseTrace: activePass.trace,
      traps: activePass.traps,
      passes,
      activePassId: activePass.id,
      hasRecordedPasses,
    });

    // Build compatible RallyStage for minimap, elevation chart & stage cards
    const stagePoints: TrackPoint[] = activePass.trace.map((p) => ({
      lat: p.lat,
      lon: p.lon,
      ele: Math.round(p.altitudeM),
      distKm: p.distKm,
    }));

    const eles = activePass.trace
      .map((p) => p.altitudeM)
      .filter((e) => Number.isFinite(e) && e !== 0);
    const hasEle = eles.length >= 2;
    const minEle: number | null = hasEle ? Math.round(Math.min(...eles)) : null;
    const maxEle: number | null = hasEle ? Math.round(Math.max(...eles)) : null;
    let gain: number | null = null;
    if (hasEle) {
      let g = 0;
      for (let i = 1; i < activePass.trace.length; i++) {
        const d = activePass.trace[i].altitudeM - activePass.trace[i - 1].altitudeM;
        if (d > 0) g += d;
      }
      gain = Math.round(g);
    }

    stages.push({
      id: stageId,
      name: trackName,
      customName: trackName,
      description: hasRecordedPasses
        ? `${appName} · ${passes.length} ${passes.length === 1 ? 'passada' : 'passadas'} · Vmáx ${activePass.maxSpeedKmh} km/h`
        : `${appName} · Traçado Base de Referência · ${activePass.trace.length} pontos GPS`,
      officialLengthLine: `EXTENSÃO OFICIAL: ${activePass.distanceKm.toFixed(1).replace('.', ',')} km`,
      scheduleLine: activePass.traps.map((t) => t.name).slice(0, 6).join(' • '),
      isIgnoredByDefault: false,
      points: stagePoints,
      distanceKm: activePass.distanceKm,
      minElevation: minEle,
      maxElevation: maxEle,
      elevationGain: gain,
      elevationSource: hasEle ? 'kml' : 'loading',
    });
  });

  if (tracks.length === 0 || stages.length === 0) {
    throw new Error('As pistas encontradas no .JSON não possuem pontos GPS válidos em baseTrace.');
  }

  const baseTitle =
    fileName.replace(/\.json$/i, '').replace(/[_-]+/g, ' ').trim() || appName;

  return {
    appName,
    tracks,
    stages,
    eventSummary: buildEventSummaryFromStages(baseTitle, stages),
  };
}

export function buildTelemetryTracksFromKmlDocument(
  parsedKml: ParsedKmlDocument,
  fileName = 'tracado.kml'
): TelemetryTrack[] {
  const segMap = parsedKml.kmlSegmentsByStageId || {};
  const tracks: TelemetryTrack[] = [];

  parsedKml.stages.forEach((stage, stageIdx) => {
    const segments = segMap[stage.id] || [];
    const hasMultiSegments = segments.length > 1;
    const anyTimestamped = segments.some((s) => s.hasTimestamps);

    if (segments.length === 0 && stage.points.length >= 2) {
      const fallbackPts: RawTracePoint[] = stage.points.map((p, i) => ({
        lat: p.lat,
        lon: p.lon,
        ele: p.ele,
        stageElapsedMs: i * 1000,
      }));
      const processed = buildProcessedTraceAndMetrics(fallbackPts, [], stage.distanceKm);
      if (!processed) return;
      const basePass: TelemetryPass = {
        id: `kml-${stage.id}-base`,
        name: 'Traçado Base de Referência',
        passNumber: 0,
        isBaseReference: true,
        hasRealSpeeds: false,
        durationMs: processed.durationMs,
        distanceKm: stage.distanceKm,
        maxSpeedKmh: 0,
        maxGLat: 0,
        maxGLon: 0,
        trace: processed.trace,
        traps: processed.traps,
      };
      tracks.push({
        id: `kml-track-${stageIdx + 1}-${stage.id}`,
        stageId: stage.id,
        name: stage.customName || stage.name,
        referenceDistanceKm: stage.distanceKm,
        durationMs: basePass.durationMs,
        maxSpeedKmh: 0,
        maxGLat: 0,
        maxGLon: 0,
        baseTrace: basePass.trace,
        traps: basePass.traps,
        passes: [basePass],
        activePassId: basePass.id,
        hasRecordedPasses: false,
      });
      return;
    }

    const builtPasses: TelemetryPass[] = [];
    segments.forEach((seg, segIdx) => {
      const rawPts: RawTracePoint[] = seg.coords.map((c, idx) => ({
        lat: c.lat,
        lon: c.lon,
        ele: c.ele,
        timestampMs: c.timeMs !== undefined ? c.timeMs : idx * 1000,
      }));
      const processed = buildProcessedTraceAndMetrics(rawPts, [], 0);
      if (!processed) return;

      const isRecordedPass = hasMultiSegments || seg.hasTimestamps;
      const startTimeLabel = seg.startTimeMs
        ? formatClockFromValue(seg.startTimeMs)
        : undefined;

      builtPasses.push({
        id: `${stage.id}-${seg.id}`,
        name: isRecordedPass ? `Passada ${segIdx + 1}` : 'Traçado Base de Referência',
        subLabel: fileName.toLowerCase().endsWith('.kml') && seg.hasTimestamps ? 'GPS KML' : undefined,
        passNumber: isRecordedPass ? segIdx + 1 : 0,
        isBaseReference: !isRecordedPass,
        hasRealSpeeds: seg.hasTimestamps && processed.hasRealSpeeds,
        startTimeLabel,
        durationMs: processed.durationMs,
        distanceKm: processed.distanceKm > 0 ? processed.distanceKm : stage.distanceKm,
        maxSpeedKmh: seg.hasTimestamps ? processed.maxSpeedKmh : 0,
        maxGLat: seg.hasTimestamps ? processed.maxGLat : 0,
        maxGLon: seg.hasTimestamps ? processed.maxGLon : 0,
        trace: processed.trace,
        traps: processed.traps,
      });
    });

    if (builtPasses.length === 0) return;

    const first = builtPasses[0];
    const hasRecordedPasses = hasMultiSegments || anyTimestamped;

    tracks.push({
      id: `kml-track-${stageIdx + 1}-${stage.id}`,
      stageId: stage.id,
      name: stage.customName || stage.name,
      referenceDistanceKm: first.distanceKm,
      durationMs: first.durationMs,
      maxSpeedKmh: first.maxSpeedKmh,
      maxGLat: first.maxGLat,
      maxGLon: first.maxGLon,
      baseTrace: first.trace,
      traps: first.traps,
      passes: builtPasses,
      activePassId: first.id,
      hasRecordedPasses,
    });
  });

  return tracks;
}

function findPointAtElapsedMs(trace: TelemetryPoint[], ms: number): TelemetryPoint | null {
  if (trace.length === 0) return null;
  if (ms <= trace[0].stageElapsedMs) return trace[0];
  if (ms >= trace[trace.length - 1].stageElapsedMs) return trace[trace.length - 1];

  let lo = 0;
  let hi = trace.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (trace[mid].stageElapsedMs <= ms) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return trace[Math.max(0, hi)];
}

export function isBeforeLockedTelemetryStart(
  videoTimeSec: number,
  telemetrySync?: TelemetrySyncConfig | null
): boolean {
  if (!telemetrySync || !telemetrySync.isLocked) return false;
  const rawTelemTimeSec =
    videoTimeSec - telemetrySync.videoAnchorSec + telemetrySync.telemetryAnchorSec;
  if (rawTelemTimeSec <= 0.05) return true;
  if (
    telemetrySync.telemetryAnchorSec <= 0.5 &&
    videoTimeSec <= telemetrySync.videoAnchorSec + 0.05
  ) {
    return true;
  }
  return false;
}

export function resolveTelemetryTimeSec(
  videoTimeSec: number,
  telemetrySync?: TelemetrySyncConfig | null
): number {
  if (!telemetrySync) return Math.max(0, videoTimeSec);
  if (telemetrySync.isLocked) {
    if (isBeforeLockedTelemetryStart(videoTimeSec, telemetrySync)) return 0;
    return Math.max(
      0,
      videoTimeSec - telemetrySync.videoAnchorSec + telemetrySync.telemetryAnchorSec
    );
  }
  return Math.max(0, telemetrySync.previewTelemetrySec);
}

export function resolveActiveTelemetryTrack(
  stateTelemetry: TelemetrySyncConfig | undefined,
  activeStageId: string
): TelemetryTrack | null {
  if (!stateTelemetry || !Array.isArray(stateTelemetry.tracks) || stateTelemetry.tracks.length === 0) {
    return null;
  }
  return (
    stateTelemetry.tracks.find((t) => t.stageId === activeStageId) ||
    stateTelemetry.tracks.find((t) => t.id === stateTelemetry.activeTrackId) ||
    stateTelemetry.tracks[0] ||
    null
  );
}

export function sampleTelemetryAtTime(
  track: TelemetryTrack | null,
  stage: RallyStage | null,
  telemetryTimeSec: number,
  fallbackDurationSec: number,
  _officialStageTimeStr = '06:48.4'
): TelemetrySample {
  const activePass =
    track?.passes?.find((p) => p.id === track.activePassId) || track?.passes?.[0];
  const hasNonZeroTraceSpeed = Boolean(
    track && track.baseTrace.some((p) => p.speedKmh > 0.5)
  );
  const trackHasRealSpeed = activePass
    ? activePass.hasRealSpeeds && hasNonZeroTraceSpeed
    : Boolean(track && track.maxSpeedKmh >= 2 && hasNonZeroTraceSpeed);

  if (track && track.baseTrace.length >= 2 && trackHasRealSpeed) {
    const trace = track.baseTrace;
    const totalMs = Math.max(100, track.durationMs);
    const clampedMs = clamp(telemetryTimeSec * 1000, 0, totalMs);
    const totalDistKm = track.referenceDistanceKm || trace[trace.length - 1].distKm || 1;

    // Force 0 km/h and 0.0 G while stopped at initial instant (00:00:00 / <= 0.05s)
    if (telemetryTimeSec <= 0.05 || clampedMs <= 50) {
      const firstPt = trace[0];
      const firstTrap = track.traps[0];
      const secondTrap = track.traps[1] ?? null;
      const startTrapLabel =
        secondTrap && firstTrap?.kind === 'start'
          ? `PRÓX: ${secondTrap.name}`
          : firstTrap?.name || 'LARGADA';

      return {
        hasRealTelemetry: true,
        telemetryTimeSec: 0,
        durationSec: totalMs / 1000,
        progress: 0,
        speedKmh: 0,
        gLat: 0,
        gLon: 0,
        gTotal: 0,
        headingDeg: firstPt.headingDeg,
        altitudeM: firstPt.altitudeM,
        distKm: 0,
        totalDistKm,
        lat: firstPt.lat,
        lon: firstPt.lon,
        elapsedMs: 0,
        currentTrapLabel: startTrapLabel,
        deltaSec: 0,
        deltaText: '0.0s',
      };
    }

    let lo = 0;
    let hi = trace.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (trace[mid].stageElapsedMs <= clampedMs) lo = mid;
      else hi = mid;
    }

    const a = trace[lo];
    const b = trace[hi] || a;
    const span = Math.max(1, b.stageElapsedMs - a.stageElapsedMs);
    const t = a === b ? 0 : clamp((clampedMs - a.stageElapsedMs) / span, 0, 1);

    const speedKmh = a.speedKmh + (b.speedKmh - a.speedKmh) * t;
    const gLat = a.gLat + (b.gLat - a.gLat) * t;
    const gLon = a.gLon + (b.gLon - a.gLon) * t;
    const gTotal = Math.hypot(gLat, gLon);
    const headingDeg = lerpAngleDeg(a.headingDeg, b.headingDeg, t);
    const altitudeM = a.altitudeM + (b.altitudeM - a.altitudeM) * t;
    const distKm = a.distKm + (b.distKm - a.distKm) * t;
    const lat = a.lat + (b.lat - a.lat) * t;
    const lon = a.lon + (b.lon - a.lon) * t;
    const progress = clamp(distKm / Math.max(0.01, totalDistKm), 0, 1);

    // Find current active trap / partial split
    let currentTrap: TelemetryTrap = track.traps[0];
    let nextTrap: TelemetryTrap | null = null;
    for (let i = 0; i < track.traps.length; i++) {
      if (track.traps[i].stageElapsedMs <= clampedMs) {
        currentTrap = track.traps[i];
        nextTrap = track.traps[i + 1] ?? null;
      }
    }

    // Pace delta vs target average speed over reference distance
    const targetAvgKmh =
      totalDistKm > 0 ? totalDistKm / (totalMs / 3600000) : 75;
    const expectedDistKm = targetAvgKmh * (clampedMs / 3600000);
    const distDiffKm = distKm - expectedDistKm;
    const deltaSec =
      targetAvgKmh > 5 ? Number((-(distDiffKm / (targetAvgKmh / 3600))).toFixed(1)) : 0;
    const deltaSign = deltaSec <= 0 ? '-' : '+';
    const deltaText = `${deltaSign}${Math.abs(deltaSec).toFixed(1)}s`;

    const currentTrapLabel =
      nextTrap && currentTrap?.kind === 'start'
        ? `PRÓX: ${nextTrap.name}`
        : currentTrap?.name || 'ESPECIAL';

    return {
      hasRealTelemetry: true,
      telemetryTimeSec: clampedMs / 1000,
      durationSec: totalMs / 1000,
      progress,
      speedKmh,
      gLat,
      gLon,
      gTotal,
      headingDeg,
      altitudeM,
      distKm,
      totalDistKm,
      lat,
      lon,
      elapsedMs: clampedMs,
      currentTrapLabel,
      deltaSec,
      deltaText,
    };
  }

  // Base reference trace / static KML without recorded speeds: keep speed at 0 km/h and 0.0 G
  const durSec = Math.max(1, fallbackDurationSec);
  const isAtZero = telemetryTimeSec <= 0.05;
  const clampedSec = isAtZero ? 0 : clamp(telemetryTimeSec, 0, durSec);
  const progress = isAtZero ? 0 : clamp(clampedSec / durSec, 0, 1);

  const refTracePts: Array<{ lat: number; lon: number; ele?: number }> =
    track && track.baseTrace.length >= 2
      ? track.baseTrace.map((p) => ({ lat: p.lat, lon: p.lon, ele: p.altitudeM }))
      : stage?.points || [];
  const totalDistKm =
    (track && track.referenceDistanceKm > 0 ? track.referenceDistanceKm : stage?.distanceKm) || 9.6;

  let lat = 0;
  let lon = 0;
  let altitudeM = stage?.minElevation ?? 480;
  let headingDeg = 0;

  if (refTracePts.length >= 2) {
    const exactIdx = progress * (refTracePts.length - 1);
    const i0 = Math.min(refTracePts.length - 2, Math.floor(exactIdx));
    const i1 = i0 + 1;
    const frac = exactIdx - i0;
    const p0 = refTracePts[i0];
    const p1 = refTracePts[i1];
    lat = p0.lat + (p1.lat - p0.lat) * frac;
    lon = p0.lon + (p1.lon - p0.lon) * frac;
    altitudeM = (p0.ele ?? altitudeM) + ((p1.ele ?? altitudeM) - (p0.ele ?? altitudeM)) * frac;
    headingDeg = computeBearingDeg(p0.lat, p0.lon, p1.lat, p1.lon);
  }

  const trapLabel =
    progress < 0.05
      ? 'LARGADA'
      : progress < 0.3
      ? 'P1'
      : progress < 0.6
      ? 'P2'
      : progress < 0.92
      ? 'P3'
      : 'CHEGADA';

  return {
    hasRealTelemetry: false,
    telemetryTimeSec: clampedSec,
    durationSec: durSec,
    progress,
    speedKmh: 0,
    gLat: 0,
    gLon: 0,
    gTotal: 0,
    headingDeg,
    altitudeM,
    distKm: totalDistKm * progress,
    totalDistKm,
    lat,
    lon,
    elapsedMs: clampedSec * 1000,
    currentTrapLabel: trapLabel,
    deltaSec: 0,
    deltaText: '0.0s',
  };
}

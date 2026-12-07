import type {
  EventSummaryConfig,
  RallyStage,
  TelemetryPoint,
  TelemetrySample,
  TelemetrySyncConfig,
  TelemetryTrack,
  TelemetryTrap,
  TrackPoint,
} from '../types/studio';
import {
  buildEventSummaryFromStages,
  calculateAvgSpeedKmh,
  haversineKm,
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

export function isPitstopTelemetryJson(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return false;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return false;
    return (
      Array.isArray(parsed.velocityTracks) ||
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
  headingDeg?: unknown;
  heading?: unknown;
  bearing?: unknown;
  altitudeM?: unknown;
  altitude?: unknown;
  ele?: unknown;
  stageElapsedMs?: unknown;
  elapsedMs?: unknown;
  timeMs?: unknown;
  timestampMs?: unknown;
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

interface RawTrack {
  id?: unknown;
  name?: unknown;
  stageName?: unknown;
  referenceDistanceKm?: unknown;
  distanceKm?: unknown;
  baseTrace?: RawTracePoint[];
  trace?: RawTracePoint[];
  points?: RawTracePoint[];
  traps?: RawTrap[];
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
  } else if (Array.isArray(parsed.baseTrace) || Array.isArray(parsed.trace)) {
    rawTracks = [parsed as unknown as RawTrack];
  }

  if (rawTracks.length === 0) {
    throw new Error('Nenhuma pista com "velocityTracks" ou "baseTrace" encontrada no .JSON.');
  }

  const tracks: TelemetryTrack[] = [];
  const stages: RallyStage[] = [];

  rawTracks.forEach((rawTrack, trackIdx) => {
    const rawPts = Array.isArray(rawTrack.baseTrace)
      ? rawTrack.baseTrace
      : Array.isArray(rawTrack.trace)
      ? rawTrack.trace
      : Array.isArray(rawTrack.points)
      ? rawTrack.points
      : [];

    const sanitizedRaw = rawPts
      .map((pt, ptIdx) => {
        const lat = toNumber(pt.lat ?? pt.latitude, NaN);
        const lon = toNumber(pt.lon ?? pt.lng ?? pt.longitude, NaN);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const speedKmh = Math.max(0, toNumber(pt.speedKmh ?? pt.speed, 0));
        const hasHeading =
          pt.headingDeg !== undefined || pt.heading !== undefined || pt.bearing !== undefined;
        const headingDeg = hasHeading
          ? (toNumber(pt.headingDeg ?? pt.heading ?? pt.bearing, 0) % 360 + 360) % 360
          : NaN;
        const altitudeM = toNumber(pt.altitudeM ?? pt.altitude ?? pt.ele, 0);
        const stageElapsedMs = Math.max(
          0,
          toNumber(
            pt.stageElapsedMs ?? pt.elapsedMs ?? pt.timeMs ?? pt.timestampMs,
            ptIdx * 200
          )
        );
        return {
          lat,
          lon,
          speedKmh,
          headingDeg,
          altitudeM,
          stageElapsedMs,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => a.stageElapsedMs - b.stageElapsedMs);

    if (sanitizedRaw.length < 2) {
      return;
    }

    // Normalize elapsed origin to 0ms so timeline alignment starts cleanly at 0
    const baseMs = sanitizedRaw[0].stageElapsedMs;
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
      if (i > 0) {
        const prev = sanitizedRaw[i - 1];
        cumDistKm += haversineKm(prev.lat, prev.lon, cur.lat, cur.lon);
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
        speedKmh: cur.speedKmh,
        headingDeg: heading,
        altitudeM: cur.altitudeM,
        stageElapsedMs: Math.max(0, cur.stageElapsedMs - baseMs),
        distKm: Number(cumDistKm.toFixed(4)),
      });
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

    // 3-point smoothing pass so GPS noise doesn't cause erratic G-meter needle jitter
    let maxSpeedKmh = 0;
    let maxGLat = 0;
    let maxGLon = 0;

    const baseTrace: TelemetryPoint[] = ptsWithDist.map((pt, i) => {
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

    const durationMs = baseTrace[baseTrace.length - 1].stageElapsedMs;
    const refDistKm = toNumber(rawTrack.referenceDistanceKm ?? rawTrack.distanceKm, 0);
    const totalDistKm = refDistKm > 0 ? Number(refDistKm.toFixed(2)) : Number(cumDistKm.toFixed(2));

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

    // Extract Traps (Largada, Parciais P1..P4, Chegada)
    const rawTrapsList = Array.isArray(rawTrack.traps) ? rawTrack.traps : [];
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
            ? Math.max(0, toNumber(tr.stageElapsedMs ?? tr.elapsedMs ?? tr.timeMs, 0) - baseMs)
            : tr.timeSec !== undefined
            ? Math.max(0, toNumber(tr.timeSec, 0) * 1000)
            : Math.round((trIdx / Math.max(1, rawTrapsList.length - 1)) * durationMs);

        const snappedPt = findPointAtElapsedMs(baseTrace, rawMs);
        const distKm = toNumber(tr.distKm ?? tr.distanceKm, snappedPt?.distKm ?? 0);
        const lat = toNumber(tr.lat, snappedPt?.lat ?? baseTrace[0].lat);
        const lon = toNumber(tr.lon ?? tr.lng, snappedPt?.lon ?? baseTrace[0].lon);
        const speedKmh = toNumber(tr.speedKmh, snappedPt?.speedKmh ?? 0);

        return {
          id: typeof tr.id === 'string' && tr.id ? tr.id : `trap-${trIdx}`,
          name,
          kind: classifyTrapKind(name, rawType, trIdx, rawTrapsList.length),
          stageElapsedMs: clamp(rawMs, 0, durationMs),
          distKm: Number(distKm.toFixed(2)),
          lat,
          lon,
          speedKmh: Math.round(speedKmh),
        };
      })
      .sort((a, b) => a.stageElapsedMs - b.stageElapsedMs);

    // Ensure at least Start & Finish traps exist if file omitted traps
    if (traps.length === 0) {
      const last = baseTrace[baseTrace.length - 1];
      traps.push(
        {
          id: 'trap-start',
          name: 'Largada',
          kind: 'start',
          stageElapsedMs: 0,
          distKm: 0,
          lat: baseTrace[0].lat,
          lon: baseTrace[0].lon,
          speedKmh: Math.round(baseTrace[0].speedKmh),
        },
        {
          id: 'trap-finish',
          name: 'Chegada',
          kind: 'finish',
          stageElapsedMs: durationMs,
          distKm: totalDistKm,
          lat: last.lat,
          lon: last.lon,
          speedKmh: Math.round(last.speedKmh),
        }
      );
    }

    tracks.push({
      id: trackId,
      stageId,
      name: trackName,
      referenceDistanceKm: totalDistKm,
      durationMs,
      maxSpeedKmh: Math.round(maxSpeedKmh),
      maxGLat: Number(maxGLat.toFixed(2)),
      maxGLon: Number(maxGLon.toFixed(2)),
      baseTrace,
      traps,
    });

    // Build compatible RallyStage for minimap, elevation chart & stage cards
    const stagePoints: TrackPoint[] = baseTrace.map((p) => ({
      lat: p.lat,
      lon: p.lon,
      ele: Math.round(p.altitudeM),
      distKm: p.distKm,
    }));

    const eles = baseTrace
      .map((p) => p.altitudeM)
      .filter((e) => Number.isFinite(e) && e !== 0);
    const hasEle = eles.length >= 2;
    let minEle: number | null = hasEle ? Math.round(Math.min(...eles)) : null;
    let maxEle: number | null = hasEle ? Math.round(Math.max(...eles)) : null;
    let gain: number | null = null;
    if (hasEle) {
      let g = 0;
      for (let i = 1; i < baseTrace.length; i++) {
        const d = baseTrace[i].altitudeM - baseTrace[i - 1].altitudeM;
        if (d > 0) g += d;
      }
      gain = Math.round(g);
    }

    stages.push({
      id: stageId,
      name: trackName,
      customName: trackName,
      description: `${appName} · ${baseTrace.length} pontos GPS · Vmáx ${Math.round(maxSpeedKmh)} km/h`,
      officialLengthLine: `EXTENSÃO OFICIAL: ${totalDistKm.toFixed(1).replace('.', ',')} km`,
      scheduleLine: traps.map((t) => t.name).slice(0, 6).join(' • '),
      isIgnoredByDefault: false,
      points: stagePoints,
      distanceKm: totalDistKm,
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

export function resolveTelemetryTimeSec(
  videoTimeSec: number,
  telemetrySync?: TelemetrySyncConfig | null
): number {
  if (!telemetrySync) return Math.max(0, videoTimeSec);
  if (telemetrySync.isLocked) {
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
  officialStageTimeStr = '06:48.4'
): TelemetrySample {
  if (track && track.baseTrace.length >= 2) {
    const trace = track.baseTrace;
    const totalMs = Math.max(100, track.durationMs);
    const clampedMs = clamp(telemetryTimeSec * 1000, 0, totalMs);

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
    const totalDistKm = track.referenceDistanceKm || trace[trace.length - 1].distKm || 1;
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
      nextTrap && currentTrap.kind === 'start'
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

  // Fallback smooth estimation when only KML track is loaded (no JSON telemetry yet)
  const durSec = Math.max(1, fallbackDurationSec);
  const clampedSec = clamp(telemetryTimeSec, 0, durSec);
  const progress = clamp(clampedSec / durSec, 0, 1);

  const pts = stage?.points || [];
  const totalDistKm = stage?.distanceKm || 9.6;
  const avgKmh =
    (stage && calculateAvgSpeedKmh(stage.distanceKm, officialStageTimeStr)) || 84;

  let lat = 0;
  let lon = 0;
  let altitudeM = stage?.minElevation ?? 480;
  let headingDeg = 0;
  let gLat = 0;
  let speedFactor = 1;

  if (pts.length >= 2) {
    const exactIdx = progress * (pts.length - 1);
    const i0 = Math.min(pts.length - 2, Math.floor(exactIdx));
    const i1 = i0 + 1;
    const frac = exactIdx - i0;
    const p0 = pts[i0];
    const p1 = pts[i1];
    lat = p0.lat + (p1.lat - p0.lat) * frac;
    lon = p0.lon + (p1.lon - p0.lon) * frac;
    altitudeM = (p0.ele ?? altitudeM) + ((p1.ele ?? altitudeM) - (p0.ele ?? altitudeM)) * frac;
    headingDeg = computeBearingDeg(p0.lat, p0.lon, p1.lat, p1.lon);

    if (i1 + 1 < pts.length) {
      const nextHeading = computeBearingDeg(p1.lat, p1.lon, pts[i1 + 1].lat, pts[i1 + 1].lon);
      const turn = shortestAngleDiffDeg(headingDeg, nextHeading);
      gLat = clamp((turn / 38) * 1.15, -1.6, 1.6);
      speedFactor = clamp(1.12 - Math.min(0.42, Math.abs(turn) / 95), 0.58, 1.24);
    }
  }

  const speedKmh = clamp(avgKmh * speedFactor, 18, 175);
  const gLon = Math.sin(clampedSec * 1.4) * 0.28;
  const gTotal = Math.hypot(gLat, gLon);

  const estStageSec = Math.max(10, (totalDistKm / Math.max(20, avgKmh)) * 3600);
  const simElapsedMs = progress * estStageSec * 1000;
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
    speedKmh,
    gLat,
    gLon,
    gTotal,
    headingDeg,
    altitudeM,
    distKm: totalDistKm * progress,
    totalDistKm,
    lat,
    lon,
    elapsedMs: simElapsedMs,
    currentTrapLabel: trapLabel,
    deltaSec: -0.4,
    deltaText: '-0.4s',
  };
}

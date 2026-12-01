import type { RallyStage, TrackPoint } from '../types/studio';

function computeElevationStats(points: TrackPoint[]) {
  const eles = points.map((p) => p.ele ?? 0);
  const minElevation = Math.round(Math.min(...eles));
  const maxElevation = Math.round(Math.max(...eles));
  let gain = 0;
  for (let i = 1; i < eles.length; i++) {
    const diff = eles[i] - eles[i - 1];
    if (diff > 0.5) gain += diff;
  }
  return {
    minElevation,
    maxElevation,
    elevationGain: Math.round(gain),
  };
}

function buildFallbackElevations(points: TrackPoint[]): TrackPoint[] {
  const seed = points.length > 0 ? Math.abs(points[0].lat * 100 + points[0].lon * 50) : 12;
  const baseAlt = 380 + (seed % 260);
  return points.map((pt, idx) => {
    const t = points.length > 1 ? idx / (points.length - 1) : 0;
    const wave1 = Math.sin(t * Math.PI * 2.4 + seed) * 115;
    const wave2 = Math.cos(t * Math.PI * 5.2) * 38;
    const climb = t * 85;
    return {
      ...pt,
      ele: Math.round(baseAlt + wave1 + wave2 + climb),
    };
  });
}

export async function enrichStageElevation(stage: RallyStage): Promise<RallyStage> {
  if (stage.points.length < 2) return stage;

  // If KML already had rich elevation data, keep it immediately
  if (stage.elevationSource === 'kml' && stage.minElevation !== null) {
    return stage;
  }

  const maxSamples = 60;
  const totalPts = stage.points.length;
  const sampleIndices: number[] = [];

  if (totalPts <= maxSamples) {
    for (let i = 0; i < totalPts; i++) sampleIndices.push(i);
  } else {
    for (let i = 0; i < maxSamples; i++) {
      sampleIndices.push(Math.round((i * (totalPts - 1)) / (maxSamples - 1)));
    }
  }

  const lats = sampleIndices.map((idx) => stage.points[idx].lat.toFixed(5)).join(',');
  const lons = sampleIndices.map((idx) => stage.points[idx].lon.toFixed(5)).join(',');

  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 6000);

    const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`;
    const res = await fetch(url, { signal: controller.signal });
    window.clearTimeout(timeoutId);

    if (!res.ok) {
      throw new Error(`Open-Meteo status ${res.status}`);
    }

    const data = (await res.json()) as { elevation?: number[] };
    if (!Array.isArray(data.elevation) || data.elevation.length !== sampleIndices.length) {
      throw new Error('Unexpected elevation payload');
    }

    const sampledEles = data.elevation;
    const enrichedPoints: TrackPoint[] = stage.points.map((pt, i) => {
      // Find bracketing sample indices for linear interpolation
      let sPos = 0;
      while (sPos < sampleIndices.length - 1 && sampleIndices[sPos + 1] < i) {
        sPos++;
      }
      const idxA = sampleIndices[sPos];
      const idxB = sampleIndices[Math.min(sPos + 1, sampleIndices.length - 1)];
      const eleA = sampledEles[sPos];
      const eleB = sampledEles[Math.min(sPos + 1, sampleIndices.length - 1)];
      const ratio = idxB === idxA ? 0 : (i - idxA) / (idxB - idxA);
      const interpolated = eleA + (eleB - eleA) * ratio;
      return {
        ...pt,
        ele: Math.round(interpolated * 10) / 10,
      };
    });

    const stats = computeElevationStats(enrichedPoints);
    return {
      ...stage,
      points: enrichedPoints,
      ...stats,
      elevationSource: 'open-meteo',
    };
  } catch {
    // Graceful terrain fallback if offline or API unavailable
    const fallbackPoints = buildFallbackElevations(stage.points);
    const stats = computeElevationStats(fallbackPoints);
    return {
      ...stage,
      points: fallbackPoints,
      ...stats,
      elevationSource: 'fallback',
    };
  }
}

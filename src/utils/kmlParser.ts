import type {
  EventSummaryConfig,
  EventSummaryStageItem,
  RallyStage,
  TrackPoint,
} from '../types/studio';

const EARTH_RADIUS_KM = 6371;

export interface KmlRawCoord {
  lat: number;
  lon: number;
  ele?: number;
  timeMs?: number;
}

export interface KmlStageSegment {
  id: string;
  label: string;
  startTimeMs?: number;
  hasTimestamps: boolean;
  coords: KmlRawCoord[];
}

export interface ParsedKmlDocument {
  documentName: string | null;
  supportLocationName: string | null;
  supportLocationCoordsDms: string | null;
  stages: RallyStage[];
  eventSummary: EventSummaryConfig;
  kmlSegmentsByStageId?: Record<string, KmlStageSegment[]>;
}

export function formatDmsCoords(lat: number, lon: number): string {
  const formatPart = (val: number, posHem: string, negHem: string) => {
    const abs = Math.abs(val);
    const deg = Math.floor(abs);
    const minFloat = (abs - deg) * 60;
    const min = Math.floor(minFloat);
    const sec = ((minFloat - min) * 60).toFixed(1);
    const hem = val >= 0 ? posHem : negHem;
    return `${deg}°${String(min).padStart(2, '0')}'${sec.padStart(4, '0')}"${hem}`;
  };
  return `${formatPart(lat, 'N', 'S')} ${formatPart(lon, 'E', 'W')}`;
}

export function extractStageCodeAndName(
  rawName: string,
  fallbackIndex: number
): { code: string; label: string } {
  const trimmed = rawName.trim();
  const m = trimmed.match(
    /^(SS\s*\d+|PE\s*\d+|ES\s*\d+|E\s*\d+)(?:\s*\/\s*(?:SS\s*\d+|PE\s*\d+|ES\s*\d+|E\s*\d+))*\s*[—–\-:|]?\s*(.*)$/i
  );
  if (m) {
    const code = m[1].replace(/\s+/g, '').toUpperCase();
    const label = m[2].trim() || trimmed;
    return { code, label };
  }
  return {
    code: `SS${fallbackIndex + 1}`,
    label: trimmed || `Especial ${fallbackIndex + 1}`,
  };
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function isTransitStageName(name: string): boolean {
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return normalized.includes('deslocamento') || normalized.includes('apoio');
}

function stripHtmlToLines(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const withSeparators = trimmed
    .replace(/<br\s*\/?>/gi, ' ||| ')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, ' ||| ')
    .replace(/\r?\n/g, ' ||| ');

  const htmlDoc = new DOMParser().parseFromString(withSeparators, 'text/html');
  const plain = htmlDoc.body.textContent || '';

  return plain
    .split('|||')
    .map((segment) => segment.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((segment) => segment.length > 0);
}

function formatKmBrazil(rawNumber: string): string {
  const num = Number.parseFloat(rawNumber.replace(',', '.'));
  if (!Number.isFinite(num)) return rawNumber.replace('.', ',');
  // Preserve 1 decimal if clean, otherwise up to 2 without trailing extra zero unless .0
  const rounded = Math.round(num * 100) / 100;
  const str = Number.isInteger(rounded) ? rounded.toFixed(1) : String(rounded);
  return str.replace('.', ',');
}

function parseKmlStageDetails(
  rawDescription: string | null | undefined,
  distanceKm: number,
  isTransit: boolean
): {
  description: string;
  officialLengthLine: string;
  scheduleLine: string;
} {
  const lines = stripHtmlToLines(rawDescription);
  const rawTokens: string[] = [];

  for (const line of lines) {
    // Split pipe/bullet separated metadata items into clean tokens
    const subParts = line
      .split(/\s*[•|;]\s*/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    rawTokens.push(...subParts);
  }

  let extractedLength: string | null = null;
  const remainingTokens: string[] = [];

  const fullDistRegex =
    /(?:extens[aã]o(?:\s+oficial)?|dist[aâ]ncia(?:\s+oficial)?|comprimento|percurso|ext\.?|dist\.?)?\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*km\b/i;

  for (const token of rawTokens) {
    const match = token.match(fullDistRegex);
    if (match && !extractedLength) {
      extractedLength = `EXTENSÃO OFICIAL: ${formatKmBrazil(match[1])} km`;
      const leftover = token
        .replace(match[0], '')
        .replace(/^[\s\-–—•|:]+|[\s\-–—•|:]+$/g, '')
        .trim();
      if (leftover.length > 0) {
        remainingTokens.push(leftover);
      }
    } else {
      remainingTokens.push(token);
    }
  }

  const cleanedScheduleParts = remainingTokens
    .map((t) =>
      t
        .replace(/^(?:largadas?|hor[aá]rios?(?:\s+de\s+largada)?|passagens?)\s*:\s*/i, '')
        .trim()
    )
    .filter((t) => t.length > 0);

  const hasScheduleHints = cleanedScheduleParts.some((t) =>
    /\b\d{1,2}[:h]\d{2}\b|\bss\s*\d+|\bespecial\s*\d+|\bpe\s*\d+/i.test(t)
  );

  const scheduleJoined = cleanedScheduleParts.join(' • ');
  const scheduleLine = scheduleJoined
    ? hasScheduleHints
      ? `LARGADAS: ${scheduleJoined}`
      : scheduleJoined
    : '';

  const fallbackLength = !isTransit
    ? `EXTENSÃO OFICIAL: ${distanceKm.toFixed(1).replace('.', ',')} km`
    : '';

  return {
    description: lines.join(' • '),
    officialLengthLine: extractedLength || fallbackLength,
    scheduleLine,
  };
}

function compactStageCodesList(rawCodes: string[]): string {
  const unique = Array.from(
    new Set(rawCodes.map((c) => c.replace(/\s+/g, '').toUpperCase()).filter(Boolean))
  );
  if (unique.length <= 1) return unique[0] || '';
  const firstMatch = unique[0].match(/^([A-Z]+)(\d+)$/);
  if (!firstMatch) return unique.join('/');
  const prefix = firstMatch[1];
  const nums: string[] = [firstMatch[2]];
  for (let i = 1; i < unique.length; i++) {
    const m = unique[i].match(/^([A-Z]+)(\d+)$/);
    if (m && m[1] === prefix) {
      nums.push(m[2]);
    } else {
      return unique.join('/');
    }
  }
  return `${prefix}${nums.join('/')}`;
}

function extractClockTimesList(rawText: string): string[] {
  const found: string[] = [];
  const regex = /\b(\d{1,2})\s*[:h]\s*(\d{2})\s*h?\b/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawText)) !== null) {
    const hh = Number.parseInt(match[1], 10);
    const mm = Number.parseInt(match[2], 10);
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      const formatted = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      if (!found.includes(formatted)) {
        found.push(formatted);
      }
    }
  }
  return found;
}

export function recalculateEventSummaryTotals(
  stages: EventSummaryStageItem[]
): { totalStagesCount: number; totalTimedKm: number } {
  const totalStagesCount = stages.reduce(
    (sum, item) => sum + Math.max(1, Math.round(item.passCount || 1)),
    0
  );
  const rawKm = stages.reduce(
    (sum, item) =>
      sum + Math.max(0, Number(item.distanceKm) || 0) * Math.max(1, Math.round(item.passCount || 1)),
    0
  );
  return {
    totalStagesCount,
    totalTimedKm: Number(rawKm.toFixed(1)),
  };
}

export function buildEventSummaryFromStages(
  eventName: string | null | undefined,
  stages: RallyStage[]
): EventSummaryConfig {
  const timedStages = stages.filter((s) => !s.isIgnoredByDefault);
  const sourceStages = timedStages.length > 0 ? timedStages : stages;

  const items: EventSummaryStageItem[] = sourceStages.map((st, idx) => {
    const trimmedName = st.customName.trim();
    const prefixMatch = trimmedName.match(
      /^((?:SS|PE|ES|E)\s*\d+(?:\s*\/\s*(?:SS|PE|ES|E)\s*\d+)*)\s*[—–\-:|]?\s*(.*)$/i
    );
    const nameCodes = prefixMatch
      ? prefixMatch[1]
          .split('/')
          .map((c) => c.replace(/\s+/g, '').toUpperCase())
          .filter(Boolean)
      : [];

    const descSource = [st.description, st.scheduleLine].filter(Boolean).join(' ');
    const descCodesMatches = descSource.match(/\b(?:SS|PE|ES)\s*\d+\b/gi) || [];
    const descCodes = descCodesMatches.map((c) => c.replace(/\s+/g, '').toUpperCase());

    const mergedCodes =
      nameCodes.length > 1
        ? nameCodes
        : descCodes.length > nameCodes.length
        ? descCodes
        : nameCodes.length > 0
        ? nameCodes
        : [`SS${idx + 1}`];

    const codeLabel = compactStageCodesList(mergedCodes) || `SS${idx + 1}`;
    const cleanName =
      (prefixMatch?.[2] || '').trim() ||
      extractStageCodeAndName(trimmedName, idx).label ||
      trimmedName ||
      `Especial ${idx + 1}`;

    const timesList = extractClockTimesList(descSource);
    const timesText = timesList.join(' • ');

    // Prefer explicit km parsed into officialLengthLine if valid, otherwise calculated km
    const lenMatch = (st.officialLengthLine || '').match(/(\d+(?:[.,]\d+)?)\s*km/i);
    const parsedKm = lenMatch ? Number.parseFloat(lenMatch[1].replace(',', '.')) : NaN;
    const distanceKm =
      Number.isFinite(parsedKm) && parsedKm > 0
        ? Number(parsedKm.toFixed(1))
        : Number((st.distanceKm || 0).toFixed(1));

    const passCount = Math.max(1, nameCodes.length, descCodes.length, timesList.length);

    return {
      id: `sum-${st.id}`,
      stageId: st.id,
      codeLabel,
      name: cleanName,
      distanceKm,
      timesText,
      passCount,
    };
  });

  const totals = recalculateEventSummaryTotals(items);
  return {
    eventName: (eventName || '').trim() || 'CAMPEONATO DE RALLY',
    badgeLabel: 'CRONOGRAMA & ESPECIAIS',
    showMiniTracks: true,
    stages: items,
    totalStagesCount: totals.totalStagesCount,
    totalTimedKm: totals.totalTimedKm,
  };
}

function extractDocumentName(doc: Document): string | null {
  const docEl = doc.getElementsByTagName('Document')[0];
  if (docEl) {
    const directName = Array.from(docEl.children).find((el) => el.localName === 'name');
    const text = directName?.textContent?.trim();
    if (text) return text;
  }

  const folderEl = doc.getElementsByTagName('Folder')[0];
  if (folderEl) {
    const folderName = Array.from(folderEl.children).find((el) => el.localName === 'name');
    const text = folderName?.textContent?.trim();
    if (text) return text;
  }

  return null;
}

function detectSupportLocation(placemarks: Element[]): {
  name: string | null;
  coordsDms: string | null;
} {
  let fallbackMatch: { name: string; coordsDms: string | null } | null = null;

  for (const pm of placemarks) {
    const nameEl =
      Array.from(pm.children).find((el) => el.localName === 'name') ||
      pm.getElementsByTagName('name')[0];
    const name = nameEl?.textContent?.trim();
    if (!name) continue;

    const norm = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    const pointEl = pm.getElementsByTagName('Point')[0];
    const coordEl =
      pointEl?.getElementsByTagName('coordinates')[0] ||
      pm.getElementsByTagName('coordinates')[0];
    let coordsDms: string | null = null;
    if (coordEl?.textContent) {
      const pts = parseCoordinateBlock(coordEl.textContent);
      if (pts.length > 0) {
        coordsDms = formatDmsCoords(pts[0].lat, pts[0].lon);
      }
    }

    const isServicePark =
      norm.includes('parque') ||
      norm.includes('servico') ||
      norm.includes('service') ||
      norm.includes('assistencia') ||
      norm.includes('paddock') ||
      norm.includes('shakedown');

    if (isServicePark) {
      return { name, coordsDms };
    }

    if (!fallbackMatch && norm.includes('apoio') && !norm.includes('deslocamento')) {
      fallbackMatch = { name, coordsDms };
    }
  }

  return fallbackMatch || { name: null, coordsDms: null };
}

function parseCoordinateBlock(raw: string): Array<{ lat: number; lon: number; ele?: number }> {
  const tokens = raw.trim().split(/\s+/);
  const pts: Array<{ lat: number; lon: number; ele?: number }> = [];
  for (const token of tokens) {
    const parts = token.split(',');
    if (parts.length < 2) continue;
    const lon = Number.parseFloat(parts[0]);
    const lat = Number.parseFloat(parts[1]);
    const ele = parts.length >= 3 ? Number.parseFloat(parts[2]) : undefined;
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      pts.push({
        lat,
        lon,
        ele: ele !== undefined && Number.isFinite(ele) ? ele : undefined,
      });
    }
  }
  return pts;
}

function downsamplePoints(
  pts: Array<{ lat: number; lon: number; ele?: number }>,
  maxPoints = 360
): Array<{ lat: number; lon: number; ele?: number }> {
  if (pts.length <= maxPoints) return pts;
  const result: Array<{ lat: number; lon: number; ele?: number }> = [];
  const step = (pts.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.round(i * step);
    result.push(pts[idx]);
  }
  return result;
}

function buildTrackPoints(rawPts: Array<{ lat: number; lon: number; ele?: number }>): {
  points: TrackPoint[];
  distanceKm: number;
} {
  const sampled = downsamplePoints(rawPts, 360);
  const points: TrackPoint[] = [];
  let cumulativeKm = 0;
  for (let i = 0; i < sampled.length; i++) {
    const cur = sampled[i];
    if (i > 0) {
      const prev = sampled[i - 1];
      cumulativeKm += haversineKm(prev.lat, prev.lon, cur.lat, cur.lon);
    }
    points.push({
      lat: cur.lat,
      lon: cur.lon,
      ele: cur.ele,
      distKm: cumulativeKm,
    });
  }
  return { points, distanceKm: cumulativeKm };
}

export function parseKmlDocument(kmlText: string): ParsedKmlDocument {
  const cleanedRaw = kmlText.replace(/^\uFEFF/, '').trim();
  const parser = new DOMParser();
  let doc = parser.parseFromString(cleanedRaw, 'application/xml');
  if (doc.querySelector('parsererror')) {
    const sanitized = cleanedRaw.replace(
      /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/gi,
      '&amp;'
    );
    doc = parser.parseFromString(sanitized, 'application/xml');
  }
  const parserError = doc.querySelector('parsererror');
  if (parserError) {
    throw new Error('Arquivo KML inválido ou mal formatado.');
  }

  const documentName = extractDocumentName(doc);
  const placemarks = Array.from(doc.getElementsByTagName('Placemark'));
  const supportInfo = detectSupportLocation(placemarks);
  const stages: RallyStage[] = [];
  const kmlSegmentsByStageId: Record<string, KmlStageSegment[]> = {};

  placemarks.forEach((placemark, idx) => {
    const nameEl =
      Array.from(placemark.children).find((el) => el.localName === 'name') ||
      placemark.getElementsByTagName('name')[0];
    const name = nameEl?.textContent?.trim() || `Especial ${idx + 1}`;

    const descEl =
      Array.from(placemark.children).find((el) => el.localName === 'description') ||
      placemark.getElementsByTagName('description')[0];
    const rawDescriptionText = descEl?.textContent || '';

    const placemarkBeginEl = placemark.getElementsByTagNameNS('*', 'begin')[0];
    const placemarkWhenEl = placemark.getElementsByTagNameNS('*', 'when')[0];
    const placemarkStartMsRaw = placemarkBeginEl?.textContent || placemarkWhenEl?.textContent;
    const placemarkStartMs =
      placemarkStartMsRaw && Number.isFinite(Date.parse(placemarkStartMsRaw.trim()))
        ? Date.parse(placemarkStartMsRaw.trim())
        : undefined;

    const rawCoordinates: KmlRawCoord[] = [];
    const segments: KmlStageSegment[] = [];

    // 1) Standard KML LineString segments
    const lineStrings = Array.from(placemark.getElementsByTagName('LineString'));
    lineStrings.forEach((ls, lsIdx) => {
      const coordsEl = ls.getElementsByTagName('coordinates')[0];
      if (!coordsEl?.textContent) return;
      const parsedCoords = parseCoordinateBlock(coordsEl.textContent);
      if (parsedCoords.length >= 2) {
        rawCoordinates.push(...parsedCoords);
        segments.push({
          id: `kml-ls-${idx}-${lsIdx + 1}`,
          label: lineStrings.length > 1 ? `Passada ${lsIdx + 1}` : name,
          startTimeMs: lsIdx === 0 ? placemarkStartMs : undefined,
          hasTimestamps: false,
          coords: parsedCoords,
        });
      }
    });

    // 2) gx:Track elements (Google Earth / GPS logger tracks with <when> + <gx:coord>)
    const gxTracks = Array.from(placemark.getElementsByTagNameNS('*', 'Track'));
    if (gxTracks.length > 0) {
      gxTracks.forEach((trackEl, trIdx) => {
        const whenEls = Array.from(trackEl.getElementsByTagNameNS('*', 'when'));
        const coordEls = Array.from(trackEl.getElementsByTagNameNS('*', 'coord'));
        const trackCoords: KmlRawCoord[] = [];
        let validTimeCount = 0;

        for (let i = 0; i < coordEls.length; i++) {
          const parts = (coordEls[i].textContent || '').trim().split(/\s+/);
          if (parts.length < 2) continue;
          const lon = Number.parseFloat(parts[0]);
          const lat = Number.parseFloat(parts[1]);
          const ele = parts.length >= 3 ? Number.parseFloat(parts[2]) : undefined;
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          const whenStr = whenEls[i]?.textContent?.trim();
          const parsedMs = whenStr ? Date.parse(whenStr) : NaN;
          const timeMs = Number.isFinite(parsedMs) ? parsedMs : undefined;
          if (timeMs !== undefined) validTimeCount++;
          trackCoords.push({
            lat,
            lon,
            ele: ele !== undefined && Number.isFinite(ele) ? ele : undefined,
            timeMs,
          });
        }

        if (trackCoords.length >= 2) {
          if (rawCoordinates.length === 0 || lineStrings.length === 0) {
            rawCoordinates.push(...trackCoords);
          }
          const firstValidTime = trackCoords.find((c) => c.timeMs !== undefined)?.timeMs;
          const lastValidTime = [...trackCoords].reverse().find((c) => c.timeMs !== undefined)?.timeMs;
          const hasTimestamps =
            validTimeCount >= 2 &&
            firstValidTime !== undefined &&
            lastValidTime !== undefined &&
            lastValidTime - firstValidTime >= 1000;
          segments.push({
            id: `kml-gx-${idx}-${trIdx + 1}`,
            label: gxTracks.length > 1 ? `Passada ${trIdx + 1}` : name,
            startTimeMs: firstValidTime ?? placemarkStartMs,
            hasTimestamps,
            coords: trackCoords,
          });
        }
      });
    } else if (rawCoordinates.length === 0) {
      // Fallback: loose gx:coord tags directly inside Placemark
      const whenEls = Array.from(placemark.getElementsByTagNameNS('*', 'when'));
      const gxCoords = Array.from(placemark.getElementsByTagNameNS('*', 'coord'));
      const looseCoords: KmlRawCoord[] = [];
      let validTimeCount = 0;
      gxCoords.forEach((gc, i) => {
        const parts = (gc.textContent || '').trim().split(/\s+/);
        if (parts.length >= 2) {
          const lon = Number.parseFloat(parts[0]);
          const lat = Number.parseFloat(parts[1]);
          const ele = parts.length >= 3 ? Number.parseFloat(parts[2]) : undefined;
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            const whenStr = whenEls[i]?.textContent?.trim();
            const parsedMs = whenStr ? Date.parse(whenStr) : NaN;
            const timeMs = Number.isFinite(parsedMs) ? parsedMs : undefined;
            if (timeMs !== undefined) validTimeCount++;
            looseCoords.push({
              lat,
              lon,
              ele: ele !== undefined && Number.isFinite(ele) ? ele : undefined,
              timeMs,
            });
          }
        }
      });
      if (looseCoords.length >= 2) {
        rawCoordinates.push(...looseCoords);
        const firstValidTime = looseCoords.find((c) => c.timeMs !== undefined)?.timeMs;
        const lastValidTime = [...looseCoords].reverse().find((c) => c.timeMs !== undefined)?.timeMs;
        const hasTimestamps =
          validTimeCount >= 2 &&
          firstValidTime !== undefined &&
          lastValidTime !== undefined &&
          lastValidTime - firstValidTime >= 1000;
        segments.push({
          id: `kml-loose-${idx}-1`,
          label: name,
          startTimeMs: firstValidTime ?? placemarkStartMs,
          hasTimestamps,
          coords: looseCoords,
        });
      }
    }

    if (rawCoordinates.length < 2) return;

    const { points, distanceKm } = buildTrackPoints(rawCoordinates);
    if (points.length < 2 || distanceKm < 0.02) return;

    const kmlElevations = points
      .map((p) => p.ele)
      .filter((e): e is number => e !== undefined && e !== 0);
    const hasKmlEle = kmlElevations.length >= Math.floor(points.length * 0.5);

    let minElevation: number | null = null;
    let maxElevation: number | null = null;
    let elevationGain: number | null = null;

    if (hasKmlEle) {
      minElevation = Math.round(Math.min(...kmlElevations));
      maxElevation = Math.round(Math.max(...kmlElevations));
      let gain = 0;
      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1].ele;
        const curr = points[i].ele;
        if (prev !== undefined && curr !== undefined && curr > prev) {
          gain += curr - prev;
        }
      }
      elevationGain = Math.round(gain);
    }

    const isIgnoredByDefault = isTransitStageName(name);
    const { description, officialLengthLine, scheduleLine } = parseKmlStageDetails(
      rawDescriptionText,
      distanceKm,
      isIgnoredByDefault
    );

    const stageId = `stage-${idx}-${name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}`;
    if (segments.length > 0) {
      kmlSegmentsByStageId[stageId] = segments;
    }

    stages.push({
      id: stageId,
      name,
      customName: name,
      description,
      officialLengthLine,
      scheduleLine,
      isIgnoredByDefault,
      points,
      distanceKm,
      minElevation,
      maxElevation,
      elevationGain,
      elevationSource: hasKmlEle ? 'kml' : 'loading',
    });
  });

  if (stages.length === 0) {
    throw new Error('Nenhum traçado (LineString) encontrado no arquivo KML.');
  }

  const firstStagePt = stages.find((s) => !s.isIgnoredByDefault)?.points[0] || stages[0]?.points[0];
  const fallbackDms = firstStagePt ? formatDmsCoords(firstStagePt.lat, firstStagePt.lon) : null;
  const eventSummary = buildEventSummaryFromStages(documentName, stages);

  return {
    documentName,
    supportLocationName: supportInfo.name,
    supportLocationCoordsDms: supportInfo.coordsDms || fallbackDms,
    stages,
    eventSummary,
    kmlSegmentsByStageId,
  };
}

export function parseKmlContent(kmlText: string): RallyStage[] {
  return parseKmlDocument(kmlText).stages;
}

export function parseOfficialTimeToHours(timeStr: string): number | null {
  const cleaned = timeStr.trim().replace(',', '.');
  if (!cleaned) return null;

  const parts = cleaned.split(':').map((p) => Number.parseFloat(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;

  let totalSeconds = 0;
  if (parts.length === 3) {
    totalSeconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
  } else if (parts.length === 2) {
    totalSeconds = parts[0] * 60 + parts[1];
  } else if (parts.length === 1) {
    totalSeconds = parts[0];
  } else {
    return null;
  }

  if (totalSeconds <= 0) return null;
  return totalSeconds / 3600;
}

export function calculateAvgSpeedKmh(distanceKm: number, officialTime: string): number | null {
  const hours = parseOfficialTimeToHours(officialTime);
  if (!hours || distanceKm <= 0) return null;
  return distanceKm / hours;
}

// Pre-loaded sample KML with 3 technical special stages in Serra Gaúcha + 2 transit/support legs
export const SAMPLE_RALLY_KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>RALLY DA SERRA GAÚCHA</name>
    <Placemark>
      <name>Deslocamento Parque de Apoio → SS1</name>
      <LineString>
        <coordinates>
          -51.5192,-29.1672,620 -51.5110,-29.1605,605 -51.5035,-29.1520,590 -51.4960,-29.1445,575
        </coordinates>
      </LineString>
    </Placemark>
    <Placemark>
      <name>SS1 — Vale dos Vinhedos</name>
      <description><![CDATA[SS1 09:15h • SS4 13:10h • SS6 16:05h]]></description>
      <LineString>
        <coordinates>
          -51.4960,-29.1445 -51.4922,-29.1418 -51.4875,-29.1432 -51.4840,-29.1390
          -51.4802,-29.1362 -51.4828,-29.1318 -51.4785,-29.1282 -51.4730,-29.1296
          -51.4692,-29.1255 -51.4648,-29.1230 -51.4612,-29.1268 -51.4568,-29.1242
          -51.4525,-29.1195 -51.4555,-29.1150 -51.4510,-29.1112 -51.4460,-29.1095
          -51.4418,-29.1128 -51.4375,-29.1092 -51.4330,-29.1045 -51.4295,-29.1008
        </coordinates>
      </LineString>
    </Placemark>
    <Placemark>
      <name>SS2 — Serra das Antas Hairpins</name>
      <description><![CDATA[SS2 11:30h • SS5 14:45h]]></description>
      <LineString>
        <coordinates>
          -51.4295,-29.1008 -51.4250,-29.0972 -51.4288,-29.0935 -51.4220,-29.0905
          -51.4182,-29.0942 -51.4135,-29.0910 -51.4170,-29.0865 -51.4105,-29.0835
          -51.4060,-29.0868 -51.4018,-29.0825 -51.3972,-29.0788 -51.4015,-29.0748
          -51.3955,-29.0715 -51.3905,-29.0680 -51.3862,-29.0718 -51.3812,-29.0682
          -51.3775,-29.0635
        </coordinates>
      </LineString>
    </Placemark>
    <Placemark>
      <name>Apoio Técnico — Reabastecimento</name>
      <LineString>
        <coordinates>
          -51.3775,-29.0635 -51.3820,-29.0590 -51.3885,-29.0565 -51.3950,-29.0540
        </coordinates>
      </LineString>
    </Placemark>
    <Placemark>
      <name>SS3 — Power Stage Monte Belo</name>
      <description><![CDATA[SS3 14:40h • Power Stage Pontuação Extra]]></description>
      <LineString>
        <coordinates>
          -51.3950,-29.0540 -51.4005,-29.0512 -51.4058,-29.0548 -51.4112,-29.0510
          -51.4150,-29.0465 -51.4215,-29.0488 -51.4265,-29.0445 -51.4302,-29.0398
          -51.4368,-29.0422 -51.4425,-29.0380 -51.4468,-29.0332 -51.4525,-29.0355
          -51.4580,-29.0308 -51.4635,-29.0265
        </coordinates>
      </LineString>
    </Placemark>
  </Document>
</kml>
`;

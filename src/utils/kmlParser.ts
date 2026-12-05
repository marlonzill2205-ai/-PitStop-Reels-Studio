import type {
  EventSummaryConfig,
  EventSummaryStageItem,
  RallyStage,
  TrackPoint,
} from '../types/studio';

const EARTH_RADIUS_KM = 6371;

export interface ParsedKmlDocument {
  documentName: string | null;
  supportLocationName: string | null;
  supportLocationCoordsDms: string | null;
  stages: RallyStage[];
  eventSummary: EventSummaryConfig;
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

  placemarks.forEach((placemark, idx) => {
    const nameEl =
      Array.from(placemark.children).find((el) => el.localName === 'name') ||
      placemark.getElementsByTagName('name')[0];
    const name = nameEl?.textContent?.trim() || `Especial ${idx + 1}`;

    const descEl =
      Array.from(placemark.children).find((el) => el.localName === 'description') ||
      placemark.getElementsByTagName('description')[0];
    const rawDescriptionText = descEl?.textContent || '';

    const rawCoordinates: Array<{ lat: number; lon: number; ele?: number }> = [];

    // Standard KML LineString coordinates
    const lineStrings = Array.from(placemark.getElementsByTagName('LineString'));
    for (const ls of lineStrings) {
      const coordsEl = ls.getElementsByTagName('coordinates')[0];
      if (coordsEl?.textContent) {
        rawCoordinates.push(...parseCoordinateBlock(coordsEl.textContent));
      }
    }

    // Fallback: gx:Track (Google Earth GPS extensions)
    if (rawCoordinates.length === 0) {
      const gxCoords = Array.from(placemark.getElementsByTagNameNS('*', 'coord'));
      for (const gc of gxCoords) {
        const parts = (gc.textContent || '').trim().split(/\s+/);
        if (parts.length >= 2) {
          const lon = Number.parseFloat(parts[0]);
          const lat = Number.parseFloat(parts[1]);
          const ele = parts.length >= 3 ? Number.parseFloat(parts[2]) : undefined;
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            rawCoordinates.push({
              lat,
              lon,
              ele: ele !== undefined && Number.isFinite(ele) ? ele : undefined,
            });
          }
        }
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

    stages.push({
      id: `stage-${idx}-${name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}`,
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

export interface SuggestedTestTrack {
  id: 'integracao-gfmix' | 'integracao-sicredi';
  eventTitle: string;
  eventSubtitle: string;
  label: string;
  shortTitle: string;
  stageName: string;
  distanceLabel: string;
  scheduleSummary: string;
  coordinates: string;
}

export const SUGGESTED_TEST_TRACKS: SuggestedTestTrack[] = [
  {
    id: 'integracao-gfmix',
    eventTitle: '3º RALLY INTEGRAÇÃO',
    eventSubtitle: 'Etapa Oficial · Erechim / RS',
    label: '3º Rally Integração — SS1/SS3/SS5: GF MIX Concreto Usinado (9,6 km)',
    shortTitle: 'SS1/SS3/SS5: GF MIX Concreto Usinado',
    stageName: 'SS1/SS3/SS5: GF MIX Concreto Usinado',
    distanceLabel: '9,6 km',
    scheduleSummary: 'SS1 - 11:45h | SS3 - 13:40h | SS5 - 15:35h',
    coordinates:
      '-52.3603822,-27.5870201 -52.3592986,-27.5876881 -52.3580353,-27.5890717 -52.3563991,-27.5907357 -52.3546074,-27.5920764 -52.3530625,-27.5929988 -52.351186,-27.5931822 -52.3496204,-27.5945447 -52.3476517,-27.5959995 -52.3462502,-27.5978664 -52.3452524,-27.599112 -52.3436806,-27.598494 -52.341272,-27.5986366 -52.340071,-27.5980528 -52.3378179,-27.5984046 -52.3356132,-27.5989893 -52.3351304,-27.6004108 -52.3337785,-27.6017799 -52.3314718,-27.6030634 -52.3308116,-27.6047621 -52.3317235,-27.6062928 -52.334041,-27.6078044 -52.3349958,-27.6095347 -52.3357576,-27.6117118 -52.3373455,-27.6131854 -52.3373991,-27.6151058 -52.3363976,-27.6171843 -52.3359148,-27.6192091 -52.3377817,-27.6191141 -52.34026,-27.6195514 -52.3413758,-27.6200742 -52.3418264,-27.6184677 -52.3430173,-27.6165664 -52.3458712,-27.6154066 -52.3491542,-27.6153781 -52.3521583,-27.6156728 -52.3547741,-27.6159702 -52.3577997,-27.6161223 -52.3601815,-27.6166356 -52.3629495,-27.6177574 -52.3642477,-27.619383 -52.365217,-27.6217287 -52.3655657,-27.6222373',
  },
  {
    id: 'integracao-sicredi',
    eventTitle: '3º RALLY INTEGRAÇÃO',
    eventSubtitle: 'Etapa Oficial · Erechim / RS',
    label: '3º Rally Integração — SS2/SS4/SS6: SICREDI (17,9 km)',
    shortTitle: 'SS2/SS4/SS6: SICREDI',
    stageName: 'SS2/SS4/SS6: SICREDI',
    distanceLabel: '17,9 km',
    scheduleSummary: 'SS2 - 12:05h | SS4 - 14:00h | SS6 - 15:55h',
    coordinates:
      '-52.370883,-27.6332829 -52.3695428,-27.6337151 -52.3682125,-27.634176 -52.3675416,-27.6356474 -52.3659752,-27.6372798 -52.3639712,-27.6385217 -52.3630324,-27.6394032 -52.3629925,-27.6419788 -52.3629173,-27.6441315 -52.3631319,-27.6459705 -52.362161,-27.6474864 -52.3616245,-27.649677 -52.3606053,-27.6515254 -52.3590577,-27.6534423 -52.3585905,-27.6564523 -52.3580463,-27.6584492 -52.3601062,-27.6585252 -52.3621018,-27.657841 -52.3647196,-27.6573279 -52.3656316,-27.6579171 -52.365535,-27.6625544 -52.3654707,-27.6706502 -52.3675199,-27.6694055 -52.3705561,-27.6690824 -52.3729808,-27.6698806 -52.3754626,-27.6707888 -52.3784238,-27.6710358 -52.3808914,-27.6711498 -52.3822003,-27.6698956 -52.3839598,-27.6697246 -52.3856443,-27.6709788 -52.3880368,-27.6714634 -52.3900431,-27.6728031 -52.3919099,-27.6740383 -52.3934763,-27.6756156 -52.3948972,-27.6771224 -52.3966245,-27.6772459 -52.3991136,-27.6765618 -52.4011306,-27.6754977 -52.4028544,-27.674055 -52.404174,-27.6724493 -52.4064593,-27.6705204 -52.4083046,-27.6691902 -52.4101178,-27.6674798 -52.4100175,-27.6666761 -52.4093217,-27.665763 -52.4092788,-27.6636154 -52.4077124,-27.6624276 -52.4056846,-27.6618575 -52.4029488,-27.6624181 -52.4011571,-27.6617149 -52.3994726,-27.6610213 -52.3974127,-27.6606792 -52.3950845,-27.6606126 -52.3931426,-27.6612683 -52.39119,-27.6612113 -52.3898811,-27.6600425 -52.3881001,-27.6597004 -52.3878962,-27.658332 -52.3861367,-27.6574292 -52.3842806,-27.6569255 -52.383594,-27.6560418 -52.3822207,-27.6548159 -52.3806113,-27.6546353 -52.3781544,-27.655348 -52.3765048,-27.6562255 -52.3749008,-27.6565486 -52.3735114,-27.6563015 -52.3733934,-27.6551659 -52.3733129,-27.6532937 -52.3729374,-27.6515736 -52.3731469,-27.6490889 -52.374724,-27.648091 -52.375239,-27.6469695 -52.3741554,-27.6461522 -52.3741983,-27.6451353 -52.3744558,-27.6435196 -52.3744343,-27.6423316 -52.3734366,-27.6414097 -52.37334,-27.6399745 -52.3733507,-27.6396133',
  },
];

export const RALLY_INTEGRACAO_TEST_KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>3º RALLY INTEGRAÇÃO</name>
    ${SUGGESTED_TEST_TRACKS.map(
      (track) => `<Placemark>
      <name>${track.stageName}</name>
      <description><![CDATA[Extensão Oficial: ${track.distanceLabel} | ${track.scheduleSummary}]]></description>
      <LineString>
        <coordinates>${track.coordinates}</coordinates>
      </LineString>
    </Placemark>`
    ).join('\n    ')}
  </Document>
</kml>
`;


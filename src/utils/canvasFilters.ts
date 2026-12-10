import type { VisualFilterId } from '../types/studio';

export interface VisualFilterDefinition {
  id: VisualFilterId;
  name: string;
  shortName: string;
  cssPreviewFilter: string;
  tintOverlay?: string;
}

export const VISUAL_FILTERS: VisualFilterDefinition[] = [
  {
    id: 'original',
    name: 'Original',
    shortName: 'Original',
    cssPreviewFilter: 'none',
  },
  {
    id: 'hdr-parabrisa',
    name: 'HDR Para-brisa (Onboard GoPro)',
    shortName: 'HDR Para-brisa',
    cssPreviewFilter: 'brightness(1.08) contrast(0.94) saturate(1.22)',
    tintOverlay:
      'linear-gradient(180deg, rgba(15, 23, 42, 0.22) 0%, rgba(255, 255, 255, 0) 50%, rgba(255, 255, 255, 0.10) 100%)',
  },
  {
    id: 'wrc-dust',
    name: 'WRC Poeira & Terra',
    shortName: 'WRC Poeira',
    cssPreviewFilter: 'contrast(1.18) saturate(1.28) sepia(0.24)',
    tintOverlay: 'rgba(245, 158, 11, 0.16)',
  },
  {
    id: 'asfalto-noturno',
    name: 'Asfalto Noturno',
    shortName: 'Noturno',
    cssPreviewFilter: 'contrast(1.22) brightness(0.90) saturate(0.86) hue-rotate(195deg)',
    tintOverlay: 'rgba(29, 78, 216, 0.22)',
  },
  {
    id: 'grupo-b-80s',
    name: 'Grupo B Vintage 80s',
    shortName: 'Grupo B 80s',
    cssPreviewFilter: 'sepia(0.42) contrast(0.94) brightness(1.04) saturate(0.9)',
    tintOverlay: 'rgba(217, 119, 6, 0.14)',
  },
  {
    id: 'color-splash',
    name: 'P&B + Pista Colorida',
    shortName: 'Color Splash',
    cssPreviewFilter: 'grayscale(1) contrast(1.32)',
  },
  {
    id: 'hdr-adrenalina',
    name: 'HDR Adrenalina',
    shortName: 'HDR',
    cssPreviewFilter: 'contrast(1.28) saturate(1.55) brightness(1.03)',
  },
  {
    id: 'golden-hour',
    name: 'Golden Hour',
    shortName: 'Golden Hour',
    cssPreviewFilter: 'saturate(1.25) sepia(0.26) contrast(1.08)',
    tintOverlay: 'rgba(251, 146, 60, 0.22)',
  },
  {
    id: 'teal-orange',
    name: 'Cinematic Teal & Orange',
    shortName: 'Teal & Orange',
    cssPreviewFilter: 'contrast(1.22) saturate(1.25)',
    tintOverlay: 'linear-gradient(135deg, rgba(13,148,136,0.28), rgba(234,88,12,0.28))',
  },
  {
    id: 'noir',
    name: 'Noir Alto Contraste',
    shortName: 'Noir P&B',
    cssPreviewFilter: 'grayscale(1) contrast(1.52) brightness(0.92)',
  },
  {
    id: 'serra-neblina',
    name: 'Serra & Neblina',
    shortName: 'Neblina Fria',
    cssPreviewFilter: 'saturate(0.75) contrast(0.90) brightness(1.06)',
    tintOverlay: 'rgba(20, 184, 166, 0.14)',
  },
];

export function buildMediaCssFilter(
  filterId: VisualFilterId,
  intensity: number,
  brightness: number,
  contrast: number,
  saturation = 1
): string {
  const i = Math.max(0, Math.min(1, intensity));
  let b = brightness;
  let c = contrast;
  let sat = Math.max(0.2, Math.min(2, saturation));
  let gray = 0;
  let sep = 0;
  let hue = 0;

  if (i > 0.001) {
    switch (filterId) {
      case 'hdr-parabrisa':
        // Lift dark dashboard/cabin shadows while softening blown-out windshield contrast & boosting track color
        b += 0.08 * i;
        c -= 0.08 * i;
        sat += 0.22 * i;
        break;
      case 'wrc-dust':
        c += 0.18 * i;
        sat += 0.28 * i;
        sep += 0.24 * i;
        hue -= 6 * i;
        break;
      case 'asfalto-noturno':
        b -= 0.08 * i;
        c += 0.22 * i;
        sat -= 0.14 * i;
        hue += 195 * i;
        break;
      case 'grupo-b-80s':
        c -= 0.06 * i;
        b += 0.04 * i;
        sep += 0.38 * i;
        sat -= 0.1 * i;
        break;
      case 'color-splash':
        gray = 1 * i;
        c += 0.30 * i;
        break;
      case 'hdr-adrenalina':
        c += 0.30 * i;
        sat += 0.58 * i;
        b += 0.03 * i;
        break;
      case 'golden-hour':
        sat += 0.25 * i;
        c += 0.08 * i;
        sep += 0.24 * i;
        hue -= 8 * i;
        break;
      case 'teal-orange':
        c += 0.22 * i;
        sat += 0.25 * i;
        break;
      case 'noir':
        gray = 1 * i;
        c += 0.52 * i;
        b -= 0.06 * i;
        break;
      case 'serra-neblina':
        sat -= 0.26 * i;
        c -= 0.10 * i;
        b += 0.06 * i;
        hue += 12 * i;
        break;
      case 'original':
      default:
        break;
    }
  }

  const parts = [
    `brightness(${Math.max(0.2, b).toFixed(3)})`,
    `contrast(${Math.max(0.2, c).toFixed(3)})`,
  ];
  if (Math.abs(sat - 1) > 0.01) parts.push(`saturate(${Math.max(0, sat).toFixed(3)})`);
  if (gray > 0.01) parts.push(`grayscale(${gray.toFixed(3)})`);
  if (sep > 0.01) parts.push(`sepia(${sep.toFixed(3)})`);
  if (Math.abs(hue) > 0.5) parts.push(`hue-rotate(${hue.toFixed(1)}deg)`);
  return parts.join(' ');
}

export function applyCanvasTemperatureGrade(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  temperature = 0
) {
  const temp = Math.max(-1, Math.min(1, Number(temperature || 0)));
  if (Math.abs(temp) < 0.015) return;

  ctx.save();
  if (temp > 0) {
    // Warm (Quente): subtle amber/golden midtone balance + gentle warm highlight tint
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = `rgba(255, 148, 52, ${(temp * 0.34).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle = `rgba(255, 165, 65, ${(temp * 0.14).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  } else {
    // Cool (Frio): crisp cyan/blue tint for asphalt/mist look
    const cool = Math.abs(temp);
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = `rgba(56, 152, 255, ${(cool * 0.34).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle = `rgba(80, 175, 255, ${(cool * 0.14).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

export function applyCanvasColorGrade(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  filterId: VisualFilterId,
  intensity: number
) {
  const i = Math.max(0, Math.min(1, intensity));
  if (i <= 0.005 || filterId === 'original') return;

  ctx.save();

  switch (filterId) {
    case 'hdr-parabrisa': {
      // Top windshield highlight recovery (preserve bright sky/gravel texture)
      const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.65);
      skyGrad.addColorStop(0, `rgba(15, 23, 42, ${(0.24 * i).toFixed(3)})`);
      skyGrad.addColorStop(0.55, `rgba(30, 41, 59, ${(0.12 * i).toFixed(3)})`);
      skyGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, h * 0.65);

      // Lower cabin shadow lift (keeps steering wheel, rollcage & hands detailed)
      const cabinGrad = ctx.createLinearGradient(0, h * 0.42, 0, h);
      cabinGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      cabinGrad.addColorStop(1, `rgba(48, 54, 66, ${(0.26 * i).toFixed(3)})`);
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = cabinGrad;
      ctx.fillRect(0, h * 0.42, w, h * 0.58);

      // Gentle local midtone clarity
      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = `rgba(226, 232, 240, ${(0.12 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'wrc-dust': {
      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = `rgba(245, 158, 11, ${(0.34 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = 'overlay';
      ctx.fillStyle = `rgba(180, 83, 9, ${(0.18 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'asfalto-noturno': {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgba(15, 23, 42, ${(0.36 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = 'color';
      ctx.fillStyle = `rgba(30, 64, 175, ${(0.28 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = `rgba(56, 189, 248, ${(0.14 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'grupo-b-80s': {
      // Lifted warm analog blacks
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(45, 28, 18, ${(0.24 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = `rgba(217, 119, 6, ${(0.24 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'color-splash': {
      // Enforce true B&W even if browser ignores ctx.filter grayscale
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = `rgba(128, 128, 128, ${i.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.16 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'hdr-adrenalina': {
      ctx.globalCompositeOperation = 'overlay';
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.10 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = `rgba(220, 38, 38, ${(0.10 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'golden-hour': {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, `rgba(251, 146, 60, ${(0.38 * i).toFixed(3)})`);
      grad.addColorStop(1, `rgba(245, 158, 11, ${(0.22 * i).toFixed(3)})`);
      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(234, 88, 12, ${(0.14 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'teal-orange': {
      // Deep cool teal shadows + warm orange highlights split-tone
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(13, 148, 136, ${(0.20 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);

      const splitGrad = ctx.createLinearGradient(0, h, w, 0);
      splitGrad.addColorStop(0, `rgba(15, 118, 110, ${(0.34 * i).toFixed(3)})`);
      splitGrad.addColorStop(1, `rgba(234, 88, 12, ${(0.36 * i).toFixed(3)})`);
      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = splitGrad;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'noir': {
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = `rgba(128, 128, 128, ${i.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgba(24, 24, 27, ${(0.22 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'serra-neblina': {
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(148, 163, 184, ${(0.18 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = `rgba(20, 184, 166, ${(0.22 * i).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }
  }

  ctx.restore();
}

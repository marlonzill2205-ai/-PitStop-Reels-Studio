import type { WatermarkMode } from '../types/studio';

export async function fileToCompactDataUrl(file: File, maxDim = 900): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
      el.src = objectUrl;
    });

    const natW = Math.max(1, img.naturalWidth);
    const natH = Math.max(1, img.naturalHeight);
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const w = Math.max(1, Math.round(natW * scale));
    const h = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexto 2D indisponível.');
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function sampleBorderBackground(
  data: Uint8ClampedArray,
  w: number,
  h: number
): { r: number; g: number; b: number; luma: number; hasExistingAlpha: boolean } {
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  let transparentCount = 0;
  const totalSamplesTarget = Math.max(16, (w + h) * 2);
  const stepX = Math.max(1, Math.floor(w / 24));
  const stepY = Math.max(1, Math.floor(h / 24));

  const sample = (x: number, y: number) => {
    const idx = (y * w + x) * 4;
    const a = data[idx + 3];
    if (a < 220) {
      transparentCount++;
    } else {
      sumR += data[idx];
      sumG += data[idx + 1];
      sumB += data[idx + 2];
      count++;
    }
  };

  for (let x = 0; x < w; x += stepX) {
    sample(x, 0);
    sample(x, Math.max(0, h - 1));
  }
  for (let y = 0; y < h; y += stepY) {
    sample(0, y);
    sample(Math.max(0, w - 1), y);
  }

  // Also check if interior has transparent pixels
  let interiorTransparent = 0;
  const interiorStep = Math.max(1, Math.floor((w * h) / 400));
  for (let i = 0; i < w * h; i += interiorStep) {
    if (data[i * 4 + 3] < 200) interiorTransparent++;
  }

  const hasExistingAlpha = transparentCount > 4 || interiorTransparent > 8 || totalSamplesTarget < 0;
  if (count === 0) {
    return { r: 255, g: 255, b: 255, luma: 255, hasExistingAlpha: true };
  }
  const r = sumR / count;
  const g = sumG / count;
  const b = sumB / count;
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return { r, g, b, luma, hasExistingAlpha };
}

export function generateProcessedWatermarkCanvas(
  img: HTMLImageElement,
  mode: WatermarkMode
): HTMLCanvasElement {
  const natW = Math.max(1, img.naturalWidth);
  const natH = Math.max(1, img.naturalHeight);
  const maxSide = 680;
  const scale = Math.min(1, maxSide / Math.max(natW, natH));
  const w = Math.max(2, Math.round(natW * scale));
  const h = Math.max(2, Math.round(natH * scale));

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  if (mode === 'original') {
    ctx.drawImage(img, 0, 0, w, h);
    return out;
  }

  if (mode === 'badge') {
    const size = Math.min(w, h);
    out.width = size;
    out.height = size;
    const bctx = out.getContext('2d');
    if (!bctx) return out;

    bctx.save();
    bctx.beginPath();
    bctx.arc(size / 2, size / 2, size * 0.47, 0, Math.PI * 2);
    bctx.clip();

    // Draw image cover-fitted inside circular badge
    const coverScale = Math.max(size / natW, size / natH);
    const dw = natW * coverScale;
    const dh = natH * coverScale;
    bctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);

    // Feathered soft rim mask using destination-in radial gradient
    bctx.globalCompositeOperation = 'destination-in';
    const maskGrad = bctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.3,
      size / 2,
      size / 2,
      size * 0.48
    );
    maskGrad.addColorStop(0, 'rgba(255,255,255,1)');
    maskGrad.addColorStop(0.74, 'rgba(255,255,255,0.92)');
    maskGrad.addColorStop(1, 'rgba(255,255,255,0)');
    bctx.fillStyle = maskGrad;
    bctx.fillRect(0, 0, size, size);
    bctx.restore();

    // Crisp subtle white/red emblem ring
    bctx.save();
    bctx.beginPath();
    bctx.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2);
    bctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    bctx.lineWidth = Math.max(2, size * 0.012);
    bctx.stroke();
    bctx.restore();

    return out;
  }

  // mode === 'cutout': Automatic Background Removal + High-Contrast White/Monochrome Stamp
  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const bg = sampleBorderBackground(d, w, h);
  const isLightBg = bg.luma >= 135;

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const a = d[i + 3];

    if (a < 10) {
      d[i + 3] = 0;
      continue;
    }

    const luma = 0.299 * r + 0.587 * g + 0.114 * b;

    if (bg.hasExistingAlpha && a < 245) {
      // Transparent PNG logo already cut out -> convert into crisp luminous white/silver stencil
      const contrastBoost = isLightBg ? Math.max(0.75, 1 - luma / 420) : Math.max(0.75, luma / 255);
      d[i] = 255;
      d[i + 1] = 255;
      d[i + 2] = 255;
      d[i + 3] = Math.round(a * Math.min(1, contrastBoost + 0.25));
      continue;
    }

    const dist = Math.hypot(r - bg.r, g - bg.g, b - bg.b);
    const lumaDiff = isLightBg ? Math.max(0, bg.luma - luma) : Math.max(0, luma - bg.luma);
    const signal = Math.max(dist * 0.85, lumaDiff * 1.15);

    if (signal < 24) {
      d[i + 3] = 0;
    } else {
      const normalized = Math.min(1, (signal - 24) / 72);
      const smoothAlpha = Math.pow(normalized, 0.85);
      // Crisp white monochrome watermark that blends cleanly on dark footage or chroma
      d[i] = 255;
      d[i + 1] = 255;
      d[i + 2] = 255;
      d[i + 3] = Math.round(a * smoothAlpha);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

import {
  applyDenoiseBox3x3,
  applyGrayscaleAndContrast,
  applyOtsuBinaryThreshold,
  applyUnsharpSharpen,
  computeManifestStrips,
  OCR_ENHANCE_CONTRAST,
  OCR_ENHANCE_MAX_PX,
} from './ocrPixelFilters';

export { applyGrayscaleAndContrast, OCR_ENHANCE_CONTRAST, OCR_ENHANCE_MAX_PX };

export interface OcrRoiNorm {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EnhanceOcrOptions {
  maxPx?: number;
  roi?: OcrRoiNorm;
  includeBinaryAndStrips?: boolean;
}

export interface EnhancedOcrImage {
  blob: Blob;
  dataUrl: string;
  binaryDataUrl?: string;
  stripDataUrls?: string[];
  width: number;
  height: number;
  contrast: number;
  otsuThreshold?: number;
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxPx: number = OCR_ENHANCE_MAX_PX,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 1, height: 1 };
  const longest = Math.max(width, height);
  if (longest <= maxPx) return { width: Math.round(width), height: Math.round(height) };
  const ratio = maxPx / longest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

function clampUnit(n: number, fallback: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
}

export async function loadOrientedImageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback do elementu HTMLImageElement poniżej
    }
  }

  const objectUrl = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Nie udało się wczytać zdjęcia do wstępnej obróbki OCR.'));
    };
    el.src = objectUrl;
  });

  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    cleanup: () => URL.revokeObjectURL(objectUrl),
  };
}

/**
 * Rozbudowana wstępna obróbka obrazu przed OCR na <canvas>:
 * - orientacja EXIF, opcjonalne przycięcie ROI
 * - przeskalowanie max 1800 px (lub 1600 px dla proxy AI)
 * - skala szarości + kontrast 1.32 + denoise + sharpen
 * - opcjonalnie binaryzacja Otsu i pasy z 14% zakładką dla wysokich manifestów
 */
export async function enhanceImageForOcr(
  file: File,
  options: EnhanceOcrOptions = {},
): Promise<EnhancedOcrImage> {
  const maxPx = options.maxPx ?? OCR_ENHANCE_MAX_PX;
  const loaded = await loadOrientedImageSource(file);
  try {
    const roi = options.roi
      ? {
          x: clampUnit(options.roi.x, 0),
          y: clampUnit(options.roi.y, 0),
          w: clampUnit(options.roi.w, 1),
          h: clampUnit(options.roi.h, 1),
        }
      : { x: 0, y: 0, w: 1, h: 1 };

    const srcX = Math.floor(roi.x * loaded.width);
    const srcY = Math.floor(roi.y * loaded.height);
    const srcW = Math.max(1, Math.floor((roi.w || 1) * loaded.width));
    const srcH = Math.max(1, Math.floor((roi.h || 1) * loaded.height));

    const target = computeScaledDimensions(srcW, srcH, maxPx);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Brak kontekstu Canvas 2D w przeglądarce.');
    }

    ctx.drawImage(loaded.source, srcX, srcY, srcW, srcH, 0, 0, target.width, target.height);
    const imgData = ctx.getImageData(0, 0, target.width, target.height);
    applyGrayscaleAndContrast(imgData.data, OCR_ENHANCE_CONTRAST);
    applyDenoiseBox3x3(imgData.data, target.width, target.height);
    applyUnsharpSharpen(imgData.data, target.width, target.height, 0.45);
    ctx.putImageData(imgData, 0, 0);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Nie udało się wygenerować obrazu JPEG po obróbce.'))),
        'image/jpeg',
        0.9,
      );
    });
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);

    let binaryDataUrl: string | undefined;
    let stripDataUrls: string[] | undefined;
    let otsuThreshold: number | undefined;

    if (options.includeBinaryAndStrips) {
      const binCanvas = document.createElement('canvas');
      binCanvas.width = target.width;
      binCanvas.height = target.height;
      const binCtx = binCanvas.getContext('2d');
      if (binCtx) {
        const binData = new ImageData(new Uint8ClampedArray(imgData.data), target.width, target.height);
        otsuThreshold = applyOtsuBinaryThreshold(binData.data);
        binCtx.putImageData(binData, 0, 0);
        binaryDataUrl = binCanvas.toDataURL('image/png');

        const strips = computeManifestStrips(target.width, target.height);
        if (strips.length > 1) {
          stripDataUrls = [];
          for (const strip of strips) {
            const sc = document.createElement('canvas');
            sc.width = strip.width;
            sc.height = strip.height;
            const sctx = sc.getContext('2d');
            if (sctx) {
              sctx.drawImage(
                binCanvas,
                strip.x,
                strip.y,
                strip.width,
                strip.height,
                0,
                0,
                strip.width,
                strip.height,
              );
              stripDataUrls.push(sc.toDataURL('image/png'));
            }
          }
        }
      }
    }

    return {
      blob,
      dataUrl,
      binaryDataUrl,
      stripDataUrls,
      width: target.width,
      height: target.height,
      contrast: OCR_ENHANCE_CONTRAST,
      otsuThreshold,
    };
  } finally {
    loaded.cleanup();
  }
}

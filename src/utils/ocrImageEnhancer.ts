export const OCR_ENHANCE_MAX_PX = 1800;
export const OCR_ENHANCE_CONTRAST = 1.32;

export interface EnhancedOcrImage {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  contrast: number;
}

/**
 * Czysta funkcja transformacji pikseli RGBA: skala szarości + kontrast 1.32 (parytet APK v10).
 */
export function applyGrayscaleAndContrast(
  data: Uint8ClampedArray,
  contrastFactor: number = OCR_ENHANCE_CONTRAST,
): void {
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const adjusted = (lum - 128) * contrastFactor + 128;
    const clamped = adjusted < 0 ? 0 : adjusted > 255 ? 255 : Math.round(adjusted);
    data[i] = clamped;
    data[i + 1] = clamped;
    data[i + 2] = clamped;
  }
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

/**
 * Wstępna obróbka obrazu przed OCR na <canvas>:
 * - przeskalowanie max 1800 px
 * - skala szarości + kontrast 1.32
 * - bezpieczne zwalnianie ObjectURL
 */
export async function enhanceImageForOcr(file: File): Promise<EnhancedOcrImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Nie udało się wczytać zdjęcia do wstępnej obróbki OCR.'));
      el.src = objectUrl;
    });

    const target = computeScaledDimensions(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Brak kontekstu Canvas 2D w przeglądarce.');
    }

    ctx.drawImage(img, 0, 0, target.width, target.height);
    const imgData = ctx.getImageData(0, 0, target.width, target.height);
    applyGrayscaleAndContrast(imgData.data, OCR_ENHANCE_CONTRAST);
    ctx.putImageData(imgData, 0, 0);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Nie udało się wygenerować obrazu JPEG po obróbce.'))),
        'image/jpeg',
        0.9,
      );
    });
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    return {
      blob,
      dataUrl,
      width: target.width,
      height: target.height,
      contrast: OCR_ENHANCE_CONTRAST,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

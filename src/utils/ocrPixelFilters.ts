export const OCR_ENHANCE_MAX_PX = 1800;
export const OCR_AI_MAX_PX = 1600;
export const OCR_ENHANCE_CONTRAST = 1.32;

export interface OcrStripRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Skala szarości + wzmocnienie kontrastu (parytet APK v10).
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

/**
 * Lekkie odszumianie 3x3 (wygładzenie ziarna termicznego przy zachowaniu krawędzi).
 */
export function applyDenoiseBox3x3(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): void {
  if (width < 3 || height < 3) return;
  const copy = new Uint8ClampedArray(data);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const row = (y + dy) * width;
        for (let dx = -1; dx <= 1; dx++) {
          sum += copy[(row + x + dx) * 4];
        }
      }
      const center = copy[(y * width + x) * 4];
      // Zachowaj ostre krawędzie tekstu, wygładź jedynie drobny szum
      const avg = sum / 9;
      const blended = Math.abs(center - avg) > 36 ? center : Math.round(center * 0.6 + avg * 0.4);
      const idx = (y * width + x) * 4;
      data[idx] = blended;
      data[idx + 1] = blended;
      data[idx + 2] = blended;
    }
  }
}

/**
 * Wyostrzenie unsharp-mask 3x3 poprawiające separację cyfr na etykietach termicznych.
 */
export function applyUnsharpSharpen(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  amount = 0.45,
): void {
  if (width < 3 || height < 3) return;
  const copy = new Uint8ClampedArray(data);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      const top = copy[((y - 1) * width + x) * 4];
      const bot = copy[((y + 1) * width + x) * 4];
      const lft = copy[(y * width + x - 1) * 4];
      const rgt = copy[(y * width + x + 1) * 4];
      const center = copy[idx];
      const blur = (top + bot + lft + rgt) * 0.25;
      const val = Math.round(center + amount * (center - blur));
      const clamped = val < 0 ? 0 : val > 255 ? 255 : val;
      data[idx] = clamped;
      data[idx + 1] = clamped;
      data[idx + 2] = clamped;
    }
  }
}

/**
 * Oblicza optymalny próg binaryzacji metodą Otsu dla kanału R obrazu w skali szarości.
 */
export function computeOtsuThreshold(data: Uint8ClampedArray): number {
  const hist = new Uint32Array(256);
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    hist[data[i]]++;
    total++;
  }
  if (total === 0) return 128;

  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let thresholdSum = 128;
  let thresholdCount = 0;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      thresholdSum = t;
      thresholdCount = 1;
    } else if (betweenVar === maxVar && thresholdCount > 0) {
      thresholdSum += t;
      thresholdCount += 1;
    }
  }
  return thresholdCount > 0 ? Math.round(thresholdSum / thresholdCount) : 128;
}

export function applyOtsuBinaryThreshold(data: Uint8ClampedArray): number {
  const threshold = computeOtsuThreshold(data);
  for (let i = 0; i < data.length; i += 4) {
    const bw = data[i] >= threshold ? 255 : 0;
    data[i] = bw;
    data[i + 1] = bw;
    data[i + 2] = bw;
  }
  return threshold;
}

/**
 * Dzieli długie pionowe manifesty (>= 2.2x wysokości do szerokości) na maks. 3 nakładające się pasy
 * z 14% zakładką (parytet GeminiService.kt z APK), żeby nie zgubić AWB przy skalowaniu.
 */
export function computeManifestStrips(
  width: number,
  height: number,
  aspectThreshold = 2.2,
  overlapRatio = 0.14,
): OcrStripRect[] {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (h / w < aspectThreshold) {
    return [{ x: 0, y: 0, width: w, height: h }];
  }

  const stripCount = 3;
  const baseHeight = Math.ceil(h / stripCount);
  const overlapPx = Math.round(baseHeight * overlapRatio);
  const strips: OcrStripRect[] = [];

  for (let i = 0; i < stripCount; i++) {
    const startY = Math.max(0, i * baseHeight - (i > 0 ? overlapPx : 0));
    const endY = Math.min(h, (i + 1) * baseHeight + (i < stripCount - 1 ? overlapPx : 0));
    strips.push({
      x: 0,
      y: startY,
      width: w,
      height: Math.max(1, endY - startY),
    });
  }
  return strips;
}

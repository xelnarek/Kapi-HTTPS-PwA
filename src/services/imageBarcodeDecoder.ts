import { BrowserMultiFormatReader } from '@zxing/browser';
import type { CarrierScanMode } from '../types/packages';
import {
  selectBestAwbCandidate,
  type ParsedAwbResult,
  type RawBarcodeCandidateInput,
} from '../utils/awbValidator';
import { createZxingHints, DESIRED_NATIVE_FORMATS } from './scannerFormats';

export interface NativeDetectedCode {
  rawValue?: string;
  format?: string;
}

export interface NativeBarcodeDetector {
  detect(source: HTMLVideoElement | ImageBitmap | HTMLCanvasElement): Promise<NativeDetectedCode[]>;
}

export interface NativeBarcodeDetectorStatic {
  new (opts?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

export async function resolveNativeFormats(
  Detector: NativeBarcodeDetectorStatic | undefined,
): Promise<string[]> {
  if (!Detector) return [];
  try {
    if (typeof Detector.getSupportedFormats === 'function') {
      const supported = await Detector.getSupportedFormats();
      const filtered = DESIRED_NATIVE_FORMATS.filter((f) => supported.includes(f));
      if (filtered.length > 0) return filtered;
    }
  } catch {
    // ignore and return safe default subset
  }
  return [...DESIRED_NATIVE_FORMATS];
}

export function decodeCanvasWithZxing(canvas: HTMLCanvasElement): RawBarcodeCandidateInput | null {
  try {
    const reader = new BrowserMultiFormatReader(createZxingHints());
    const res = reader.decodeFromCanvas(canvas);
    const text = res?.getText?.()?.trim();
    if (!text) return null;
    return { rawValue: text, format: String(res.getBarcodeFormat?.() ?? 'ZXING') };
  } catch {
    return null;
  }
}

/**
 * Offline multi-kodowe dekodowanie ze zdjęcia/canvasu przez BarcodeDetector + ZXing (pełny kadr + 3 pasy).
 */
export async function decodeBarcodesFromImageFile(
  file: File,
  carrierMode: CarrierScanMode = 'ALL',
): Promise<ParsedAwbResult[]> {
  const NativeDetector =
    typeof window !== 'undefined'
      ? (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorStatic }).BarcodeDetector
      : undefined;
  const candidates: RawBarcodeCandidateInput[] = [];
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Nie udało się wczytać zdjęcia do dekodera kodów.'));
      el.src = objectUrl;
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    if (ctx) {
      ctx.drawImage(img, 0, 0, w, h);

      if (NativeDetector) {
        try {
          const formats = await resolveNativeFormats(NativeDetector);
          const detector = new NativeDetector({ formats });
          const nativeHits = await detector.detect(canvas);
          for (const hit of nativeHits) {
            const val = hit.rawValue?.trim();
            if (val) candidates.push({ rawValue: val, format: hit.format });
          }
        } catch {
          // continue to ZXing multi-region scan
        }
      }

      const fullHit = decodeCanvasWithZxing(canvas);
      if (fullHit) candidates.push(fullHit);

      if (h >= 240) {
        const stripH = Math.ceil(h * 0.45);
        const offsets = [0, Math.floor((h - stripH) / 2), Math.max(0, h - stripH)];
        const stripCanvas = document.createElement('canvas');
        stripCanvas.width = w;
        stripCanvas.height = stripH;
        const sCtx = stripCanvas.getContext('2d');
        if (sCtx) {
          for (const sy of offsets) {
            sCtx.clearRect(0, 0, w, stripH);
            sCtx.drawImage(canvas, 0, sy, w, stripH, 0, 0, w, stripH);
            const stripHit = decodeCanvasWithZxing(stripCanvas);
            if (stripHit) candidates.push(stripHit);
          }
        }
      }
    }

    if (candidates.length === 0) return [];
    const seen = new Set<string>();
    const ranked: ParsedAwbResult[] = [];
    for (const c of candidates) {
      const best = selectBestAwbCandidate([c], { isBarcode: true, carrierMode });
      if (best && !seen.has(best.awb)) {
        seen.add(best.awb);
        ranked.push(best);
      }
    }
    return ranked;
  } catch {
    return [];
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function decodeBarcodeFromImageFile(
  file: File,
  carrierMode: CarrierScanMode = 'ALL',
): Promise<ParsedAwbResult | null> {
  const all = await decodeBarcodesFromImageFile(file, carrierMode);
  if (all.length === 0) return null;
  return selectBestAwbCandidate(
    all.map((a) => ({ rawValue: a.raw || a.awb, format: a.barcodeFormat })),
    { isBarcode: true, carrierMode },
  );
}

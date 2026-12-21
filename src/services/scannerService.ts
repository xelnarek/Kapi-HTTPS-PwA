import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import type { CameraResolution } from '../config/devicePrefs';
import {
  selectBestAwbCandidate,
  type ParsedAwbResult,
  type RawBarcodeCandidateInput,
} from '../utils/awbValidator';
import {
  clampCooldownMs,
  classifyCameraError,
  createZxingHints,
  DESIRED_NATIVE_FORMATS,
} from './scannerFormats';

export { clampCooldownMs, classifyCameraError, createZxingHints, DESIRED_NATIVE_FORMATS };

interface NativeDetectedCode {
  rawValue?: string;
  format?: string;
}

interface NativeBarcodeDetector {
  detect(source: HTMLVideoElement | ImageBitmap | HTMLCanvasElement): Promise<NativeDetectedCode[]>;
}

interface NativeBarcodeDetectorStatic {
  new (opts?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

export interface ScannerStartOptions {
  videoEl: HTMLVideoElement;
  cooldownMs?: number;
  resolution?: CameraResolution;
  onDetect: (result: ParsedAwbResult) => void;
  onError: (message: string) => void;
}

export interface ActiveScannerHandle {
  stop: () => void;
  supportsTorch: () => boolean;
  setTorch: (enabled: boolean) => Promise<boolean>;
  activeEngine: 'NATIVE' | 'ZXING';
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

export function stopVideoElementTracks(videoEl: HTMLVideoElement): void {
  const src = videoEl.srcObject as MediaStream | null;
  if (src) {
    for (const track of src.getTracks()) {
      track.stop();
    }
    videoEl.srcObject = null;
  }
}

function decodeCanvasWithZxing(canvas: HTMLCanvasElement): RawBarcodeCandidateInput | null {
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
export async function decodeBarcodesFromImageFile(file: File): Promise<ParsedAwbResult[]> {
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
      const best = selectBestAwbCandidate([c], { isBarcode: true });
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

export async function decodeBarcodeFromImageFile(file: File): Promise<ParsedAwbResult | null> {
  const all = await decodeBarcodesFromImageFile(file);
  if (all.length === 0) return null;
  return selectBestAwbCandidate(
    all.map((a) => ({ rawValue: a.raw || a.awb, format: a.barcodeFormat })),
    { isBarcode: true },
  );
}

export async function startBarcodeScanner(
  options: ScannerStartOptions,
): Promise<ActiveScannerHandle> {
  const cooldownMs = clampCooldownMs(options.cooldownMs ?? 2000, 'continuous');
  const resDims = options.resolution === '1080p' ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
  let stopped = false;
  let lastCode = '';
  let lastTime = 0;
  let rafId = 0;
  let stream: MediaStream | null = null;
  let zxingControls: IScannerControls | null = null;

  const emitCandidates = (rawValues: RawBarcodeCandidateInput[]) => {
    if (stopped || rawValues.length === 0) return;
    const best = selectBestAwbCandidate(rawValues, { isBarcode: true });
    if (!best) return;
    const now = Date.now();
    if (best.awb === lastCode && now - lastTime < cooldownMs) return;
    lastCode = best.awb;
    lastTime = now;
    options.onDetect(best);
  };

  const getVideoTrack = (): MediaStreamTrack | null => {
    const src = options.videoEl.srcObject as MediaStream | null;
    return src?.getVideoTracks?.()[0] ?? stream?.getVideoTracks?.()[0] ?? null;
  };

  const supportsTorch = (): boolean => {
    const track = getVideoTrack();
    if (!track || typeof track.getCapabilities !== 'function') return false;
    const caps = track.getCapabilities() as { torch?: boolean };
    return Boolean(caps.torch);
  };

  const setTorch = async (enabled: boolean): Promise<boolean> => {
    const track = getVideoTrack();
    if (!track || !supportsTorch()) return false;
    try {
      await track.applyConstraints({
        advanced: [{ torch: enabled } as unknown as MediaTrackConstraintSet],
      });
      return true;
    } catch {
      return false;
    }
  };

  const stop = () => {
    stopped = true;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (zxingControls) {
      try { zxingControls.stop(); } catch { /* ignore */ }
      zxingControls = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    stopVideoElementTracks(options.videoEl);
  };

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    options.onError('To urządzenie lub przeglądarka nie udostępnia dostępu do kamery.');
    return { stop, supportsTorch: () => false, setTorch: async () => false, activeEngine: 'ZXING' };
  }

  stopVideoElementTracks(options.videoEl);

  const NativeDetector = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorStatic })
    .BarcodeDetector;

  if (NativeDetector) {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: resDims.width },
          height: { ideal: resDims.height },
        },
        audio: false,
      });
      options.videoEl.srcObject = stream;
      await options.videoEl.play();

      const formats = await resolveNativeFormats(NativeDetector);
      const detector = new NativeDetector({ formats });

      const loop = async () => {
        if (stopped) return;
        try {
          if (options.videoEl.readyState >= 2) {
            const codes = await detector.detect(options.videoEl);
            const rawList: RawBarcodeCandidateInput[] = [];
            for (const c of codes) {
              const val = c.rawValue?.trim() ?? '';
              if (val) rawList.push({ rawValue: val, format: c.format });
            }
            if (rawList.length > 0) emitCandidates(rawList);
          }
        } catch {
          // continue loop
        }
        if (!stopped) {
          rafId = requestAnimationFrame(() => {
            void loop();
          });
        }
      };

      rafId = requestAnimationFrame(() => {
        void loop();
      });

      return { stop, supportsTorch, setTorch, activeEngine: 'NATIVE' };
    } catch {
      stop();
      stopped = false;
    }
  }

  try {
    stopVideoElementTracks(options.videoEl);
    const reader = new BrowserMultiFormatReader(createZxingHints());
    zxingControls = await reader.decodeFromConstraints(
      {
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: resDims.width },
          height: { ideal: resDims.height },
        },
        audio: false,
      },
      options.videoEl,
      (result) => {
        if (result) {
          const val = result.getText()?.trim();
          if (val) {
            emitCandidates([{ rawValue: val, format: String(result.getBarcodeFormat?.() ?? 'ZXING') }]);
          }
        }
      },
    );
    return { stop, supportsTorch, setTorch, activeEngine: 'ZXING' };
  } catch (err) {
    stop();
    options.onError(classifyCameraError(err));
    return { stop, supportsTorch: () => false, setTorch: async () => false, activeEngine: 'ZXING' };
  }
}

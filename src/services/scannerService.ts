import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import type { CameraResolution } from '../config/devicePrefs';
import { selectBestAwbCandidate, type ParsedAwbResult } from '../utils/awbValidator';

interface NativeDetectedCode {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect(source: HTMLVideoElement): Promise<NativeDetectedCode[]>;
}

type NativeBarcodeDetectorCtor = new (opts?: { formats?: string[] }) => NativeBarcodeDetector;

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
}

export function clampCooldownMs(ms: number, mode: 'single' | 'continuous' = 'single'): number {
  if (!Number.isFinite(ms)) return mode === 'single' ? 2500 : 500;
  if (mode === 'continuous') {
    return Math.max(500, Math.min(5000, Math.round(ms)));
  }
  return Math.max(2500, Math.min(5000, Math.round(ms)));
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

/**
 * Offline dekodowanie kodu kreskowego/QR ze zdjęcia z galerii przez @zxing/browser.
 */
export async function decodeBarcodeFromImageFile(file: File): Promise<ParsedAwbResult | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const reader = new BrowserMultiFormatReader();
    const res = await reader.decodeFromImageUrl(objectUrl);
    const text = res?.getText?.()?.trim();
    if (!text) return null;
    return selectBestAwbCandidate([text], { isBarcode: true });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function startBarcodeScanner(
  options: ScannerStartOptions,
): Promise<ActiveScannerHandle> {
  const cooldownMs = clampCooldownMs(options.cooldownMs ?? 2000);
  const resDims = options.resolution === '1080p' ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
  let stopped = false;
  let lastCode = '';
  let lastTime = 0;
  let rafId = 0;
  let stream: MediaStream | null = null;
  let zxingControls: IScannerControls | null = null;

  const emitCandidates = (rawValues: string[]) => {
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
      try {
        zxingControls.stop();
      } catch {
        // ignore
      }
      zxingControls = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      stream = null;
    }
    stopVideoElementTracks(options.videoEl);
  };

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    options.onError('To urządzenie lub przeglądarka nie udostępnia dostępu do kamery.');
    return { stop, supportsTorch: () => false, setTorch: async () => false };
  }

  stopVideoElementTracks(options.videoEl);

  const NativeDetector = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor })
    .BarcodeDetector;

  // Prefer native BarcodeDetector when available (faster multi-barcode frame scoring)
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

      const detector = new NativeDetector({
        formats: ['code_128', 'code_39', 'ean_13', 'itf', 'qr_code', 'data_matrix', 'pdf417'],
      });

      const loop = async () => {
        if (stopped) return;
        try {
          if (options.videoEl.readyState >= 2) {
            const codes = await detector.detect(options.videoEl);
            const rawList = codes
              .map((c) => c.rawValue?.trim() ?? '')
              .filter(Boolean);
            if (rawList.length > 0) {
              emitCandidates(rawList);
            }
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

      return { stop, supportsTorch, setTorch };
    } catch {
      stop();
      stopped = false;
      // Fall through to @zxing/browser fallback
    }
  }

  try {
    stopVideoElementTracks(options.videoEl);
    const reader = new BrowserMultiFormatReader();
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
          emitCandidates([result.getText()]);
        }
      },
    );
    return { stop, supportsTorch, setTorch };
  } catch (err) {
    stop();
    const name = (err as { name?: string })?.name ?? '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      options.onError('Brak zgody na dostęp do kamery. Odblokuj kamerę w ustawieniach przeglądarki.');
    } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      options.onError('Nie wykryto aparatu w tym urządzeniu.');
    } else {
      options.onError('Nie udało się uruchomić kamery. Możesz wpisać lub wkleić AWB ręcznie.');
    }
    return { stop, supportsTorch: () => false, setTorch: async () => false };
  }
}

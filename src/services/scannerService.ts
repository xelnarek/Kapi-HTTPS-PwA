import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import type { CameraResolution, CameraScanMode } from '../config/devicePrefs';
import type { CarrierScanMode } from '../types/packages';
import {
  classifySingleToken,
  selectBestAwbCandidate,
  type ParsedAwbResult,
  type RawBarcodeCandidateInput,
} from '../utils/awbValidator';
import {
  decodeBarcodeFromImageFile,
  decodeBarcodesFromImageFile,
  decodeCanvasWithZxing,
  resolveNativeFormats,
  type NativeBarcodeDetectorStatic,
} from './imageBarcodeDecoder';
import {
  clampCooldownMs,
  classifyCameraError,
  computeRoiCropRect,
  createZxingHints,
  DESIRED_NATIVE_FORMATS,
  shouldAcceptPerCodeScan,
} from './scannerFormats';

export {
  clampCooldownMs,
  classifyCameraError,
  computeRoiCropRect,
  createZxingHints,
  decodeBarcodeFromImageFile,
  decodeBarcodesFromImageFile,
  DESIRED_NATIVE_FORMATS,
  resolveNativeFormats,
  shouldAcceptPerCodeScan,
};

export interface ScannerStartOptions {
  videoEl: HTMLVideoElement;
  cooldownMs?: number;
  resolution?: CameraResolution;
  scanMode?: CameraScanMode;
  roiEnabled?: boolean;
  carrierMode?: CarrierScanMode;
  onDetect: (result: ParsedAwbResult) => void;
  onRejected?: (result: ParsedAwbResult) => void;
  onError: (message: string) => void;
}

export interface ActiveScannerHandle {
  stop: () => void;
  supportsTorch: () => boolean;
  setTorch: (enabled: boolean) => Promise<boolean>;
  activeEngine: 'NATIVE' | 'ZXING';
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

function cropVideoFrameToRoiCanvas(
  videoEl: HTMLVideoElement,
  roiCanvas: HTMLCanvasElement,
): boolean {
  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  if (!vw || !vh) return false;
  const rect = computeRoiCropRect(vw, vh);
  if (roiCanvas.width !== rect.sw || roiCanvas.height !== rect.sh) {
    roiCanvas.width = rect.sw;
    roiCanvas.height = rect.sh;
  }
  const ctx = roiCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(videoEl, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, rect.sw, rect.sh);
  return true;
}

export async function startBarcodeScanner(
  options: ScannerStartOptions,
): Promise<ActiveScannerHandle> {
  const scanMode = options.scanMode ?? 'continuous';
  const cooldownMs = clampCooldownMs(options.cooldownMs ?? 2000, scanMode);
  const resDims = options.resolution === '1080p' ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
  const roiEnabled = options.roiEnabled ?? true;
  const carrierMode: CarrierScanMode = options.carrierMode ?? 'ALL';

  let stopped = false;
  let rafId = 0;
  let stream: MediaStream | null = null;
  let zxingControls: IScannerControls | null = null;
  const cooldownByCode = new Map<string, number>();
  const roiCanvas = document.createElement('canvas');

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

  const emitCandidates = (rawValues: RawBarcodeCandidateInput[]) => {
    if (stopped || rawValues.length === 0) return;
    const best = selectBestAwbCandidate(rawValues, { isBarcode: true, carrierMode });
    if (!best) {
      const firstRejected = classifySingleToken(rawValues[0].rawValue, rawValues[0].rawValue, {
        isBarcode: true,
        barcodeFormat: rawValues[0].format,
        carrierMode,
      });
      if (!firstRejected.valid && options.onRejected) {
        if (shouldAcceptPerCodeScan(cooldownByCode, firstRejected.awb || firstRejected.raw, Date.now(), cooldownMs)) {
          options.onRejected(firstRejected);
        }
      }
      return;
    }

    if (!shouldAcceptPerCodeScan(cooldownByCode, best.awb, Date.now(), cooldownMs)) {
      return;
    }
    if (scanMode === 'single') {
      stop();
    }
    options.onDetect(best);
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
            const target: HTMLVideoElement | HTMLCanvasElement =
              roiEnabled && cropVideoFrameToRoiCanvas(options.videoEl, roiCanvas)
                ? roiCanvas
                : options.videoEl;
            const codes = await detector.detect(target);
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
    if (roiEnabled) {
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
      let lastZxingTick = 0;
      const zxingLoop = () => {
        if (stopped) return;
        const now = performance.now();
        if (now - lastZxingTick >= 90 && options.videoEl.readyState >= 2) {
          lastZxingTick = now;
          if (cropVideoFrameToRoiCanvas(options.videoEl, roiCanvas)) {
            const hit = decodeCanvasWithZxing(roiCanvas);
            if (hit) emitCandidates([hit]);
          }
        }
        if (!stopped) {
          rafId = requestAnimationFrame(zxingLoop);
        }
      };
      rafId = requestAnimationFrame(zxingLoop);
      return { stop, supportsTorch, setTorch, activeEngine: 'ZXING' };
    }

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

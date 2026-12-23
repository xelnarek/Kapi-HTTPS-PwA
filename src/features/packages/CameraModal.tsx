import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  RotateCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  loadCameraRoiEnabled,
  loadDevicePrefs,
  saveCameraRoiEnabled,
  saveDevicePrefs,
  type CameraResolution,
  type CameraScanMode,
} from '../../config/devicePrefs';
import { startBarcodeScanner, type ActiveScannerHandle } from '../../services/scannerService';
import type { CarrierScanMode } from '../../types/packages';
import type { ParsedAwbResult } from '../../utils/awbValidator';
import { isTtsMuted, resumeAudioContext, setTtsMuted } from '../../utils/feedback';
import { CameraControlsBar } from './CameraControlsBar';

interface CameraModalProps {
  open: boolean;
  carrierMode?: CarrierScanMode;
  cooldownSec: number;
  onChangeCooldownSec: (sec: number) => void;
  onClose: () => void;
  onScanCode: (result: ParsedAwbResult) => void;
}

export function CameraModal({
  open,
  carrierMode = 'ALL',
  cooldownSec,
  onChangeCooldownSec,
  onClose,
  onScanCode,
}: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const handleRef = useRef<ActiveScannerHandle | null>(null);
  const scanModeRef = useRef<CameraScanMode>('continuous');
  const [error, setError] = useState<string | null>(null);
  const [rejectedMsg, setRejectedMsg] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [lastScanned, setLastScanned] = useState<ParsedAwbResult | null>(null);
  const [scanSeq, setScanSeq] = useState(0);
  const [singlePaused, setSinglePaused] = useState(false);
  const [restartSeq, setRestartSeq] = useState(0);
  const [soundMuted, setSoundMuted] = useState<boolean>(() => isTtsMuted());
  const [resolution, setResolution] = useState<CameraResolution>(() => loadDevicePrefs().cameraResolution);
  const [scanMode, setScanMode] = useState<CameraScanMode>(() => loadDevicePrefs().cameraMode);
  const [roiEnabled, setRoiEnabled] = useState<boolean>(() => loadCameraRoiEnabled());

  useEffect(() => {
    scanModeRef.current = scanMode;
  }, [scanMode]);

  const stopScanner = useCallback(() => {
    handleRef.current?.stop();
    handleRef.current = null;
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    setRejectedMsg(null);
    setTorchOn(false);
    setTorchSupported(false);
    setSinglePaused(false);
    setSoundMuted(isTtsMuted());
    void resumeAudioContext();

    const mount = async () => {
      const video = videoRef.current;
      if (!video) return;
      const handle = await startBarcodeScanner({
        videoEl: video,
        cooldownMs: cooldownSec * 1000,
        resolution,
        scanMode,
        roiEnabled,
        carrierMode,
        onDetect: (parsed) => {
          if (cancelled) return;
          setRejectedMsg(null);
          setLastScanned(parsed);
          setScanSeq((s) => s + 1);
          onScanCode(parsed);
          if (scanModeRef.current === 'single') {
            stopScanner();
            setSinglePaused(true);
          }
        },
        onRejected: (rejected) => {
          if (cancelled) return;
          setRejectedMsg(rejected.error ?? `Odrzucono kod ${rejected.awb} (tryb ${carrierMode}).`);
        },
        onError: (msg) => {
          if (cancelled) return;
          setError(msg);
        },
      });
      if (cancelled) {
        handle.stop();
        return;
      }
      handleRef.current = handle;
      setTimeout(() => {
        if (!cancelled) {
          setTorchSupported(handle.supportsTorch());
        }
      }, 450);
    };

    void mount();

    return () => {
      cancelled = true;
      stopScanner();
    };
  }, [open, cooldownSec, resolution, scanMode, roiEnabled, carrierMode, restartSeq, onScanCode, stopScanner]);

  const handleResolutionChange = (next: CameraResolution) => {
    setResolution(next);
    saveDevicePrefs({ cameraResolution: next });
  };

  const handleModeChange = (next: CameraScanMode) => {
    setScanMode(next);
    setSinglePaused(false);
    saveDevicePrefs({ cameraMode: next });
  };

  const handleToggleRoi = () => {
    const next = !roiEnabled;
    setRoiEnabled(next);
    saveCameraRoiEnabled(next);
  };

  const toggleSound = () => {
    const next = !soundMuted;
    setSoundMuted(next);
    setTtsMuted(next);
    if (!next) void resumeAudioContext();
  };

  const toggleTorch = async () => {
    if (!handleRef.current) return;
    const next = !torchOn;
    const ok = await handleRef.current.setTorch(next);
    if (ok) setTorchOn(next);
  };

  if (!open) return null;

  const isValidRead = lastScanned?.validationStatus === 'VALID';
  const isWarnRead =
    lastScanned?.validationStatus === 'VALID_WARNING' ||
    lastScanned?.validationStatus === 'NEEDS_CONFIRMATION';

  return (
    <div
      className="scan-backdrop-enter fixed inset-0 z-50 bg-[#0B0E12]/95 flex flex-col pt-safe pb-safe"
      role="dialog"
      aria-modal="true"
      aria-label="Skaner kodów kreskowych"
      data-hid-block="true"
    >
      <div className="h-[56px] px-4 flex items-center justify-between bg-[#0F1318] border-b border-[#26303D]">
        <div className="flex items-center gap-2 text-[#E3E8EF] min-w-0">
          <Camera className="w-5 h-5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <span className="text-[15px] font-bold truncate">Skaner aparatu</span>
          <span className="px-2 py-0.5 rounded-md bg-[#1B222C] border border-[#313E50] text-[10px] font-bold text-[#6B9EC8] shrink-0">
            {carrierMode === 'ALL' ? 'AUTO' : carrierMode}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleSound}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF] hover:bg-[#1B222C] transition-colors active:scale-95"
            aria-label={soundMuted ? 'Włącz dźwięk skanowania' : 'Wycisz dźwięk skanowania'}
            aria-pressed={!soundMuted}
          >
            {soundMuted ? (
              <VolumeX className="w-5 h-5 text-[#8896AA]" aria-hidden="true" />
            ) : (
              <Volume2 className="w-5 h-5 text-[#6B9EC8]" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF] hover:bg-[#1B222C] transition-colors active:scale-95"
            aria-label="Zamknij skaner"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex-1 relative bg-[#0B0E12] flex items-center justify-center overflow-hidden p-4">
        {error ? (
          <div className="scan-modal-enter max-w-sm rounded-2xl bg-[#141920] border border-[#E06C6C]/40 p-5 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-[#E06C6C] mx-auto" aria-hidden="true" />
            <h3 className="text-[15px] font-semibold text-[#E3E8EF]">Brak obrazu z kamery</h3>
            <p className="text-[13px] leading-relaxed text-[#97A3B4]">{error}</p>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[46px] rounded-xl bg-[#1B222C] border border-[#313E50] text-[14px] font-semibold text-[#E3E8EF] transition-all active:scale-[0.98]"
            >
              Wróć do wpisywania ręcznego
            </button>
          </div>
        ) : (
          <div className="scan-modal-enter relative w-full max-w-md aspect-[3/4] rounded-2xl overflow-hidden bg-[#141920] border border-[#313E50]">
            <video ref={videoRef} playsInline muted autoPlay className="w-full h-full object-cover" />
            {scanSeq > 0 && (
              <div
                key={`flash-${scanSeq}`}
                className={`scan-flash-overlay pointer-events-none absolute inset-0 ${
                  isValidRead ? 'bg-[#3BB273]/30' : isWarnRead ? 'bg-[#D6983A]/30' : 'bg-[#6B9EC8]/25'
                }`}
                aria-hidden="true"
              />
            )}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8">
              <div
                className={`relative w-[78%] h-[36%] rounded-xl border-2 transition-colors duration-200 ${
                  roiEnabled ? 'shadow-[0_0_0_9999px_rgba(11,14,18,0.52)]' : ''
                } ${
                  scanSeq > 0 && isValidRead
                    ? 'border-[#3BB273]'
                    : scanSeq > 0 && isWarnRead
                      ? 'border-[#D6983A]'
                      : 'border-[#6B9EC8]/85'
                }`}
              >
                {!singlePaused && (
                  <div className="scan-laser-line absolute left-2 right-2 top-1 h-[2px] rounded-full bg-[#6B9EC8] shadow-[0_0_10px_#6B9EC8]" />
                )}
                <span className="absolute -top-0.5 -left-0.5 w-4 h-4 border-t-2 border-l-2 border-[#E3E8EF] rounded-tl-xl" />
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 border-t-2 border-r-2 border-[#E3E8EF] rounded-tr-xl" />
                <span className="absolute -bottom-0.5 -left-0.5 w-4 h-4 border-b-2 border-l-2 border-[#E3E8EF] rounded-bl-xl" />
                <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 border-b-2 border-r-2 border-[#E3E8EF] rounded-br-xl" />
              </div>
            </div>

            {rejectedMsg && !singlePaused && (
              <div className="absolute top-3 left-3 right-3 rounded-xl bg-[#E06C6C]/90 border border-[#E06C6C] px-3 py-2 text-[11px] font-semibold text-white shadow-lg">
                {rejectedMsg}
              </div>
            )}

            {singlePaused && (
              <div className="absolute inset-0 bg-[#0B0E12]/75 flex flex-col items-center justify-center p-5 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-[#3BB273]" aria-hidden="true" />
                <div className="text-[14px] font-bold text-[#E3E8EF]">Tryb pojedynczy — zatrzymano</div>
                {lastScanned && (
                  <div className="font-mono text-[13px] text-[#6B9EC8] tabular-nums">
                    {lastScanned.carrier}: {lastScanned.awb}
                  </div>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSinglePaused(false);
                      setRestartSeq((s) => s + 1);
                    }}
                    className="min-h-[42px] px-3.5 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[12px] font-bold flex items-center gap-1.5"
                  >
                    <RotateCw className="w-4 h-4" aria-hidden="true" />
                    <span>Skanuj kolejny</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[42px] px-3.5 rounded-xl bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF]"
                  >
                    Gotowe
                  </button>
                </div>
              </div>
            )}

            {lastScanned && !singlePaused && (
              <div
                key={`badge-${scanSeq}`}
                className={`scan-badge-pop absolute bottom-3 left-3 right-3 rounded-xl bg-[#0F1318]/95 border px-3 py-2.5 flex items-center gap-2.5 font-mono text-[12px] text-[#E3E8EF] tabular-nums shadow-lg ${
                  isValidRead
                    ? 'border-[#3BB273]/70'
                    : isWarnRead
                      ? 'border-[#D6983A]/70'
                      : 'border-[#6B9EC8]/70'
                }`}
              >
                {isValidRead ? (
                  <CheckCircle2 className="w-5 h-5 text-[#3BB273] shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-[#D6983A] shrink-0" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1 text-left space-y-0.5">
                  <div className="truncate font-bold">
                    {lastScanned.serviceLabel || lastScanned.carrier}: {lastScanned.awb}
                  </div>
                  <div className="text-[10px] text-[#97A3B4] truncate">
                    {lastScanned.barcodeFormat ? `${lastScanned.barcodeFormat} · ` : ''}
                    {lastScanned.validationStatus}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <CameraControlsBar
        resolution={resolution}
        scanMode={scanMode}
        roiEnabled={roiEnabled}
        cooldownSec={cooldownSec}
        torchSupported={torchSupported}
        torchOn={torchOn}
        onResolutionChange={handleResolutionChange}
        onModeChange={handleModeChange}
        onToggleRoi={handleToggleRoi}
        onChangeCooldownSec={(sec) => {
          saveDevicePrefs({ scannerCooldownSec: sec });
          onChangeCooldownSec(sec);
        }}
        onToggleTorch={() => void toggleTorch()}
      />
    </div>
  );
}

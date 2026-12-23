import { Crop, Flashlight, FlashlightOff } from 'lucide-react';
import type { CameraResolution, CameraScanMode } from '../../config/devicePrefs';

interface CameraControlsBarProps {
  resolution: CameraResolution;
  scanMode: CameraScanMode;
  roiEnabled: boolean;
  cooldownSec: number;
  torchSupported: boolean;
  torchOn: boolean;
  onResolutionChange: (res: CameraResolution) => void;
  onModeChange: (mode: CameraScanMode) => void;
  onToggleRoi: () => void;
  onChangeCooldownSec: (sec: number) => void;
  onToggleTorch: () => void;
}

const COOLDOWN_PRESETS = [1, 2, 3, 4, 5] as const;

export function CameraControlsBar({
  resolution,
  scanMode,
  roiEnabled,
  cooldownSec,
  torchSupported,
  torchOn,
  onResolutionChange,
  onModeChange,
  onToggleRoi,
  onChangeCooldownSec,
  onToggleTorch,
}: CameraControlsBarProps) {
  return (
    <div className="bg-[#0F1318] border-t border-[#26303D] px-4 py-3 space-y-2.5">
      <div className="max-w-md mx-auto flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1" role="group" aria-label="Rozdzielczość kamery">
          {(['720p', '1080p'] as const).map((res) => (
            <button
              key={res}
              type="button"
              onClick={() => onResolutionChange(res)}
              aria-pressed={resolution === res}
              className={`min-h-[36px] px-2.5 rounded-lg border text-[12px] font-semibold ${
                resolution === res
                  ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]'
                  : 'bg-[#1B222C] border-[#26303D] text-[#8896AA]'
              }`}
            >
              {res}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onToggleRoi}
          aria-pressed={roiEnabled}
          className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 ${
            roiEnabled
              ? 'bg-[#3BB273]/15 border-[#3BB273]/70 text-[#E3E8EF]'
              : 'bg-[#1B222C] border-[#26303D] text-[#8896AA]'
          }`}
        >
          <Crop className="w-3.5 h-3.5" aria-hidden="true" />
          <span>ROI {roiEnabled ? 'ON' : 'OFF'}</span>
        </button>

        <div className="flex items-center gap-1" role="group" aria-label="Tryb skanowania">
          {([
            { id: 'single', label: 'Pojedynczy' },
            { id: 'continuous', label: 'Ciągły' },
          ] as const).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onModeChange(m.id)}
              aria-pressed={scanMode === m.id}
              className={`min-h-[36px] px-2.5 rounded-lg border text-[12px] font-semibold ${
                scanMode === m.id
                  ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]'
                  : 'bg-[#1B222C] border-[#26303D] text-[#8896AA]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div className="max-w-md mx-auto flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 min-w-0" role="group" aria-label="Cooldown ponownego odczytu tego samego kodu">
          <span className="text-[11px] text-[#8896AA] mr-1 whitespace-nowrap">Cooldown:</span>
          {COOLDOWN_PRESETS.map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => onChangeCooldownSec(sec)}
              aria-pressed={cooldownSec === sec}
              className={`min-h-[34px] min-w-[34px] px-1.5 rounded-lg border font-mono text-[11px] font-bold tabular-nums ${
                cooldownSec === sec
                  ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]'
                  : 'bg-[#1B222C] border-[#26303D] text-[#8896AA]'
              }`}
            >
              {sec}s
            </button>
          ))}
        </div>

        {torchSupported && (
          <button
            type="button"
            onClick={onToggleTorch}
            className={`min-h-[38px] px-3 rounded-xl border text-[12px] font-semibold flex items-center gap-1.5 transition-colors shrink-0 ${
              torchOn
                ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]'
                : 'bg-[#1B222C] border-[#313E50] text-[#97A3B4]'
            }`}
            aria-pressed={torchOn}
          >
            {torchOn ? (
              <FlashlightOff className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            ) : (
              <Flashlight className="w-4 h-4" aria-hidden="true" />
            )}
            <span>Latarka</span>
          </button>
        )}
      </div>
    </div>
  );
}

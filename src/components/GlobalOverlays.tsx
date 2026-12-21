import { ShiftHandoverModal } from '../features/global/shift/ShiftHandoverModal';
import { VoiceSettingsModal } from './VoiceSettingsModal';
import type {
  GateDelivery,
  GateDispatch,
  GateDriver,
  GateUnit,
} from '../types/gate';
import type { AtypicalRecord, PackageRecord } from '../types/packages';
import type { LocalPhotoRecord } from '../types/t1AndBuffer';

export interface GlobalOverlaysProps {
  shiftHandoverOpen: boolean;
  onCloseShiftHandover: () => void;
  voiceSettingsOpen: boolean;
  onCloseVoiceSettings: () => void;
  packages: readonly PackageRecord[];
  atypicalRecords: readonly AtypicalRecord[];
  deliveries: readonly GateDelivery[];
  units: readonly GateUnit[];
  dispatches: readonly GateDispatch[];
  drivers: readonly GateDriver[];
  localPhotos: readonly LocalPhotoRecord[];
  pendingOutboxCount: number;
  deadLetterCount: number;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function GlobalOverlays({
  shiftHandoverOpen,
  onCloseShiftHandover,
  voiceSettingsOpen,
  onCloseVoiceSettings,
  packages,
  atypicalRecords,
  deliveries,
  units,
  dispatches,
  drivers,
  localPhotos,
  pendingOutboxCount,
  deadLetterCount,
  onToast,
}: GlobalOverlaysProps) {
  return (
    <>
      <ShiftHandoverModal
        open={shiftHandoverOpen}
        onClose={onCloseShiftHandover}
        packages={packages}
        atypicalRecords={atypicalRecords}
        deliveries={deliveries}
        units={units}
        dispatches={dispatches}
        drivers={drivers}
        localPhotos={localPhotos}
        pendingOutboxCount={pendingOutboxCount}
        deadLetterCount={deadLetterCount}
        onToast={onToast}
      />
      <VoiceSettingsModal
        open={voiceSettingsOpen}
        onClose={onCloseVoiceSettings}
        onToast={onToast}
      />
    </>
  );
}

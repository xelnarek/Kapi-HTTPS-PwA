import { useEffect, useState } from 'react';
import { ConflictDialog } from './ConflictDialog';
import { DeadLetterDialog } from './DeadLetterDialog';
import { ToastBanner, type ToastMessage } from './ToastBanner';
import { ZebraPopover } from './ZebraPopover';
import type { UserRole } from '../config/roles';
import { PinSwitchDialog } from '../features/auth/PinSwitchDialog';
import type { useZebraState } from '../features/zebra/useZebraState';
import { ZebraPanelModal } from '../features/zebra/ZebraPanelModal';
import { syncEngine } from '../sync/syncEngine';
import type { PrinterBridgeStatus, ShiftOperator } from '../types/auth';
import type { SyncConflictRecord, SyncOutboxItem } from '../types/sync';

import { GlobalOverlays } from './GlobalOverlays';
import type {
  GateDelivery,
  GateDispatch,
  GateDriver,
  GateUnit,
} from '../types/gate';
import type { AtypicalRecord, PackageRecord } from '../types/packages';
import type { LocalPhotoRecord } from '../types/t1AndBuffer';

interface AppOverlaysProps {
  zebraOpen: boolean;
  setZebraOpen: (open: boolean) => void;
  pinDialogOpen: boolean;
  setPinDialogOpen: (open: boolean) => void;
  deadLettersOpen: boolean;
  setDeadLettersOpen: (open: boolean) => void;
  conflictsOpen?: boolean;
  setConflictsOpen?: (open: boolean) => void;
  shiftHandoverOpen?: boolean;
  setShiftHandoverOpen?: (open: boolean) => void;
  voiceSettingsOpen?: boolean;
  setVoiceSettingsOpen?: (open: boolean) => void;
  packages?: readonly PackageRecord[];
  atypicalRecords?: readonly AtypicalRecord[];
  deliveries?: readonly GateDelivery[];
  units?: readonly GateUnit[];
  dispatches?: readonly GateDispatch[];
  drivers?: readonly GateDriver[];
  localPhotos?: readonly LocalPhotoRecord[];
  pendingOutboxCount?: number;
  deadLetterCount?: number;
  activeOperator: ShiftOperator;
  operators: ShiftOperator[];
  activeOperatorId: string;
  onUpdateOperators: (next: ShiftOperator[]) => void;
  onSelectOperator: (id: string) => void;
  printerStatus: PrinterBridgeStatus;
  zebra: ReturnType<typeof useZebraState>;
  isMockMode: boolean;
  hidEnabled?: boolean;
  onToggleHid?: () => void;
  activeRole: UserRole;
  onSwitchMockRole: (role: UserRole) => void;
  deadLetters: SyncOutboxItem[];
  conflicts: SyncConflictRecord[];
  toast: ToastMessage | null;
  onDismissToast: () => void;
  onNotifyByTone: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function AppOverlays({
  zebraOpen,
  setZebraOpen,
  pinDialogOpen,
  setPinDialogOpen,
  deadLettersOpen,
  setDeadLettersOpen,
  conflictsOpen: controlledConflictsOpen,
  setConflictsOpen: setControlledConflictsOpen,
  shiftHandoverOpen = false,
  setShiftHandoverOpen,
  voiceSettingsOpen = false,
  setVoiceSettingsOpen,
  packages = [],
  atypicalRecords = [],
  deliveries = [],
  units = [],
  dispatches = [],
  drivers = [],
  localPhotos = [],
  pendingOutboxCount = 0,
  deadLetterCount = 0,
  activeOperator,
  operators,
  activeOperatorId,
  onUpdateOperators,
  onSelectOperator,
  printerStatus,
  zebra,
  isMockMode,
  hidEnabled,
  onToggleHid,
  activeRole,
  onSwitchMockRole,
  deadLetters,
  conflicts,
  toast,
  onDismissToast,
  onNotifyByTone,
}: AppOverlaysProps) {
  const [internalConflictsOpen, setInternalConflictsOpen] = useState(false);
  const conflictsOpen = controlledConflictsOpen ?? internalConflictsOpen;
  const setConflictsOpen = setControlledConflictsOpen ?? setInternalConflictsOpen;

  useEffect(() => {
    if (conflicts.length > 0) setConflictsOpen(true);
    else setConflictsOpen(false);
  }, [conflicts.length, setConflictsOpen]);

  return (
    <>
      <ZebraPopover
        open={zebraOpen}
        operator={activeOperator}
        printerStatus={printerStatus}
        queuedCount={zebra.queuedCount}
        hasError={zebra.hasError}
        hidEnabled={hidEnabled}
        isMockMode={isMockMode}
        activeRole={activeRole}
        onSwitchMockRole={onSwitchMockRole}
        onToggleHid={onToggleHid}
        onOpenZebraPanel={() => zebra.openForTarget(null)}
        onClose={() => setZebraOpen(false)}
        onOpenPinSwitch={() => setPinDialogOpen(true)}
      />
      <ZebraPanelModal
        open={zebra.panelOpen}
        config={zebra.config}
        queue={zebra.queue}
        bridgeOnline={zebra.bridgeOnline}
        pinging={zebra.pinging}
        draftTarget={zebra.draftTarget}
        onClose={() => zebra.setPanelOpen(false)}
        onSaveConfig={zebra.saveConfig}
        onPingBridge={zebra.pingBridge}
        onEnqueue={zebra.enqueueJob}
        onRetryJob={zebra.sendJob}
        onDeleteJob={zebra.deleteJob}
        onClearQueue={zebra.clearQueue}
        onToast={onNotifyByTone}
      />
      <PinSwitchDialog
        open={pinDialogOpen}
        operators={operators}
        activeOperatorId={activeOperatorId}
        onClose={() => setPinDialogOpen(false)}
        onUpdateOperators={onUpdateOperators}
        onSelectOperator={onSelectOperator}
      />
      <DeadLetterDialog
        open={deadLettersOpen}
        items={deadLetters}
        onClose={() => setDeadLettersOpen(false)}
        onRetry={(id) => void syncEngine.retryDeadLetter(id)}
        onRetryAll={() => {
          void syncEngine.retryAllDeadLetters().then((count) => {
            if (count > 0) onNotifyByTone(`Ponowiono wysyłkę ${count} wpisów z kolejki.`, 'info');
          });
        }}
        onCancel={(id) => void syncEngine.cancelDeadLetter(id)}
      />
      <ConflictDialog
        open={conflictsOpen && conflicts.length > 0}
        conflicts={conflicts}
        onClose={() => setConflictsOpen(false)}
        onAcceptServer={(id) => {
          void syncEngine.resolveConflict(id, 'ACCEPT_SERVER').then((res) => {
            onNotifyByTone(
              res.ok ? 'Przyjęto aktualną wersję z serwera.' : (res.error ?? 'Błąd konfliktu.'),
              res.ok ? 'info' : 'danger',
            );
          });
        }}
        onKeepLocal={(id) => {
          void syncEngine.resolveConflict(id, 'KEEP_LOCAL').then((res) => {
            onNotifyByTone(
              res.ok ? 'Zakolejkowano Twoją zmianę na aktualnej wersji serwera.' : (res.error ?? 'Blokada nadpisania.'),
              res.ok ? 'warning' : 'danger',
            );
          });
        }}
      />
      <GlobalOverlays
        shiftHandoverOpen={shiftHandoverOpen}
        onCloseShiftHandover={() => setShiftHandoverOpen?.(false)}
        voiceSettingsOpen={voiceSettingsOpen}
        onCloseVoiceSettings={() => setVoiceSettingsOpen?.(false)}
        packages={packages}
        atypicalRecords={atypicalRecords}
        deliveries={deliveries}
        units={units}
        dispatches={dispatches}
        drivers={drivers}
        localPhotos={localPhotos}
        pendingOutboxCount={pendingOutboxCount}
        deadLetterCount={deadLetterCount}
        onToast={onNotifyByTone}
      />
      <ToastBanner toast={toast} onDismiss={onDismissToast} />
    </>
  );
}

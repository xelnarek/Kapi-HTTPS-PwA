import { useState } from 'react';
import { ModuleStub } from '../../components/ModuleStub';
import { DRAFT_KEYS } from '../../config/constants';
import { getGlobalStub } from '../../config/moduleStubs';
import { getRoleLabel, type UserRole } from '../../config/roles';
import { saveDraft } from '../../db/kapiDb';
import type { GateDeliveryInput, GateDispatchInput, GateUnitInput } from '../../services/gateCrudHelper';
import type { WmsRepository } from '../../services/repository';
import type { GlobalTab } from '../../types/auth';
import type {
  GateAuditEntry,
  GateDelivery,
  GateDispatch,
  GateDispatchReopenEntry,
  GateDispatchUnit,
  GateDriver,
  GatePhoto,
  GateScopeFilter,
  GateUnit,
  GateUnitStatus,
  GlobalDashboardSummary,
} from '../../types/gate';
import type { AtypicalRecord } from '../../types/packages';
import type { ConnectionState } from '../../types/sync';
import type { LocalPhotoRecord } from '../../types/t1AndBuffer';
import type { ZebraDraftTarget } from '../zebra/useZebraState';
import { DeliveriesTab } from './deliveries/DeliveriesTab';
import { DispatchesTab } from './dispatches/DispatchesTab';
import { GateTab } from './gate/GateTab';
import { GlobalDashboardTab } from './GlobalDashboardTab';
import { InventoryTab } from './inventory/InventoryTab';
import { PhotosTab } from './photos/PhotosTab';
import { TeamTab } from './team/TeamTab';

interface GlobalTabRouterProps {
  activeTab: GlobalTab;
  scope: GateScopeFilter;
  summary: GlobalDashboardSummary;
  connection: ConnectionState;
  pendingCount: number;
  repoMode: 'MOCK' | 'FIREBASE';
  deliveries: GateDelivery[];
  units: GateUnit[];
  dispatches: GateDispatch[];
  dispatchUnits: GateDispatchUnit[];
  reopenHistory: GateDispatchReopenEntry[];
  photos: GatePhoto[];
  localPhotos: LocalPhotoRecord[];
  drivers: GateDriver[];
  gateAudit: GateAuditEntry[];
  atypicalRecords: AtypicalRecord[];
  actorUid: string;
  userRole: UserRole;
  repo: WmsRepository;
  onChangeScope: (next: GateScopeFilter) => void;
  onSelectTab: (tab: GlobalTab) => void;
  onPrintUnit: (target: ZebraDraftTarget) => void;
  onOpenShiftHandover?: () => void;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
  teamProps: {
    deadLetterCount: number;
    zebraOnline: boolean;
    zebraQueuedCount: number;
    updateAvailable: boolean;
    isMockMode: boolean;
    onSwitchMockRole: (role: UserRole) => void;
    onOpenDeadLetters: () => void;
    onCheckSwUpdate: () => void;
  };
}

export function GlobalTabRouter(props: GlobalTabRouterProps) {
  const { activeTab, repo, actorUid, userRole } = props;
  const [pendingDeliveryId, setPendingDeliveryId] = useState<string | null>(null);
  const refreshGate = () => repo.refreshGateData?.() ?? Promise.resolve();

  if (activeTab === 'PULPIT') {
    return (
      <GlobalDashboardTab
        activeTab={activeTab}
        scope={props.scope}
        summary={props.summary}
        connection={props.connection}
        pendingCount={props.pendingCount}
        repoMode={props.repoMode}
        deliveries={props.deliveries}
        onChangeScope={(next) => {
          props.onChangeScope(next);
          void saveDraft(DRAFT_KEYS.GLOBAL_SCOPE, next);
        }}
        onNavigate={props.onSelectTab}
        onOpenDelivery={(deliveryId) => {
          setPendingDeliveryId(deliveryId);
          props.onSelectTab('DOSTAWY');
        }}
        onOpenShiftHandover={props.onOpenShiftHandover}
      />
    );
  }
  if (activeTab === 'DOSTAWY') {
    return (
      <DeliveriesTab
        deliveries={props.deliveries}
        units={props.units}
        dispatches={props.dispatches}
        photos={props.photos}
        localPhotos={props.localPhotos}
        gateAudit={props.gateAudit}
        mode={props.repoMode}
        initialSelectedDeliveryId={pendingDeliveryId}
        onClearInitialDelivery={() => setPendingDeliveryId(null)}
        actorUid={actorUid}
        userRole={userRole}
        onRefresh={refreshGate}
        onSaveDelivery={(input: GateDeliveryInput) => repo.saveGateDelivery({ ...input, userRole })}
        onDeleteDelivery={(id) => repo.deleteGateDelivery(id, actorUid, userRole)}
        onSaveUnits={(inputs: GateUnitInput[]) => repo.saveGateUnits(inputs)}
        onDeleteUnit={(id) => repo.deleteGateUnit(id, actorUid, userRole)}
        onApproveReport={(id, ref) => repo.approveDeliveryExportReport(id, ref, actorUid, userRole)}
        onCloseForming={(id) => repo.closeDeliveryForming(id, actorUid)}
        onLoadOlderDeliveries={async (after) => (await repo.loadOlderGateDeliveries?.(after))?.length ?? 0}
        onPrintUnit={props.onPrintUnit}
        onToast={props.onToast}
      />
    );
  }
  if (activeTab === 'WYDANIA') {
    return (
      <DispatchesTab
        dispatches={props.dispatches}
        dispatchUnits={props.dispatchUnits}
        units={props.units}
        deliveries={props.deliveries}
        reopenHistory={props.reopenHistory}
        actorUid={actorUid}
        userRole={userRole}
        onSaveDispatch={(input: GateDispatchInput) => repo.saveGateDispatch(input)}
        onAssignUnit={(dId, uId) => repo.assignUnitToDispatch(dId, uId, actorUid)}
        onUnassignUnit={(dId, uId) => repo.unassignUnitFromDispatch(dId, uId, actorUid)}
        onSetLoaded={(dId, uId, loaded) => repo.setDispatchUnitLoaded(dId, uId, loaded, actorUid)}
        onCloseDispatch={(dId, overrideNote) => repo.closeDispatch({ dispatchId: dId, actorUid, userRole, overrideNote })}
        onReopenDispatch={(dId, reason) => repo.reopenDispatch({ dispatchId: dId, actorUid, userRole, reason })}
        onLoadArchived={(after) => repo.loadArchivedDispatches(after)}
        onToast={props.onToast}
      />
    );
  }
  if (activeTab === 'STANY') {
    return (
      <InventoryTab
        deliveries={props.deliveries}
        units={props.units}
        dispatches={props.dispatches}
        dispatchUnits={props.dispatchUnits}
        reopenHistory={props.reopenHistory}
        drivers={props.drivers}
        photos={props.photos}
        localPhotos={props.localPhotos}
        gateAudit={props.gateAudit}
        actorUid={actorUid}
        mode={props.repoMode}
        userRole={userRole}
        onRefresh={refreshGate}
        onUpdateUnit={(input: {
          unitId: string;
          patch: { location?: string; status?: GateUnitStatus; isDamaged?: boolean; damageNote?: string; blockReason?: string };
          reason?: string;
        }) => repo.updateGateUnitState({ ...input, actorUid, userRole })}
        onLoadOlderUnits={async (after) => (await repo.loadOlderGateUnits?.(after))?.length ?? 0}
        onPrintUnit={props.onPrintUnit}
        onToast={props.onToast}
      />
    );
  }

  if (activeTab === 'BRAMA') {
    return (
      <GateTab
        drivers={props.drivers}
        deliveries={props.deliveries}
        dispatches={props.dispatches}
        actorUid={actorUid}
        userRole={userRole}
        mode={props.repoMode}
        onRefresh={refreshGate}
        onSaveDriver={(input) => repo.saveGateDriver(input)}
        onCheckout={(driverId) => repo.checkoutGateDriver(driverId, actorUid)}
        onUndoCheckout={(driverId) => repo.undoCheckoutGateDriver(driverId, actorUid, userRole)}
        onAnonymizeExpired={() => repo.anonymizeExpiredDrivers(actorUid, userRole)}
        onToast={props.onToast}
      />
    );
  }
  if (activeTab === 'KARTOTEKA') {
    return (
      <PhotosTab
        photos={props.photos}
        localPhotos={props.localPhotos}
        deliveries={props.deliveries}
        units={props.units}
        dispatches={props.dispatches}
        atypicalRecords={props.atypicalRecords}
        actorUid={actorUid}
        userRole={userRole}
        repoMode={props.repoMode}
        onAddPhoto={(input) => repo.addKartotekaPhoto(input)}
        onRetryPhoto={(photoId) => repo.retryKartotekaPhotoUpload(photoId, actorUid)}
        onDeletePhoto={(photoId) => repo.deleteKartotekaPhoto(photoId, actorUid, userRole)}
        onPurgeExpired={() => repo.purgeExpiredKartotekaPhotos(actorUid, userRole)}
        onToast={props.onToast}
      />
    );
  }

  if (activeTab === 'ZESPOL') {
    return (
      <TeamTab
        repoMode={props.repoMode}
        actorUid={actorUid}
        userRole={userRole}
        pendingOutboxCount={props.pendingCount}
        deadLetterCount={props.teamProps.deadLetterCount}
        zebraOnline={props.teamProps.zebraOnline}
        zebraQueuedCount={props.teamProps.zebraQueuedCount}
        updateAvailable={props.teamProps.updateAvailable}
        onSwitchMockRole={props.teamProps.isMockMode ? props.teamProps.onSwitchMockRole : undefined}
        onOpenDeadLetters={props.teamProps.onOpenDeadLetters}
        onCheckSwUpdate={props.teamProps.onCheckSwUpdate}
        onToast={props.onToast}
      />
    );
  }

  const stub = getGlobalStub(activeTab, getRoleLabel(userRole));
  return (
    <ModuleStub
      title={stub.title}
      phase={stub.phase}
      summary={stub.summary}
      contractItems={stub.contracts}
      onBack={() => props.onSelectTab('PULPIT')}
      backLabel="Wróć do Pulpitu"
    />
  );
}

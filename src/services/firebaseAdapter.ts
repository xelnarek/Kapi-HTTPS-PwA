import type { Unsubscribe } from 'firebase/firestore';
import { COLLECTIONS } from '../config/constants';
import { safeLog } from '../config/env';
import { getFirebaseBundle } from '../config/firebase';
import { UserRole } from '../config/roles';
import { kapiDb } from '../db/kapiDb';
import { syncEngine } from '../sync/syncEngine';
import type { Department } from '../types/auth';
import type { GateDispatch, GateUnitStatus } from '../types/gate';
import type { PackageRecord, PackageSector, PackageStatus } from '../types/packages';
import { SyncOpType } from '../types/sync';
import { startFirebaseListeners } from './firebaseListeners';
import { pushFirebaseOutboxItem } from './firebasePush';
import {
  emitRepoSnapshotToListeners,
  loadArchivedPackagesRemote,
  loadOlderAtypicalRemote,
  loadOlderDeliveriesRemote,
  loadOlderPackagesRemote,
  loadOlderUnitsRemote,
} from './repoHistoryLoaders';
import {
  approveDeliveryExportReportOp, closeDeliveryFormingOp, deleteGateDeliveryOp, deleteGateUnitOp,
  saveGateDeliveryOp, saveGateDispatchOp, saveGateUnitsOp, setDispatchUnitLoadedOp, updateGateUnitStateOp,
  type GateDeliveryInput, type GateDispatchInput, type GateUnitInput,
} from './gateCrudHelper';
import {
  anonymizeExpiredDriversOp, checkoutGateDriverOp, saveGateDriverOp, undoCheckoutGateDriverOp, type GateDriverInput,
} from './gateDriverRepoHelper';
import {
  addLocalPhotoOp, deletePhotoOp, purgeExpiredLocalPhotosOp, uploadOrRetryPhotoLive, type AddPhotoInput,
} from './gatePhotoRepoHelper';
import { assignUnitInFirebaseTx, loadArchivedDispatchesFirebase } from './gateFirebaseTx';
import { assignUnitLocal, closeDispatchLocal, reopenDispatchLocal, unassignUnitLocal } from './gateRepoHelper';
import type { AtypicalUpsertInput, PackageUpsertInput, RepositoryStateListener, WmsRepository } from './repository';
import { acceptServerConflictRecord, pullLatestPackagesAndAtypical } from './packageFirebaseSync';
import { batchIssuePackagesLocal, batchUpdatePackagesField, savePackageRecordLocal } from './packageLocalOps';
import { buildAndSaveAtypicalRecord, removeAtypicalRecordAndPhoto } from './t1RepoHelper';

export class FirebaseAdapter implements WmsRepository {
  readonly mode = 'FIREBASE' as const;
  private listeners = new Set<RepositoryStateListener>();
  private activeUnsubscribes: Unsubscribe[] = [];
  private activeDepartment: Department = 'PACZKI';
  private activeRole: UserRole = UserRole.WAREHOUSE;
  private pausedByVisibility = false;
  private lastUndoId: string | null = null;
  private emitTimer: ReturnType<typeof setTimeout> | null = null;

  async init(): Promise<void> {
    const bundle = getFirebaseBundle();
    if (!bundle) throw new Error('Brak konfiguracji Firebase w zmiennych środowiskowych.');

    syncEngine.configure({
      transport: pushFirebaseOutboxItem,
      onAuthRefreshRequested: async () => {
        try {
          const user = bundle.auth.currentUser;
          if (!user) return false;
          await user.getIdToken(true);
          return true;
        } catch (err) {
          safeLog('warn', 'Nie udało się odświeżyć tokenu sesji', err);
          return false;
        }
      },
      onConflictAcceptedServer: async (conflict) => {
        await acceptServerConflictRecord(conflict);
        await this.emitAllFromLocal();
      },
    });
    this.restartListeners();
    void this.forceCloudRefresh().catch(() => undefined);
  }

  subscribe(listener: RepositoryStateListener): () => void {
    this.listeners.add(listener);
    void this.emitTo([listener]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setActiveDepartment(department: Department): void {
    if (this.activeDepartment === department) return;
    this.activeDepartment = department;
    this.restartListeners();
  }

  setUserRole(role: UserRole): void {
    if (this.activeRole === role) return;
    this.activeRole = role;
    this.restartListeners();
  }

  setVisibilityPaused(paused: boolean): void {
    if (this.pausedByVisibility === paused) return;
    this.pausedByVisibility = paused;
    if (paused) this.stopListeners();
    else this.restartListeners();
  }

  async upsertPackage(input: PackageUpsertInput) {
    const { record } = await savePackageRecordLocal(input, 'FIREBASE');
    this.lastUndoId = record.id;
    await this.emitAllFromLocal();
    return record;
  }

  async batchUpsertPackages(items: PackageUpsertInput[]) {
    const saved: PackageRecord[] = [];
    for (const item of items) saved.push((await savePackageRecordLocal(item, 'FIREBASE')).record);
    await this.emitAllFromLocal();
    return saved;
  }

  async batchUpdatePackageStatus(ids: string[], status: PackageStatus, updatedByUid: string, _operatorName: string) {
    await batchUpdatePackagesField(ids, { status }, updatedByUid, 'FIREBASE');
    await this.emitAllFromLocal();
  }

  async batchUpdatePackageSector(ids: string[], sector: PackageSector, updatedByUid: string, _operatorName: string) {
    await batchUpdatePackagesField(ids, { sector }, updatedByUid, 'FIREBASE');
    await this.emitAllFromLocal();
  }

  async batchIssuePackagesToSector(ids: string[], sector: PackageSector, updatedByUid: string, _operatorName: string) {
    const res = await batchIssuePackagesLocal(ids, sector, updatedByUid, 'FIREBASE');
    await this.emitAllFromLocal();
    return res;
  }

  async deletePackages(ids: string[], _updatedByUid: string, _operatorName: string) {
    await kapiDb.packages.bulkDelete(ids);
    for (const id of ids) await syncEngine.enqueue(COLLECTIONS.PACKAGES, id, SyncOpType.DELETE, { id });
    await this.emitAllFromLocal();
  }

  async clearPackages(_updatedByUid: string, _operatorName: string) {
    await kapiDb.packages.clear();
    await syncEngine.enqueue(COLLECTIONS.PACKAGES, '*', SyncOpType.CLEAR_COLLECTION, { clearedAt: Date.now() });
    await this.emitAllFromLocal();
  }

  async upsertAtypicalRecord(input: AtypicalUpsertInput) {
    const record = await buildAndSaveAtypicalRecord(input, 'FIREBASE');
    await this.emitAllFromLocal();
    return record;
  }

  async batchUpsertAtypicalRecords(items: AtypicalUpsertInput[]) {
    const saved = [];
    for (const item of items) saved.push(await buildAndSaveAtypicalRecord(item, 'FIREBASE'));
    await this.emitAllFromLocal();
    return saved;
  }

  async deleteAtypicalRecord(id: string, _updatedByUid: string, _operatorName: string) {
    await removeAtypicalRecordAndPhoto(id);
    await this.emitAllFromLocal();
  }

  async saveGateDelivery(input: GateDeliveryInput) {
    const res = await saveGateDeliveryOp(input, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async deleteGateDelivery(deliveryId: string, actorUid: string, userRole: UserRole) {
    const res = await deleteGateDeliveryOp(deliveryId, actorUid, userRole, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async approveDeliveryExportReport(deliveryId: string, reportRef: string, actorUid: string, userRole?: UserRole) {
    const res = await approveDeliveryExportReportOp(deliveryId, reportRef, actorUid, 'FIREBASE', userRole);
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async closeDeliveryForming(deliveryId: string, actorUid: string) {
    const res = await closeDeliveryFormingOp(deliveryId, actorUid, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async saveGateUnits(inputs: GateUnitInput[]) {
    const res = await saveGateUnitsOp(inputs, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async deleteGateUnit(unitId: string, actorUid: string, userRole: UserRole) {
    const res = await deleteGateUnitOp(unitId, actorUid, userRole, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async updateGateUnitState(input: {
    unitId: string;
    patch: { location?: string; status?: GateUnitStatus; isDamaged?: boolean; damageNote?: string; blockReason?: string };
    actorUid: string;
    userRole: UserRole;
    reason?: string;
  }) {
    const res = await updateGateUnitStateOp({ ...input, mode: 'FIREBASE' });
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async saveGateDispatch(input: GateDispatchInput) {
    const res = await saveGateDispatchOp(input, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async assignUnitToDispatch(dispatchId: string, unitId: string, actorUid: string) {
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      const txRes = await assignUnitInFirebaseTx(dispatchId, unitId, actorUid);
      if (!txRes.ok) return { ok: false, error: txRes.error };
    }
    const res = await assignUnitLocal(dispatchId, unitId, actorUid, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async unassignUnitFromDispatch(dispatchId: string, unitId: string, actorUid: string) {
    const res = await unassignUnitLocal(dispatchId, unitId, actorUid, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async setDispatchUnitLoaded(dispatchId: string, unitId: string, loaded: boolean, actorUid: string) {
    const res = await setDispatchUnitLoadedOp(dispatchId, unitId, loaded, actorUid, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async closeDispatch(input: { dispatchId: string; actorUid: string; userRole: UserRole; overrideNote?: string }) {
    const res = await closeDispatchLocal({ ...input, mode: 'FIREBASE' });
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async reopenDispatch(input: { dispatchId: string; actorUid: string; userRole: UserRole; reason: string }) {
    const res = await reopenDispatchLocal({ ...input, mode: 'FIREBASE' });
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async loadArchivedDispatches(afterUpdatedAt: number | null): Promise<GateDispatch[]> {
    const items = await loadArchivedDispatchesFirebase(afterUpdatedAt);
    if (items.length > 0) await this.emitAllFromLocal();
    return items;
  }

  async saveGateDriver(input: GateDriverInput) {
    const res = await saveGateDriverOp(input, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async checkoutGateDriver(driverId: string, actorUid: string) {
    const res = await checkoutGateDriverOp(driverId, actorUid, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async undoCheckoutGateDriver(driverId: string, actorUid: string, userRole: UserRole) {
    const res = await undoCheckoutGateDriverOp(driverId, actorUid, userRole, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async anonymizeExpiredDrivers(actorUid: string, userRole: UserRole) {
    const res = await anonymizeExpiredDriversOp(actorUid, userRole, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async addKartotekaPhoto(input: AddPhotoInput) {
    const res = await addLocalPhotoOp(input, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async retryKartotekaPhotoUpload(photoId: string, actorUid: string) {
    const res = await uploadOrRetryPhotoLive(photoId, actorUid);
    await this.emitAllFromLocal();
    return res;
  }

  async deleteKartotekaPhoto(photoId: string, actorUid: string, userRole: UserRole) {
    const res = await deletePhotoOp(photoId, actorUid, userRole, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async purgeExpiredKartotekaPhotos(actorUid: string, userRole: UserRole) {
    const res = await purgeExpiredLocalPhotosOp(actorUid, userRole, 'FIREBASE');
    if (res.ok) await this.emitAllFromLocal();
    return res;
  }

  async undoLastScan(_operatorName: string): Promise<PackageRecord | null> {
    if (!this.lastUndoId) return null;
    const id = this.lastUndoId;
    this.lastUndoId = null;
    const existing = await kapiDb.packages.get(id);
    if (!existing) return null;
    await kapiDb.packages.delete(id);
    await syncEngine.enqueue(COLLECTIONS.PACKAGES, id, SyncOpType.DELETE, { id });
    await this.emitAllFromLocal();
    return existing;
  }

  loadArchivedPackages = (afterUpdatedAt: number | null) => loadArchivedPackagesRemote(afterUpdatedAt, () => this.emitAllFromLocal());
  loadOlderPackages = (afterUpdatedAt: number | null) => loadOlderPackagesRemote(afterUpdatedAt, () => this.emitAllFromLocal());
  loadOlderAtypicalRecords = (afterUpdatedAt: number | null) => loadOlderAtypicalRemote(afterUpdatedAt, () => this.emitAllFromLocal());
  loadOlderGateDeliveries = (afterUpdatedAt: number | null) => loadOlderDeliveriesRemote(afterUpdatedAt, () => this.emitAllFromLocal());
  loadOlderGateUnits = (afterUpdatedAt: number | null) => loadOlderUnitsRemote(afterUpdatedAt, () => this.emitAllFromLocal());

  async refreshGateData(): Promise<void> {
    await this.emitAllFromLocal();
  }

  async forceCloudRefresh() {
    const res = await pullLatestPackagesAndAtypical();
    await this.emitAllFromLocal();
    return res;
  }

  dispose(): void {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    this.stopListeners();
    this.listeners.clear();
  }

  private stopListeners(): void {
    for (const unsub of this.activeUnsubscribes) unsub();
    this.activeUnsubscribes = [];
  }

  private restartListeners(): void {
    this.stopListeners();
    if (this.pausedByVisibility) return;
    this.activeUnsubscribes = startFirebaseListeners(
      this.activeDepartment,
      this.activeRole,
      () => this.scheduleEmitFromListeners(),
    );
  }

  private scheduleEmitFromListeners(): Promise<void> {
    if (this.emitTimer) return Promise.resolve();
    return new Promise((resolve) => {
      this.emitTimer = setTimeout(() => {
        this.emitTimer = null;
        void this.emitAllFromLocal().finally(resolve);
      }, 40);
    });
  }

  private async emitTo(targets: Iterable<RepositoryStateListener>): Promise<void> {
    await emitRepoSnapshotToListeners(targets);
  }

  private async emitAllFromLocal(): Promise<void> {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    await this.emitTo(this.listeners);
  }
}

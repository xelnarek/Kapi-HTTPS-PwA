import { COLLECTIONS } from '../config/constants';
import type { UserRole } from '../config/roles';
import { kapiDb } from '../db/kapiDb';
import {
  buildSeedAuditLogs,
  buildSeedDeliveries,
  buildSeedDispatches,
  buildSeedPackages,
  buildSeedPhotos,
  buildSeedUnits,
} from '../db/seedMock';
import { syncEngine } from '../sync/syncEngine';
import type { Department } from '../types/auth';
import type { GateDispatch, GateUnitStatus } from '../types/gate';
import type { PackageRecord, PackageSector, PackageStatus } from '../types/packages';
import { emitRepoSnapshotToListeners, sliceUpdatedBefore } from './repoHistoryLoaders';
import { SyncOpType } from '../types/sync';
import {
  approveDeliveryExportReportOp,
  closeDeliveryFormingOp,
  deleteGateDeliveryOp,
  deleteGateUnitOp,
  saveGateDeliveryOp,
  saveGateDispatchOp,
  saveGateUnitsOp,
  setDispatchUnitLoadedOp,
  updateGateUnitStateOp,
  type GateDeliveryInput,
  type GateDispatchInput,
  type GateUnitInput,
} from './gateCrudHelper';
import {
  anonymizeExpiredDriversOp,
  checkoutGateDriverOp,
  ensureGateDriversSeeded,
  saveGateDriverOp,
  undoCheckoutGateDriverOp,
  type GateDriverInput,
} from './gateDriverRepoHelper';
import {
  addLocalPhotoOp,
  deletePhotoOp,
  purgeExpiredLocalPhotosOp,
  type AddPhotoInput,
} from './gatePhotoRepoHelper';
import {
  assignUnitLocal,
  closeDispatchLocal,
  ensureGateV3Seeded,
  reopenDispatchLocal,
  unassignUnitLocal,
} from './gateRepoHelper';
import type {
  AtypicalUpsertInput,
  PackageUpsertInput,
  RepositoryStateListener,
  WmsRepository,
} from './repository';
import { batchIssuePackagesLocal, batchUpdatePackagesField, savePackageRecordLocal } from './packageLocalOps';
import {
  appendAuditEntry,
  buildAndSaveAtypicalRecord,
  ensureT1Seeded,
  removeAtypicalRecordAndPhoto,
} from './t1RepoHelper';

const SEED_FLAG_KEY = 'kapi_mock_seeded_v1';

interface UndoSnapshot {
  kind: 'created' | 'updated';
  previous: PackageRecord | null;
  currentId: string;
}

export class MockAdapter implements WmsRepository {
  readonly mode = 'MOCK' as const;
  private listeners = new Set<RepositoryStateListener>();
  private initialized = false;
  private lastUndo: UndoSnapshot | null = null;

  async init(): Promise<void> {
    if (this.initialized) return;
    syncEngine.configure({
      transport: async () => {
        await new Promise((r) => setTimeout(r, 80));
        return { ok: true };
      },
    });
    const alreadySeeded = (() => {
      try {
        return localStorage.getItem(SEED_FLAG_KEY) === '1';
      } catch {
        return false;
      }
    })();

    if (!alreadySeeded && (await kapiDb.packages.count()) === 0) {
      await kapiDb.transaction(
        'rw',
        [kapiDb.packages, kapiDb.auditLogs, kapiDb.gateDeliveries, kapiDb.gateUnits, kapiDb.gateDispatches, kapiDb.gatePhotos],
        async () => {
          await kapiDb.packages.bulkPut(buildSeedPackages());
          await kapiDb.auditLogs.bulkPut(buildSeedAuditLogs());
          await kapiDb.gateDeliveries.bulkPut(buildSeedDeliveries());
          await kapiDb.gateUnits.bulkPut(buildSeedUnits());
          await kapiDb.gateDispatches.bulkPut(buildSeedDispatches());
          await kapiDb.gatePhotos.bulkPut(buildSeedPhotos());
        },
      );
      try {
        localStorage.setItem(SEED_FLAG_KEY, '1');
      } catch {
        // ignore
      }
    }

    await ensureT1Seeded();
    await ensureGateV3Seeded();
    await ensureGateDriversSeeded();
    this.initialized = true;
    await this.notifyAll();
  }

  subscribe(listener: RepositoryStateListener): () => void {
    this.listeners.add(listener);
    void this.emitTo([listener]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setActiveDepartment(_department: Department): void {}
  setVisibilityPaused(_paused: boolean): void {}

  private async savePackageOne(input: PackageUpsertInput, recordUndo: boolean): Promise<PackageRecord> {
    const { existing, record } = await savePackageRecordLocal(input, 'MOCK');
    if (recordUndo) {
      this.lastUndo = { kind: existing ? 'updated' : 'created', previous: existing ? { ...existing } : null, currentId: record.id };
    }
    return record;
  }

  async upsertPackage(input: PackageUpsertInput) {
    const existing = input.id ? await kapiDb.packages.get(input.id) : await kapiDb.packages.where('awb').equals(input.awb).first();
    const record = await this.savePackageOne(input, true);
    await appendAuditEntry(COLLECTIONS.PACKAGES, existing ? 'UPDATE' : 'SCAN', record.awb, `${existing ? 'Zaktualizowano' : 'Zeskanowano'} ${record.carrier} ${record.awb} (${record.sector})`, input.operatorName, input.updatedByUid);
    await this.notifyAll();
    return record;
  }

  async batchUpsertPackages(items: PackageUpsertInput[]) {
    const saved: PackageRecord[] = [];
    for (const item of items) saved.push(await this.savePackageOne(item, false));
    if (saved.length > 0) {
      await appendAuditEntry(COLLECTIONS.PACKAGES, 'BATCH_UPSERT', `${saved.length}`, `Zatwierdzono wsadowo ${saved.length} wpisów do bazy paczek`, items[0].operatorName, items[0].updatedByUid);
    }
    await this.notifyAll();
    return saved;
  }

  async batchUpdatePackageStatus(ids: string[], status: PackageStatus, updatedByUid: string, operatorName: string) {
    const count = await batchUpdatePackagesField(ids, { status }, updatedByUid, 'MOCK');
    if (count > 0) await appendAuditEntry(COLLECTIONS.PACKAGES, 'BATCH_STATUS', `${count}`, `Zmieniono status ${count} wpisów na ${status}`, operatorName, updatedByUid);
    await this.notifyAll();
  }

  async batchUpdatePackageSector(ids: string[], sector: PackageSector, updatedByUid: string, operatorName: string) {
    const count = await batchUpdatePackagesField(ids, { sector }, updatedByUid, 'MOCK');
    if (count > 0) await appendAuditEntry(COLLECTIONS.PACKAGES, 'BATCH_SECTOR', `${count}`, `Przypisano sektor ${sector} do ${count} wpisów`, operatorName, updatedByUid);
    await this.notifyAll();
  }

  async batchIssuePackagesToSector(ids: string[], sector: PackageSector, updatedByUid: string, operatorName: string) {
    const res = await batchIssuePackagesLocal(ids, sector, updatedByUid, 'MOCK');
    if (res.updated > 0) await appendAuditEntry(COLLECTIONS.PACKAGES, 'BATCH_ISSUE', `${res.updated}`, `Wydano zbiorczo ${res.updated} paczek do ${sector}`, operatorName, updatedByUid);
    await this.notifyAll();
    return res;
  }

  async deletePackages(ids: string[], updatedByUid: string, operatorName: string) {
    await kapiDb.packages.bulkDelete(ids);
    for (const id of ids) void syncEngine.enqueue(COLLECTIONS.PACKAGES, id, SyncOpType.DELETE, { id });
    await appendAuditEntry(COLLECTIONS.PACKAGES, 'DELETE', `${ids.length}`, `Usunięto ${ids.length} wpisów z bazy paczek`, operatorName, updatedByUid);
    await this.notifyAll();
  }

  async clearPackages(updatedByUid: string, operatorName: string) {
    await kapiDb.packages.clear();
    void syncEngine.enqueue(COLLECTIONS.PACKAGES, '*', SyncOpType.CLEAR_COLLECTION, { clearedAt: Date.now() });
    await appendAuditEntry(COLLECTIONS.PACKAGES, 'CLEAR', 'packages', 'Wyczyszczono bieżącą listę paczek', operatorName, updatedByUid);
    await this.notifyAll();
  }

  async upsertAtypicalRecord(input: AtypicalUpsertInput) {
    const record = await buildAndSaveAtypicalRecord(input, 'MOCK');
    await appendAuditEntry(COLLECTIONS.ATYPICAL_RECORDS, 'UPSERT_T1', record.mrn, `Zapisano wpis T1/MRN ${record.mrn}`, input.operatorName, input.updatedByUid);
    await this.notifyAll();
    return record;
  }

  async batchUpsertAtypicalRecords(items: AtypicalUpsertInput[]) {
    const saved = [];
    for (const item of items) saved.push(await buildAndSaveAtypicalRecord(item, 'MOCK'));
    if (saved.length > 0) await appendAuditEntry(COLLECTIONS.ATYPICAL_RECORDS, 'IMPORT_T1', `${saved.length}`, `Zaimportowano ${saved.length} wpisów T1/MRN`, items[0].operatorName, items[0].updatedByUid);
    await this.notifyAll();
    return saved;
  }

  async deleteAtypicalRecord(id: string, updatedByUid: string, operatorName: string) {
    const removed = await removeAtypicalRecordAndPhoto(id);
    if (removed) await appendAuditEntry(COLLECTIONS.ATYPICAL_RECORDS, 'DELETE_T1', removed.mrn, `Usunięto wpis T1/MRN ${removed.mrn}`, operatorName, updatedByUid);
    await this.notifyAll();
  }

  async saveGateDelivery(input: GateDeliveryInput) {
    const res = await saveGateDeliveryOp(input, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async deleteGateDelivery(deliveryId: string, actorUid: string, userRole: UserRole) {
    const res = await deleteGateDeliveryOp(deliveryId, actorUid, userRole, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async approveDeliveryExportReport(deliveryId: string, reportRef: string, actorUid: string, userRole?: UserRole) {
    const res = await approveDeliveryExportReportOp(deliveryId, reportRef, actorUid, 'MOCK', userRole);
    if (res.ok) await this.notifyAll();
    return res;
  }

  async closeDeliveryForming(deliveryId: string, actorUid: string) {
    const res = await closeDeliveryFormingOp(deliveryId, actorUid, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async saveGateUnits(inputs: GateUnitInput[]) {
    const res = await saveGateUnitsOp(inputs, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async deleteGateUnit(unitId: string, actorUid: string, userRole: UserRole) {
    const res = await deleteGateUnitOp(unitId, actorUid, userRole, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async updateGateUnitState(input: {
    unitId: string;
    patch: { location?: string; status?: GateUnitStatus; isDamaged?: boolean; damageNote?: string; blockReason?: string };
    actorUid: string;
    userRole: UserRole;
    reason?: string;
  }) {
    const res = await updateGateUnitStateOp({ ...input, mode: 'MOCK' });
    if (res.ok) await this.notifyAll();
    return res;
  }

  async saveGateDispatch(input: GateDispatchInput) {
    const res = await saveGateDispatchOp(input, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async assignUnitToDispatch(dispatchId: string, unitId: string, actorUid: string) {
    const res = await assignUnitLocal(dispatchId, unitId, actorUid, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async unassignUnitFromDispatch(dispatchId: string, unitId: string, actorUid: string) {
    const res = await unassignUnitLocal(dispatchId, unitId, actorUid, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async setDispatchUnitLoaded(dispatchId: string, unitId: string, loaded: boolean, actorUid: string) {
    const res = await setDispatchUnitLoadedOp(dispatchId, unitId, loaded, actorUid, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async closeDispatch(input: { dispatchId: string; actorUid: string; userRole: UserRole; overrideNote?: string }) {
    const res = await closeDispatchLocal({ ...input, mode: 'MOCK' });
    if (res.ok) await this.notifyAll();
    return res;
  }

  async reopenDispatch(input: { dispatchId: string; actorUid: string; userRole: UserRole; reason: string }) {
    const res = await reopenDispatchLocal({ ...input, mode: 'MOCK' });
    if (res.ok) await this.notifyAll();
    return res;
  }

  async loadArchivedDispatches(_afterUpdatedAt: number | null): Promise<GateDispatch[]> {
    return kapiDb.gateDispatches.where('status').equals('WYJECHAL').toArray();
  }

  async saveGateDriver(input: GateDriverInput) {
    const res = await saveGateDriverOp(input, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async checkoutGateDriver(driverId: string, actorUid: string) {
    const res = await checkoutGateDriverOp(driverId, actorUid, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async undoCheckoutGateDriver(driverId: string, actorUid: string, userRole: UserRole) {
    const res = await undoCheckoutGateDriverOp(driverId, actorUid, userRole, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async anonymizeExpiredDrivers(actorUid: string, userRole: UserRole) {
    const res = await anonymizeExpiredDriversOp(actorUid, userRole, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async addKartotekaPhoto(input: AddPhotoInput) {
    const res = await addLocalPhotoOp(input, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async retryKartotekaPhotoUpload(photoId: string, _actorUid: string) {
    const local = await kapiDb.localPhotos.get(photoId);
    if (!local) return { ok: false, error: 'Nie znaleziono zdjęcia.' };
    return { ok: true, data: local };
  }

  async deleteKartotekaPhoto(photoId: string, actorUid: string, userRole: UserRole) {
    const res = await deletePhotoOp(photoId, actorUid, userRole, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async purgeExpiredKartotekaPhotos(actorUid: string, userRole: UserRole) {
    const res = await purgeExpiredLocalPhotosOp(actorUid, userRole, 'MOCK');
    if (res.ok) await this.notifyAll();
    return res;
  }

  async undoLastScan(operatorName: string): Promise<PackageRecord | null> {
    if (!this.lastUndo) return null;
    const undo = this.lastUndo;
    this.lastUndo = null;
    if (undo.kind === 'created') {
      const removed = await kapiDb.packages.get(undo.currentId);
      await kapiDb.packages.delete(undo.currentId);
      if (removed) await appendAuditEntry(COLLECTIONS.PACKAGES, 'UNDO', removed.awb, `Cofnięto skan ${removed.awb}`, operatorName, removed.updatedByUid);
      await this.notifyAll();
      return removed ?? null;
    }
    if (undo.previous) {
      await kapiDb.packages.put(undo.previous);
      await appendAuditEntry(COLLECTIONS.PACKAGES, 'UNDO', undo.previous.awb, `Przywrócono poprzedni stan dla ${undo.previous.awb}`, operatorName, undo.previous.updatedByUid);
      await this.notifyAll();
      return undo.previous;
    }
    return null;
  }

  loadArchivedPackages = async (afterUpdatedAt: number | null) =>
    sliceUpdatedBefore(await kapiDb.packages.where('status').equals('WYDANE').reverse().sortBy('updatedAt'), afterUpdatedAt);
  loadOlderPackages = async (afterUpdatedAt: number | null) =>
    sliceUpdatedBefore(await kapiDb.packages.orderBy('updatedAt').reverse().toArray(), afterUpdatedAt);
  loadOlderAtypicalRecords = async (afterUpdatedAt: number | null) =>
    sliceUpdatedBefore(await kapiDb.atypicalRecords.orderBy('updatedAt').reverse().toArray(), afterUpdatedAt);
  loadOlderGateDeliveries = async (afterUpdatedAt: number | null) =>
    sliceUpdatedBefore(await kapiDb.gateDeliveries.orderBy('updatedAt').reverse().toArray(), afterUpdatedAt);
  loadOlderGateUnits = async (afterUpdatedAt: number | null) =>
    sliceUpdatedBefore(await kapiDb.gateUnits.orderBy('updatedAt').reverse().toArray(), afterUpdatedAt);

  async refreshGateData(): Promise<void> {
    await this.notifyAll();
  }

  dispose(): void {
    this.listeners.clear();
  }

  private async emitTo(targets: Iterable<RepositoryStateListener>): Promise<void> {
    await emitRepoSnapshotToListeners(targets);
  }

  private async notifyAll(): Promise<void> {
    await this.emitTo(this.listeners);
  }
}

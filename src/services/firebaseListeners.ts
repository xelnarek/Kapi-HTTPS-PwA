import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { COLLECTIONS, SYNC_LIMITS } from '../config/constants';
import { safeLog } from '../config/env';
import { getFirebaseBundle } from '../config/firebase';
import { UserRole } from '../config/roles';
import { kapiDb } from '../db/kapiDb';
import { orphanUnitBuffer } from '../sync/orphanBuffer';
import { hasServerTimestampConflict, syncEngine } from '../sync/syncEngine';
import type { Department } from '../types/auth';
import type {
  GateDelivery,
  GateDispatch,
  GateDispatchReopenEntry,
  GateDispatchUnit,
  GateDriver,
  GatePhoto,
  GateUnit,
} from '../types/gate';
import type { AtypicalRecord, PackageRecord } from '../types/packages';
import { SyncItemStatus } from '../types/sync';
import { buildFirestoreErrorInfo, OperationType } from '../utils/firestoreErrors';
import { toMillis } from './firebasePush';

async function getPendingEntityKeys(entityType: string): Promise<Set<string>> {
  const rows = await kapiDb.syncOutbox
    .where('entityType')
    .equals(entityType)
    .toArray();
  const keys = new Set<string>();
  for (const r of rows) {
    if (r.status !== SyncItemStatus.DEAD_LETTER) {
      keys.add(r.entityKey);
    }
  }
  return keys;
}

function getRemovedDocIds(snap: QuerySnapshot): string[] {
  const removed: string[] = [];
  for (const change of snap.docChanges()) {
    if (change.type === 'removed') {
      removed.push(change.doc.id);
    }
  }
  return removed;
}

async function applyRemovedIds(
  entityType: string,
  snap: QuerySnapshot,
  deleteFn: (ids: string[]) => Promise<void>,
): Promise<boolean> {
  const removed = getRemovedDocIds(snap);
  if (removed.length === 0) return false;
  const pending = await getPendingEntityKeys(entityType);
  const safeIds = removed.filter((id) => !pending.has(id));
  if (safeIds.length === 0) return false;
  await deleteFn(safeIds);
  return true;
}

/**
 * Podpina subskrypcje Firestore w czasie rzeczywistym dla aktywnego działu,
 * obsługując również zdalne usuwanie dokumentów bez nadpisywania lokalnej kolejki offline.
 */
export function startFirebaseListeners(
  department: Department,
  userRole: UserRole,
  onUpdate: () => Promise<void>,
): Unsubscribe[] {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) return [];
  const unsubs: Unsubscribe[] = [];

  if (department === 'PACZKI') {
    const pkgQuery = query(
      collection(bundle.db, COLLECTIONS.PACKAGES),
      where('isDemoOrTest', '==', false),
      orderBy('updatedAt', 'desc'),
      limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
    );
    unsubs.push(
      onSnapshot(
        pkgQuery,
        async (snap) => {
          const pending = await getPendingEntityKeys(COLLECTIONS.PACKAGES);
          for (const change of snap.docChanges()) {
            const docSnap = change.doc;
            if (change.type === 'removed') {
              if (!pending.has(docSnap.id)) {
                await kapiDb.packages.delete(docSnap.id);
              }
              continue;
            }
            const data = docSnap.data() as PackageRecord;
            const remoteServerTs = toMillis(data.serverUpdatedAt);
            const local = await kapiDb.packages.get(docSnap.id);
            const conflict = local && pending.has(docSnap.id)
              ? hasServerTimestampConflict(local.serverUpdatedAt, remoteServerTs) &&
                local.updatedAt > (local.serverUpdatedAt ?? 0)
              : false;
            if (conflict && local) {
              syncEngine.reportConflict({
                id: `${COLLECTIONS.PACKAGES}:${docSnap.id}`,
                entityType: COLLECTIONS.PACKAGES,
                entityKey: data.awb || docSnap.id,
                localSummary: `${local.sector} · ${local.status} (${local.colliScanned}/${local.colliTotal})`,
                remoteSummary: `${data.sector} · ${data.status} (${data.colliScanned}/${data.colliTotal})`,
                localPayload: local,
                remotePayload: { ...data, id: docSnap.id, serverUpdatedAt: remoteServerTs },
                remoteServerUpdatedAt: remoteServerTs,
                lockedActiveDispatchId: null,
                createdAt: Date.now(),
              });
              continue;
            }
            await kapiDb.packages.put({
              ...data,
              id: docSnap.id,
              serverUpdatedAt: remoteServerTs,
              conflictFlag: false,
              conflictNote: undefined,
            });
          }
          await onUpdate();
        },
        (err) => safeLog('warn', 'Błąd subskrypcji paczek', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.PACKAGES)),
      ),
    );

    const t1Query = query(
      collection(bundle.db, COLLECTIONS.ATYPICAL_RECORDS),
      orderBy('updatedAt', 'desc'),
      limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
    );
    unsubs.push(
      onSnapshot(
        t1Query,
        async (snap) => {
          const pending = await getPendingEntityKeys(COLLECTIONS.ATYPICAL_RECORDS);
          for (const change of snap.docChanges()) {
            const docSnap = change.doc;
            if (change.type === 'removed') {
              if (!pending.has(docSnap.id)) {
                await kapiDb.atypicalRecords.delete(docSnap.id);
              }
              continue;
            }
            const data = docSnap.data() as AtypicalRecord;
            const local = await kapiDb.atypicalRecords.get(docSnap.id);
            await kapiDb.atypicalRecords.put({
              ...data,
              id: docSnap.id,
              serverUpdatedAt: toMillis(data.serverUpdatedAt),
              hasLocalPhoto: local?.hasLocalPhoto ?? false,
              localPhotoId: local?.localPhotoId ?? null,
            });
          }
          await onUpdate();
        },
        (err) => safeLog('warn', 'Błąd subskrypcji rejestru T1/MRN', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.ATYPICAL_RECORDS)),
      ),
    );
    return unsubs;
  }

  const delQuery = query(
    collection(bundle.db, COLLECTIONS.GATE_DELIVERIES),
    where('isDemoOrTest', '==', false),
    orderBy('updatedAt', 'desc'),
    limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
  );
  unsubs.push(
    onSnapshot(
      delQuery,
      async (snap) => {
        await applyRemovedIds(COLLECTIONS.GATE_DELIVERIES, snap, (ids) => kapiDb.gateDeliveries.bulkDelete(ids));
        const pending = await getPendingEntityKeys(COLLECTIONS.GATE_DELIVERIES);
        const deliveries: GateDelivery[] = snap.docs
          .filter((d) => !pending.has(d.id))
          .map((d) => ({
            ...(d.data() as GateDelivery),
            id: d.id,
            serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
          }));
        if (deliveries.length > 0) {
          await kapiDb.gateDeliveries.bulkPut(deliveries);
          for (const del of deliveries) {
            const reconciled = orphanUnitBuffer.reconcileWithDelivery(del);
            if (reconciled.length > 0) await kapiDb.gateUnits.bulkPut(reconciled);
          }
        }
        await onUpdate();
      },
      (err) => safeLog('warn', 'Błąd subskrypcji dostaw Global', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.GATE_DELIVERIES)),
    ),
  );

  const unitQuery = query(
    collection(bundle.db, COLLECTIONS.GATE_UNITS),
    where('isDemoOrTest', '==', false),
    orderBy('updatedAt', 'desc'),
    limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
  );
  unsubs.push(
    onSnapshot(
      unitQuery,
      async (snap) => {
        const deleted = await applyRemovedIds(COLLECTIONS.GATE_UNITS, snap, (ids) => kapiDb.gateUnits.bulkDelete(ids));
        const pending = await getPendingEntityKeys(COLLECTIONS.GATE_UNITS);
        const knownDeliveries = new Set((await kapiDb.gateDeliveries.toArray()).map((d) => d.id));
        const incoming: GateUnit[] = snap.docs.map((d) => ({
          ...(d.data() as GateUnit),
          id: d.id,
          serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
        }));
        const { ready } = orphanUnitBuffer.partitionUnits(knownDeliveries, incoming);
        if (ready.length > 0) {
          const toPut: GateUnit[] = [];
          for (const unit of ready) {
            const local = await kapiDb.gateUnits.get(unit.id);
            const hasLockConflict =
              local &&
              local.activeDispatchId &&
              unit.activeDispatchId &&
              local.activeDispatchId !== unit.activeDispatchId &&
              hasServerTimestampConflict(local.serverUpdatedAt, unit.serverUpdatedAt);
            if (hasLockConflict) {
              syncEngine.reportConflict({
                id: `${COLLECTIONS.GATE_UNITS}:${unit.id}`,
                entityType: COLLECTIONS.GATE_UNITS,
                entityKey: unit.unitCode || unit.id,
                localSummary: `Przypisana lokalnie do ${local.activeDispatchId}`,
                remoteSummary: `Zablokowana na serwerze w wydaniu ${unit.activeDispatchId}`,
                localPayload: local,
                remotePayload: unit,
                remoteServerUpdatedAt: unit.serverUpdatedAt,
                lockedActiveDispatchId: unit.activeDispatchId ?? null,
                createdAt: Date.now(),
              });
            }
            if (!pending.has(unit.id) || hasLockConflict) toPut.push(unit);
          }
          if (toPut.length > 0) await kapiDb.gateUnits.bulkPut(toPut);
          await onUpdate();
        } else if (deleted) {
          await onUpdate();
        }
      },
      (err) => safeLog('warn', 'Błąd subskrypcji jednostek Global', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.GATE_UNITS)),
    ),
  );

  const dispQuery = query(
    collection(bundle.db, COLLECTIONS.GATE_DISPATCHES),
    where('isDemoOrTest', '==', false),
    orderBy('updatedAt', 'desc'),
    limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
  );
  unsubs.push(
    onSnapshot(
      dispQuery,
      async (snap) => {
        await applyRemovedIds(COLLECTIONS.GATE_DISPATCHES, snap, (ids) => kapiDb.gateDispatches.bulkDelete(ids));
        const pending = await getPendingEntityKeys(COLLECTIONS.GATE_DISPATCHES);
        const dispatches: GateDispatch[] = snap.docs
          .filter((d) => !pending.has(d.id))
          .map((d) => ({
            ...(d.data() as GateDispatch),
            id: d.id,
            serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
          }));
        if (dispatches.length > 0) await kapiDb.gateDispatches.bulkPut(dispatches);
        await onUpdate();
      },
      (err) => safeLog('warn', 'Błąd subskrypcji wydań Global', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.GATE_DISPATCHES)),
    ),
  );

  const duQuery = query(
    collection(bundle.db, COLLECTIONS.GATE_DISPATCH_UNITS),
    orderBy('updatedAt', 'desc'),
    limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
  );
  unsubs.push(
    onSnapshot(
      duQuery,
      async (snap) => {
        await applyRemovedIds(COLLECTIONS.GATE_DISPATCH_UNITS, snap, (ids) => kapiDb.gateDispatchUnits.bulkDelete(ids));
        const pending = await getPendingEntityKeys(COLLECTIONS.GATE_DISPATCH_UNITS);
        const links: GateDispatchUnit[] = snap.docs
          .filter((d) => !pending.has(d.id))
          .map((d) => ({
            ...(d.data() as GateDispatchUnit),
            id: d.id,
            serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
          }));
        if (links.length > 0) await kapiDb.gateDispatchUnits.bulkPut(links);
        await onUpdate();
      },
      (err) => safeLog('warn', 'Błąd subskrypcji powiązań wydań', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.GATE_DISPATCH_UNITS)),
    ),
  );

  const isManagerOrAdmin = userRole === UserRole.ADMIN || userRole === UserRole.MANAGER;
  if (isManagerOrAdmin) {
    const reopenQuery = query(
      collection(bundle.db, COLLECTIONS.GATE_DISPATCH_REOPEN_HISTORY),
      orderBy('createdAt', 'desc'),
      limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
    );
    unsubs.push(
      onSnapshot(
        reopenQuery,
        async (snap) => {
          const entries: GateDispatchReopenEntry[] = snap.docs.map((d) => ({
            ...(d.data() as GateDispatchReopenEntry),
            id: d.id,
            serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
          }));
          if (entries.length > 0) await kapiDb.gateDispatchReopenHistory.bulkPut(entries);
          await onUpdate();
        },
        (err) => safeLog('warn', 'Błąd subskrypcji historii otwarć wydań', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.GATE_DISPATCH_REOPEN_HISTORY)),
      ),
    );
  }

  const canReadDrivers =
    userRole === UserRole.ADMIN ||
    userRole === UserRole.MANAGER ||
    userRole === UserRole.OFFICE;
  if (canReadDrivers) {
    const driversQuery = query(
      collection(bundle.db, COLLECTIONS.GATE_DRIVERS),
      where('isDemoOrTest', '==', false),
      orderBy('updatedAt', 'desc'),
      limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
    );
    unsubs.push(
      onSnapshot(
        driversQuery,
        async (snap) => {
          await applyRemovedIds(COLLECTIONS.GATE_DRIVERS, snap, (ids) => kapiDb.gateDrivers.bulkDelete(ids));
          const pending = await getPendingEntityKeys(COLLECTIONS.GATE_DRIVERS);
          const items: GateDriver[] = snap.docs.filter((d) => !pending.has(d.id)).map((d) => ({
            ...(d.data() as GateDriver),
            id: d.id,
            serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
          }));
          if (items.length > 0) await kapiDb.gateDrivers.bulkPut(items);
          await onUpdate();
        },
        (err) => safeLog('warn', 'Błąd subskrypcji bramy', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.GATE_DRIVERS)),
      ),
    );
  }

  const photosQuery = query(
    collection(bundle.db, COLLECTIONS.GATE_PHOTOS),
    where('isDemoOrTest', '==', false),
    orderBy('createdAt', 'desc'),
    limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
  );
  unsubs.push(
    onSnapshot(
      photosQuery,
      async (snap) => {
        await applyRemovedIds(COLLECTIONS.GATE_PHOTOS, snap, (ids) => kapiDb.gatePhotos.bulkDelete(ids));
        const pending = await getPendingEntityKeys(COLLECTIONS.GATE_PHOTOS);
        const items: GatePhoto[] = snap.docs.filter((d) => !pending.has(d.id)).map((d) => ({
          ...(d.data() as GatePhoto),
          id: d.id,
          serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
        }));
        if (items.length > 0) await kapiDb.gatePhotos.bulkPut(items);
        await onUpdate();
      },
      (err) => safeLog('warn', 'Błąd subskrypcji kartoteki zdjęć', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.GATE_PHOTOS)),
    ),
  );

  return unsubs;
}

import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Query,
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
import { partitionSnapshotChanges } from './listenerBatchHelpers';

async function getPendingEntityKeys(entityType: string): Promise<Set<string>> {
  const rows = await kapiDb.syncOutbox.where('entityType').equals(entityType).toArray();
  const keys = new Set<string>();
  for (const r of rows) {
    if (r.status !== SyncItemStatus.DEAD_LETTER) keys.add(r.entityKey);
  }
  return keys;
}

function attachSimpleBatchListener<T extends { id: string }>(
  q: Query,
  entityType: string,
  table: { bulkDelete: (ids: string[]) => Promise<void>; bulkPut: (items: T[]) => Promise<unknown> },
  onUpdate: () => Promise<void>,
  errLabel: string,
): Unsubscribe {
  return onSnapshot(
    q,
    async (snap) => {
      const changes = snap.docChanges();
      if (changes.length === 0) return;
      const pending = await getPendingEntityKeys(entityType);
      const bucket = partitionSnapshotChanges<T>(snap, pending);
      if (!bucket.hasChanges) return;
      if (bucket.removedIds.length > 0) await table.bulkDelete(bucket.removedIds);
      if (bucket.upserts.length > 0) await table.bulkPut(bucket.upserts);
      await onUpdate();
    },
    (err) => safeLog('warn', errLabel, buildFirestoreErrorInfo(err, OperationType.LIST, entityType)),
  );
}

/**
 * Subskrypcje Firestore w czasie rzeczywistym dla aktywnego działu.
 * Używa przyrostowego docChanges() oraz operacji wsadowych bulkGet/bulkPut/bulkDelete,
 * chroniąc jednocześnie lokalną kolejkę offline przed nadpisaniem.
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
          const changes = snap.docChanges();
          if (changes.length === 0) return;
          const pending = await getPendingEntityKeys(COLLECTIONS.PACKAGES);
          const removedIds: string[] = [];
          const incoming: PackageRecord[] = [];
          for (const change of changes) {
            const docSnap = change.doc;
            if (change.type === 'removed') {
              if (!pending.has(docSnap.id)) removedIds.push(docSnap.id);
              continue;
            }
            const data = docSnap.data() as PackageRecord;
            incoming.push({ ...data, id: docSnap.id, serverUpdatedAt: toMillis(data.serverUpdatedAt) });
          }

          if (removedIds.length > 0) await kapiDb.packages.bulkDelete(removedIds);
          if (incoming.length > 0) {
            const locals = await kapiDb.packages.bulkGet(incoming.map((p) => p.id));
            const toPut: PackageRecord[] = [];
            for (let i = 0; i < incoming.length; i++) {
              const remote = incoming[i];
              const local = locals[i];
              const conflict =
                local && pending.has(remote.id)
                  ? hasServerTimestampConflict(local.serverUpdatedAt, remote.serverUpdatedAt) &&
                    local.updatedAt > (local.serverUpdatedAt ?? 0)
                  : false;
              if (conflict && local) {
                syncEngine.reportConflict({
                  id: `${COLLECTIONS.PACKAGES}:${remote.id}`,
                  entityType: COLLECTIONS.PACKAGES,
                  entityKey: remote.id,
                  displayKey: remote.awb || remote.id,
                  localSummary: `${local.sector} · ${local.status} (${local.colliScanned}/${local.colliTotal})`,
                  remoteSummary: `${remote.sector} · ${remote.status} (${remote.colliScanned}/${remote.colliTotal})`,
                  localPayload: local,
                  remotePayload: remote,
                  remoteServerUpdatedAt: remote.serverUpdatedAt,
                  lockedActiveDispatchId: null,
                  createdAt: Date.now(),
                });
                continue;
              }
              if (pending.has(remote.id)) continue;
              toPut.push({ ...remote, conflictFlag: false, conflictNote: undefined });
            }
            if (toPut.length > 0) await kapiDb.packages.bulkPut(toPut);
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
          const changes = snap.docChanges();
          if (changes.length === 0) return;
          const pending = await getPendingEntityKeys(COLLECTIONS.ATYPICAL_RECORDS);
          const bucket = partitionSnapshotChanges<AtypicalRecord>(snap, pending);
          if (!bucket.hasChanges) return;
          if (bucket.removedIds.length > 0) await kapiDb.atypicalRecords.bulkDelete(bucket.removedIds);
          if (bucket.upserts.length > 0) {
            const locals = await kapiDb.atypicalRecords.bulkGet(bucket.upserts.map((r) => r.id));
            const merged = bucket.upserts.map((r, i) => ({
              ...r,
              hasLocalPhoto: locals[i]?.hasLocalPhoto ?? false,
              localPhotoId: locals[i]?.localPhotoId ?? null,
            }));
            await kapiDb.atypicalRecords.bulkPut(merged);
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
        if (snap.docChanges().length === 0) return;
        const pending = await getPendingEntityKeys(COLLECTIONS.GATE_DELIVERIES);
        const bucket = partitionSnapshotChanges<GateDelivery>(snap, pending);
        if (!bucket.hasChanges) return;
        if (bucket.removedIds.length > 0) await kapiDb.gateDeliveries.bulkDelete(bucket.removedIds);
        if (bucket.upserts.length > 0) {
          await kapiDb.gateDeliveries.bulkPut(bucket.upserts);
          const reconciledAll: GateUnit[] = [];
          for (const del of bucket.upserts) {
            const rec = orphanUnitBuffer.reconcileWithDelivery(del);
            if (rec.length > 0) reconciledAll.push(...rec);
          }
          if (reconciledAll.length > 0) await kapiDb.gateUnits.bulkPut(reconciledAll);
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
        const changes = snap.docChanges();
        if (changes.length === 0) return;
        const pending = await getPendingEntityKeys(COLLECTIONS.GATE_UNITS);
        const removedIds: string[] = [];
        const incoming: GateUnit[] = [];
        for (const change of changes) {
          const id = change.doc.id;
          if (change.type === 'removed') {
            if (!pending.has(id)) removedIds.push(id);
            continue;
          }
          incoming.push({
            ...(change.doc.data() as GateUnit),
            id,
            serverUpdatedAt: toMillis(change.doc.data().serverUpdatedAt),
          });
        }
        if (removedIds.length > 0) await kapiDb.gateUnits.bulkDelete(removedIds);
        let changed = removedIds.length > 0;
        if (incoming.length > 0) {
          const deliveryIds = await kapiDb.gateDeliveries.toCollection().primaryKeys();
          const knownDeliveries = new Set(deliveryIds.map(String));
          const { ready } = orphanUnitBuffer.partitionUnits(knownDeliveries, incoming);
          if (ready.length > 0) {
            const locals = await kapiDb.gateUnits.bulkGet(ready.map((u) => u.id));
            const toPut: GateUnit[] = [];
            for (let i = 0; i < ready.length; i++) {
              const unit = ready[i];
              const local = locals[i];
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
                  entityKey: unit.id,
                  displayKey: unit.unitCode || unit.id,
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
            if (toPut.length > 0) {
              await kapiDb.gateUnits.bulkPut(toPut);
              changed = true;
            }
          }
        }
        if (changed) await onUpdate();
      },
      (err) => safeLog('warn', 'Błąd subskrypcji jednostek Global', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.GATE_UNITS)),
    ),
  );

  unsubs.push(
    attachSimpleBatchListener<GateDispatch>(
      query(
        collection(bundle.db, COLLECTIONS.GATE_DISPATCHES),
        where('isDemoOrTest', '==', false),
        orderBy('updatedAt', 'desc'),
        limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
      ),
      COLLECTIONS.GATE_DISPATCHES,
      kapiDb.gateDispatches,
      onUpdate,
      'Błąd subskrypcji wydań Global',
    ),
    attachSimpleBatchListener<GateDispatchUnit>(
      query(
        collection(bundle.db, COLLECTIONS.GATE_DISPATCH_UNITS),
        orderBy('updatedAt', 'desc'),
        limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
      ),
      COLLECTIONS.GATE_DISPATCH_UNITS,
      kapiDb.gateDispatchUnits,
      onUpdate,
      'Błąd subskrypcji powiązań wydań',
    ),
  );

  if (userRole === UserRole.ADMIN || userRole === UserRole.MANAGER) {
    unsubs.push(
      attachSimpleBatchListener<GateDispatchReopenEntry>(
        query(
          collection(bundle.db, COLLECTIONS.GATE_DISPATCH_REOPEN_HISTORY),
          orderBy('createdAt', 'desc'),
          limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
        ),
        COLLECTIONS.GATE_DISPATCH_REOPEN_HISTORY,
        kapiDb.gateDispatchReopenHistory,
        onUpdate,
        'Błąd subskrypcji historii otwarć wydań',
      ),
    );
  }

  if (userRole === UserRole.ADMIN || userRole === UserRole.MANAGER || userRole === UserRole.OFFICE) {
    unsubs.push(
      attachSimpleBatchListener<GateDriver>(
        query(
          collection(bundle.db, COLLECTIONS.GATE_DRIVERS),
          where('isDemoOrTest', '==', false),
          orderBy('updatedAt', 'desc'),
          limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
        ),
        COLLECTIONS.GATE_DRIVERS,
        kapiDb.gateDrivers,
        onUpdate,
        'Błąd subskrypcji bramy',
      ),
    );
  }

  unsubs.push(
    attachSimpleBatchListener<GatePhoto>(
      query(
        collection(bundle.db, COLLECTIONS.GATE_PHOTOS),
        where('isDemoOrTest', '==', false),
        orderBy('createdAt', 'desc'),
        limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
      ),
      COLLECTIONS.GATE_PHOTOS,
      kapiDb.gatePhotos,
      onUpdate,
      'Błąd subskrypcji kartoteki zdjęć',
    ),
  );

  return unsubs;
}

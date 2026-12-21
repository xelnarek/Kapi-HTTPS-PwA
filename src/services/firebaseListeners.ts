import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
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
import { toMillis } from './firebasePush';

/**
 * Podpina subskrypcje Firestore wyłącznie dla aktywnego działu.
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
          for (const docSnap of snap.docs) {
            const data = docSnap.data() as PackageRecord;
            const remoteServerTs = toMillis(data.serverUpdatedAt);
            const local = await kapiDb.packages.get(docSnap.id);
            const conflict = local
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
        (err) => safeLog('warn', 'Błąd subskrypcji paczek', err),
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
          for (const docSnap of snap.docs) {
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
        (err) => safeLog('warn', 'Błąd subskrypcji rejestru T1/MRN', err),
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
        const deliveries: GateDelivery[] = snap.docs.map((d) => ({
          ...(d.data() as GateDelivery),
          id: d.id,
          serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
        }));
        await kapiDb.gateDeliveries.bulkPut(deliveries);
        for (const del of deliveries) {
          const reconciled = orphanUnitBuffer.reconcileWithDelivery(del);
          if (reconciled.length > 0) await kapiDb.gateUnits.bulkPut(reconciled);
        }
        await onUpdate();
      },
      (err) => safeLog('warn', 'Błąd subskrypcji dostaw Global', err),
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
        const knownDeliveries = new Set((await kapiDb.gateDeliveries.toArray()).map((d) => d.id));
        const incoming: GateUnit[] = snap.docs.map((d) => ({
          ...(d.data() as GateUnit),
          id: d.id,
          serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
        }));
        const { ready } = orphanUnitBuffer.partitionUnits(knownDeliveries, incoming);
        if (ready.length > 0) {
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
          }
          await kapiDb.gateUnits.bulkPut(ready);
          await onUpdate();
        }
      },
      (err) => safeLog('warn', 'Błąd subskrypcji jednostek Global', err),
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
        const dispatches: GateDispatch[] = snap.docs.map((d) => ({
          ...(d.data() as GateDispatch),
          id: d.id,
          serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
        }));
        if (dispatches.length > 0) await kapiDb.gateDispatches.bulkPut(dispatches);
        await onUpdate();
      },
      (err) => safeLog('warn', 'Błąd subskrypcji wydań Global', err),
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
        const links: GateDispatchUnit[] = snap.docs.map((d) => ({
          ...(d.data() as GateDispatchUnit),
          id: d.id,
          serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
        }));
        if (links.length > 0) await kapiDb.gateDispatchUnits.bulkPut(links);
        await onUpdate();
      },
      (err) => safeLog('warn', 'Błąd subskrypcji powiązań wydań', err),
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
        (err) => safeLog('warn', 'Błąd subskrypcji historii otwarć wydań', err),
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
          const items: GateDriver[] = snap.docs.map((d) => ({
            ...(d.data() as GateDriver),
            id: d.id,
            serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
          }));
          if (items.length > 0) await kapiDb.gateDrivers.bulkPut(items);
          await onUpdate();
        },
        (err) => safeLog('warn', 'Błąd subskrypcji bramy', err),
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
        const items: GatePhoto[] = snap.docs.map((d) => ({
          ...(d.data() as GatePhoto),
          id: d.id,
          serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
        }));
        if (items.length > 0) await kapiDb.gatePhotos.bulkPut(items);
        await onUpdate();
      },
      (err) => safeLog('warn', 'Błąd subskrypcji kartoteki zdjęć', err),
    ),
  );

  return unsubs;
}

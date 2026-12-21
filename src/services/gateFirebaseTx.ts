import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  where,
} from 'firebase/firestore';
import { COLLECTIONS, SCHEMA_VERSION, SYNC_LIMITS } from '../config/constants';
import { getFirebaseBundle } from '../config/firebase';
import { kapiDb } from '../db/kapiDb';
import type { GateDispatch, GateUnit } from '../types/gate';
import { toMillis } from './firebasePush';

/**
 * Atomowe przypisanie palety do wydania w Firebase przez runTransaction.
 * Sprawdza activeDispatchId == null po stronie serwera (brak cichego nadpisania).
 */
export async function assignUnitInFirebaseTx(
  dispatchId: string,
  unitId: string,
  actorUid: string,
): Promise<{ ok: boolean; error?: string }> {
  const bundle = getFirebaseBundle();
  if (!bundle) return { ok: false, error: 'Brak połączenia Firebase.' };
  const unitRef = doc(bundle.db, COLLECTIONS.GATE_UNITS, unitId);
  const dispRef = doc(bundle.db, COLLECTIONS.GATE_DISPATCHES, dispatchId);
  const linkRef = doc(bundle.db, COLLECTIONS.GATE_DISPATCH_UNITS, `du-${dispatchId}-${unitId}`);

  try {
    await runTransaction(bundle.db, async (tx) => {
      const [unitSnap, dispSnap] = await Promise.all([tx.get(unitRef), tx.get(dispRef)]);
      if (!unitSnap.exists()) throw new Error('Nie znaleziono palety na serwerze.');
      if (!dispSnap.exists()) throw new Error('Nie znaleziono wydania na serwerze.');
      const unitData = unitSnap.data() as GateUnit;
      const dispData = dispSnap.data() as GateDispatch;
      if (dispData.status === 'WYJECHAL') {
        throw new Error('Wydanie jest już zamknięte.');
      }
      if (unitData.activeDispatchId && unitData.activeDispatchId !== dispatchId) {
        throw new Error('Konflikt: paleta została już przypisana do innego wydania na serwerze.');
      }
      tx.set(
        unitRef,
        {
          status: 'ZALADUNEK',
          activeDispatchId: dispatchId,
          updatedAt: Date.now(),
          updatedByUid: actorUid,
          serverUpdatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      tx.set(linkRef, {
        id: `du-${dispatchId}-${unitId}`,
        dispatchId,
        unitId,
        deliveryId: unitData.deliveryId,
        unitCode: unitData.unitCode,
        loaded: false,
        loadedAt: null,
        updatedAt: Date.now(),
        updatedByUid: actorUid,
        serverUpdatedAt: serverTimestamp(),
        schemaVersion: SCHEMA_VERSION,
      });
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Konflikt przypisania palety.' };
  }
}

export async function loadArchivedDispatchesFirebase(
  afterUpdatedAt: number | null,
): Promise<GateDispatch[]> {
  const bundle = getFirebaseBundle();
  if (!bundle) return [];
  const colRef = collection(bundle.db, COLLECTIONS.GATE_DISPATCHES);
  const q = afterUpdatedAt
    ? query(
        colRef,
        where('status', '==', 'WYJECHAL'),
        orderBy('updatedAt', 'desc'),
        startAfter(afterUpdatedAt),
        limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
      )
    : query(
        colRef,
        where('status', '==', 'WYJECHAL'),
        orderBy('updatedAt', 'desc'),
        limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT),
      );
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({
    ...(d.data() as GateDispatch),
    id: d.id,
    serverUpdatedAt: toMillis(d.data().serverUpdatedAt),
  }));
  if (items.length > 0) await kapiDb.gateDispatches.bulkPut(items);
  return items;
}

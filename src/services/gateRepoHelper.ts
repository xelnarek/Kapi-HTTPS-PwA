import { COLLECTIONS, SCHEMA_VERSION } from '../config/constants';
import type { UserRole } from '../config/roles';
import { kapiDb } from '../db/kapiDb';
import { buildSeedDispatchUnits } from '../db/seedGate';
import {
  canAssignUnitToDispatch,
  canCloseDispatch,
  canReopenDispatch,
} from '../features/global/dispatchGuards';
import { syncEngine } from '../sync/syncEngine';
import type {
  GateAuditEntry,
  GateDelivery,
  GateDispatch,
  GateDispatchReopenEntry,
  GateDispatchUnit,
  GateUnit,
} from '../types/gate';
import { SyncOpType } from '../types/sync';

export interface GateMutationResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
}

export async function ensureGateV3Seeded(): Promise<void> {
  const linkCount = await kapiDb.gateDispatchUnits.count();
  if (linkCount === 0) {
    const disp01 = await kapiDb.gateDispatches.get('disp-01');
    if (disp01) {
      await kapiDb.gateDispatchUnits.bulkPut(buildSeedDispatchUnits());
      // Backfill activeDispatchId on v1-seeded units if missing.
      for (const link of buildSeedDispatchUnits()) {
        const u = await kapiDb.gateUnits.get(link.unitId);
        if (u && !u.activeDispatchId) {
          await kapiDb.gateUnits.put({
            ...u,
            activeDispatchId: link.dispatchId,
            unitType: u.unitType ?? 'EUR',
            location: u.location ?? 'Brama 2',
          });
        }
      }
    }
  }
}

export async function appendGateAudit(
  deliveryId: string,
  action: string,
  summary: string,
  actorUid: string,
  entityId?: string,
  mode: 'MOCK' | 'FIREBASE' = 'MOCK',
): Promise<void> {
  const now = Date.now();
  const entry: GateAuditEntry = {
    id: `gaud-${now}-${Math.random().toString(36).slice(2, 6)}`,
    deliveryId,
    entityId,
    action,
    summary,
    actorUid,
    updatedByUid: actorUid,
    createdAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : null,
  };
  await kapiDb.gateAudit.put(entry);
  await syncEngine.enqueue(COLLECTIONS.GATE_AUDIT, entry.id, SyncOpType.UPSERT, entry);
}

export async function assignUnitLocal(
  dispatchId: string,
  unitId: string,
  actorUid: string,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult<GateDispatchUnit>> {
  const now = Date.now();
  const [unit, dispatch, activeDispatches] = await Promise.all([
    kapiDb.gateUnits.get(unitId),
    kapiDb.gateDispatches.get(dispatchId),
    kapiDb.gateDispatches.toArray(),
  ]);
  if (!unit) return { ok: false, error: 'Nie znaleziono palety.' };
  if (!dispatch) return { ok: false, error: 'Nie znaleziono wydania.' };

  const guard = canAssignUnitToDispatch(unit, dispatch, activeDispatches);
  if (!guard.allowed) return { ok: false, error: guard.reason };

  const linkId = `du-${dispatchId}-${unitId}`;
  const link: GateDispatchUnit = {
    id: linkId,
    dispatchId,
    unitId,
    deliveryId: unit.deliveryId,
    unitCode: unit.unitCode,
    loaded: false,
    loadedAt: null,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : null,
    updatedByUid: actorUid,
    schemaVersion: SCHEMA_VERSION,
  };

  const nextUnit: GateUnit = {
    ...unit,
    status: 'ZALADUNEK',
    activeDispatchId: dispatchId,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : unit.serverUpdatedAt,
    updatedByUid: actorUid,
  };

  let updatedDispatch: GateDispatch = dispatch;
  await kapiDb.transaction('rw', [kapiDb.gateUnits, kapiDb.gateDispatchUnits, kapiDb.gateDispatches], async () => {
    await kapiDb.gateUnits.put(nextUnit);
    await kapiDb.gateDispatchUnits.put(link);
    const count = await kapiDb.gateDispatchUnits.where('dispatchId').equals(dispatchId).count();
    updatedDispatch = {
      ...dispatch,
      status: dispatch.status === 'PLANOWANY' ? 'ZALADUNEK' : dispatch.status,
      unitCount: count,
      updatedAt: now,
      serverUpdatedAt: mode === 'MOCK' ? now : dispatch.serverUpdatedAt,
      updatedByUid: actorUid,
    };
    await kapiDb.gateDispatches.put(updatedDispatch);
  });

  await syncEngine.enqueue(COLLECTIONS.GATE_UNITS, nextUnit.id, SyncOpType.UPSERT, nextUnit);
  await syncEngine.enqueue(COLLECTIONS.GATE_DISPATCH_UNITS, link.id, SyncOpType.UPSERT, link);
  await syncEngine.enqueue(COLLECTIONS.GATE_DISPATCHES, updatedDispatch.id, SyncOpType.UPSERT, updatedDispatch);
  await appendGateAudit(unit.deliveryId, 'ASSIGN_DISPATCH', `Przypisano ${unit.unitCode} do wydania ${dispatch.truckPlate}`, actorUid, dispatchId, mode);
  return { ok: true, data: link };
}

export async function unassignUnitLocal(
  dispatchId: string,
  unitId: string,
  actorUid: string,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult> {
  const now = Date.now();
  const [unit, dispatch] = await Promise.all([
    kapiDb.gateUnits.get(unitId),
    kapiDb.gateDispatches.get(dispatchId),
  ]);
  if (!unit || !dispatch) return { ok: false, error: 'Brak palety lub wydania.' };
  if (dispatch.status === 'WYJECHAL' || unit.status === 'WYDANA') {
    return { ok: false, error: 'Nie można odpiąć palety z zamkniętego wydania.' };
  }

  const linkId = `du-${dispatchId}-${unitId}`;
  const nextUnit: GateUnit = {
    ...unit,
    status: 'NA_STANIE',
    activeDispatchId: null,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : unit.serverUpdatedAt,
    updatedByUid: actorUid,
  };

  let updatedDispatch: GateDispatch = dispatch;
  await kapiDb.transaction('rw', [kapiDb.gateUnits, kapiDb.gateDispatchUnits, kapiDb.gateDispatches], async () => {
    await kapiDb.gateUnits.put(nextUnit);
    await kapiDb.gateDispatchUnits.delete(linkId);
    const count = await kapiDb.gateDispatchUnits.where('dispatchId').equals(dispatchId).count();
    updatedDispatch = {
      ...dispatch,
      unitCount: count,
      updatedAt: now,
      serverUpdatedAt: mode === 'MOCK' ? now : dispatch.serverUpdatedAt,
      updatedByUid: actorUid,
    };
    await kapiDb.gateDispatches.put(updatedDispatch);
  });

  await syncEngine.enqueue(COLLECTIONS.GATE_UNITS, nextUnit.id, SyncOpType.UPSERT, nextUnit);
  await syncEngine.enqueue(COLLECTIONS.GATE_DISPATCH_UNITS, linkId, SyncOpType.DELETE, { id: linkId });
  await syncEngine.enqueue(COLLECTIONS.GATE_DISPATCHES, updatedDispatch.id, SyncOpType.UPSERT, updatedDispatch);
  await appendGateAudit(unit.deliveryId, 'UNASSIGN_DISPATCH', `Odpięto ${unit.unitCode} z wydania ${dispatch.truckPlate}`, actorUid, dispatchId, mode);
  return { ok: true };
}

export async function closeDispatchLocal(input: {
  dispatchId: string;
  actorUid: string;
  userRole: UserRole;
  overrideNote?: string;
  mode: 'MOCK' | 'FIREBASE';
}): Promise<GateMutationResult> {
  const now = Date.now();
  const [dispatch, links, units, deliveries] = await Promise.all([
    kapiDb.gateDispatches.get(input.dispatchId),
    kapiDb.gateDispatchUnits.where('dispatchId').equals(input.dispatchId).toArray(),
    kapiDb.gateUnits.toArray(),
    kapiDb.gateDeliveries.toArray(),
  ]);
  if (!dispatch) return { ok: false, error: 'Nie znaleziono wydania.' };

  const guard = canCloseDispatch({
    dispatch,
    links,
    units,
    deliveries,
    userRole: input.userRole,
    overrideNote: input.overrideNote,
  });
  if (!guard.allowed) return { ok: false, error: guard.reason };

  const closedDispatch: GateDispatch = {
    ...dispatch,
    status: 'WYJECHAL',
    unitCount: links.length,
    closedAt: now,
    updatedAt: now,
    serverUpdatedAt: input.mode === 'MOCK' ? now : dispatch.serverUpdatedAt,
    updatedByUid: input.actorUid,
  };

  await kapiDb.transaction('rw', [kapiDb.gateDispatches, kapiDb.gateUnits], async () => {
    await kapiDb.gateDispatches.put(closedDispatch);
    for (const link of links) {
      const unit = units.find((u) => u.id === link.unitId);
      if (!unit) continue;
      // WYDANA wychodzi ze Stany / NA_STANIE, ale activeDispatchId ZOSTAJE zablokowane!
      const issuedUnit: GateUnit = {
        ...unit,
        status: 'WYDANA',
        activeDispatchId: dispatch.id,
        updatedAt: now,
        serverUpdatedAt: input.mode === 'MOCK' ? now : unit.serverUpdatedAt,
        updatedByUid: input.actorUid,
      };
      await kapiDb.gateUnits.put(issuedUnit);
      await syncEngine.enqueue(COLLECTIONS.GATE_UNITS, issuedUnit.id, SyncOpType.UPSERT, issuedUnit);
    }
  });

  await syncEngine.enqueue(COLLECTIONS.GATE_DISPATCHES, closedDispatch.id, SyncOpType.UPSERT, closedDispatch);
  const delRef = links[0]?.deliveryId ?? dispatch.id;
  await appendGateAudit(
    delRef,
    'CLOSE_DISPATCH',
    `Wydano transport ${dispatch.truckPlate} (${links.length} palet, plomba ${dispatch.sealNumber})${input.overrideNote ? ` [odstępstwo: ${input.overrideNote}]` : ''}`,
    input.actorUid,
    dispatch.id,
    input.mode,
  );
  return { ok: true };
}

export async function reopenDispatchLocal(input: {
  dispatchId: string;
  actorUid: string;
  userRole: UserRole;
  reason: string;
  mode: 'MOCK' | 'FIREBASE';
}): Promise<GateMutationResult<GateDispatchReopenEntry>> {
  const guard = canReopenDispatch(input.userRole, input.reason);
  if (!guard.allowed) return { ok: false, error: guard.reason };

  const now = Date.now();
  const [dispatch, links, units] = await Promise.all([
    kapiDb.gateDispatches.get(input.dispatchId),
    kapiDb.gateDispatchUnits.where('dispatchId').equals(input.dispatchId).toArray(),
    kapiDb.gateUnits.toArray(),
  ]);
  if (!dispatch) return { ok: false, error: 'Nie znaleziono wydania.' };

  const reopened: GateDispatch = {
    ...dispatch,
    status: 'ZALADUNEK',
    closedAt: null,
    updatedAt: now,
    serverUpdatedAt: input.mode === 'MOCK' ? now : dispatch.serverUpdatedAt,
    updatedByUid: input.actorUid,
  };
  const reopenEntry: GateDispatchReopenEntry = {
    id: `reopen-${now}-${Math.random().toString(36).slice(2, 6)}`,
    dispatchId: dispatch.id,
    reason: input.reason.trim(),
    actorUid: input.actorUid,
    createdAt: now,
    serverUpdatedAt: input.mode === 'MOCK' ? now : null,
  };

  await kapiDb.transaction('rw', [kapiDb.gateDispatches, kapiDb.gateUnits, kapiDb.gateDispatchReopenHistory], async () => {
    await kapiDb.gateDispatches.put(reopened);
    await kapiDb.gateDispatchReopenHistory.put(reopenEntry);
    for (const link of links) {
      const unit = units.find((u) => u.id === link.unitId);
      if (!unit) continue;
      // Reopen wraca palety do załadunku i ZACHOWUJE activeDispatchId!
      const restored: GateUnit = {
        ...unit,
        status: 'ZALADUNEK',
        activeDispatchId: dispatch.id,
        updatedAt: now,
        serverUpdatedAt: input.mode === 'MOCK' ? now : unit.serverUpdatedAt,
        updatedByUid: input.actorUid,
      };
      await kapiDb.gateUnits.put(restored);
      await syncEngine.enqueue(COLLECTIONS.GATE_UNITS, restored.id, SyncOpType.UPSERT, restored);
    }
  });

  await syncEngine.enqueue(COLLECTIONS.GATE_DISPATCHES, reopened.id, SyncOpType.UPSERT, reopened);
  await syncEngine.enqueue(COLLECTIONS.GATE_DISPATCH_REOPEN_HISTORY, reopenEntry.id, SyncOpType.UPSERT, reopenEntry);
  await appendGateAudit(
    links[0]?.deliveryId ?? dispatch.id,
    'REOPEN_DISPATCH',
    `Ponownie otwarto wydanie ${dispatch.truckPlate} — powód: ${reopenEntry.reason}`,
    input.actorUid,
    dispatch.id,
    input.mode,
  );
  return { ok: true, data: reopenEntry };
}

export async function loadGateSnapshot() {
  const [deliveries, units, dispatches, dispatchUnits, reopenHistory, photos, localPhotos, drivers, gateAudit] =
    await Promise.all([
      kapiDb.gateDeliveries.orderBy('updatedAt').reverse().toArray(),
      kapiDb.gateUnits.orderBy('updatedAt').reverse().toArray(),
      kapiDb.gateDispatches.orderBy('updatedAt').reverse().toArray(),
      kapiDb.gateDispatchUnits.toArray(),
      kapiDb.gateDispatchReopenHistory.orderBy('createdAt').reverse().toArray(),
      kapiDb.gatePhotos.toArray(),
      kapiDb.localPhotos.orderBy('createdAt').reverse().toArray(),
      kapiDb.gateDrivers.orderBy('updatedAt').reverse().toArray(),
      kapiDb.gateAudit.orderBy('createdAt').reverse().limit(60).toArray(),
    ]);
  return { deliveries, units, dispatches, dispatchUnits, reopenHistory, photos, localPhotos, drivers, gateAudit };
}

export type GateDeliveryPatch = Partial<GateDelivery> & { id: string };

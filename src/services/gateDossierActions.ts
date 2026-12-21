import { COLLECTIONS } from '../config/constants';
import { isValidGateAlley } from '../config/gateAlleys';
import { normalizeRampName } from '../config/gateRamps';
import type { UserRole } from '../config/roles';
import { kapiDb } from '../db/kapiDb';
import { isManagerOrAdminRole } from '../features/global/dispatchGuards';
import { syncEngine } from '../sync/syncEngine';
import { GateStage, type GateDelivery, type GateDriver, type GateUnit } from '../types/gate';
import { SyncOpType } from '../types/sync';
import { appendGateAudit } from './gateRepoHelper';

export interface RelocateDeliveryResult {
  ok: boolean;
  affectedUnitsCount: number;
  targetAlley: string;
  error?: string;
}

export function normalizeBookingRef(ref?: string | null): string {
  if (!ref) return '';
  const clean = ref.trim().toUpperCase().replace(/[\s\-_/]/g, '');
  if (clean.includes('DEMO') || clean.includes('TEST')) return '';
  return clean;
}

export function findDuplicateBookingDeliveries(
  deliveries: readonly GateDelivery[],
): Map<string, GateDelivery[]> {
  const groups = new Map<string, GateDelivery[]>();
  for (const del of deliveries) {
    if (del.isDemoOrTest) continue;
    if (del.direction !== 'EXPORT') continue;
    if (del.stage === GateStage.ARCHIWUM || del.closedAt) continue;
    const norm = normalizeBookingRef(del.bookingRef);
    if (!norm) continue;
    const list = groups.get(norm) ?? [];
    list.push(del);
    groups.set(norm, list);
  }
  const duplicates = new Map<string, GateDelivery[]>();
  for (const [norm, list] of groups.entries()) {
    if (list.length >= 2) duplicates.set(norm, list);
  }
  return duplicates;
}

export async function relocateDeliveryAlley(input: {
  deliveryId: string;
  targetAlley: string;
  actorUid: string;
  mode?: 'MOCK' | 'FIREBASE';
}): Promise<RelocateDeliveryResult> {
  const { deliveryId, targetAlley, actorUid, mode = 'MOCK' } = input;
  const cleanAlley = targetAlley.trim().toUpperCase();

  if (!isValidGateAlley(cleanAlley)) {
    return { ok: false, affectedUnitsCount: 0, targetAlley: cleanAlley, error: `Niepoprawna alejka: ${targetAlley}` };
  }
  const delivery = await kapiDb.gateDeliveries.get(deliveryId);
  if (!delivery) {
    return { ok: false, affectedUnitsCount: 0, targetAlley: cleanAlley, error: 'Nie znaleziono dostawy.' };
  }

  const now = Date.now();
  const updatedDelivery: GateDelivery = {
    ...delivery,
    ramp: cleanAlley,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : delivery.serverUpdatedAt,
    updatedByUid: actorUid,
  };
  const deliveryUnits = await kapiDb.gateUnits.where('deliveryId').equals(deliveryId).toArray();
  const updatedUnits: GateUnit[] = deliveryUnits.map((u) => ({
    ...u,
    location: cleanAlley,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : u.serverUpdatedAt,
    updatedByUid: actorUid,
  }));

  await kapiDb.transaction('rw', [kapiDb.gateDeliveries, kapiDb.gateUnits], async () => {
    await kapiDb.gateDeliveries.put(updatedDelivery);
    if (updatedUnits.length > 0) await kapiDb.gateUnits.bulkPut(updatedUnits);
  });

  await syncEngine.enqueue(COLLECTIONS.GATE_DELIVERIES, updatedDelivery.id, SyncOpType.UPSERT, updatedDelivery);
  for (const u of updatedUnits) {
    await syncEngine.enqueue(COLLECTIONS.GATE_UNITS, u.id, SyncOpType.UPSERT, u);
  }

  await appendGateAudit(
    delivery.id,
    'RELOKACJA_ALEJKI',
    `Relokacja dostawy ${delivery.reference} (${updatedUnits.length} palet) -> ${cleanAlley}`,
    actorUid,
    delivery.id,
    mode,
  );

  return { ok: true, affectedUnitsCount: updatedUnits.length, targetAlley: cleanAlley };
}

export async function updateDeliveryCfsDetailsOp(input: {
  deliveryId: string;
  patch: Partial<Pick<GateDelivery,
    | 'direction' | 'principal' | 'customsBroker' | 'bookingRef' | 'fileHbl'
    | 'sender' | 'consignee' | 'etd' | 'plannedUnitsCount' | 'actualUnitsCount'
    | 'declaredWeightKg' | 'actualWeightKg' | 'seals'
    | 'adrUn' | 'adrClass' | 'adrPackingGroup' | 'adrNotes'
    | 'cirStatus' | 'cirNotes' | 'reportSentAt' | 'hasExportReport' | 'exportReportRef'
    | 'slotStart' | 'slotEnd' | 'ramp' | 'stage'
  >>;
  auditAction: string;
  auditSummary: string;
  actorUid: string;
  mode?: 'MOCK' | 'FIREBASE';
}): Promise<{ ok: boolean; error?: string; data?: GateDelivery }> {
  const { deliveryId, patch, auditAction, auditSummary, actorUid, mode = 'MOCK' } = input;
  const del = await kapiDb.gateDeliveries.get(deliveryId);
  if (!del) return { ok: false, error: 'Nie znaleziono dostawy.' };

  const now = Date.now();
  const next: GateDelivery = {
    ...del,
    ...patch,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : del.serverUpdatedAt,
    updatedByUid: actorUid,
  };
  await kapiDb.gateDeliveries.put(next);
  await syncEngine.enqueue(COLLECTIONS.GATE_DELIVERIES, next.id, SyncOpType.UPSERT, next);
  await appendGateAudit(del.id, auditAction, auditSummary, actorUid, del.id, mode);
  return { ok: true, data: next };
}

export async function updateUnitCfsDetailsOp(input: {
  unitId: string;
  patch: Partial<Pick<GateUnit, 'location' | 'origin' | 'lengthCm' | 'widthCm' | 'heightCm' | 'weightKg'>>;
  sealToAdd?: string;
  actorUid: string;
  mode?: 'MOCK' | 'FIREBASE';
}): Promise<{ ok: boolean; error?: string }> {
  const { unitId, patch, sealToAdd, actorUid, mode = 'MOCK' } = input;
  const unit = await kapiDb.gateUnits.get(unitId);
  if (!unit) return { ok: false, error: 'Nie znaleziono palety.' };

  const now = Date.now();
  const nextUnit: GateUnit = {
    ...unit,
    ...patch,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : unit.serverUpdatedAt,
    updatedByUid: actorUid,
  };
  await kapiDb.gateUnits.put(nextUnit);
  await syncEngine.enqueue(COLLECTIONS.GATE_UNITS, nextUnit.id, SyncOpType.UPSERT, nextUnit);

  if (sealToAdd && sealToAdd.trim()) {
    const del = await kapiDb.gateDeliveries.get(unit.deliveryId);
    if (del) {
      const cleanSeal = sealToAdd.trim().toUpperCase();
      const prevSeals = del.seals ?? [];
      if (!prevSeals.includes(cleanSeal)) {
        const nextDel: GateDelivery = {
          ...del,
          seals: [...prevSeals, cleanSeal],
          updatedAt: now,
          serverUpdatedAt: mode === 'MOCK' ? now : del.serverUpdatedAt,
          updatedByUid: actorUid,
        };
        await kapiDb.gateDeliveries.put(nextDel);
        await syncEngine.enqueue(COLLECTIONS.GATE_DELIVERIES, nextDel.id, SyncOpType.UPSERT, nextDel);
      }
    }
  }

  await appendGateAudit(
    unit.deliveryId,
    'UPDATE_UNIT_CFS',
    `Zaktualizowano paletę ${unit.unitCode} (${nextUnit.location || '—'}, ${nextUnit.origin || 'PIERWOTNE'})`,
    actorUid,
    unit.id,
    mode,
  );
  return { ok: true };
}

export async function updateDriverGateActionOp(input: {
  driverId: string;
  actorUid: string;
  userRole: UserRole;
  linkedDeliveryId?: string | null;
  linkedDispatchId?: string | null;
  dock?: string;
  isBlocked?: boolean;
  blockReason?: string;
  mode?: 'MOCK' | 'FIREBASE';
}): Promise<{ ok: boolean; error?: string; data?: GateDriver }> {
  const { driverId, actorUid, userRole, mode = 'MOCK' } = input;
  const drv = await kapiDb.gateDrivers.get(driverId);
  if (!drv) return { ok: false, error: 'Nie znaleziono wpisu bramy.' };
  if (drv.anonymizedAt) return { ok: false, error: 'Wpis zanonimizowany (tylko do odczytu).' };

  if (input.isBlocked !== undefined && !isManagerOrAdminRole(userRole)) {
    return { ok: false, error: 'Blokowanie i odblokowywanie pojazdu wymaga roli Kierownika lub Administratora.' };
  }
  if (input.isBlocked === true && (!input.blockReason || input.blockReason.trim().length < 5)) {
    return { ok: false, error: 'Podaj powód blokady pojazdu (min. 5 znaków).' };
  }

  const now = Date.now();
  const nextDock = input.dock !== undefined ? normalizeRampName(input.dock) : drv.dock;
  const nextStatus = input.dock && drv.status !== 'WYJECHAL' && nextDock.startsWith('R-') ? 'NA_RAMPIE' : drv.status;

  // RODO: otwarte wjazdy ZAWSZE mają retentionExpiresAt === null
  const retention = nextStatus === 'WYJECHAL' ? drv.retentionExpiresAt : null;

  const next: GateDriver = {
    ...drv,
    linkedDeliveryId: input.linkedDeliveryId !== undefined ? input.linkedDeliveryId : drv.linkedDeliveryId,
    linkedDispatchId: input.linkedDispatchId !== undefined ? input.linkedDispatchId : drv.linkedDispatchId,
    dock: nextDock,
    status: nextStatus,
    retentionExpiresAt: retention,
    isBlocked: input.isBlocked !== undefined ? input.isBlocked : drv.isBlocked,
    blockReason: input.isBlocked === false ? '' : (input.blockReason !== undefined ? input.blockReason.trim() : drv.blockReason),
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : drv.serverUpdatedAt,
    updatedByUid: actorUid,
  };

  await kapiDb.gateDrivers.put(next);
  await syncEngine.enqueue(COLLECTIONS.GATE_DRIVERS, next.id, SyncOpType.UPSERT, next);
  await appendGateAudit(
    next.id,
    'GATE_DRIVER_ACTION',
    `Brama [${next.id}] akcja CFS (rampa: ${next.dock || '—'}, blokada: ${next.isBlocked ? 'TAK' : 'NIE'})`,
    actorUid,
    next.id,
    mode,
  );
  return { ok: true, data: next };
}

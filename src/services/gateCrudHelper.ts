import { COLLECTIONS, SCHEMA_VERSION } from '../config/constants';
import { canManageDeliveries, type UserRole } from '../config/roles';
import { kapiDb } from '../db/kapiDb';
import { canCloseDelivery, canDeleteUnit, isManagerOrAdminRole } from '../features/global/dispatchGuards';
import { syncEngine } from '../sync/syncEngine';
import {
  GateStage,
  type GateDelivery,
  type GateDispatch,
  type GateDispatchUnit,
  type GateUnit,
  type GateUnitStatus,
  type GateUnitType,
} from '../types/gate';
import { SyncOpType } from '../types/sync';
import { appendGateAudit, type GateMutationResult } from './gateRepoHelper';

export interface GateDeliveryInput {
  id?: string;
  reference: string;
  supplier: string;
  direction?: 'EXPORT' | 'IMPORT';
  principal?: string;
  customsBroker?: string;
  bookingRef?: string;
  fileHbl?: string;
  sender?: string;
  consignee?: string;
  declaredWeightKg?: number;
  slotStart?: number | null;
  slotEnd?: number | null;
  expectedUnits: number;
  ramp?: string;
  notes?: string;
  stage?: GateStage;
  isDemoOrTest?: boolean;
  actorUid: string;
  userRole?: UserRole;
}

export interface GateUnitInput {
  id?: string;
  deliveryId: string;
  unitCode: string;
  unitType?: GateUnitType;
  origin?: 'OBCE' | 'PIERWOTNE';
  location?: string;
  weightKg?: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  isDamaged?: boolean;
  damageNote?: string;
  isDemoOrTest?: boolean;
  actorUid: string;
}

export interface GateDispatchInput {
  id?: string;
  truckPlate: string;
  trailerPlate?: string;
  carrierName: string;
  ramp?: string;
  destination?: string;
  sealNumber?: string;
  plannedUnitCount?: number;
  isDemoOrTest?: boolean;
  actorUid: string;
}

export async function saveGateDeliveryOp(
  input: GateDeliveryInput,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult<GateDelivery>> {
  if (input.userRole && !canManageDeliveries(input.userRole)) {
    return {
      ok: false,
      error: 'Tworzenie i edycja dostaw wymaga roli Biura, Kierownika lub Administratora.',
    };
  }
  const now = Date.now();
  const existing = input.id ? await kapiDb.gateDeliveries.get(input.id) : undefined;
  const record: GateDelivery = {
    ...(existing ?? {}),
    id: existing?.id ?? input.id ?? `del-${now}-${Math.random().toString(36).slice(2, 6)}`,
    reference: input.reference.trim().toUpperCase(),
    supplier: input.supplier.trim(),
    direction: input.direction ?? existing?.direction ?? 'EXPORT',
    principal: input.principal?.trim() ?? existing?.principal,
    customsBroker: input.customsBroker?.trim() ?? existing?.customsBroker,
    bookingRef: input.bookingRef?.trim().toUpperCase() ?? existing?.bookingRef,
    fileHbl: input.fileHbl?.trim().toUpperCase() ?? existing?.fileHbl,
    sender: input.sender?.trim() ?? existing?.sender,
    consignee: input.consignee?.trim() ?? existing?.consignee,
    declaredWeightKg: input.declaredWeightKg ?? existing?.declaredWeightKg,
    slotStart: input.slotStart !== undefined ? input.slotStart : existing?.slotStart,
    slotEnd: input.slotEnd !== undefined ? input.slotEnd : existing?.slotEnd,
    stage: existing ? (input.stage ?? existing.stage) : (input.stage ?? GateStage.PRZYJECIE),
    expectedUnits: Math.max(0, Math.round(input.expectedUnits || 0)),
    formingDone: existing?.formingDone ?? false,
    hasExportReport: existing?.hasExportReport ?? false,
    exportReportRef: existing?.exportReportRef,
    ramp: input.ramp?.trim() ?? existing?.ramp ?? '',
    notes: input.notes?.trim() ?? existing?.notes ?? '',
    isBlocked: existing?.isBlocked ?? false,
    blockReason: existing?.blockReason,
    closedAt: existing?.closedAt ?? null,
    isDemoOrTest: input.isDemoOrTest ?? existing?.isDemoOrTest ?? false,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : existing?.serverUpdatedAt ?? null,
    updatedByUid: input.actorUid,
    schemaVersion: SCHEMA_VERSION,
  };
  await kapiDb.gateDeliveries.put(record);
  await syncEngine.enqueue(COLLECTIONS.GATE_DELIVERIES, record.id, SyncOpType.UPSERT, record);
  await appendGateAudit(record.id, existing ? 'UPDATE_DELIVERY' : 'CREATE_DELIVERY', `${existing ? 'Zaktualizowano' : 'Utworzono'} dostawę ${record.reference}`, input.actorUid, record.id, mode);
  return { ok: true, data: record };
}

export async function deleteGateDeliveryOp(
  deliveryId: string,
  actorUid: string,
  userRole: UserRole,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult> {
  if (!isManagerOrAdminRole(userRole)) {
    return { ok: false, error: 'Usuwanie dostaw wymaga uprawnień Kierownika lub Administratora.' };
  }
  const units = await kapiDb.gateUnits.where('deliveryId').equals(deliveryId).toArray();
  if (units.some((u) => Boolean(u.activeDispatchId))) {
    return { ok: false, error: 'Nie można usunąć dostawy — jej palety są przypisane do wydania.' };
  }
  const del = await kapiDb.gateDeliveries.get(deliveryId);
  await kapiDb.gateUnits.bulkDelete(units.map((u) => u.id));
  await kapiDb.gateDeliveries.delete(deliveryId);
  for (const unit of units) {
    await syncEngine.enqueue(COLLECTIONS.GATE_UNITS, unit.id, SyncOpType.DELETE, { id: unit.id });
  }
  await syncEngine.enqueue(COLLECTIONS.GATE_DELIVERIES, deliveryId, SyncOpType.DELETE, { id: deliveryId });
  if (del) {
    await appendGateAudit(deliveryId, 'DELETE_DELIVERY', `Usunięto dostawę ${del.reference}`, actorUid, deliveryId, mode);
  }
  return { ok: true };
}

export async function saveGateUnitsOp(
  inputs: GateUnitInput[],
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult<GateUnit[]>> {
  if (inputs.length === 0) return { ok: true, data: [] };
  const now = Date.now();
  const existingAll = await kapiDb.gateUnits.toArray();
  const codeSet = new Set(existingAll.map((u) => u.unitCode.trim().toUpperCase()));
  const saved: GateUnit[] = [];

  for (const input of inputs) {
    const code = input.unitCode.trim().toUpperCase();
    if (!code) return { ok: false, error: 'Kod palety nie może być pusty.' };
    const existing = input.id ? await kapiDb.gateUnits.get(input.id) : undefined;
    if (!existing && codeSet.has(code)) {
      return { ok: false, error: `Kod palety ${code} już istnieje — nie utworzono duplikatu.` };
    }
    codeSet.add(code);
    const next: GateUnit = {
      id: existing?.id ?? input.id ?? `unit-${now}-${Math.random().toString(36).slice(2, 6)}`,
      deliveryId: input.deliveryId,
      unitCode: code,
      unitType: input.unitType ?? existing?.unitType ?? 'EUR',
      origin: input.origin ?? existing?.origin ?? 'PIERWOTNE',
      location: input.location?.trim() ?? existing?.location ?? '',
      weightKg: input.weightKg !== undefined ? Math.max(0, Math.round(input.weightKg * 100) / 100) : (existing?.weightKg ?? 0),
      lengthCm: input.lengthCm !== undefined ? input.lengthCm : (existing?.lengthCm ?? null),
      widthCm: input.widthCm !== undefined ? input.widthCm : (existing?.widthCm ?? null),
      heightCm: input.heightCm !== undefined ? input.heightCm : (existing?.heightCm ?? null),
      status: existing?.status ?? 'NA_STANIE',
      isDamaged: input.isDamaged ?? existing?.isDamaged ?? false,
      damageNote: input.damageNote?.trim() ?? existing?.damageNote ?? '',
      blockReason: existing?.blockReason,
      activeDispatchId: existing?.activeDispatchId ?? null,
      isDemoOrTest: input.isDemoOrTest ?? existing?.isDemoOrTest ?? false,
      updatedAt: now,
      serverUpdatedAt: mode === 'MOCK' ? now : existing?.serverUpdatedAt ?? null,
      updatedByUid: input.actorUid,
      schemaVersion: SCHEMA_VERSION,
    };
    saved.push(next);
  }

  await kapiDb.gateUnits.bulkPut(saved);
  for (const u of saved) {
    await syncEngine.enqueue(COLLECTIONS.GATE_UNITS, u.id, SyncOpType.UPSERT, u);
  }
  await appendGateAudit(
    inputs[0].deliveryId,
    saved.length > 1 ? 'CREATE_UNITS_BATCH' : 'UPSERT_UNIT',
    saved.length > 1 ? `Dodano serię ${saved.length} palet (${saved[0].unitCode}..${saved[saved.length - 1].unitCode})` : `Zapisano paletę ${saved[0].unitCode}`,
    inputs[0].actorUid,
    saved[0].id,
    mode,
  );
  return { ok: true, data: saved };
}

export async function deleteGateUnitOp(
  unitId: string,
  actorUid: string,
  userRole: UserRole,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult> {
  if (!isManagerOrAdminRole(userRole)) {
    return { ok: false, error: 'Usuwanie palet wymaga uprawnień Kierownika lub Administratora.' };
  }
  const unit = await kapiDb.gateUnits.get(unitId);
  if (!unit) return { ok: false, error: 'Nie znaleziono palety.' };
  const guard = canDeleteUnit(unit);
  if (!guard.allowed) return { ok: false, error: guard.reason };
  await kapiDb.gateUnits.delete(unitId);
  await syncEngine.enqueue(COLLECTIONS.GATE_UNITS, unitId, SyncOpType.DELETE, { id: unitId });
  await appendGateAudit(unit.deliveryId, 'DELETE_UNIT', `Usunięto paletę ${unit.unitCode}`, actorUid, unitId, mode);
  return { ok: true };
}

export async function updateGateUnitStateOp(input: {
  unitId: string;
  patch: { location?: string; status?: GateUnitStatus; isDamaged?: boolean; damageNote?: string; blockReason?: string };
  actorUid: string;
  userRole: UserRole;
  reason?: string;
  mode: 'MOCK' | 'FIREBASE';
}): Promise<GateMutationResult<GateUnit>> {
  const unit = await kapiDb.gateUnits.get(input.unitId);
  if (!unit) return { ok: false, error: 'Nie znaleziono palety.' };

  if (unit.status === 'ZABLOKOWANA' && input.patch.status && input.patch.status !== 'ZABLOKOWANA') {
    if (!isManagerOrAdminRole(input.userRole)) {
      return { ok: false, error: 'Odblokowanie zablokowanej palety wymaga roli Kierownika lub Administratora.' };
    }
  }
  const now = Date.now();
  const next: GateUnit = {
    ...unit,
    location: input.patch.location !== undefined ? input.patch.location.trim() : unit.location,
    status: input.patch.status ?? unit.status,
    isDamaged: input.patch.isDamaged !== undefined ? input.patch.isDamaged : unit.isDamaged,
    damageNote: input.patch.damageNote !== undefined ? input.patch.damageNote.trim() : unit.damageNote,
    blockReason: input.patch.blockReason !== undefined ? input.patch.blockReason : unit.blockReason,
    updatedAt: now,
    serverUpdatedAt: input.mode === 'MOCK' ? now : unit.serverUpdatedAt,
    updatedByUid: input.actorUid,
  };
  await kapiDb.gateUnits.put(next);
  await syncEngine.enqueue(COLLECTIONS.GATE_UNITS, next.id, SyncOpType.UPSERT, next);
  await appendGateAudit(
    unit.deliveryId,
    'UPDATE_UNIT',
    `Zmiana stanu palety ${unit.unitCode} (${next.status})${input.reason ? `: ${input.reason}` : ''}`,
    input.actorUid,
    next.id,
    input.mode,
  );
  return { ok: true, data: next };
}

export async function approveDeliveryExportReportOp(
  deliveryId: string,
  reportRef: string,
  actorUid: string,
  mode: 'MOCK' | 'FIREBASE',
  userRole?: UserRole,
): Promise<GateMutationResult<GateDelivery>> {
  if (userRole && !canManageDeliveries(userRole)) {
    return {
      ok: false,
      error: 'Zatwierdzenie raportu wywozowego wymaga roli Biura, Kierownika lub Administratora.',
    };
  }
  const del = await kapiDb.gateDeliveries.get(deliveryId);
  if (!del) return { ok: false, error: 'Nie znaleziono dostawy.' };
  const ref = reportRef.trim().toUpperCase();
  if (ref.length < 3) return { ok: false, error: 'Wpisz numer/referencję raportu (min. 3 znaki).' };
  const now = Date.now();
  const next: GateDelivery = {
    ...del,
    hasExportReport: true,
    exportReportRef: ref,
    stage: del.formingDone ? GateStage.RAPORT_100 : del.stage,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : del.serverUpdatedAt,
    updatedByUid: actorUid,
  };
  await kapiDb.gateDeliveries.put(next);
  await syncEngine.enqueue(COLLECTIONS.GATE_DELIVERIES, next.id, SyncOpType.UPSERT, next);
  await appendGateAudit(deliveryId, 'APPROVE_REPORT', `Zatwierdzono raport eksportowy ${ref} dla ${del.reference}`, actorUid, deliveryId, mode);
  return { ok: true, data: next };
}

export async function closeDeliveryFormingOp(
  deliveryId: string,
  actorUid: string,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult<GateDelivery>> {
  const [del, units] = await Promise.all([
    kapiDb.gateDeliveries.get(deliveryId),
    kapiDb.gateUnits.where('deliveryId').equals(deliveryId).toArray(),
  ]);
  if (!del) return { ok: false, error: 'Nie znaleziono dostawy.' };
  const guard = canCloseDelivery(del, units);
  if (!guard.allowed) return { ok: false, error: guard.reason };
  const now = Date.now();
  const next: GateDelivery = {
    ...del,
    formingDone: true,
    stage: del.hasExportReport ? GateStage.RAPORT_100 : GateStage.ZAMKNIECIE,
    closedAt: now,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : del.serverUpdatedAt,
    updatedByUid: actorUid,
  };
  await kapiDb.gateDeliveries.put(next);
  await syncEngine.enqueue(COLLECTIONS.GATE_DELIVERIES, next.id, SyncOpType.UPSERT, next);
  await appendGateAudit(deliveryId, 'CLOSE_DELIVERY', `Zamknięto formowanie dostawy ${del.reference}`, actorUid, deliveryId, mode);
  return { ok: true, data: next };
}

export async function saveGateDispatchOp(
  input: GateDispatchInput,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult<GateDispatch>> {
  const now = Date.now();
  const existing = input.id ? await kapiDb.gateDispatches.get(input.id) : undefined;
  const record: GateDispatch = {
    id: existing?.id ?? input.id ?? `disp-${now}-${Math.random().toString(36).slice(2, 6)}`,
    truckPlate: input.truckPlate.trim().toUpperCase(),
    trailerPlate: input.trailerPlate?.trim().toUpperCase() ?? existing?.trailerPlate ?? '',
    carrierName: input.carrierName.trim(),
    ramp: input.ramp?.trim() ?? existing?.ramp ?? '',
    destination: input.destination?.trim() ?? existing?.destination ?? '',
    sealNumber: input.sealNumber?.trim().toUpperCase() ?? existing?.sealNumber ?? '',
    status: existing?.status ?? 'PLANOWANY',
    unitCount: existing?.unitCount ?? 0,
    plannedUnitCount: input.plannedUnitCount ?? existing?.plannedUnitCount ?? 0,
    closedAt: existing?.closedAt ?? null,
    archived: existing?.archived ?? false,
    isDemoOrTest: input.isDemoOrTest ?? existing?.isDemoOrTest ?? false,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : existing?.serverUpdatedAt ?? null,
    updatedByUid: input.actorUid,
    schemaVersion: SCHEMA_VERSION,
  };
  await kapiDb.gateDispatches.put(record);
  await syncEngine.enqueue(COLLECTIONS.GATE_DISPATCHES, record.id, SyncOpType.UPSERT, record);
  await appendGateAudit(record.id, existing ? 'UPDATE_DISPATCH' : 'CREATE_DISPATCH', `${existing ? 'Zaktualizowano' : 'Utworzono'} wydanie ${record.truckPlate}`, input.actorUid, record.id, mode);
  return { ok: true, data: record };
}

export async function setDispatchUnitLoadedOp(
  dispatchId: string,
  unitId: string,
  loaded: boolean,
  actorUid: string,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult<GateDispatchUnit>> {
  const linkId = `du-${dispatchId}-${unitId}`;
  const link = await kapiDb.gateDispatchUnits.get(linkId);
  if (!link) return { ok: false, error: 'Paleta nie jest przypisana do tego wydania.' };
  const now = Date.now();
  const next: GateDispatchUnit = {
    ...link,
    loaded,
    loadedAt: loaded ? now : null,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : link.serverUpdatedAt,
    updatedByUid: actorUid,
  };
  await kapiDb.gateDispatchUnits.put(next);
  await syncEngine.enqueue(COLLECTIONS.GATE_DISPATCH_UNITS, next.id, SyncOpType.UPSERT, next);
  await appendGateAudit(link.deliveryId, 'LOAD_UNIT', `${loaded ? 'Załadowano' : 'Cofnięto załadunek'} ${link.unitCode}`, actorUid, dispatchId, mode);
  return { ok: true, data: next };
}

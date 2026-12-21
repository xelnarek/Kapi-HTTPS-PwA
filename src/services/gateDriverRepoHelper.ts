import { COLLECTIONS, SCHEMA_VERSION } from '../config/constants';
import type { UserRole } from '../config/roles';
import { isQuotaExceededError, kapiDb, QUOTA_EXCEEDED_MESSAGE_PL } from '../db/kapiDb';
import {
  anonymizeDriverRecord,
  applyDriverCheckout,
  applyDriverUndoCheckout,
  buildGateDriverAuditSummary,
  canEditDriver,
  canUndoDriverCheckout,
  DAY_MS,
  isDriverManagerOrAdmin,
  isDriverRetentionExpired,
  normalizePlate,
  RETENTION_MS,
} from '../features/global/gate/gateDriverGuards';
import { syncEngine } from '../sync/syncEngine';
import type { GateDriver, GateDriverStatus } from '../types/gate';
import { SyncOpType } from '../types/sync';
import { appendGateAudit, type GateMutationResult } from './gateRepoHelper';

export interface GateDriverInput {
  id?: string;
  tractorPlate: string;
  trailerPlate?: string;
  carrier: string;
  driverName?: string;
  bookingRef?: string;
  linkedDeliveryId?: string | null;
  linkedDispatchId?: string | null;
  dock?: string;
  status?: GateDriverStatus;
  notes?: string;
  isDemoOrTest?: boolean;
  actorUid: string;
}

export async function ensureGateDriversSeeded(): Promise<void> {
  if ((await kapiDb.gateDrivers.count()) > 0) return;
  const now = Date.now();
  const seed: GateDriver[] = [
    {
      id: 'drv-01',
      tractorPlate: 'GD 4481K',
      trailerPlate: 'GD 8812T',
      carrier: 'EuroTrans',
      driverName: 'Jan K.',
      bookingRef: 'AWZ-2026-104',
      linkedDeliveryId: 'del-01',
      linkedDispatchId: 'disp-01',
      dock: 'Brama 2',
      status: 'NA_RAMPIE',
      notes: 'Awizacja potwierdzona',
      createdAt: now - 3 * 3_600_000,
      checkedOutAt: null,
      retentionExpiresAt: null,
      anonymizedAt: null,
      isDemoOrTest: false,
      updatedAt: now - 20 * 60_000,
      serverUpdatedAt: now - 20 * 60_000,
      updatedByUid: 'seed-ops',
      schemaVersion: SCHEMA_VERSION,
    },
    {
      id: 'drv-02',
      tractorPlate: 'WE 9012M',
      trailerPlate: 'WE 1204X',
      carrier: 'SpedPol',
      driverName: 'Tomasz N.',
      bookingRef: 'AWZ-2026-098',
      linkedDeliveryId: null,
      linkedDispatchId: 'disp-02',
      dock: 'Plac B',
      status: 'NA_PLACU',
      notes: 'Oczekuje na dokumenty wywozowe',
      createdAt: now - 9 * DAY_MS,
      checkedOutAt: null,
      retentionExpiresAt: null,
      anonymizedAt: null,
      isDemoOrTest: false,
      updatedAt: now - 4 * 3_600_000,
      serverUpdatedAt: now - 4 * 3_600_000,
      updatedByUid: 'seed-ops',
      schemaVersion: SCHEMA_VERSION,
    },
    {
      id: 'drv-03',
      tractorPlate: 'KR 7742A',
      trailerPlate: '',
      carrier: 'TransCargo',
      driverName: 'Marek P.',
      bookingRef: 'AWZ-2026-011',
      linkedDeliveryId: 'del-03',
      linkedDispatchId: null,
      dock: 'Brama 1',
      status: 'WYJECHAL',
      notes: 'Rozładunek zakończony',
      createdAt: now - 102 * DAY_MS,
      checkedOutAt: now - 95 * DAY_MS,
      retentionExpiresAt: now - 95 * DAY_MS + RETENTION_MS,
      anonymizedAt: null,
      isDemoOrTest: false,
      updatedAt: now - 95 * DAY_MS,
      serverUpdatedAt: now - 95 * DAY_MS,
      updatedByUid: 'seed-ops',
      schemaVersion: SCHEMA_VERSION,
    },
    {
      id: 'drv-demo-01',
      tractorPlate: 'TEST 001',
      trailerPlate: '',
      carrier: 'Środowisko testowe',
      driverName: 'Test',
      bookingRef: 'TEST-BRAMA',
      dock: 'Brama 0',
      status: 'OCZEKUJE',
      notes: 'Wpis testowy',
      createdAt: now - DAY_MS,
      checkedOutAt: null,
      retentionExpiresAt: null,
      anonymizedAt: null,
      isDemoOrTest: true,
      updatedAt: now - DAY_MS,
      serverUpdatedAt: now - DAY_MS,
      updatedByUid: 'seed-demo',
      schemaVersion: SCHEMA_VERSION,
    },
  ];
  await kapiDb.gateDrivers.bulkPut(seed);
}

export function findDuplicateActivePlate(
  plateRaw: string,
  drivers: readonly GateDriver[],
  excludeId?: string,
): GateDriver | null {
  const norm = normalizePlate(plateRaw).replace(/\s+/g, '');
  if (norm.length < 4) return null;
  for (const d of drivers) {
    if (excludeId && d.id === excludeId) continue;
    if (d.isDemoOrTest) continue;
    if (d.status === 'WYJECHAL' || d.anonymizedAt) continue;
    const otherNorm = normalizePlate(d.tractorPlate).replace(/\s+/g, '');
    if (otherNorm === norm) return d;
  }
  return null;
}

export async function saveGateDriverOp(
  input: GateDriverInput,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult<GateDriver>> {
  const tractorPlate = normalizePlate(input.tractorPlate);
  if (tractorPlate.length < 3) {
    return { ok: false, error: 'Podaj numer rejestracyjny ciągnika (min. 3 znaki).' };
  }
  const existing = input.id ? await kapiDb.gateDrivers.get(input.id) : undefined;
  if (existing) {
    const editGuard = canEditDriver(existing);
    if (!editGuard.allowed) return { ok: false, error: editGuard.reason };
  }
  if (!input.isDemoOrTest && input.status !== 'WYJECHAL') {
    const allDrivers = await kapiDb.gateDrivers.toArray();
    const dup = findDuplicateActivePlate(tractorPlate, allDrivers, existing?.id ?? input.id);
    if (dup) {
      return {
        ok: false,
        error: `Pojazd ${tractorPlate} ma już otwarty wjazd na bramie (${dup.dock || 'bez rampy'}). Najpierw odnotuj wyjazd.`,
      };
    }
  }
  const now = Date.now();
  const nextStatus: GateDriverStatus =
    input.status && input.status !== 'WYJECHAL'
      ? input.status
      : existing?.status === 'WYJECHAL'
        ? 'WYJECHAL'
        : (input.status ?? existing?.status ?? 'OCZEKUJE');

  // WAŻNE RODO: otwarte wjazdy ZAWSZE mają retentionExpiresAt === null!
  const record: GateDriver = {
    id: existing?.id ?? input.id ?? `drv-${now}-${Math.random().toString(36).slice(2, 6)}`,
    tractorPlate,
    trailerPlate: normalizePlate(input.trailerPlate ?? existing?.trailerPlate ?? ''),
    carrier: (input.carrier || existing?.carrier || '').trim(),
    driverName: (input.driverName ?? existing?.driverName ?? '').trim(),
    bookingRef: normalizePlate(input.bookingRef ?? existing?.bookingRef ?? ''),
    linkedDeliveryId: input.linkedDeliveryId !== undefined ? input.linkedDeliveryId : (existing?.linkedDeliveryId ?? null),
    linkedDispatchId: input.linkedDispatchId !== undefined ? input.linkedDispatchId : (existing?.linkedDispatchId ?? null),
    dock: (input.dock ?? existing?.dock ?? '').trim(),
    status: nextStatus,
    notes: (input.notes ?? existing?.notes ?? '').trim(),
    createdAt: existing?.createdAt ?? now,
    checkedOutAt: nextStatus === 'WYJECHAL' ? (existing?.checkedOutAt ?? now) : null,
    retentionExpiresAt: nextStatus === 'WYJECHAL' ? (existing?.retentionExpiresAt ?? now + RETENTION_MS) : null,
    anonymizedAt: null,
    isDemoOrTest: input.isDemoOrTest ?? existing?.isDemoOrTest ?? false,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : (existing?.serverUpdatedAt ?? null),
    updatedByUid: input.actorUid,
    schemaVersion: SCHEMA_VERSION,
  };

  try {
    await kapiDb.gateDrivers.put(record);
  } catch (err) {
    return {
      ok: false,
      error: isQuotaExceededError(err) ? QUOTA_EXCEEDED_MESSAGE_PL : 'Nie udało się zapisać wpisu bramy.',
    };
  }
  await syncEngine.enqueue(COLLECTIONS.GATE_DRIVERS, record.id, SyncOpType.UPSERT, record);
  await appendGateAudit(
    record.id,
    existing ? 'UPDATE_GATE_ENTRY' : 'CREATE_GATE_ENTRY',
    buildGateDriverAuditSummary(existing ? 'aktualizacja' : 'wjazd', record.id, record.status, input.actorUid),
    input.actorUid,
    record.id,
    mode,
  );
  return { ok: true, data: record };
}

export async function checkoutGateDriverOp(
  driverId: string,
  actorUid: string,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult<GateDriver>> {
  const existing = await kapiDb.gateDrivers.get(driverId);
  if (!existing) return { ok: false, error: 'Nie znaleziono wpisu bramy.' };
  if (existing.anonymizedAt) return { ok: false, error: 'Wpis jest zanonimizowany (tylko do odczytu).' };
  const next = { ...applyDriverCheckout(existing), updatedByUid: actorUid };
  if (mode === 'MOCK') next.serverUpdatedAt = next.updatedAt;
  await kapiDb.gateDrivers.put(next);
  await syncEngine.enqueue(COLLECTIONS.GATE_DRIVERS, next.id, SyncOpType.UPSERT, next);
  await appendGateAudit(
    next.id,
    'CHECKOUT_GATE_ENTRY',
    buildGateDriverAuditSummary('wyjazd', next.id, next.status, actorUid),
    actorUid,
    next.id,
    mode,
  );
  return { ok: true, data: next };
}

export async function undoCheckoutGateDriverOp(
  driverId: string,
  actorUid: string,
  userRole: UserRole,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult<GateDriver>> {
  const existing = await kapiDb.gateDrivers.get(driverId);
  if (!existing) return { ok: false, error: 'Nie znaleziono wpisu bramy.' };
  const guard = canUndoDriverCheckout(existing, userRole);
  if (!guard.allowed) return { ok: false, error: guard.reason };
  const next = { ...applyDriverUndoCheckout(existing), updatedByUid: actorUid };
  if (mode === 'MOCK') next.serverUpdatedAt = next.updatedAt;
  await kapiDb.gateDrivers.put(next);
  await syncEngine.enqueue(COLLECTIONS.GATE_DRIVERS, next.id, SyncOpType.UPSERT, next);
  await appendGateAudit(
    next.id,
    'UNDO_CHECKOUT_GATE_ENTRY',
    buildGateDriverAuditSummary('cofnięcie wyjazdu', next.id, next.status, actorUid),
    actorUid,
    next.id,
    mode,
  );
  return { ok: true, data: next };
}

export async function anonymizeExpiredDriversOp(
  actorUid: string,
  userRole: UserRole,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult<number>> {
  if (!isDriverManagerOrAdmin(userRole)) {
    return { ok: false, error: 'Anonimizacja przeterminowanych wpisów wymaga roli Kierownika lub Administratora.' };
  }
  const all = await kapiDb.gateDrivers.toArray();
  const expired = all.filter((d) => isDriverRetentionExpired(d));
  for (const drv of expired) {
    const anon = { ...anonymizeDriverRecord(drv), updatedByUid: actorUid };
    if (mode === 'MOCK') anon.serverUpdatedAt = anon.updatedAt;
    await kapiDb.gateDrivers.put(anon);
    await syncEngine.enqueue(COLLECTIONS.GATE_DRIVERS, anon.id, SyncOpType.UPSERT, anon);
    await appendGateAudit(
      anon.id,
      'ANONYMIZE_GATE_ENTRY',
      buildGateDriverAuditSummary('anonimizacja RODO', anon.id, anon.status, actorUid),
      actorUid,
      anon.id,
      mode,
    );
  }
  return { ok: true, data: expired.length };
}

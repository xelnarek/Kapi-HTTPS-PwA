import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { GATE_ALLEYS, isValidGateAlley } from '../config/gateAlleys';
import { GATE_RAMPS, GATE_RAMP_SLOTS, isValidGateRamp, normalizeRampName } from '../config/gateRamps';
import { UserRole } from '../config/roles';
import { verifyDispatchScan } from '../features/global/dispatches/verifyDispatchScan';
import { canReopenDispatch } from '../features/global/dispatchGuards';
import { buildGateDriverAuditSummary } from '../features/global/gate/gateDriverGuards';
import { buildGateCfsCompleteCsv } from '../services/gateCsvExporter';
import { findDuplicateBookingDeliveries, normalizeBookingRef } from '../services/gateDossierActions';
import { findDuplicateActivePlate } from '../services/gateDriverRepoHelper';
import { hasExportReport, isExportMissingReport } from '../services/gateSelectors';
import {
  checkRampSlotCollision,
  computeSlaStatus,
  computeStagingAge,
  getWarsawWeekMondayYmd,
} from '../services/gateSlaRules';
import { GateStage, type GateDelivery, type GateDispatch, type GateDispatchUnit, type GateUnit } from '../types/gate';
import { parseDecimalInput, WarehouseFormatters } from './formatters';

function makeUnit(overrides: Partial<GateUnit> = {}): GateUnit {
  return {
    id: 'u-1',
    deliveryId: 'del-1',
    unitCode: 'PAL-001',
    unitType: 'EUR',
    location: 'ML-10',
    weightKg: 420,
    status: 'NA_STANIE',
    isDamaged: false,
    damageNote: '',
    blockReason: '',
    activeDispatchId: null,
    isDemoOrTest: false,
    schemaVersion: 1,
    updatedAt: 1_700_000_000_000,
    serverUpdatedAt: 1_700_000_000_000,
    updatedByUid: 'user-1',
    ...overrides,
  };
}

function makeDelivery(overrides: Partial<GateDelivery> = {}): GateDelivery {
  return {
    id: 'del-1',
    reference: 'CFS/EXP/001',
    supplier: 'DHL Global',
    ramp: 'ML-10',
    stage: GateStage.PALETY,
    direction: 'EXPORT',
    bookingRef: 'BK-100',
    expectedUnits: 4,
    formingDone: false,
    hasExportReport: false,
    isBlocked: false,
    blockReason: '',
    isDemoOrTest: false,
    schemaVersion: 1,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    serverUpdatedAt: 1_700_000_000_000,
    updatedByUid: 'user-1',
    ...overrides,
  };
}

function makeDispatch(overrides: Partial<GateDispatch> = {}): GateDispatch {
  return {
    id: 'disp-1',
    truckPlate: 'WA 12345',
    trailerPlate: 'WA 9988A',
    carrierName: 'Kuehne',
    ramp: 'R-02',
    status: 'ZALADUNEK',
    unitCount: 1,
    isDemoOrTest: false,
    schemaVersion: 1,
    createdAt: 1_700_000_000_000,
    closedAt: null,
    updatedAt: 1_700_000_000_000,
    serverUpdatedAt: 1_700_000_000_000,
    updatedByUid: 'user-1',
    ...overrides,
  };
}

test('GATE_ALLEYS zawiera dokładnie 12 stref i GATE_RAMPS R-01..R-06 z normalizacją', () => {
  assert.equal(GATE_ALLEYS.length, 12);
  assert.equal(isValidGateAlley('ML-10'), true);
  assert.equal(isValidGateAlley('ADR-STREFA'), true);
  assert.equal(isValidGateAlley('EXP-KONTENER-B'), true);
  assert.equal(isValidGateAlley('NIEISTNIEJE'), false);

  assert.deepEqual([...GATE_RAMPS], ['R-01', 'R-02', 'R-03', 'R-04', 'R-05', 'R-06']);
  assert.deepEqual([...GATE_RAMP_SLOTS], ['06-08', '08-10', '10-12', '12-14', '14-16', '16-18', '18-20']);
  assert.equal(normalizeRampName('rampa 2'), 'R-02');
  assert.equal(normalizeRampName('Brama 6'), 'R-06');
  assert.equal(normalizeRampName('r03'), 'R-03');
  assert.equal(isValidGateRamp('R-4'), true);
  assert.equal(isValidGateRamp('R-09'), false);
});

test('verifyDispatchScan: ścisły priorytet 6 werdyktów', () => {
  const units: GateUnit[] = [
    makeUnit({ id: 'u-ok', unitCode: 'PAL-OK', status: 'ZALADUNEK', activeDispatchId: 'disp-1' }),
    makeUnit({ id: 'u-dup', unitCode: 'PAL-DUP', status: 'ZALADUNEK', activeDispatchId: 'disp-1' }),
    makeUnit({ id: 'u-blk', unitCode: 'PAL-BLK', status: 'ZABLOKOWANA', activeDispatchId: 'disp-2', blockReason: 'Brak dokumentów' }),
    makeUnit({ id: 'u-wrong', unitCode: 'PAL-WRONG', status: 'WYDANA', activeDispatchId: 'disp-closed' }),
    makeUnit({ id: 'u-free', unitCode: 'PAL-FREE', status: 'NA_STANIE', activeDispatchId: null, location: 'AL-02' }),
    makeUnit({ id: 'u-delblk', unitCode: 'PAL-DELBLK', deliveryId: 'del-blk', activeDispatchId: 'disp-1' }),
  ];

  const links: GateDispatchUnit[] = [
    { id: 'l-ok', dispatchId: 'disp-1', unitId: 'u-ok', unitCode: 'PAL-OK', deliveryId: 'del-1', loaded: false, loadedAt: null, schemaVersion: 1, updatedAt: 1, serverUpdatedAt: 1, updatedByUid: 'u' },
    { id: 'l-dup', dispatchId: 'disp-1', unitId: 'u-dup', unitCode: 'PAL-DUP', deliveryId: 'del-1', loaded: true, loadedAt: 100, schemaVersion: 1, updatedAt: 1, serverUpdatedAt: 1, updatedByUid: 'u' },
    { id: 'l-blk', dispatchId: 'disp-1', unitId: 'u-blk', unitCode: 'PAL-BLK', deliveryId: 'del-1', loaded: false, loadedAt: null, schemaVersion: 1, updatedAt: 1, serverUpdatedAt: 1, updatedByUid: 'u' },
  ];

  const dispatches: GateDispatch[] = [
    makeDispatch({ id: 'disp-1', truckPlate: 'WA 11111' }),
    makeDispatch({ id: 'disp-closed', truckPlate: 'PO 77777', status: 'WYJECHAL' }),
  ];

  const deliveries: GateDelivery[] = [
    makeDelivery({ id: 'del-1', isBlocked: false }),
    makeDelivery({ id: 'del-blk', reference: 'CFS/BLK', isBlocked: true, blockReason: 'Wstrzymane celnie' }),
  ];

  assert.equal(
    verifyDispatchScan({ scannedCode: 'NO-SUCH', targetDispatchId: 'disp-1', units, dispatchUnits: links, dispatches, deliveries }).verdict,
    'UNKNOWN_CODE',
  );

  // BLOCKED ma priorytet nawet nad WRONG_DISPATCH i przypisaniem do disp-1
  const blockedRes = verifyDispatchScan({ scannedCode: 'PAL-BLK', targetDispatchId: 'disp-1', units, dispatchUnits: links, dispatches, deliveries });
  assert.equal(blockedRes.verdict, 'BLOCKED');

  // Blokada dostawy nadrzędnej też daje BLOCKED
  const delBlockedRes = verifyDispatchScan({ scannedCode: 'PAL-DELBLK', targetDispatchId: 'disp-1', units, dispatchUnits: links, dispatches, deliveries });
  assert.equal(delBlockedRes.verdict, 'BLOCKED');

  // DUPLICATE_LOADED
  assert.equal(
    verifyDispatchScan({ scannedCode: 'pal-dup', targetDispatchId: 'disp-1', units, dispatchUnits: links, dispatches, deliveries }).verdict,
    'DUPLICATE_LOADED',
  );

  // WRONG_DISPATCH (również przeciw zamkniętemu WYJECHAL)
  const wrongRes = verifyDispatchScan({ scannedCode: 'PAL-WRONG', targetDispatchId: 'disp-1', units, dispatchUnits: links, dispatches, deliveries });
  assert.equal(wrongRes.verdict, 'WRONG_DISPATCH');
  assert.equal(wrongRes.conflictingDispatch?.truckPlate, 'PO 77777');
  assert.equal(wrongRes.conflictingDispatch?.isClosed, true);

  // UNASSIGNED_IN_STAGING
  assert.equal(
    verifyDispatchScan({ scannedCode: 'PAL-FREE', targetDispatchId: 'disp-1', units, dispatchUnits: links, dispatches, deliveries }).verdict,
    'UNASSIGNED_IN_STAGING',
  );

  // LOADED_OK
  assert.equal(
    verifyDispatchScan({ scannedCode: 'PAL-OK', targetDispatchId: 'disp-1', units, dispatchUnits: links, dispatches, deliveries }).verdict,
    'LOADED_OK',
  );
});

test('canReopenDispatch wymusza min. 8 znaków i rolę Kierownik/Admin', () => {
  assert.equal(canReopenDispatch(UserRole.WAREHOUSE, 'Powód powyżej 8 znaków').allowed, false);
  assert.equal(canReopenDispatch(UserRole.OFFICE, 'Powód powyżej 8 znaków').allowed, false);
  assert.equal(canReopenDispatch(UserRole.MANAGER, '1234567').allowed, false);
  assert.equal(canReopenDispatch(UserRole.MANAGER, '12345678').allowed, true);
  assert.equal(canReopenDispatch(UserRole.ADMIN, 'Korekta plomby').allowed, true);
});

test('computeSlaStatus obsługuje tolerancję 5 min i wczesny przyjazd', () => {
  const slot = Date.UTC(2026, 4, 15, 10, 0, 0);

  assert.equal(computeSlaStatus({ slotStart: null }).status, 'NO_SCHEDULE');

  const early = computeSlaStatus({ slotStart: slot, actualArrivalAt: slot - 12 * 60_000 });
  assert.equal(early.status, 'ON_TIME');
  assert.equal(early.delayMinutes, 0);

  const grace = computeSlaStatus({ slotStart: slot, actualArrivalAt: slot + 5 * 60_000 });
  assert.equal(grace.status, 'ON_TIME');
  assert.equal(grace.delayMinutes, 0);

  const late = computeSlaStatus({ slotStart: slot, actualArrivalAt: slot + 6 * 60_000 });
  assert.equal(late.status, 'DELAYED');
  assert.equal(late.delayMinutes, 6);

  const waiting = computeSlaStatus({ slotStart: slot, actualArrivalAt: null, now: slot + 20 * 60_000 });
  assert.equal(waiting.status, 'OVERDUE_WAITING');
  assert.equal(waiting.delayMinutes, 20);
});

test('computeStagingAge rozróżnia zmianę tygodnia w strefie Europe/Warsaw i pomija demo', () => {
  // Niedziela 2026-05-10 23:30 Warsaw (CEST UTC+2 => 21:30 UTC) vs Poniedziałek 2026-05-11 00:30 Warsaw (UTC+2 => 22:30 UTC poprzedniego dnia UTC!)
  const sunWarsaw = Date.UTC(2026, 4, 10, 21, 30, 0);
  const monWarsaw = Date.UTC(2026, 4, 10, 22, 30, 0);

  assert.notEqual(getWarsawWeekMondayYmd(sunWarsaw), getWarsawWeekMondayYmd(monWarsaw));
  assert.equal(computeStagingAge({ createdAt: sunWarsaw, now: monWarsaw }).status, 'OVERDUE');

  // Ten sam tydzień: Poniedziałek 08:00 -> Czwartek 12:00 (3 dni => WARNING)
  const monMorning = Date.UTC(2026, 4, 11, 6, 0, 0);
  const thuNoon = Date.UTC(2026, 4, 14, 10, 0, 0);
  assert.equal(computeStagingAge({ createdAt: monMorning, now: thuNoon }).status, 'WARNING');

  // Ten sam tydzień: Poniedziałek 08:00 -> Sobota 12:00 (5 dni => OVERDUE wg APK v10)
  const satNoon = Date.UTC(2026, 4, 16, 10, 0, 0);
  assert.equal(computeStagingAge({ createdAt: monMorning, now: satNoon }).status, 'OVERDUE');

  // Rekord demo/test zawsze NORMAL
  assert.equal(computeStagingAge({ createdAt: sunWarsaw, now: monWarsaw, isDemoOrTest: true }).status, 'NORMAL');

  // Format gate_audit Rampa: ... • <op> bez PII oraz blokada duplikatu aktywnej tablicy >= 4 zn.
  const auditMsg = buildGateDriverAuditSummary('wjazd', 'drv-9', 'NA_RAMPIE', 'op-jan');
  assert.ok(auditMsg.startsWith('Rampa:'));
  assert.ok(auditMsg.endsWith(' • op-jan'));
  const dup = findDuplicateActivePlate('gd4481k', [
    {
      id: 'd1', tractorPlate: 'GD 4481K', trailerPlate: '', carrier: 'X', driverName: '', bookingRef: '',
      dock: 'R-01', status: 'NA_RAMPIE', notes: '', linkedDeliveryId: null, linkedDispatchId: null,
      createdAt: 1, checkedOutAt: null, retentionExpiresAt: null, anonymizedAt: null,
      isDemoOrTest: false, updatedAt: 1, serverUpdatedAt: 1, updatedByUid: 'u', schemaVersion: 1,
    },
  ]);
  assert.equal(dup?.id, 'd1');
});

test('checkRampSlotCollision wykrywa kolizję na tej samej rampie i dopuszcza sąsiednie sloty 2h', () => {
  const s10 = Date.UTC(2026, 4, 15, 8, 0, 0);
  const e12 = Date.UTC(2026, 4, 15, 10, 0, 0);
  const s11 = Date.UTC(2026, 4, 15, 9, 0, 0);
  const e13 = Date.UTC(2026, 4, 15, 11, 0, 0);
  const e14 = Date.UTC(2026, 4, 15, 12, 0, 0);

  const existing = [
    { id: 'slot-1', ramp: 'R-02', slotStart: s10, slotEnd: e12, isCancelledOrClosed: false },
    { id: 'slot-closed', ramp: 'R-03', slotStart: s10, slotEnd: e12, isCancelledOrClosed: true },
  ];

  // Nakładające się na tej samej rampie -> kolizja
  assert.equal(checkRampSlotCollision({ ramp: 'R-02', slotStart: s11, slotEnd: e13 }, existing).hasCollision, true);
  // Edycja tego samego slotu -> brak kolizji
  assert.equal(checkRampSlotCollision({ id: 'slot-1', ramp: 'R-02', slotStart: s10, slotEnd: e12 }, existing).hasCollision, false);
  // Sąsiednie okno 12:00-14:00 (e12 -> e14) -> dozwolone
  assert.equal(checkRampSlotCollision({ ramp: 'R-02', slotStart: e12, slotEnd: e14 }, existing).hasCollision, false);
  // Zamknięty slot nie blokuje
  assert.equal(checkRampSlotCollision({ ramp: 'R-03', slotStart: s10, slotEnd: e12 }, existing).hasCollision, false);
});

test('Duplikaty bookingu EXPORT, raport 100% i formatowanie pustych wartości', () => {
  assert.equal(normalizeBookingRef(' bk-100 / 2 '), 'BK1002');
  assert.equal(normalizeBookingRef('DEMO-100'), '');

  const dups = findDuplicateBookingDeliveries([
    makeDelivery({ id: 'd1', reference: 'EXP-1', bookingRef: 'BK-900', direction: 'EXPORT' }),
    makeDelivery({ id: 'd2', reference: 'EXP-2', bookingRef: 'bk 900', direction: 'EXPORT' }),
    makeDelivery({ id: 'd3', reference: 'IMP-1', bookingRef: 'BK-900', direction: 'IMPORT' }),
    makeDelivery({ id: 'd4', reference: 'DEMO-1', bookingRef: 'BK-900', isDemoOrTest: true }),
  ]);
  assert.equal(dups.size, 1);
  assert.equal(dups.get('BK900')?.length, 2);

  const reported = makeDelivery({ formingDone: true, hasExportReport: false, reportSentAt: 1_700_000_000_000 });
  assert.equal(hasExportReport(reported), true);
  assert.equal(isExportMissingReport(reported), false);

  assert.equal(WarehouseFormatters.formatWeightOrDash(0), '—');
  assert.equal(WarehouseFormatters.formatWeightOrDash(undefined), '—');
  assert.equal(parseDecimalInput('12,5'), 12.5);
});

test('buildGateCfsCompleteCsv: 6 sekcji, BOM UTF-8, separator ";", neutralizacja formuł i RODO', () => {
  const csvManager = buildGateCfsCompleteCsv({
    deliveries: [makeDelivery({ reference: '=CMD|calc', bookingRef: 'BK-777' })],
    units: [makeUnit({ unitCode: 'PAL-01', origin: 'OBCE', lengthCm: 120, widthCm: 80, heightCm: null })],
    dispatchUnits: [],
    dispatches: [makeDispatch()],
    drivers: [
      {
        id: 'drv-1',
        tractorPlate: 'WA 55555',
        trailerPlate: 'WA 66666',
        carrier: 'Rab',
        driverName: 'Jan Kowalski',
        bookingRef: 'AW-1',
        dock: 'R-02',
        notes: 'Tajna notatka',
        status: 'NA_RAMPIE',
        linkedDeliveryId: null,
        linkedDispatchId: null,
        checkedOutAt: null,
        retentionExpiresAt: null,
        anonymizedAt: null,
        isDemoOrTest: false,
        schemaVersion: 1,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
        serverUpdatedAt: 1_700_000_000_000,
        updatedByUid: 'u',
      },
    ],
    reopenHistory: [],
    includeDrivers: true,
  });

  assert.equal(csvManager.startsWith('\uFEFF'), true);
  assert.ok(csvManager.includes('=== SEKCJA 1: DOSTAWY ==='));
  assert.ok(csvManager.includes('=== SEKCJA 2: PALETY E-BRAMA ==='));
  assert.ok(csvManager.includes('=== SEKCJA 3: BAZA PRZYPISANYCH WYSYŁEK ==='));
  assert.ok(csvManager.includes('=== SEKCJA 4: WYDANIA ==='));
  assert.ok(csvManager.includes('=== SEKCJA 5: REJESTR TRANSPORTU (RODO) ==='));
  assert.ok(csvManager.includes('=== SEKCJA 6: REOTWARCIA WYDAŃ ==='));
  assert.ok(csvManager.includes('";'));
  assert.ok(csvManager.includes("'=CMD|calc"));
  assert.equal(csvManager.includes('Jan Kowalski'), false);
  assert.equal(csvManager.includes('Tajna notatka'), false);

  const csvWarehouse = buildGateCfsCompleteCsv({
    deliveries: [],
    units: [],
    dispatchUnits: [],
    dispatches: [],
    drivers: [],
    reopenHistory: [],
    includeDrivers: false,
  });
  assert.ok(csvWarehouse.includes('Zastrzeżone dla Kierownika lub Administratora'));
});

test('Wszystkie pliki src/ < 400 linii i firestore.rules wymusza reason >= 8', () => {
  const root = process.cwd();
  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  assert.ok(rules.includes('request.resource.data.reason.size() >= 8'));

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
      const full = path.join(dir, d.name);
      return d.isDirectory() ? walk(full) : [full];
    });
  for (const file of walk(path.join(root, 'src'))) {
    if (!/\.(ts|tsx)$/.test(file)) continue;
    const raw = fs.readFileSync(file, 'utf8').replace(/\r?\n$/, '');
    const lines = raw.length === 0 ? 0 : raw.split(/\r?\n/).length;
    assert.ok(lines < 400, `${path.relative(root, file)} exceeds 400 lines (${lines})`);
  }
});

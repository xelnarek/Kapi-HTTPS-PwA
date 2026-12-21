import assert from 'node:assert/strict';
import test from 'node:test';
import { UserRole } from '../config/roles';
import {
  canAssignUnitToDispatch,
  canCloseDispatch,
  canReopenDispatch,
  generateNextPalletCodes,
} from '../features/global/dispatchGuards';
import { validateZebraBridgeUrl } from '../features/zebra/zebraLanBridge';
import {
  clampCopies,
  generateZplLabel,
  sanitizeZplBarcodeAscii,
  sanitizeZplText,
} from '../features/zebra/zplGenerator';
import { computeGlobalDashboardSummary } from '../services/gateSelectors';
import { orphanUnitBuffer } from '../sync/orphanBuffer';
import {
  GateStage,
  type GateDelivery,
  type GateDispatch,
  type GateDispatchUnit,
  type GateUnit,
} from '../types/gate';
import { parseDecimalInput, WarehouseFormatters } from './formatters';

function makeDelivery(overrides: Partial<GateDelivery> = {}): GateDelivery {
  return {
    id: 'del-1',
    reference: 'CFS-2026-01',
    supplier: 'Dostawca A',
    stage: GateStage.ZAMKNIECIE,
    expectedUnits: 2,
    formingDone: true,
    hasExportReport: true,
    isBlocked: false,
    isDemoOrTest: false,
    createdAt: 1,
    updatedAt: 1,
    serverUpdatedAt: 1,
    updatedByUid: 'u1',
    schemaVersion: 1,
    ...overrides,
  };
}

function makeUnit(overrides: Partial<GateUnit> = {}): GateUnit {
  return {
    id: 'u-1',
    deliveryId: 'del-1',
    unitCode: 'PAL-001',
    unitType: 'EUR',
    weightKg: 420,
    status: 'NA_STANIE',
    activeDispatchId: null,
    isDemoOrTest: false,
    updatedAt: 1,
    serverUpdatedAt: 1,
    updatedByUid: 'u1',
    schemaVersion: 1,
    ...overrides,
  };
}

function makeDispatch(overrides: Partial<GateDispatch> = {}): GateDispatch {
  return {
    id: 'disp-1',
    truckPlate: 'WA 12345',
    carrierName: 'Cargo PL',
    sealNumber: 'PL-9988',
    status: 'ZALADUNEK',
    unitCount: 1,
    isDemoOrTest: false,
    createdAt: 1,
    updatedAt: 1,
    serverUpdatedAt: 1,
    updatedByUid: 'u1',
    schemaVersion: 1,
    ...overrides,
  };
}

test('ZPL II sanityzacja, ^CI28, max 50 kopii, ^BC ASCII i osobny layout 50x30', () => {
  const dirty = 'A^XZ~JA\r\n\x00\x7fŁódź';
  const cleanText = sanitizeZplText(dirty);
  assert.equal(cleanText.includes('^'), false);
  assert.equal(cleanText.includes('~'), false);
  assert.equal(cleanText.includes('\r'), false);
  assert.equal(cleanText.includes('\n'), false);
  assert.equal(cleanText.includes('\x00'), false);
  assert.equal(cleanText.includes('\x7f'), false);
  assert.ok(cleanText.includes('Łódź'));

  const barcode = sanitizeZplBarcodeAscii('pl-01^~łódź\n');
  assert.equal(barcode, 'PL-01D');
  assert.equal(clampCopies(0), 1);
  assert.equal(clampCopies(999), 50);

  const zplSmall = generateZplLabel({
    templateType: 'PALETA',
    code: 'PAL-01^~Łódź',
    title: 'Dostawa Łódź',
    weightText: '18,5 kg',
    dpi: 203,
    preset: '50x30',
    copies: 120,
  });
  assert.ok(zplSmall.includes('^CI28'));
  assert.ok(zplSmall.includes('^PQ50,0,1,Y'));
  assert.ok(zplSmall.includes('^BY2,3,'));
  assert.ok(zplSmall.includes('Dostawa Łódź'));
  assert.ok(zplSmall.includes('^BCN,'));

  const zplBig = generateZplLabel({
    templateType: 'PALETA',
    code: 'PAL-01',
    title: 'Dostawa',
    dpi: 203,
    preset: '100x150',
    copies: 1,
  });
  assert.ok(zplBig.includes('^BY3,3,'));
  assert.notEqual(zplSmall, zplBig);
});

test('Zebra LAN bridge URL validator — dozwolone i odrzucane adresy', () => {
  const allowed = [
    'http://localhost:8080',
    'http://127.0.0.1:8080',
    'http://10.0.0.15:3001',
    'http://172.16.5.20:8080',
    'http://172.31.255.1:8080',
    'https://192.168.1.50:8443',
  ];
  for (const url of allowed) {
    assert.equal(validateZebraBridgeUrl(url).ok, true, `powinno zaakceptować: ${url}`);
  }

  const rejected = [
    'http://192.168.1.50:9100',
    'http://localhost.:8080',
    'http://user:pass@192.168.1.50:8080',
    'http://192.168.1.50:8080?x=1',
    'http://192.168.1.50:8080#hash',
    'http://[::1]:8080',
    'http://0.0.0.0:8080',
    'http://169.254.1.1:8080',
    'http://172.32.0.1:8080',
    'http://8.8.8.8:8080',
    'http://010.0.0.1:8080',
    'https://example.com',
    'file:///etc/passwd',
    'data:text/plain,abc',
    'javascript:alert(1)',
  ];
  for (const url of rejected) {
    assert.equal(validateZebraBridgeUrl(url).ok, false, `powinno odrzucić: ${url}`);
  }
});

test('parseDecimalInput oraz polskie odmiany i waga —', () => {
  assert.equal(parseDecimalInput('18,5'), 18.5);
  assert.equal(parseDecimalInput('18.55'), 18.55);
  assert.equal(parseDecimalInput(''), undefined);
  assert.equal(parseDecimalInput('   '), undefined);
  assert.equal(parseDecimalInput('-5'), undefined);
  assert.equal(WarehouseFormatters.formatWeightOrDash(0), '—');
  assert.equal(WarehouseFormatters.formatWeightOrDash(undefined), '—');
  assert.equal(WarehouseFormatters.formatWeightOrDash(12), '12 kg');
  assert.equal(WarehouseFormatters.formatPalletCount(1), '1 paleta');
  assert.equal(WarehouseFormatters.formatPalletCount(2), '2 palety');
  assert.equal(WarehouseFormatters.formatPalletCount(5), '5 palet');
  assert.equal(WarehouseFormatters.formatDeliveryCount(1), '1 dostawa');
  assert.equal(WarehouseFormatters.formatDeliveryCount(3), '3 dostawy');
  assert.equal(WarehouseFormatters.formatDeliveryCount(12), '12 dostaw');
  assert.equal(WarehouseFormatters.formatDispatchCount(1), '1 wydanie');
  assert.equal(WarehouseFormatters.formatDispatchCount(4), '4 wydania');
  assert.equal(WarehouseFormatters.formatDispatchCount(15), '15 wydań');
});

test('generateNextPalletCodes — auto-numeracja bez kolizji (max 200)', () => {
  const codes = generateNextPalletCodes(['PAL-001', 'PAL-007', 'BOX-099'], 'pal', 3);
  assert.deepEqual(codes, ['PAL-008', 'PAL-009', 'PAL-010']);
  assert.equal(generateNextPalletCodes([], 'PAL', 250).length, 200);
});

test('dispatchGuards — podwójne przypisanie, fail-safe brak raportu/dokumentu, RBAC reopen', () => {
  const d1 = makeDelivery({ id: 'del-1', hasExportReport: true });
  const d2NoReport = makeDelivery({ id: 'del-2', reference: 'CFS-2026-02', hasExportReport: false });
  const u1 = makeUnit({ id: 'u-1', deliveryId: 'del-1', activeDispatchId: 'disp-1', status: 'ZALADUNEK' });
  const u2 = makeUnit({ id: 'u-2', deliveryId: 'del-2', unitCode: 'PAL-002', activeDispatchId: 'disp-1', status: 'ZALADUNEK' });
  const disp1 = makeDispatch({ id: 'disp-1' });
  const disp2 = makeDispatch({ id: 'disp-2', truckPlate: 'WA 99999' });

  // Blokada podwójnego przypisania
  assert.equal(canAssignUnitToDispatch(u1, disp2, [disp1, disp2]).allowed, false);
  // WYDANA zachowuje blokadę activeDispatchId
  const issuedUnit = makeUnit({ id: 'u-3', status: 'WYDANA', activeDispatchId: 'disp-1' });
  assert.equal(canAssignUnitToDispatch(issuedUnit, disp2, [disp1, disp2]).allowed, false);

  const links: GateDispatchUnit[] = [
    { id: 'du-1', dispatchId: 'disp-1', unitId: 'u-1', deliveryId: 'del-1', unitCode: 'PAL-001', loaded: true, loadedAt: 1, updatedAt: 1, serverUpdatedAt: 1, updatedByUid: 'u1', schemaVersion: 1 },
    { id: 'du-2', dispatchId: 'disp-1', unitId: 'u-2', deliveryId: 'del-2', unitCode: 'PAL-002', loaded: true, loadedAt: 1, updatedAt: 1, serverUpdatedAt: 1, updatedByUid: 'u1', schemaVersion: 1 },
  ];

  // 2. dostawa bez raportu blokuje WYJECHAL
  const resNoReport = canCloseDispatch({
    dispatch: disp1,
    links,
    units: [u1, u2],
    deliveries: [d1, d2NoReport],
    userRole: UserRole.MANAGER,
  });
  assert.equal(resNoReport.allowed, false);

  // Brak dokumentu 2. dostawy (fail-safe) blokuje WYJECHAL
  const resMissingDoc = canCloseDispatch({
    dispatch: disp1,
    links,
    units: [u1, u2],
    deliveries: [d1],
    userRole: UserRole.ADMIN,
  });
  assert.equal(resMissingDoc.allowed, false);

  // Obie dostawy OK -> pozwala
  const resOk = canCloseDispatch({
    dispatch: disp1,
    links,
    units: [u1, u2],
    deliveries: [d1, makeDelivery({ id: 'del-2', hasExportReport: true })],
    userRole: UserRole.WAREHOUSE,
  });
  assert.equal(resOk.allowed, true);

  // Reopen RBAC
  assert.equal(canReopenDispatch(UserRole.WAREHOUSE, 'Korekta palet').allowed, false);
  assert.equal(canReopenDispatch(UserRole.OFFICE, 'Korekta palet').allowed, false);
  assert.equal(canReopenDispatch(UserRole.MANAGER, 'abc').allowed, false);
  assert.equal(canReopenDispatch(UserRole.MANAGER, 'Korekta ilości').allowed, true);
  assert.equal(canReopenDispatch(UserRole.ADMIN, 'Korekta plomby').allowed, true);
});

test('Pulpit vs Stany KPI + izolacja rekordów testowych + orphanBuffer', () => {
  const realDel = makeDelivery({ id: 'd-real', hasExportReport: false, formingDone: true });
  const testDel = makeDelivery({ id: 'd-test', isDemoOrTest: true, hasExportReport: false, formingDone: true });
  const realUnit = makeUnit({ id: 'u-real', deliveryId: 'd-real', status: 'NA_STANIE' });
  const testUnit = makeUnit({ id: 'u-test', deliveryId: 'd-test', status: 'NA_STANIE', isDemoOrTest: true });

  const summary = computeGlobalDashboardSummary({
    deliveries: [realDel, testDel],
    units: [realUnit, testUnit],
    dispatches: [],
    photos: [],
  });
  assert.equal(summary.inStock, 1);
  assert.equal(summary.missingExportReports, 1);
  assert.equal(summary.demoRecordsExcluded, 2);

  // OrphanBuffer: paleta dotarła przed dostawą
  orphanUnitBuffer.clear();
  const orphanUnit = makeUnit({ id: 'u-orphan', deliveryId: 'del-late' });
  const part = orphanUnitBuffer.partitionUnits(new Set(['other']), [orphanUnit]);
  assert.equal(part.ready.length, 0);
  assert.equal(part.bufferedCount, 1);
  const reconciled = orphanUnitBuffer.reconcileWithDelivery(makeDelivery({ id: 'del-late' }));
  assert.equal(reconciled.length, 1);
  assert.equal(reconciled[0].id, 'u-orphan');
});

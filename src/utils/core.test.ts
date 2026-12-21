import test from 'node:test';
import assert from 'node:assert/strict';
import { WarehouseFormatters } from './formatters';
import {
  classifySingleToken,
  extractColliCount,
  extractWeightKg,
  parseAwbInput,
  selectBestAwbCandidate,
} from './awbValidator';
import { escapeHtml } from './escapeHtml';
import { buildSafeCsv, sanitizeCsvCell, xlsxImportContract } from './csvSafe';
import { createPinCredentials, verifyOperatorPin } from './pinCrypto';
import {
  computeGlobalDashboardSummary,
  isExportMissingReport,
} from '../services/gateSelectors';
import {
  GatePhotoSyncState,
  GateStage,
  type GateDelivery,
  type GateDispatch,
  type GatePhoto,
  type GateUnit,
} from '../types/gate';
import { PackageCarrier } from '../types/packages';

test('WarehouseFormatters declension and clean kg formatting', () => {
  assert.equal(WarehouseFormatters.formatPackageCount(0), '0 paczek');
  assert.equal(WarehouseFormatters.formatPackageCount(1), '1 paczka');
  assert.equal(WarehouseFormatters.formatPackageCount(2), '2 paczki');
  assert.equal(WarehouseFormatters.formatPackageCount(4), '4 paczki');
  assert.equal(WarehouseFormatters.formatPackageCount(5), '5 paczek');
  assert.equal(WarehouseFormatters.formatPackageCount(12), '12 paczek');
  assert.equal(WarehouseFormatters.formatPackageCount(22), '22 paczki');

  assert.equal(WarehouseFormatters.formatWeightKg(4), '4 kg');
  assert.equal(WarehouseFormatters.formatWeightKg(4.0), '4 kg');
  assert.equal(WarehouseFormatters.formatWeightKg(4.5), '4,5 kg');
  assert.equal(WarehouseFormatters.formatWeightKg(4.25), '4,25 kg');
  assert.equal(WarehouseFormatters.formatPackagingCount(1, 3), 'Liczba opakowań: 1/3');
});

test('AwbValidator distinguishes GS1 0034 DHL from FedEx and enforces Mod 7 / phone rejection', () => {
  const gs1 = classifySingleToken('00340123456789012345');
  assert.equal(gs1.carrier, PackageCarrier.DHL);
  assert.equal(gs1.valid, true);

  const jjd = classifySingleToken('JJD00034019283746');
  assert.equal(jjd.carrier, PackageCarrier.DHL);
  assert.equal(jjd.valid, true);

  // 123456789 % 7 = 1
  const dhl10Valid = classifySingleToken('1234567891');
  assert.equal(dhl10Valid.carrier, PackageCarrier.DHL);
  assert.equal(dhl10Valid.warning, undefined);

  // Wrong Mod 7 should warn, NOT hard block
  const dhl10Warn = classifySingleToken('1234567890');
  assert.equal(dhl10Warn.carrier, PackageCarrier.DHL);
  assert.equal(dhl10Warn.valid, true);
  assert.ok(dhl10Warn.warning);

  // Phone context must be rejected
  const phone = classifySingleToken('5012345678', 'tel. +48 5012345678');
  assert.equal(phone.valid, false);

  // FedEx 12-digit
  const fedex = classifySingleToken('794644790138');
  assert.equal(fedex.carrier, PackageCarrier.FEDEX);
  assert.equal(fedex.valid, true);

  // Multi-code selection picks valid carrier AWB over junk
  const best = selectBestAwbCandidate(['AB', '999999', 'JJD00034099881122']);
  assert.equal(best?.awb, 'JJD00034099881122');
});

test('AwbValidator colli requires keyword (06/11 date ignored) and parses lbs to kg', () => {
  assert.equal(extractColliCount('Data nadania 06/11/2026'), null);
  assert.equal(extractColliCount('colli: 4 szt'), 4);
  assert.equal(extractColliCount('3 packs'), 3);

  assert.equal(extractWeightKg('10 kg'), 10);
  assert.equal(extractWeightKg('10 lbs'), 4.54);

  const parsed = parseAwbInput('JJD00034019283746; 794644790138 | 06/11 5kg 2szt');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].carrier, PackageCarrier.DHL);
  assert.equal(parsed[1].carrier, PackageCarrier.FEDEX);
  assert.equal(parsed[0].colliTotal, 2);
  assert.equal(parsed[0].weightKg, 5);
});

test('escapeHtml and csvSafe protect against XSS and formula injection', () => {
  assert.equal(
    escapeHtml('<script>"x" & \'y\'</script>'),
    '&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;',
  );
  assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), '"\'=SUM(A1:A2)"');
  assert.equal(sanitizeCsvCell('+123'), '"\'+123"');
  const csv = buildSafeCsv(['AWB', 'Uwaga'], [['JJD1', '=cmd|calc']]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"\'=cmd|calc"'));

  assert.equal(
    xlsxImportContract.validateZipEntrySizes([{ name: 'sheet1.xml', uncompressedSize: 11 * 1024 * 1024 }]).ok,
    false,
  );
  assert.equal(
    xlsxImportContract.validateZipEntrySizes([
      { name: 'a.xml', uncompressedSize: 9 * 1024 * 1024 },
      { name: 'b.xml', uncompressedSize: 9 * 1024 * 1024 },
      { name: 'c.xml', uncompressedSize: 9 * 1024 * 1024 },
      { name: 'd.xml', uncompressedSize: 9 * 1024 * 1024 },
    ]).ok,
    false,
  );
});

test('computeGlobalDashboardSummary and isExportMissingReport isolate demo/test records', () => {
  const deliveries: GateDelivery[] = [
    {
      id: 'd1',
      reference: 'R1',
      supplier: 'S1',
      stage: GateStage.ZAMKNIECIE,
      expectedUnits: 4,
      formingDone: true,
      hasExportReport: false,
      isBlocked: false,
      isDemoOrTest: false,
      createdAt: 1,
      updatedAt: 1,
      serverUpdatedAt: 1,
      updatedByUid: 'u1',
      schemaVersion: 1,
    },
    {
      id: 'd-test',
      reference: 'TEST',
      supplier: 'T',
      stage: GateStage.ZAMKNIECIE,
      expectedUnits: 2,
      formingDone: true,
      hasExportReport: false,
      isBlocked: true,
      isDemoOrTest: true,
      createdAt: 1,
      updatedAt: 1,
      serverUpdatedAt: 1,
      updatedByUid: 'u1',
      schemaVersion: 1,
    },
  ];
  const units: GateUnit[] = [
    {
      id: 'u1',
      deliveryId: 'd1',
      unitCode: 'P1',
      weightKg: 100,
      status: 'NA_STANIE',
      isDemoOrTest: false,
      updatedAt: 1,
      serverUpdatedAt: 1,
      updatedByUid: 'u1',
      schemaVersion: 1,
    },
    {
      id: 'u-test',
      deliveryId: 'd-test',
      unitCode: 'PT',
      weightKg: 100,
      status: 'ZABLOKOWANA',
      isDemoOrTest: true,
      updatedAt: 1,
      serverUpdatedAt: 1,
      updatedByUid: 'u1',
      schemaVersion: 1,
    },
  ];
  const dispatches: GateDispatch[] = [];
  const photos: GatePhoto[] = [
    {
      id: 'p1',
      deliveryId: 'd1',
      storagePath: 'gate_photos/d1/p1.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 1000,
      syncState: GatePhotoSyncState.SYNCED,
      retentionExpiresAt: 999999,
      isDemoOrTest: false,
      createdAt: 1,
      updatedAt: 1,
      serverUpdatedAt: 1,
      updatedByUid: 'u1',
      schemaVersion: 1,
    },
  ];

  assert.equal(isExportMissingReport(deliveries[0]), true);
  assert.equal(isExportMissingReport(deliveries[1]), false);

  const summary = computeGlobalDashboardSummary({ deliveries, units, dispatches, photos });
  assert.equal(summary.shipments, 1);
  assert.equal(summary.inStock, 1);
  assert.equal(summary.alerts, 1);
  assert.equal(summary.blocked, 0);
  assert.equal(summary.photoCount, 1);
  assert.equal(summary.demoRecordsExcluded, 2);
});

test('pinCrypto hashes with PBKDF2 salt and locks after 5 failed attempts', async () => {
  const creds = await createPinCredentials('4821');
  let op = {
    id: 'op-1',
    name: 'Test',
    roleLabel: 'Magazyn',
    pinHash: creds.pinHash,
    pinSalt: creds.pinSalt,
    failedAttempts: 0,
    lockedUntil: null as number | null,
  };

  const okRes = await verifyOperatorPin(op, '4821', 1000);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.failedAttempts, 0);

  for (let i = 1; i <= 5; i++) {
    const fail = await verifyOperatorPin(op, '0000', 1000);
    assert.equal(fail.ok, false);
    op = { ...op, failedAttempts: fail.failedAttempts, lockedUntil: fail.lockedUntil };
  }
  assert.equal(op.failedAttempts, 5);
  assert.ok(op.lockedUntil !== null && op.lockedUntil > 1000);

  const whileLocked = await verifyOperatorPin(op, '4821', 2000);
  assert.equal(whileLocked.ok, false);
});

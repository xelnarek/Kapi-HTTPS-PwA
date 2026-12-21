import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildActiveUserDocId,
  createActiveUserRecord,
  parseActiveUserDocId,
} from './installationIdentity';
import {
  computeShiftHandoverSummary,
  formatShiftHandoverText,
} from './shiftHandoverReport';
import {
  GateStage,
  type GateDelivery,
  type GateDispatch,
  type GateDriver,
  type GateUnit,
} from '../types/gate';
import {
  AtypicalStatus,
  PackageCarrier,
  PackageSector,
  PackageStatus,
  type AtypicalRecord,
  type PackageRecord,
} from '../types/packages';
import type { LocalPhotoRecord } from '../types/t1AndBuffer';

test('installationIdentity builds/parses Dual App doc IDs without PII', () => {
  const docId = buildActiveUserDocId(' user-1 ', '11111111-2222-3333-4444-555555555555');
  assert.equal(docId, 'user-1__11111111-2222-3333-4444-555555555555');
  assert.deepEqual(parseActiveUserDocId(docId), {
    uid: 'user-1',
    installationId: '11111111-2222-3333-4444-555555555555',
  });
  assert.equal(parseActiveUserDocId('invalid-no-separator'), null);
  assert.equal(parseActiveUserDocId('a__b__c'), null);

  const rec = createActiveUserRecord({
    uid: 'user-1',
    role: 'WAREHOUSE',
    initials: 'AB',
    installationId: 'inst-abc',
  });
  assert.equal(rec.ownerUid, 'user-1');
  assert.equal(rec.installationId, 'inst-abc');
  assert.equal('email' in rec, false);
  assert.equal('phone' in rec, false);
});

test('shiftHandoverReport excludes isDemoOrTest across all collections and emits zero PII', () => {
  const now = 1_750_000_000_000;
  const day = 24 * 60 * 60 * 1000;

  const secretName = 'JanTajnyKowalski';
  const secretPlate = 'WZ999ZZ';
  const secretNote = 'NotatkaPrywatnaXYZ';

  const packages: PackageRecord[] = [
    {
      id: 'p1', awb: '1234567890', carrier: PackageCarrier.DHL, sector: PackageSector.BRAK,
      status: PackageStatus.OCZEKIWANIE, colliTotal: 1, colliScanned: 1, weightKg: 2,
      isMulti: false, notes: secretNote, isDemoOrTest: false,
      createdAt: now, updatedAt: now, serverUpdatedAt: now,
      createdByUid: 'uid-secret-1', updatedByUid: 'uid-secret-1', schemaVersion: 1,
    },
    {
      id: 'p-demo', awb: '9999999999', carrier: PackageCarrier.FEDEX, sector: PackageSector.PATON,
      status: PackageStatus.ZOSTAJE, colliTotal: 1, colliScanned: 1, weightKg: 1,
      isMulti: false, notes: '', isDemoOrTest: true,
      createdAt: now, updatedAt: now, serverUpdatedAt: now,
      createdByUid: 'uid-demo', updatedByUid: 'uid-demo', schemaVersion: 1,
    },
  ];

  const atypicalRecords: AtypicalRecord[] = [
    {
      id: 't1', mrn: '25PL000000000001', awb: '1111111111', sender: secretName, consignee: 'FirmaX',
      status: AtypicalStatus.NOWE, deadlineAt: now - 1000, colliTotal: 1, weightKg: 10,
      notes: secretNote, hasLocalPhoto: false, localPhotoId: null, isDemoOrTest: false,
      createdAt: now, updatedAt: now, serverUpdatedAt: now, updatedByUid: 'uid-secret-1', schemaVersion: 1,
    },
    {
      id: 't2', mrn: '25PL000000000002', awb: '2222222222', sender: 'A', consignee: 'B',
      status: AtypicalStatus.W_ODPRAWIE, deadlineAt: now + 6 * 3600 * 1000, colliTotal: 1, weightKg: 5,
      notes: '', hasLocalPhoto: false, localPhotoId: null, isDemoOrTest: false,
      createdAt: now, updatedAt: now, serverUpdatedAt: now, updatedByUid: 'uid-secret-1', schemaVersion: 1,
    },
  ];

  const deliveries: GateDelivery[] = [
    {
      id: 'd1', reference: 'DEL-1', supplier: secretName, ramp: 'R-01', stage: GateStage.PRZYJECIE,
      expectedUnits: 2, formingDone: false, hasExportReport: false, isBlocked: false,
      notes: secretNote, isDemoOrTest: false,
      createdAt: now - 95 * day, updatedAt: now, serverUpdatedAt: now, updatedByUid: 'uid-secret-1', schemaVersion: 1,
    },
    {
      id: 'd-demo', reference: 'DEMO-1', supplier: 'Demo', ramp: 'R-02', stage: GateStage.PRZYJECIE,
      expectedUnits: 1, formingDone: false, hasExportReport: false, isBlocked: false,
      notes: '', isDemoOrTest: true,
      createdAt: now, updatedAt: now, serverUpdatedAt: now, updatedByUid: 'uid-demo', schemaVersion: 1,
    },
  ];

  const units: GateUnit[] = [
    {
      id: 'u1', deliveryId: 'd1', unitCode: 'PAL-1', unitType: 'EUR', weightKg: 120, location: 'ML-10',
      status: 'NA_STANIE', isDamaged: false, damageNote: secretNote, blockReason: '',
      isDemoOrTest: false, updatedAt: now, serverUpdatedAt: now, updatedByUid: 'uid-secret-1', schemaVersion: 1,
    },
  ];

  const dispatches: GateDispatch[] = [
    {
      id: 'disp1', truckPlate: secretPlate, carrierName: 'Trans', ramp: 'R-03', sealNumber: 'S1',
      status: 'ZALADUNEK', unitCount: 1, isDemoOrTest: false,
      createdAt: now, updatedAt: now, serverUpdatedAt: now, updatedByUid: 'uid-secret-1', schemaVersion: 1,
    },
  ];

  const drivers: GateDriver[] = [
    {
      id: 'drv1', driverName: secretName, carrier: 'Firma', tractorPlate: secretPlate, trailerPlate: '',
      bookingRef: 'BK-1', dock: 'R-01', status: 'NA_PLACU', createdAt: now - 10 * day,
      checkedOutAt: null, retentionExpiresAt: null, anonymizedAt: null, notes: secretNote,
      isDemoOrTest: false, updatedAt: now, serverUpdatedAt: now, updatedByUid: 'uid-secret-1', schemaVersion: 1,
    },
  ];

  const localPhotos: LocalPhotoRecord[] = [
    {
      id: 'ph1', ownerType: 'GATE_DELIVERY', ownerId: 'd1', category: 'STAN_PRZYJECIA',
      storagePath: 'gate_photos/d1/ph1.jpg', mimeType: 'image/jpeg', sizeBytes: 100,
      blob: new Blob(['x']), syncStatus: 'ERROR',
      retentionExpiresAt: now + day, isDemoOrTest: false, createdAt: now, updatedAt: now,
    },
  ];

  const summary = computeShiftHandoverSummary({
    packages, atypicalRecords, deliveries, units, dispatches, drivers, localPhotos,
    pendingOutboxCount: 3, deadLetterCount: 1, now,
  });

  assert.equal(summary.pkgTotal, 1);
  assert.equal(summary.pkgNoSector, 1);
  assert.equal(summary.t1Overdue, 1);
  assert.equal(summary.t1Urgent24h, 1);
  assert.equal(summary.openDeliveriesCount, 1);
  assert.equal(summary.noReportDeliveriesCount, 1);
  assert.equal(summary.activeDriversCount, 1);
  assert.equal(summary.driversOver7d, 1);
  assert.equal(summary.driversOver90d, 0);
  assert.equal(summary.unitsOver7d, 1);
  assert.equal(summary.unitsOver90d, 1);
  assert.equal(summary.photoErrors, 1);

  const text = formatShiftHandoverText(summary);
  assert.equal(text.includes(secretName), false);
  assert.equal(text.includes(secretPlate), false);
  assert.equal(text.includes(secretNote), false);
  assert.equal(text.includes('uid-secret-1'), false);
});

test('cleanupDeletedPhoto template regex strictly matches 3 prefixes and blocks traversal', () => {
  const tpl = fs.readFileSync(path.resolve(process.cwd(), 'docs/functions-templates/index.ts'), 'utf8');
  const match = tpl.match(/const STORAGE_PATH_REGEX\s*=\s*(\/[^;]+\/);/);
  assert.ok(match, 'STORAGE_PATH_REGEX must exist in docs/functions-templates/index.ts');
  const regex = new RegExp(match[1].slice(1, -1));

  assert.equal(regex.test('gate_photos/del_01/img_01.jpg'), true);
  assert.equal(regex.test('gate_dispatch_photos/disp-2/seal.jpg'), true);
  assert.equal(regex.test('atypical_photos/mrn_3/doc.jpg'), true);

  assert.equal(regex.test('other_prefix/a/b.jpg'), false);
  assert.equal(regex.test('gate_photos/../secret/b.jpg'), false);
  assert.equal(regex.test('gate_photos/del_01/img.png'), false);
  assert.equal(regex.test('gate_photos/del_01/sub/img.jpg'), false);
});

test('Retry-After parser handles seconds, HTTP dates, and invalid values with 60s fallback', () => {
  const nowMs = 1_750_000_000_000;
  function parseRetryAfterMs(headerValue: string | null | undefined, now = nowMs): number {
    const FALLBACK_MS = 60_000;
    if (!headerValue) return FALLBACK_MS;
    const trimmed = headerValue.trim();
    if (/^\d+$/.test(trimmed)) {
      const secs = Number.parseInt(trimmed, 10);
      return Number.isFinite(secs) && secs >= 0 ? Math.min(secs * 1000, 3_600_000) : FALLBACK_MS;
    }
    const dateMs = Date.parse(trimmed);
    if (Number.isFinite(dateMs)) {
      const delta = dateMs - now;
      return delta > 0 ? Math.min(delta, 3_600_000) : 0;
    }
    return FALLBACK_MS;
  }

  assert.equal(parseRetryAfterMs('120'), 120_000);
  assert.equal(parseRetryAfterMs('99999'), 3_600_000);
  assert.equal(parseRetryAfterMs(new Date(nowMs + 45_000).toUTCString()), 45_000);
  assert.equal(parseRetryAfterMs(null), 60_000);
  assert.equal(parseRetryAfterMs('invalid-header'), 60_000);
});

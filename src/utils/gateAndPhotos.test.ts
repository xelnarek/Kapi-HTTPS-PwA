import assert from 'node:assert/strict';
import test from 'node:test';
import { UserRole } from '../config/roles';
import {
  ANONYMIZED_PLACEHOLDER,
  anonymizeDriverRecord,
  applyDriverCheckout,
  applyDriverUndoCheckout,
  buildGateDriverAuditSummary,
  canEditDriver,
  canUndoDriverCheckout,
  DAY_MS,
  detectRodoWarningInFreeText,
  getOpenEntryAgeWarning,
  isDriverManagerOrAdmin,
  isDriverRetentionExpired,
  RETENTION_MS,
} from '../features/global/gate/gateDriverGuards';
import {
  buildSafePhotoStoragePath,
  canDeletePhotoRole,
  canUploadPhotoToCloud,
  computeAtypicalPhotoLink,
  countDeduplicatedPhotos,
  MAX_PHOTO_COMPRESSED_BYTES,
  shouldRunStorageUploadStep,
  validateCompressedPhotoBlob,
  validateIncomingPhotoFile,
} from '../features/global/photos/photoStorageContract';
import { computeGlobalDashboardSummary } from '../services/gateSelectors';
import { GatePhotoSyncState, type GateDriver } from '../types/gate';

function makeDriver(overrides: Partial<GateDriver> = {}): GateDriver {
  const now = 1_700_000_000_000;
  return {
    id: 'drv-test-1',
    tractorPlate: 'GD 4481K',
    trailerPlate: 'GD 8812T',
    carrier: 'EuroTrans',
    driverName: 'Jan K.',
    bookingRef: 'AWZ-100',
    linkedDeliveryId: null,
    linkedDispatchId: null,
    dock: 'Brama 2',
    status: 'NA_PLACU',
    notes: 'Awizacja potwierdzona',
    createdAt: now,
    checkedOutAt: null,
    retentionExpiresAt: null,
    anonymizedAt: null,
    isDemoOrTest: false,
    updatedAt: now,
    serverUpdatedAt: now,
    updatedByUid: 'uid-1',
    schemaVersion: 1,
    ...overrides,
  };
}

test('BRAMA RODO: otwarty wpis nie ma retencji, wyjazd ustawia +90 dni, cofnięcie czyści', () => {
  const t0 = 1_700_000_000_000;
  const open = makeDriver({ status: 'NA_PLACU', retentionExpiresAt: null });
  assert.equal(open.retentionExpiresAt, null);
  assert.equal(isDriverRetentionExpired(open, t0 + 120 * DAY_MS), false);

  const out = applyDriverCheckout(open, t0);
  assert.equal(out.status, 'WYJECHAL');
  assert.equal(out.checkedOutAt, t0);
  assert.equal(out.retentionExpiresAt, t0 + RETENTION_MS);
  assert.equal(isDriverRetentionExpired(out, t0 + 89 * DAY_MS), false);
  assert.equal(isDriverRetentionExpired(out, t0 + 90 * DAY_MS), true);

  assert.equal(canUndoDriverCheckout(out, UserRole.WAREHOUSE).allowed, false);
  assert.equal(canUndoDriverCheckout(out, UserRole.OFFICE).allowed, false);
  assert.equal(canUndoDriverCheckout(out, UserRole.MANAGER).allowed, true);
  assert.equal(canUndoDriverCheckout(out, UserRole.ADMIN).allowed, true);

  const undone = applyDriverUndoCheckout(out, t0 + 10_000);
  assert.equal(undone.status, 'NA_PLACU');
  assert.equal(undone.checkedOutAt, null);
  assert.equal(undone.retentionExpiresAt, null);
});

test('BRAMA RODO: wiek otwartych wpisów >7d i >90d bez cichego usuwania', () => {
  const t0 = 1_700_000_000_000;
  const fresh = makeDriver({ createdAt: t0 - 2 * DAY_MS });
  const weekOld = makeDriver({ createdAt: t0 - 8 * DAY_MS });
  const quarterOld = makeDriver({ createdAt: t0 - 95 * DAY_MS });

  assert.equal(getOpenEntryAgeWarning(fresh, t0), 'NONE');
  assert.equal(getOpenEntryAgeWarning(weekOld, t0), 'OVER_7D');
  assert.equal(getOpenEntryAgeWarning(quarterOld, t0), 'OVER_90D');
  assert.equal(getOpenEntryAgeWarning(applyDriverCheckout(quarterOld, t0), t0), 'NONE');
});

test('BRAMA RODO: anonimizacja blokuje edycję, zachowuje status i czas, RBAC tylko ADMIN/MANAGER', () => {
  const t0 = 1_700_000_000_000;
  const out = applyDriverCheckout(makeDriver(), t0);
  const anon = anonymizeDriverRecord(out, t0 + 91 * DAY_MS);

  assert.equal(anon.tractorPlate, ANONYMIZED_PLACEHOLDER);
  assert.equal(anon.trailerPlate, ANONYMIZED_PLACEHOLDER);
  assert.equal(anon.driverName, '');
  assert.equal(anon.notes, '');
  assert.equal(anon.status, 'WYJECHAL');
  assert.equal(anon.checkedOutAt, t0);
  assert.equal(anon.anonymizedAt, t0 + 91 * DAY_MS);

  assert.equal(canEditDriver(anon).allowed, false);
  assert.equal(canUndoDriverCheckout(anon, UserRole.ADMIN).allowed, false);
  assert.equal(isDriverManagerOrAdmin(UserRole.WAREHOUSE), false);
  assert.equal(isDriverManagerOrAdmin(UserRole.OFFICE), false);
  assert.equal(isDriverManagerOrAdmin(UserRole.MANAGER), true);
  assert.equal(isDriverManagerOrAdmin(UserRole.ADMIN), true);
});

test('BRAMA RODO: warning 11 cyfr / dowód tylko w driverName i notes, zero PII w gate_audit', () => {
  assert.equal(detectRodoWarningInFreeText({ driverName: 'Jan K.', notes: 'OK' }), null);
  assert.ok(detectRodoWarningInFreeText({ driverName: '90010112345' }));
  assert.ok(detectRodoWarningInFreeText({ notes: 'Dowód ABC 123456' }));

  const audit = buildGateDriverAuditSummary('wyjazd', 'drv-99', 'WYJECHAL');
  assert.ok(audit.includes('drv-99'));
  assert.ok(!audit.includes('Jan K.'));
  assert.ok(!audit.includes('GD 4481K'));
  assert.ok(!audit.includes('Awizacja potwierdzona'));
});

test('KARTOTEKA: 3 ścieżki Storage + walidacja regex (odrzuca "..")', () => {
  const p1 = buildSafePhotoStoragePath('GATE_DELIVERY', 'del-01', 'ph-1');
  const p2 = buildSafePhotoStoragePath('GATE_DISPATCH', 'disp-02', 'ph-2');
  const p3 = buildSafePhotoStoragePath('ATYPICAL_T1', 't1_03', 'ph-3');

  assert.deepEqual(p1, { ok: true, path: 'gate_photos/del-01/ph-1.jpg' });
  assert.deepEqual(p2, { ok: true, path: 'gate_dispatch_photos/disp-02/ph-2.jpg' });
  assert.deepEqual(p3, { ok: true, path: 'atypical_photos/t1_03/ph-3.jpg' });

  assert.equal(buildSafePhotoStoragePath('GATE_DELIVERY', '../secret', 'ph-1').ok, false);
  assert.equal(buildSafePhotoStoragePath('GATE_DISPATCH', 'disp-01', 'bad/id').ok, false);
  assert.equal(buildSafePhotoStoragePath('ATYPICAL_T1', 'id with spaces', 'ph-1').ok, false);
});

test('KARTOTEKA: limit 10 MB input / 5 MiB compressed, retry pomija Storage po kroku 1, brak uploadu dla testowych', () => {
  assert.equal(validateIncomingPhotoFile({ type: 'application/pdf', size: 1000 }).ok, false);
  assert.equal(validateIncomingPhotoFile({ type: 'image/jpeg', size: 11 * 1024 * 1024 }).ok, false);
  assert.equal(validateIncomingPhotoFile({ type: 'image/jpeg', size: 500_000 }).ok, true);

  assert.equal(validateCompressedPhotoBlob({ mimeType: 'image/png', sizeBytes: 1000 }).ok, false);
  assert.equal(validateCompressedPhotoBlob({ mimeType: 'image/jpeg', sizeBytes: MAX_PHOTO_COMPRESSED_BYTES + 1 }).ok, false);
  assert.equal(validateCompressedPhotoBlob({ mimeType: 'image/jpeg', sizeBytes: MAX_PHOTO_COMPRESSED_BYTES }).ok, true);

  // Po udanym kroku 1 (storageUploaded=true) retry NIE powtarza uploadu Storage!
  assert.equal(shouldRunStorageUploadStep({ storageUploaded: false, isDemoOrTest: false }), true);
  assert.equal(shouldRunStorageUploadStep({ storageUploaded: true, isDemoOrTest: false }), false);

  // Zdjęcia testowe nigdy nie lecą do chmury
  assert.equal(shouldRunStorageUploadStep({ storageUploaded: false, isDemoOrTest: true }), false);
  assert.equal(canUploadPhotoToCloud({ isDemoOrTest: true }), false);
  assert.equal(canUploadPhotoToCloud({ isDemoOrTest: false }), true);

  assert.equal(canDeletePhotoRole(UserRole.WAREHOUSE), false);
  assert.equal(canDeletePhotoRole(UserRole.OFFICE), false);
  assert.equal(canDeletePhotoRole(UserRole.MANAGER), true);
  assert.equal(canDeletePhotoRole(UserRole.ADMIN), true);
});

test('KARTOTEKA: przepięcie wskaźnika T1/MRN po usunięciu 1 z 2 zdjęć + deduplikacja photoCount', () => {
  const afterDeleteFirst = computeAtypicalPhotoLink([{ id: 'ph-older', createdAt: 1000 }]);
  assert.deepEqual(afterDeleteFirst, { hasLocalPhoto: true, localPhotoId: 'ph-older' });

  const afterAddSecond = computeAtypicalPhotoLink([
    { id: 'ph-older', createdAt: 1000 },
    { id: 'ph-newer', createdAt: 2000 },
  ]);
  assert.deepEqual(afterAddSecond, { hasLocalPhoto: true, localPhotoId: 'ph-newer' });

  const afterDeleteAll = computeAtypicalPhotoLink([]);
  assert.deepEqual(afterDeleteAll, { hasLocalPhoto: false, localPhotoId: null });

  const count = countDeduplicatedPhotos(
    [
      { id: 'ph-1', isDemoOrTest: false },
      { id: 'ph-2', isDemoOrTest: false },
      { id: 'ph-demo', isDemoOrTest: true },
    ],
    [
      { id: 'ph-2', isDemoOrTest: false },
      { id: 'ph-3', isDemoOrTest: false },
    ],
    true,
  );
  assert.equal(count, 3);

  const summary = computeGlobalDashboardSummary({
    deliveries: [],
    units: [],
    dispatches: [],
    photos: [
      {
        id: 'ph-1',
        deliveryId: 'del-01',
        storagePath: 'gate_photos/del-01/ph-1.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 1024,
        syncState: GatePhotoSyncState.SYNCED,
        retentionExpiresAt: Date.now() + DAY_MS,
        isDemoOrTest: false,
        createdAt: 100,
        updatedAt: 100,
        serverUpdatedAt: 100,
        updatedByUid: 'u',
        schemaVersion: 1,
      },
    ],
    localPhotos: [
      { id: 'ph-1', isDemoOrTest: false },
      { id: 'ph-local-only', isDemoOrTest: false },
    ],
  });
  assert.equal(summary.photoCount, 2);
});

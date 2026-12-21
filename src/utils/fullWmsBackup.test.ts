import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullWmsBackupJson,
  FULL_WMS_BACKUP_SCHEMA_VERSION,
  previewFullWmsBackup,
  type FullWmsDomainsPayload,
} from '../services/fullWmsBackup';
import { GatePhotoSyncState, GateStage } from '../types/gate';
import { AtypicalStatus, PackageCarrier, PackageSector, PackageStatus } from '../types/packages';

function sampleDomains(): FullWmsDomainsPayload {
  const now = 1_750_000_000_000;
  return {
    packages: [
      {
        id: 'pkg-1',
        awb: '1234567894',
        carrier: PackageCarrier.DHL,
        sector: PackageSector.PATON,
        status: PackageStatus.OCZEKIWANIE,
        colliTotal: 1,
        colliScanned: 1,
        weightKg: 3.5,
        isMulti: false,
        notes: 'ok',
        isDemoOrTest: false,
        createdAt: now,
        updatedAt: now,
        serverUpdatedAt: null,
        createdByUid: 'u1',
        updatedByUid: 'u1',
        schemaVersion: 1,
      },
    ],
    atypicalRecords: [
      {
        id: 't1-1',
        mrn: '26PL12345678901234',
        sender: 'ACME',
        consignee: 'KAPI',
        status: AtypicalStatus.NOWE,
        deadlineAt: now + 3600_000,
        colliTotal: 1,
        weightKg: 12,
        notes: '',
        hasLocalPhoto: true,
        localPhotoId: 'local-only-id',
        isDemoOrTest: false,
        createdAt: now,
        updatedAt: now,
        serverUpdatedAt: null,
        updatedByUid: 'u1',
        schemaVersion: 1,
      },
    ],
    gateDeliveries: [
      {
        id: 'del-1',
        reference: 'REF-100',
        supplier: 'SUP',
        stage: GateStage.PRZYJECIE,
        expectedUnits: 2,
        formingDone: false,
        hasExportReport: false,
        isBlocked: false,
        isDemoOrTest: false,
        createdAt: now,
        updatedAt: now,
        serverUpdatedAt: null,
        updatedByUid: 'u1',
        schemaVersion: 1,
      },
    ],
    gateUnits: [
      {
        id: 'unit-1',
        deliveryId: 'del-1',
        unitCode: 'PAL-001',
        status: 'NA_STANIE',
        weightKg: 420,
        isDamaged: false,
        isDemoOrTest: false,
        updatedAt: now,
        serverUpdatedAt: null,
        updatedByUid: 'u1',
        schemaVersion: 1,
      },
    ],
    gateDispatches: [
      {
        id: 'disp-1',
        truckPlate: 'KR12345',
        carrierName: 'DHL',
        status: 'PLANOWANY',
        unitCount: 1,
        isDemoOrTest: false,
        createdAt: now,
        updatedAt: now,
        serverUpdatedAt: null,
        updatedByUid: 'u1',
        schemaVersion: 1,
      },
    ],
    gateDispatchUnits: [
      {
        id: 'gdu-1',
        dispatchId: 'disp-1',
        unitId: 'unit-1',
        deliveryId: 'del-1',
        unitCode: 'PAL-001',
        loaded: false,
        loadedAt: null,
        updatedAt: now,
        serverUpdatedAt: null,
        updatedByUid: 'u1',
        schemaVersion: 1,
      },
    ],
    gateDrivers: [
      {
        id: 'drv-1',
        driverName: 'Jan K.',
        tractorPlate: 'PO99999',
        trailerPlate: 'PO88888',
        carrier: 'DHL',
        bookingRef: 'BK-1',
        dock: 'R1',
        status: 'NA_PLACU',
        notes: '',
        createdAt: now,
        checkedOutAt: null,
        retentionExpiresAt: now + 90 * 86400_000,
        anonymizedAt: null,
        isDemoOrTest: false,
        updatedAt: now,
        serverUpdatedAt: null,
        updatedByUid: 'u1',
        schemaVersion: 1,
      },
    ],
    gatePhotos: [
      {
        id: 'ph-1',
        deliveryId: 'del-1',
        category: 'STAN_PRZYJECIA',
        storagePath: 'gate_photos/del-1/ph-1.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 12000,
        syncState: GatePhotoSyncState.SYNCED,
        retentionExpiresAt: now + 90 * 86400_000,
        isDemoOrTest: false,
        createdAt: now,
        updatedAt: now,
        serverUpdatedAt: null,
        updatedByUid: 'u1',
        schemaVersion: 1,
      },
    ],
    auditLogs: [
      {
        id: 'log-1',
        entityType: 'PACKAGE',
        entityKey: '1234567894',
        action: 'SCAN',
        updatedByUid: 'u1',
        operatorName: 'Jan K.',
        summary: 'Zeskanowano',
        createdAt: now,
        serverUpdatedAt: null,
      },
    ],
  };
}

function emptyDomains(): FullWmsDomainsPayload {
  return {
    packages: [],
    atypicalRecords: [],
    gateDeliveries: [],
    gateUnits: [],
    gateDispatches: [],
    gateDispatchUnits: [],
    gateDrivers: [],
    gatePhotos: [],
    auditLogs: [],
  };
}

test('Pełny eksport JSON v2 obejmuje 9 domen i zeruje localPhotoId / sekrety', () => {
  const json = buildFullWmsBackupJson(sampleDomains());
  const parsed = JSON.parse(json) as { schemaVersion: number; domains: FullWmsDomainsPayload };
  assert.equal(parsed.schemaVersion, FULL_WMS_BACKUP_SCHEMA_VERSION);
  assert.equal(parsed.domains.atypicalRecords[0]?.hasLocalPhoto, false);
  assert.equal(parsed.domains.atypicalRecords[0]?.localPhotoId, null);
  assert.equal(parsed.domains.gateDeliveries.length, 1);
  assert.equal(parsed.domains.gateDrivers.length, 1);
  assert.equal(parsed.domains.auditLogs.length, 1);

  const preview = previewFullWmsBackup(json, Buffer.byteLength(json), emptyDomains());
  assert.equal(preview.ok, true);
  if (preview.ok) {
    assert.equal(preview.totalNew, 9);
    assert.equal(preview.totalDup, 0);
    assert.equal(preview.totalRejected, 0);
  }
});

test('Walidator kopii v2 wykrywa duplikaty, uszkodzone wpisy oraz odrzuca prototype pollution / tokeny', () => {
  const domains = sampleDomains();
  const json = buildFullWmsBackupJson(domains);
  const dupPreview = previewFullWmsBackup(json, Buffer.byteLength(json), domains);
  assert.equal(dupPreview.ok, true);
  if (dupPreview.ok) {
    assert.equal(dupPreview.totalNew, 0);
    assert.equal(dupPreview.totalDup, 9);
  }

  const injected = '{"schemaVersion":2,"domains":{"packages":[{"__proto__":{"polluted":true},"id":"x","awb":"123456"}]}}';
  const rej = previewFullWmsBackup(injected, Buffer.byteLength(injected), emptyDomains());
  assert.equal(rej.ok, false);

  const corrupted = JSON.stringify({
    schemaVersion: 2,
    exportedAt: 1000,
    domains: {
      packages: [{ id: 'bad', awb: '123' }, domains.packages[0]],
    },
  });
  const corPreview = previewFullWmsBackup(corrupted, Buffer.byteLength(corrupted), emptyDomains());
  assert.equal(corPreview.ok, true);
  if (corPreview.ok) {
    assert.equal(corPreview.stats.packages.newItems.length, 1);
    assert.equal(corPreview.stats.packages.rejected, 1);
  }
});

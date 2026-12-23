import test from 'node:test';
import assert from 'node:assert/strict';
import { clearScanOverlayCache, processScanBatch } from '../features/packages/scanHandler';
import type { PackageUpsertInput, WmsRepository } from '../services/repository';
import {
  PackageCarrier,
  PackageSector,
  PackageStatus,
  type PackageRecord,
} from '../types/packages';
import { classifySingleToken } from './awbValidator';

function createMemoryPackageRepo(seed: PackageRecord[] = []): WmsRepository {
  const rows = new Map<string, PackageRecord>(seed.map((r) => [r.awb, r]));
  let seq = seed.length;
  return {
    mode: 'MOCK',
    async init() {},
    subscribe() { return () => {}; },
    setActiveDepartment() {},
    setVisibilityPaused() {},
    async upsertPackage(input: PackageUpsertInput): Promise<PackageRecord> {
      await new Promise((r) => setTimeout(r, 4));
      const existing = rows.get(input.awb);
      const now = Date.now();
      const record: PackageRecord = {
        id: existing?.id ?? input.id ?? `pkg-${++seq}`,
        awb: input.awb,
        carrier: input.carrier,
        sector: input.sector,
        status: input.status,
        colliTotal: input.colliTotal,
        colliScanned: input.colliScanned,
        weightKg: input.weightKg,
        isMulti: input.isMulti,
        notes: input.notes ?? '',
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        isDemoOrTest: false,
        serverUpdatedAt: null,
        schemaVersion: 10,
        createdByUid: input.createdByUid,
        updatedByUid: input.updatedByUid,
      };
      rows.set(record.awb, record);
      return record;
    },
    async batchUpsertPackages() { return []; },
    async batchUpdatePackageStatus() {},
    async batchUpdatePackageSector() {},
    async batchIssuePackagesToSector() { return { updated: 0, skippedIssued: 0 }; },
    async deletePackages() {},
    async clearPackages() { rows.clear(); },
    async upsertAtypicalRecord() { throw new Error('unused'); },
    async batchUpsertAtypicalRecords() { return []; },
    async deleteAtypicalRecord() {},
    async saveGateDelivery() { throw new Error('unused'); },
    async deleteGateDelivery() { throw new Error('unused'); },
    async approveDeliveryExportReport() { throw new Error('unused'); },
    async closeDeliveryForming() { throw new Error('unused'); },
    async saveGateUnits() { throw new Error('unused'); },
    async deleteGateUnit() { throw new Error('unused'); },
    async updateGateUnitState() { throw new Error('unused'); },
    async saveGateDispatch() { throw new Error('unused'); },
    async assignUnitToDispatch() { throw new Error('unused'); },
    async unassignUnitFromDispatch() { throw new Error('unused'); },
    async setDispatchUnitLoaded() { throw new Error('unused'); },
    async closeDispatch() { throw new Error('unused'); },
    async reopenDispatch() { throw new Error('unused'); },
    async loadArchivedDispatches() { return []; },
    async saveGateDriver() { throw new Error('unused'); },
    async checkoutGateDriver() { throw new Error('unused'); },
    async undoCheckoutGateDriver() { throw new Error('unused'); },
    async anonymizeExpiredDrivers() { return { ok: true, data: 0 } as never; },
    async addKartotekaPhoto() { throw new Error('unused'); },
    async retryKartotekaPhotoUpload() { throw new Error('unused'); },
    async deleteKartotekaPhoto() { throw new Error('unused'); },
    async purgeExpiredKartotekaPhotos() { return { ok: true, data: 0 } as never; },
    async undoLastScan() { return null; },
    async loadArchivedPackages() { return []; },
    dispose() {},
  };
}

test('processScanBatch serializes parallel multi-pack increments and enforces OCZEKIWANIE -> ZOSTAJE -> WYDANE + duplicate guard', async () => {
  clearScanOverlayCache();
  const seededIssued: PackageRecord = {
    id: 'pkg-issued',
    awb: '794644790131',
    carrier: PackageCarrier.FEDEX,
    sector: PackageSector.PATON,
    status: PackageStatus.WYDANE,
    colliTotal: 1,
    colliScanned: 1,
    weightKg: 2,
    isMulti: false,
    notes: '',
    createdAt: 1000,
    updatedAt: 1000,
    isDemoOrTest: false,
    serverUpdatedAt: null,
    schemaVersion: 10,
    createdByUid: 'u1',
    updatedByUid: 'u1',
  };
  const seededWaiting: PackageRecord = {
    id: 'pkg-wait',
    awb: '1234567891',
    carrier: PackageCarrier.DHL,
    sector: PackageSector.BRAK,
    status: PackageStatus.OCZEKIWANIE,
    colliTotal: 1,
    colliScanned: 1,
    weightKg: 3,
    isMulti: false,
    notes: '',
    createdAt: 1000,
    updatedAt: 1000,
    isDemoOrTest: false,
    serverUpdatedAt: null,
    schemaVersion: 10,
    createdByUid: 'u1',
    updatedByUid: 'u1',
  };
  const seededMulti: PackageRecord = {
    id: 'pkg-multi',
    awb: '11111111111',
    carrier: PackageCarrier.FEDEX,
    sector: PackageSector.BRAK,
    status: PackageStatus.OCZEKIWANIE,
    colliTotal: 5,
    colliScanned: 0,
    weightKg: 8,
    isMulti: true,
    notes: '',
    createdAt: 1000,
    updatedAt: 1000,
    isDemoOrTest: false,
    serverUpdatedAt: null,
    schemaVersion: 10,
    createdByUid: 'u1',
    updatedByUid: 'u1',
  };
  const repo = createMemoryPackageRepo([seededIssued, seededWaiting, seededMulti]);
  const parsedMulti = [classifySingleToken('11111111111')];

  const [o1, o2, o3] = await Promise.all([
    processScanBatch({
      items: parsedMulti,
      sector: PackageSector.BRAK,
      multiEnabled: true,
      multiTotal: 5,
      carrierOverride: 'ALL',
      packages: [seededIssued, seededWaiting, seededMulti],
      repo,
      uid: 'u1',
      operatorName: 'Piotr',
      onNotify: () => {},
    }),
    processScanBatch({
      items: parsedMulti,
      sector: PackageSector.BRAK,
      multiEnabled: true,
      multiTotal: 5,
      carrierOverride: 'ALL',
      packages: [seededIssued, seededWaiting, seededMulti],
      repo,
      uid: 'u1',
      operatorName: 'Piotr',
      onNotify: () => {},
    }),
    processScanBatch({
      items: parsedMulti,
      sector: PackageSector.BRAK,
      multiEnabled: true,
      multiTotal: 5,
      carrierOverride: 'ALL',
      packages: [seededIssued, seededWaiting, seededMulti],
      repo,
      uid: 'u1',
      operatorName: 'Piotr',
      onNotify: () => {},
    }),
  ]);

  assert.equal(o1.detail.colliScanned, 1);
  assert.equal(o2.detail.colliScanned, 2);
  assert.equal(o3.detail.colliScanned, 3);
  assert.equal(o3.detail.status, PackageStatus.ZOSTAJE);
  assert.equal(o3.detail.headline, 'SKAN ZJAZDU (3/5)');
  assert.equal(o3.detail.isComplete, false);

  const parsedWaiting = [classifySingleToken('1234567891')];
  const arrived = await processScanBatch({
    items: parsedWaiting,
    sector: PackageSector.BRAK,
    multiEnabled: false,
    multiTotal: 1,
    carrierOverride: 'ALL',
    packages: [seededWaiting],
    repo,
    uid: 'u1',
    operatorName: 'Piotr',
    onNotify: () => {},
  });
  assert.equal(arrived.feedback, 'ok');
  assert.equal(arrived.detail.status, PackageStatus.ZOSTAJE);
  assert.equal(arrived.detail.sector, PackageSector.BRAK);

  const repeatStay = await processScanBatch({
    items: parsedWaiting,
    sector: PackageSector.BRAK,
    multiEnabled: false,
    multiTotal: 1,
    carrierOverride: 'ALL',
    packages: arrived.detail.record ? [arrived.detail.record] : [],
    repo,
    uid: 'u1',
    operatorName: 'Piotr',
    onNotify: () => {},
  });
  assert.equal(repeatStay.feedback, 'ok');
  assert.equal(repeatStay.detail.status, PackageStatus.ZOSTAJE);
  assert.equal(repeatStay.detail.headline, 'ZOSTAJE — BEZ ZMIAN');

  const issuedNow = await processScanBatch({
    items: parsedWaiting,
    sector: PackageSector.B25,
    multiEnabled: false,
    multiTotal: 1,
    carrierOverride: 'ALL',
    packages: repeatStay.detail.record ? [repeatStay.detail.record] : [],
    repo,
    uid: 'u1',
    operatorName: 'Piotr',
    onNotify: () => {},
  });
  assert.equal(issuedNow.feedback, 'ok');
  assert.equal(issuedNow.detail.status, PackageStatus.WYDANE);
  assert.equal(issuedNow.detail.sector, PackageSector.B25);
  assert.equal(issuedNow.detail.headline, 'WYDANO PACZKĘ');

  const parsedIssued = [classifySingleToken('794644790131')];
  const dupNoSector = await processScanBatch({
    items: parsedIssued,
    sector: PackageSector.BRAK,
    multiEnabled: false,
    multiTotal: 1,
    carrierOverride: 'ALL',
    packages: [seededIssued],
    repo,
    uid: 'u1',
    operatorName: 'Piotr',
    onNotify: () => {},
  });
  assert.equal(dupNoSector.feedback, 'warn');
  assert.equal(dupNoSector.detail.wasAlreadyIssued, true);
  assert.equal(dupNoSector.detail.status, PackageStatus.WYDANE);

  const dupWithSector = await processScanBatch({
    items: parsedIssued,
    sector: PackageSector.B10,
    multiEnabled: false,
    multiTotal: 1,
    carrierOverride: 'ALL',
    packages: [seededIssued],
    repo,
    uid: 'u1',
    operatorName: 'Piotr',
    onNotify: () => {},
  });
  assert.equal(dupWithSector.feedback, 'warn');
  assert.equal(dupWithSector.detail.wasAlreadyIssued, true);
  assert.equal(dupWithSector.detail.sector, PackageSector.PATON);

  const unknownOutcome = await processScanBatch({
    items: [classifySingleToken('9999999999')],
    sector: PackageSector.PATON,
    multiEnabled: false,
    multiTotal: 1,
    carrierOverride: 'ALL',
    packages: [seededIssued, seededWaiting],
    repo,
    uid: 'u1',
    operatorName: 'Piotr',
    onNotify: () => {},
  });
  assert.equal(unknownOutcome.feedback, 'err');
  assert.equal(unknownOutcome.detail.headline, 'BRAK PACZKI W BAZIE');
});

test('processScanBatch auto-detects 1/N counter from label and completes multi-pack without manual toggle', async () => {
  clearScanOverlayCache();
  const repo = createMemoryPackageRepo([]);
  const imported = await processScanBatch({
    items: [classifySingleToken('JJD00034019283746 3szt')],
    sector: PackageSector.BRAK,
    multiEnabled: false,
    multiTotal: 1,
    carrierOverride: 'ALL',
    defaultStatus: PackageStatus.OCZEKIWANIE,
    packages: [],
    repo,
    uid: 'u1',
    operatorName: 'Piotr',
    onNotify: () => {},
  });
  assert.equal(imported.feedback, 'ok');
  assert.equal(imported.detail.record?.status, PackageStatus.OCZEKIWANIE);
  assert.equal(imported.detail.record?.colliTotal, 3);
  assert.equal(imported.detail.record?.colliScanned, 0);

  let current = imported.detail.record!;
  const s1 = await processScanBatch({
    items: [classifySingleToken('JJD00034019283746 1/3')],
    sector: PackageSector.BRAK,
    multiEnabled: false,
    multiTotal: 1,
    carrierOverride: 'ALL',
    packages: [current],
    repo,
    uid: 'u1',
    operatorName: 'Piotr',
    onNotify: () => {},
  });
  assert.equal(s1.detail.colliScanned, 1);
  assert.equal(s1.detail.headline, 'SKAN ZJAZDU (1/3)');
  current = s1.detail.record!;

  const s2 = await processScanBatch({
    items: [classifySingleToken('JJD00034019283746 2/3')],
    sector: PackageSector.BRAK,
    multiEnabled: false,
    multiTotal: 1,
    carrierOverride: 'ALL',
    packages: [current],
    repo,
    uid: 'u1',
    operatorName: 'Piotr',
    onNotify: () => {},
  });
  assert.equal(s2.detail.colliScanned, 2);
  current = s2.detail.record!;

  const s3 = await processScanBatch({
    items: [classifySingleToken('JJD00034019283746 3/3')],
    sector: PackageSector.BRAK,
    multiEnabled: false,
    multiTotal: 1,
    carrierOverride: 'ALL',
    packages: [current],
    repo,
    uid: 'u1',
    operatorName: 'Piotr',
    onNotify: () => {},
  });
  assert.equal(s3.detail.colliScanned, 3);
  assert.equal(s3.detail.headline, 'KOMPLET WIELOPACZKI (3/3)');
  assert.equal(s3.detail.isComplete, true);
});

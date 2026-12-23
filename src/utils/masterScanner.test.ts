import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearScanOverlayCache,
  processScanBatch,
} from '../features/packages/scanHandler';
import { DEFAULT_HID_CONFIG, type HidScannerConfig } from '../services/hidConfig';
import type { PackageUpsertInput, WmsRepository } from '../services/repository';
import {
  clampCooldownMs,
  computeRoiCropRect,
  shouldAcceptPerCodeScan,
} from '../services/scannerFormats';
import {
  PackageCarrier,
  PackageSector,
  PackageStatus,
  type PackageRecord,
} from '../types/packages';
import {
  classifySingleToken,
  parseAwbInput,
  selectBestAwbCandidate,
} from './awbValidator';
import { UniversalAwbValidator } from './carrierValidators';
import { normalizeTrackingNumber } from './trackingNormalizer';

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
      // Simulate async IndexedDB/Firestore micro-delay to verify serialization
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

test('DHL variants: 10-digit Mod7 valid/warn, JJD separators/lowercase, GS1 00/01, reject incomplete JJD', () => {
  const valid10 = UniversalAwbValidator.validate('1234567891');
  assert.equal(valid10.carrier, PackageCarrier.DHL);
  assert.equal(valid10.validationResult, 'VALID');
  assert.equal(valid10.checksumValid, true);
  assert.equal(valid10.carrierSystemVerified, false);

  const warn10 = UniversalAwbValidator.validate('1234567890');
  assert.equal(warn10.carrier, PackageCarrier.DHL);
  assert.equal(warn10.validationResult, 'VALID_WARNING');
  assert.equal(warn10.checksumValid, false);

  const jjd = UniversalAwbValidator.validate('jjd 000 340-11223344');
  assert.equal(jjd.carrier, PackageCarrier.DHL);
  assert.equal(jjd.extractedTrackingNumber, 'JJD00034011223344');
  assert.equal(jjd.validationResult, 'VALID');

  const gs1Sscc = UniversalAwbValidator.validate(']C1(00)340123450000000018');
  assert.equal(gs1Sscc.carrier, PackageCarrier.DHL);
  assert.equal(gs1Sscc.extractedTrackingNumber, '00340123450000000018');
  assert.equal(gs1Sscc.extractionMethod, 'GS1_AI');

  const gs1Gtin = UniversalAwbValidator.validate(']d2(01)04012345678901');
  assert.equal(gs1Gtin.carrier, PackageCarrier.DHL);
  assert.equal(gs1Gtin.extractedTrackingNumber, '04012345678901');

  const badJjd = UniversalAwbValidator.validate('JJD1234');
  assert.equal(badJjd.validationResult, 'INVALID');
});

test('FedEx variants: 11 Ground, 12 valid/warn, 14 confirm, 15 valid/warn, 20/22 Ground, 96.. long & GS1 420', () => {
  const f11 = UniversalAwbValidator.validate('11111111111');
  assert.equal(f11.carrier, PackageCarrier.FEDEX);
  assert.equal(f11.serviceLabel, 'FEDEX GROUND');
  assert.equal(f11.validationResult, 'NEEDS_CONFIRMATION');

  const f12Valid = UniversalAwbValidator.validate('794644790131');
  assert.equal(f12Valid.carrier, PackageCarrier.FEDEX);
  assert.equal(f12Valid.checksumValid, true);
  assert.equal(f12Valid.validationResult, 'VALID');

  const f12Bad = UniversalAwbValidator.validate('794644790130');
  assert.equal(f12Bad.carrier, PackageCarrier.FEDEX);
  assert.equal(f12Bad.checksumValid, false);
  assert.equal(f12Bad.validationResult, 'VALID_WARNING');

  const f14 = UniversalAwbValidator.validate('12345678901234');
  assert.equal(f14.carrier, PackageCarrier.FEDEX);
  assert.equal(f14.validationResult, 'NEEDS_CONFIRMATION');

  const f15Valid = UniversalAwbValidator.validate('012345678901233');
  assert.equal(f15Valid.carrier, PackageCarrier.FEDEX);
  assert.equal(f15Valid.serviceLabel, 'FEDEX GROUND');

  const f20 = UniversalAwbValidator.validate('92612901001304234567');
  assert.equal(f20.carrier, PackageCarrier.FEDEX);
  assert.equal(f20.serviceLabel, 'FEDEX GROUND');

  const fLong = UniversalAwbValidator.validate('9612020000000000794644790132');
  assert.equal(fLong.carrier, PackageCarrier.FEDEX);
  assert.equal(fLong.extractedTrackingNumber, '794644790132');
  assert.equal(fLong.extractionMethod, 'FEDEX_LONG_TAIL');

  const gs1PostalFedex = UniversalAwbValidator.validate(']C1(420)90210\u001D9612020000000000794644790132');
  assert.equal(gs1PostalFedex.carrier, PackageCarrier.FEDEX);
  assert.equal(gs1PostalFedex.extractedTrackingNumber, '794644790132');
});

test('Prefixes, STX/ETX, AIM, TRK#, custom HID stripping & GS1 FNC1 preservation', () => {
  const customCfg: HidScannerConfig = {
    ...DEFAULT_HID_CONFIG,
    profile: 'ZEBRA_HID',
    stripAimIdentifier: true,
    prefixEnabled: true,
    prefix: 'WMS>',
    suffixEnabled: true,
    suffix: '<END',
    suffixMode: 'CUSTOM',
  };
  const norm = normalizeTrackingNumber('\u0002WMS>]E0TRK#794644790131<END\u0003', { hidConfig: customCfg });
  assert.equal(norm.compactCandidate, '794644790131');
  assert.equal(norm.hidPrefixRemoved, 'WMS>');
  assert.equal(norm.hidSuffixRemoved, '<END');
  assert.equal(norm.aimIdentifier, ']E0');

  const parsed = classifySingleToken(']C1TRK#111122223332');
  assert.equal(parsed.valid, true);
  assert.equal(parsed.carrier, PackageCarrier.FEDEX);
  assert.equal(parsed.awb, '111122223332');
});

test('Ambiguity & rejection guards: multiple candidates, unstructured 30 digits, dates, empty, phone', () => {
  const multi = UniversalAwbValidator.validate('1234567891 / 794644790131');
  assert.equal(multi.validationResult, 'AMBIGUOUS');
  assert.deepEqual(multi.ambiguousCandidates, ['1234567891', '794644790131']);

  const unstructured = UniversalAwbValidator.validate('888888888888888888888888888888');
  assert.equal(unstructured.validationResult, 'AMBIGUOUS');

  assert.equal(UniversalAwbValidator.validate('').validationResult, 'INVALID');
  assert.equal(UniversalAwbValidator.validate('AB12').validationResult, 'INVALID');
  assert.equal(UniversalAwbValidator.validate('20251223').validationResult, 'INVALID');
  assert.equal(UniversalAwbValidator.validate('23122025').validationResult, 'INVALID');
  assert.equal(UniversalAwbValidator.validate('Tel: +48 501202303').validationResult, 'INVALID');
});

test('Consistent ALL / DHL / FEDEX filtering across Manual, Paste, and Camera candidate ranking', () => {
  const dhlCode = '1234567891';
  assert.equal(UniversalAwbValidator.validate(dhlCode, { mode: 'FEDEX' }).validationResult, 'INVALID');
  assert.equal(classifySingleToken(dhlCode, dhlCode, { carrierMode: 'FEDEX' }).valid, false);
  assert.equal(selectBestAwbCandidate([dhlCode], { isBarcode: true, carrierMode: 'FEDEX' }), null);

  const fedexCode = '794644790131';
  assert.equal(UniversalAwbValidator.validate(fedexCode, { mode: 'DHL' }).validationResult, 'INVALID');
  assert.equal(classifySingleToken(fedexCode, fedexCode, { carrierMode: 'DHL' }).valid, false);
  assert.equal(selectBestAwbCandidate([fedexCode], { isBarcode: true, carrierMode: 'DHL' }), null);

  const mixedPaste = parseAwbInput('1234567891\n794644790131', { carrierMode: 'FEDEX' });
  assert.equal(mixedPaste.length, 1);
  assert.equal(mixedPaste[0].awb, '794644790131');
});

test('Camera per-code cooldown never blocks a distinct AWB and ROI computes exact center rect', () => {
  const map = new Map<string, number>();
  assert.equal(shouldAcceptPerCodeScan(map, '1234567891', 1000, 2000), true);
  assert.equal(shouldAcceptPerCodeScan(map, '1234567891', 2500, 2000), false);
  // Different code within 50ms MUST be accepted immediately!
  assert.equal(shouldAcceptPerCodeScan(map, '794644790131', 1050, 2000), true);
  // Same code after cooldown expires MUST be accepted
  assert.equal(shouldAcceptPerCodeScan(map, '1234567891', 3100, 2000), true);

  assert.equal(clampCooldownMs(2000, 'continuous'), 2000);
  assert.equal(clampCooldownMs(9000, 'continuous'), 5000);
  const roi = computeRoiCropRect(1920, 1080);
  assert.deepEqual(roi, { sx: 211, sy: 345, sw: 1498, sh: 389 });
});

test('processScanBatch serializes parallel multi-pack increments and protects already-WYDANE records', async () => {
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
  const repo = createMemoryPackageRepo([seededIssued]);
  const parsedMulti = [classifySingleToken('11111111111')];

  // Fire 3 concurrent scans of the same AWB in WIELOPACZKI: 1/5
  const [o1, o2, o3] = await Promise.all([
    processScanBatch({
      items: parsedMulti,
      sector: PackageSector.BRAK,
      multiEnabled: true,
      multiTotal: 5,
      carrierOverride: 'ALL',
      defaultStatus: PackageStatus.ZOSTAJE,
      packages: [],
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
      defaultStatus: PackageStatus.ZOSTAJE,
      packages: [],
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
      defaultStatus: PackageStatus.ZOSTAJE,
      packages: [],
      repo,
      uid: 'u1',
      operatorName: 'Piotr',
      onNotify: () => {},
    }),
  ]);

  assert.equal(o1.detail.colliScanned, 1);
  assert.equal(o2.detail.colliScanned, 2);
  assert.equal(o3.detail.colliScanned, 3);
  assert.equal(o3.detail.headline, 'SKAN ZJAZDU (3/5)');
  assert.equal(o3.detail.isComplete, false);

  // Already-WYDANE package scanned in ZOSTAJE mode raises warning without overwriting WYDANE
  const parsedIssued = [classifySingleToken('794644790131')];
  const issuedOutcome = await processScanBatch({
    items: parsedIssued,
    sector: PackageSector.BRAK,
    multiEnabled: false,
    multiTotal: 1,
    carrierOverride: 'ALL',
    defaultStatus: PackageStatus.ZOSTAJE,
    packages: [seededIssued],
    repo,
    uid: 'u1',
    operatorName: 'Piotr',
    onNotify: () => {},
  });
  assert.equal(issuedOutcome.feedback, 'warn');
  assert.equal(issuedOutcome.detail.wasAlreadyIssued, true);
  assert.equal(issuedOutcome.detail.status, PackageStatus.WYDANE);
});

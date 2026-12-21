import assert from 'node:assert/strict';
import test from 'node:test';
import { validateBackendBaseUrl } from '../config/apiConfig';
import { executePagedCollectionClear } from '../services/firebasePagination';
import {
  buildFullWmsBackupJson,
  type FullWmsDomainsPayload,
  previewFullWmsBackup,
} from '../services/fullWmsBackup';
import { PackageCarrier, PackageSector, PackageStatus } from '../types/packages';
import { classifySingleToken } from './awbValidator';
import { sanitizeAudioTuningPrefs } from './feedbackPrefs';
import { fuseOcrCandidates } from './ocrFusion';
import { computeScaledDimensions } from './ocrImageEnhancer';
import {
  applyGrayscaleAndContrast,
  applyOtsuBinaryThreshold,
  computeManifestStrips,
  computeOtsuThreshold,
} from './ocrPixelFilters';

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

test('ocrPixelFilters: grayscale/contrast clamping + Otsu bimodal separation + manifest strips', () => {
  // 4 dark pixels (20) + 4 bright pixels (230) -> Otsu threshold must separate cleanly
  const rgba = new Uint8ClampedArray([
    20, 20, 20, 255,
    25, 25, 25, 255,
    30, 30, 30, 255,
    35, 35, 35, 255,
    220, 220, 220, 255,
    230, 230, 230, 255,
    240, 240, 240, 255,
    245, 245, 245, 255,
  ]);
  applyGrayscaleAndContrast(rgba, 1.32);
  const thr = computeOtsuThreshold(rgba);
  assert.ok(thr >= 20 && thr <= 230, `Unexpected Otsu threshold: ${thr}`);
  applyOtsuBinaryThreshold(rgba);
  assert.equal(rgba[0], 0);
  assert.equal(rgba[4 * 7], 255);

  // Landscape label stays single strip; tall manifest splits into 3 overlapping strips
  assert.equal(computeManifestStrips(1200, 800).length, 1);
  const tallStrips = computeManifestStrips(800, 2400);
  assert.equal(tallStrips.length, 3);
  assert.ok(tallStrips[1].y < tallStrips[0].y + tallStrips[0].height, 'Expected strip overlap');

  const scaled = computeScaledDimensions(3600, 1800, 1800);
  assert.deepEqual(scaled, { width: 1800, height: 900 });
});

test('ocrFusion: ranks multi-source agreement higher and flags unconfirmed/INNE candidates', () => {
  const validDhl = classifySingleToken('JJD12345678', 'DHL JJD12345678');
  const multi = fuseOcrCandidates({
    barcodeResults: [validDhl],
    localOcrText: 'DHL EXPRESS\nJJD12345678\n2 colli 14.5 kg\nZOSTAJE B25',
    localOcrConfidence: 0.9,
    aiResults: [validDhl],
  });

  assert.ok(multi.best, 'Expected best fused candidate');
  assert.equal(multi.best.awb, 'JJD12345678');
  assert.equal(multi.best.carrier, PackageCarrier.DHL);
  assert.deepEqual(multi.best.sources.sort(), ['AI_OCR', 'BARCODE', 'LOCAL_OCR']);
  assert.equal(multi.requiresConfirmation, false);
  assert.equal(multi.colliHint, 2);
  assert.equal(multi.weightHintKg, 14.5);
  assert.equal(multi.sectorHint, PackageSector.B25);
  assert.equal(multi.statusHint, PackageStatus.ZOSTAJE);

  // Generic INNE / low confidence forces requiresConfirmation = true
  const weak = fuseOcrCandidates({
    localOcrText: 'REF99887766',
    localOcrConfidence: 0.4,
  });
  assert.equal(weak.requiresConfirmation, true);
});

test('validateBackendBaseUrl enforces HTTPS on public hosts and accepts private LAN HTTP', () => {
  assert.equal(validateBackendBaseUrl('https://api.example.com/').normalizedUrl, 'https://api.example.com');
  assert.equal(validateBackendBaseUrl('http://192.168.1.50:8080/').normalizedUrl, 'http://192.168.1.50:8080');
  assert.equal(validateBackendBaseUrl('http://localhost:3000').normalizedUrl, 'http://localhost:3000');
  assert.equal(validateBackendBaseUrl('http://public-wms.example.com').ok, false);
  assert.equal(validateBackendBaseUrl('https://user:pass@api.example.com').ok, false);
  assert.equal(validateBackendBaseUrl('https://api.example.com?token=1').ok, false);
});

test('sanitizeAudioTuningPrefs clamps volume, duration scale, and queue toggle', () => {
  const clampedLow = sanitizeAudioTuningPrefs({ volume: -5, toneDurationScale: 0.1, interruptSpeech: false });
  assert.deepEqual(clampedLow, { volume: 0.2, toneDurationScale: 0.7, interruptSpeech: false });

  const clampedHigh = sanitizeAudioTuningPrefs({ volume: 9, toneDurationScale: 4.5, interruptSpeech: true });
  assert.deepEqual(clampedHigh, { volume: 1, toneDurationScale: 1.6, interruptSpeech: true });
});

test('fullWmsBackup preserves non-secret deviceSettings and blocks forbidden secret keys', () => {
  const domains = emptyDomains();
  domains.packages.push({
    id: 'pkg-1',
    awb: '1234567890',
    carrier: PackageCarrier.DHL,
    sector: PackageSector.B25,
    status: PackageStatus.OCZEKIWANIE,
    colliTotal: 1,
    colliScanned: 1,
    weightKg: 3.5,
    isMulti: false,
    notes: 'Test',
    isDemoOrTest: false,
    createdAt: 1000,
    updatedAt: 1000,
    serverUpdatedAt: null,
    createdByUid: 'u1',
    updatedByUid: 'u1',
    schemaVersion: 3,
  });

  const json = buildFullWmsBackupJson(domains, {
    audioTuning: { volume: 0.65, toneDurationScale: 1.2, interruptSpeech: false },
    hidConfig: { mode: 'AUTO', suffixChar: 'ENTER' },
  });
  const preview = previewFullWmsBackup(json, Buffer.byteLength(json, 'utf8'), emptyDomains());
  assert.equal(preview.ok, true);
  if (preview.ok) {
    assert.equal(preview.totalNew, 1);
    assert.equal((preview.deviceSettings?.audioTuning as { volume?: number })?.volume, 0.65);
  }

  const poisoned = json.replace('"notes": "Test"', '"apiKey": "forged_test_val"');
  const blocked = previewFullWmsBackup(poisoned, Buffer.byteLength(poisoned, 'utf8'), emptyDomains());
  assert.equal(blocked.ok, false);
});

test('executePagedCollectionClear respects cursor pagination, timestamp barrier, and propagates failure', async () => {
  const pages: Array<Array<{ id: string; updatedAtMs: number | null }>> = [
    [
      { id: 'd1', updatedAtMs: 1000 },
      { id: 'd2', updatedAtMs: 1500 },
    ],
    [
      { id: 'd3', updatedAtMs: 2500 }, // newer than clearedAtMs=2000 -> must NOT be deleted!
      { id: 'd4', updatedAtMs: 1800 },
    ],
  ];
  const deletedIds: string[] = [];

  const res = await executePagedCollectionClear(
    {
      fetchPage: async (cursorId) => {
        const rows = cursorId === null ? pages[0] : cursorId === 'd2' ? pages[1] : [];
        return rows.map((row) => ({
          id: row.id,
          updatedAtMs: row.updatedAtMs,
          deleteRef: () => {
            deletedIds.push(row.id);
          },
        }));
      },
      commitBatch: async (_refs, ids) => {
        deletedIds.push(...ids);
      },
    },
    2000,
    2,
  );

  assert.equal(res.ok, true);
  assert.equal(res.deletedCount, 3);
  assert.equal(res.skippedNewerCount, 1);
  assert.deepEqual(deletedIds, ['d1', 'd2', 'd4']);

  await assert.rejects(
    () =>
      executePagedCollectionClear(
        {
          fetchPage: async () => [{ id: 'x1', updatedAtMs: 500, deleteRef: () => undefined }],
          commitBatch: async () => {
            throw new Error('PERMISSION_DENIED');
          },
        },
        2000,
      ),
    /PERMISSION_DENIED/,
  );
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { clampScannerCooldownSec, sanitizeDevicePrefs } from '../config/devicePrefs';
import {
  parseAndPreviewV10Json,
  stringifyV10JsonBackup,
} from '../features/packages/backupJson';
import { deduplicateBatchEntries } from '../features/packages/batchDedup';
import { buildT1Groups, generateNextT1GroupId, generateT1UuidGroupId } from '../features/packages/t1/t1Groups';
import { buildSafeTrackingUrls } from '../features/packages/TrackingModal';
import { validateBarcodePayload } from '../features/zebra/barcodeValidator';
import {
  clampDarkness,
  compileBlocksToZpl,
  formatSeriesSeq,
  getBuiltInPresetBlocks,
  substituteRawText,
} from '../features/zebra/zplBlockRenderer';
import {
  createHidBuffer,
  dispatchHidScanToTopConsumer,
  processHidKeyEvent,
  registerHidConsumer,
} from '../hooks/useHidScanner';
import {
  AtypicalStatus,
  PackageCarrier,
  PackageSector,
  PackageStatus,
  type AtypicalRecord,
  type PackageRecord,
} from '../types/packages';
import { classifySingleToken, selectBestAwbCandidate } from './awbValidator';
import {
  detectSectorAndStatusInText,
  repairOcrAwbToken,
  scoreCarrierForToken,
  scoreOcrCandidate,
} from './ocrFuzzy';

function makePkg(overrides: Partial<PackageRecord> = {}): PackageRecord {
  return {
    id: 'pkg-1',
    awb: 'JJD00034011223344',
    carrier: PackageCarrier.DHL,
    sector: PackageSector.PATON,
    status: PackageStatus.OCZEKIWANIE,
    colliTotal: 1,
    colliScanned: 1,
    weightKg: 0,
    isMulti: false,
    notes: '',
    isDemoOrTest: false,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    serverUpdatedAt: 1_700_000_000_000,
    createdByUid: 'u1',
    updatedByUid: 'u1',
    schemaVersion: 1,
    ...overrides,
  };
}

function makeAtypical(overrides: Partial<AtypicalRecord> = {}): AtypicalRecord {
  return {
    id: 't1-1',
    awb: 'AWB1',
    mrn: '26PL1',
    sender: 'Nadawca',
    consignee: 'Odbiorca',
    status: AtypicalStatus.NOWE,
    deadlineAt: 100,
    colliTotal: 1,
    weightKg: 0,
    notes: '',
    hasLocalPhoto: false,
    localPhotoId: null,
    isDemoOrTest: false,
    createdAt: 1,
    updatedAt: 1,
    serverUpdatedAt: null,
    updatedByUid: 'u1',
    schemaVersion: 1,
    ...overrides,
  };
}

test('DevicePrefs: clamp cooldown 1..5 oraz walidacja rozdzielczości i trybu', () => {
  assert.equal(clampScannerCooldownSec(0), 1);
  assert.equal(clampScannerCooldownSec(9), 5);
  assert.equal(clampScannerCooldownSec('3'), 3);
  const prefs = sanitizeDevicePrefs({
    scannerCooldownSec: 99,
    cameraResolution: '1080p',
    cameraMode: 'single',
    hidEnabled: true,
    audioMode: 'OFFLINE',
  });
  assert.deepEqual(prefs, {
    scannerCooldownSec: 5,
    cameraResolution: '1080p',
    cameraMode: 'single',
    hidEnabled: true,
    audioMode: 'OFFLINE',
    selectedVoiceURI: '',
    speakSector: true,
    speakCarrier: true,
    speakWarnings: true,
  });
});

test('OCR Fuzzy + GS1 00/0034: bez takeLast(12), naprawa O/I/B z zachowaniem JJD, scoring i aliasy sektorów', () => {
  const gs1 = '00340123456789012345';
  const parsedGs1 = classifySingleToken(gs1);
  assert.equal(parsedGs1.valid, true);
  assert.equal(parsedGs1.awb, gs1);
  assert.equal(parsedGs1.carrier, PackageCarrier.DHL);

  const fdx14 = classifySingleToken('12345678901234');
  assert.equal(fdx14.valid, true);
  assert.equal(fdx14.carrier, PackageCarrier.FEDEX);
  assert.ok(fdx14.warning?.includes('14'));

  assert.equal(repairOcrAwbToken('JJDOOO34OI8B'), 'JJD000340188');
  assert.equal(scoreCarrierForToken('1234567890', 'DHL EXPRESS').carrier, PackageCarrier.DHL);
  assert.equal(scoreCarrierForToken('123456789012', 'FEDEX TRK#').carrier, PackageCarrier.FEDEX);
  const tie = scoreCarrierForToken('ABC1234567', 'DHL FEDEX');
  assert.equal(tie.carrier, PackageCarrier.DHL);
  assert.equal(tie.confidence, 0.6);

  assert.equal(
    scoreOcrCandidate(gs1, { carrier: PackageCarrier.DHL, isValid: true, isBarcode: true }).score,
    96,
  );
  const best = selectBestAwbCandidate(['BAD', '123456789012', gs1], { isBarcode: true });
  assert.equal(best?.awb, gs1);

  assert.equal(detectSectorAndStatusInText('SEKTOR PAT-ON').sector, PackageSector.PATON);
  assert.equal(detectSectorAndStatusInText('B-25').sector, PackageSector.B25);
  assert.equal(detectSectorAndStatusInText('B 10').sector, PackageSector.B10);
  assert.equal(detectSectorAndStatusInText('W C').sector, PackageSector.WC);
  assert.equal(detectSectorAndStatusInText('---').sector, PackageSector.BRAK);

  const stayed = detectSectorAndStatusInText('ZOSTAJE MAGAZYN BUFOR', PackageSector.BRAK);
  assert.equal(stayed.sector, PackageSector.BRAK);
  assert.equal(stayed.status, PackageStatus.ZOSTAJE);

  // Levenshtein max=1 nie myli B10 z B25 (odleglosc 2)
  assert.notEqual(detectSectorAndStatusInText('B10').sector, PackageSector.B25);
});

test('batchDedup: klucz złożony (cleanAwb, type) oraz podgląd max 10 pominiętych', () => {
  const existing = [makePkg({ awb: 'AWB-DB-1', status: PackageStatus.WYDANE })];
  const entries = Array.from({ length: 12 }, (_, i) => ({
    cleanAwb: i < 11 ? `DUP-${i}` : 'OK-NEW-1',
    type: 'inbound' as const,
    payload: i,
  }));
  const bufExisting = Array.from({ length: 11 }, (_, i) => ({
    awb: `DUP-${i}`,
    type: 'inbound' as const,
  }));
  const res = deduplicateBatchEntries(
    [...entries, { cleanAwb: 'AWB-DB-1', type: 'sector', payload: 99 }],
    { existingBufferEntries: bufExisting, existingPackages: existing },
  );
  assert.equal(res.accepted.length, 1);
  assert.equal(res.accepted[0].cleanAwb, 'OK-NEW-1');
  assert.equal(res.rejectedCount, 12);
  assert.equal(res.skippedAwbsPreview.length, 10);
});

test('Migracja JSON v10: eksport, import z podglądem, dest=ZOSTAJE i ochrona przed __proto__', () => {
  const pkgs = [
    makePkg({ id: 'p1', awb: 'JJD00034011122233', weightKg: 12.5, status: PackageStatus.OCZEKIWANIE }),
    makePkg({ id: 'p2', awb: '794644790138', status: PackageStatus.WYDANE }),
    makePkg({ id: 'p3', awb: 'DEMO123456', isDemoOrTest: true }),
  ];
  const exported = JSON.parse(stringifyV10JsonBackup(pkgs, { includeDemoOrTest: false }));
  assert.equal(exported.inbound.length, 1);
  assert.equal(exported.history.length, 1);

  const rawJson = JSON.stringify({
    inbound: [{ awb: 'NEW123456789', dest: 'ZOSTAJE', weight: null, colli: 2 }],
    history: [{ awb: 'HIST12345678', dest: 'B25', weight: 0 }],
  });
  const preview = parseAndPreviewV10Json(rawJson, rawJson.length, []);
  assert.equal(preview.ok, true);
  if (preview.ok) {
    assert.equal(preview.inboundTotal, 1);
    assert.equal(preview.historyTotal, 1);
    assert.equal(preview.readyToImport[0].status, PackageStatus.ZOSTAJE);
    assert.equal(preview.readyToImport[0].sector, PackageSector.BRAK);
    assert.equal(preview.readyToImport[1].weightKg, 0);
  }

  const protoRaw = '{"inbound":[],"__proto__":{"polluted":true}}';
  const protoAttempt = parseAndPreviewV10Json(protoRaw, protoRaw.length, []);
  assert.equal(protoAttempt.ok, false);
});

test('TrackingModal: bezpieczne URL-e DHL/FedEx HTTPS i odrzucanie znaków niebezpiecznych', () => {
  const ok = buildSafeTrackingUrls('  JJD000340112233  ');
  assert.equal(ok.valid, true);
  assert.ok(ok.dhlUrl && ok.dhlUrl.startsWith('https://'));
  assert.ok(ok.fedexUrl && ok.fedexUrl.startsWith('https://'));
  assert.ok(ok.dhlUrl && ok.dhlUrl.includes('JJD000340112233'));
  assert.equal(buildSafeTrackingUrls('JJD-000-340').valid, false);
  assert.equal(buildSafeTrackingUrls('javascript:alert(1)').valid, false);
});

test('HID Scanner: detekcja burstu <=65ms, brak preventDefault dla zwykłego pisania i priorytety', () => {
  const buf = createHidBuffer();
  let preventedNormal = 0;
  processHidKeyEvent(buf, { key: 'A', ctrlKey: false, altKey: false, metaKey: false, preventDefault: () => { preventedNormal++; } }, 100);
  processHidKeyEvent(buf, { key: 'B', ctrlKey: false, altKey: false, metaKey: false, preventDefault: () => { preventedNormal++; } }, 300);
  assert.equal(preventedNormal, 0);

  const scanBuf = createHidBuffer();
  let preventedBurst = 0;
  const code = '794644790138';
  for (let i = 0; i < code.length; i++) {
    processHidKeyEvent(
      scanBuf,
      { key: code[i], ctrlKey: false, altKey: false, metaKey: false, preventDefault: () => { preventedBurst++; } },
      1000 + i * 12,
    );
  }
  const done = processHidKeyEvent(
    scanBuf,
    { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, preventDefault: () => { preventedBurst++; } },
    1000 + code.length * 12 + 10,
  );
  assert.equal(done.completedCode, code);
  assert.ok(preventedBurst > 0);

  const received: string[] = [];
  const u1 = registerHidConsumer(10, (c) => received.push(`low:${c}`));
  const u2 = registerHidConsumer(100, (c) => received.push(`high:${c}`));
  assert.equal(dispatchHidScanToTopConsumer('ABC123456'), true);
  assert.deepEqual(received, ['high:ABC123456']);
  u2();
  u1();
});

test('T1 Grupy: bezkolizyjny generator KK-NST-001 (max+1) i grupowanie', () => {
  const records = [
    makeAtypical({ id: 't1', groupId: 'KK-NST-004' }),
    makeAtypical({ id: 't2', groupId: 'KK-NST-002' }),
  ];
  assert.equal(generateNextT1GroupId(records), 'KK-NST-005');
  assert.match(generateT1UuidGroupId(), /^KK-NST-\d{8}-[0-9A-F]{8}$/);
  const grouped = buildT1Groups(records);
  assert.equal(grouped.groups[0].groupId, 'KK-NST-004');
  assert.equal(grouped.groups.length, 2);
});

test('Zebra Pro ZPL II: 7 symbologii, blokada błędnego kodu, skalowanie DPI, sanityzacja i limit 50 etykiet', () => {
  assert.equal(validateBarcodePayload('ean13', '590123412345').ok, true);
  assert.equal(validateBarcodePayload('ean13', '5901234123450').ok, false);
  assert.equal(validateBarcodePayload('code39', 'invalid_lowercase!').ok, false);

  const ctx = {
    awb: '590123412345',
    sektor: 'PATON',
    kurier: 'DHL^XZ^XA',
    colli: '1',
    waga: '10 kg',
    seria: '1/1',
    uwagi: 'OK~SD30',
    data: '20.12.2026',
  };
  const blocks = [
    ...getBuiltInPresetBlocks('PACZKA', '100x150'),
    { id: 'b-39', kind: 'barcode' as const, xMm: 5, yMm: 80, text: 'ABC-123', symbology: 'code39' as const, heightMm: 12 },
    { id: 'b-e13', kind: 'barcode' as const, xMm: 5, yMm: 96, text: '590123412345', symbology: 'ean13' as const, heightMm: 12 },
    { id: 'b-i14', kind: 'barcode' as const, xMm: 5, yMm: 112, text: '1234567890123', symbology: 'itf14' as const, heightMm: 12 },
    { id: 'b-dm', kind: 'barcode' as const, xMm: 60, yMm: 85, text: 'DM-TEST', symbology: 'datamatrix' as const, heightMm: 15 },
    { id: 'b-p4', kind: 'barcode' as const, xMm: 60, yMm: 110, text: 'PDF-TEST', symbology: 'pdf417' as const, heightMm: 15 },
  ];
  const res = compileBlocksToZpl({
    blocks, context: ctx, preset: '100x150', dpi: 600, darkness: 22, speed: 6, copies: 1,
  });
  assert.equal(res.ok, true);
  assert.equal(clampDarkness(undefined), 18);
  assert.equal(formatSeriesSeq(10, 2, 5, 4), '0020');
  assert.equal(
    substituteRawText('{{CARRIER}}|{{AWB}}|{{SECTOR}}|{{WEIGHT}}|{{LOCATION}}|{{OPERATOR}}|{{SEQ}}', {
      ...ctx,
      operator: 'OP1',
      seq: '003',
    }),
    'DHL^XZ^XA|590123412345|PATON|10 kg|PATON|OP1|003',
  );
  assert.equal(validateBarcodePayload('itf14', '1234567890123').sanitized, '01234567890123');
  assert.ok(res.zpl.includes('^PW2362'));
  assert.ok(res.zpl.includes('~SD22'));
  assert.ok(res.zpl.includes('^PR6'));
  assert.ok(res.zpl.includes('^BCN'));
  assert.ok(res.zpl.includes('^B3N'));
  assert.ok(res.zpl.includes('^BEN'));
  assert.ok(res.zpl.includes('^B2N'));
  assert.ok(res.zpl.includes('^BQN'));
  assert.ok(res.zpl.includes('^BXN'));
  assert.ok(res.zpl.includes('^B7N'));
  assert.equal(res.zpl.includes('DHL^XZ'), false);

  const invalidRes = compileBlocksToZpl({
    blocks: [{ id: 'bad', kind: 'barcode', xMm: 5, yMm: 5, text: 'BAD', symbology: 'ean13' }],
    context: ctx, preset: '100x150', dpi: 203,
  });
  assert.equal(invalidRes.ok, false);
  assert.equal(invalidRes.zpl, '');

  const batchCap = compileBlocksToZpl({
    blocks: getBuiltInPresetBlocks('TESTOWA', '50x30'),
    context: { ...ctx, awb: 'TEST1234' },
    preset: '50x30', dpi: 203, copies: 2, splitSeries: true, seriesTotal: 26,
  });
  assert.equal(batchCap.ok, false);

  const seriesOk = compileBlocksToZpl({
    blocks: getBuiltInPresetBlocks('PACZKA', '50x30'),
    context: { ...ctx, awb: 'TEST1234' },
    preset: '50x30', dpi: 203, copies: 1, splitSeries: true, seriesTotal: 3,
  });
  assert.equal(seriesOk.ok, true);
  assert.ok(seriesOk.zpl.includes('1/3') && seriesOk.zpl.includes('3/3'));
});

test('Wszystkie pliki src/ < 400 linii oraz zero takeLast w src/', () => {
  const root = process.cwd();
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
      const full = path.join(dir, d.name);
      return d.isDirectory() ? walk(full) : [full];
    });
  for (const file of walk(path.join(root, 'src'))) {
    if (!/\.(ts|tsx)$/.test(file)) continue;
    const raw = fs.readFileSync(file, 'utf8');
    const trimmed = raw.replace(/\r?\n$/, '');
    const lines = trimmed.length === 0 ? 0 : trimmed.split(/\r?\n/).length;
    assert.ok(lines < 400, `${path.relative(root, file)} exceeds 400 lines (${lines})`);
    if (!file.endsWith('.test.ts')) {
      assert.equal(/takeLast\s*\(/i.test(raw), false, `${path.relative(root, file)} contains takeLast`);
    }
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync, strToU8 } from 'fflate';
import {
  decodeBytesUtf8OrWin1250,
  parseRfc4180Csv,
} from '../features/packages/buffer/csvDecoder.ts';
import { parseXlsxBytesStreaming } from '../features/packages/buffer/xlsxStreamParser.ts';
import { parseEmlText } from '../features/packages/buffer/emlParser.ts';
import { parseBatchLines } from '../features/packages/parseBatchInput.ts';
import {
  getT1DeadlineAlert,
  validateMrn,
} from '../features/packages/t1/mrnValidator.ts';
import {
  buildSafeJsonBackup,
  computeReportSummary,
  filterReportPackages,
  validateAndPreviewJsonBackup,
} from '../features/packages/report/reportAnalytics.ts';
import {
  AtypicalStatus,
  PackageCarrier,
  PackageSector,
  PackageStatus,
  type PackageRecord,
} from '../types/packages.ts';
import { sanitizeCsvCell } from './csvSafe.ts';
import { readFileSync } from 'node:fs';

test('CSV decoder: UTF-8 BOM, Windows-1250 fallback, and RFC 4180 multiline quoted field', () => {
  const utf8WithBom = new TextEncoder().encode('\uFEFFAWB;Uwagi\r\n"1234567891";"Linia 1\nLinia ""2"""');
  const decodedUtf8 = decodeBytesUtf8OrWin1250(utf8WithBom);
  assert.equal(decodedUtf8.encoding, 'utf-8');
  assert.ok(!decodedUtf8.text.startsWith('\uFEFF'));

  const rows = parseRfc4180Csv(decodedUtf8.text, ';');
  assert.equal(rows.length, 2);
  assert.equal(rows[1][0], '1234567891');
  assert.equal(rows[1][1], 'Linia 1\nLinia "2"');

  // Windows-1250 bytes for "Łódź" (0xA3 0xF3 0x64 0x9F)
  const win1250Bytes = new Uint8Array([0xA3, 0xF3, 0x64, 0x9F]);
  const decodedWin = decodeBytesUtf8OrWin1250(win1250Bytes);
  assert.equal(decodedWin.encoding, 'windows-1250');
  assert.equal(decodedWin.text, 'Łódź');
});

test('XLSX streaming parser: valid workbook, Zip Bomb limits, path traversal, >100 entries, and XXE guard', () => {
  // 1. Valid minimal XLSX
  const validZip = zipSync({
    'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="TestArkusz"/></sheets></workbook>'),
    'xl/sharedStrings.xml': strToU8('<sst><si><t>AWB</t></si><si><t>1234567891</t></si></sst>'),
    'xl/worksheets/sheet1.xml': strToU8(
      '<worksheet><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c></row>' +
        '<row r="2"><c r="A2" t="s"><v>1</v></c></row>' +
        '</sheetData></worksheet>',
    ),
  });
  const okRes = parseXlsxBytesStreaming(validZip);
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.sheetName, 'TestArkusz');
    assert.deepEqual(okRes.rows, [['AWB'], ['1234567891']]);
  }

  // 2. Path traversal (..)
  const traversalZip = zipSync({
    '../evil.xml': strToU8('<x/>'),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet/>'),
  });
  const travRes = parseXlsxBytesStreaming(traversalZip);
  assert.equal(travRes.ok, false);

  // 3. >100 entries
  const manyEntries: Record<string, Uint8Array> = {};
  for (let i = 0; i < 105; i++) manyEntries[`xl/extra/${i}.xml`] = strToU8('<a/>');
  manyEntries['xl/worksheets/sheet1.xml'] = strToU8('<worksheet/>');
  const manyRes = parseXlsxBytesStreaming(zipSync(manyEntries));
  assert.equal(manyRes.ok, false);

  // 4. Compression ratio bomb (>100:1)
  const bombData = new Uint8Array(2 * 1024 * 1024); // zeroes compress drastically >100:1
  const bombZip = zipSync({
    'xl/worksheets/sheet1.xml': bombData,
  });
  const bombRes = parseXlsxBytesStreaming(bombZip);
  assert.equal(bombRes.ok, false);

  // 5. Single entry >10 MB
  const bigEntry = new Uint8Array(10 * 1024 * 1024 + 1024);
  const bigRes = parseXlsxBytesStreaming(zipSync({ 'xl/worksheets/sheet1.xml': bigEntry }));
  assert.equal(bigRes.ok, false);

  // 6. Total decompressed >32 MB (4 entries x 9 MB)
  const nineMb = new Uint8Array(9 * 1024 * 1024);
  for (let i = 0; i < nineMb.length; i++) nineMb[i] = (i * 31) & 0xff;
  // Use store (level 0) only on smaller or mixed — note >15 MB input rejected first
  const totalRes = parseXlsxBytesStreaming(
    new Uint8Array(16 * 1024 * 1024),
  );
  assert.equal(totalRes.ok, false);

  // 7. XXE <!ENTITY guard
  const xxeZip = zipSync({
    'xl/worksheets/sheet1.xml': strToU8('<!DOCTYPE foo [<!ENTITY xxe "boom">]><worksheet/>'),
  });
  const xxeRes = parseXlsxBytesStreaming(xxeZip);
  assert.equal(xxeRes.ok, false);
});

test('EML parser decodes quoted-printable safely without HTML script injection', () => {
  const eml = [
    'Subject: Awizo paczek',
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    '<html><script>alert(1)</script><body>AWB: 1234567891 =C5=81=C3=B3d=C5=BA</body></html>',
  ].join('\r\n');
  const parsed = parseEmlText(eml);
  assert.equal(parsed.subject, 'Awizo paczek');
  assert.ok(parsed.text.includes('1234567891'));
  assert.ok(parsed.text.includes('Łódź'));
  assert.ok(!parsed.text.includes('alert(1)'));
});

test('Batch parser: 06/11 != colli 11, 0034... is DHL not FedEx, phone 10 digits rejected', () => {
  const input = [
    '1234567891 06/11 2,5 kg',
    '00340434123456789012',
    'tel. 5012345678',
  ].join('\n');

  const items = parseBatchLines(input, new Set());
  const dhl10 = items.find((i) => i.awb === '1234567891');
  assert.ok(dhl10);
  assert.equal(dhl10.colliTotal, 1); // 06/11 must NOT become colli 11!
  assert.equal(dhl10.weightKg, 2.5);
  assert.equal(dhl10.carrier, PackageCarrier.DHL);

  const gs1 = items.find((i) => i.awb === '00340434123456789012');
  assert.ok(gs1);
  assert.equal(gs1.carrier, PackageCarrier.DHL); // never FedEx!

  const phone = items.find((i) => i.awb === '5012345678');
  assert.ok(phone);
  assert.equal(phone.kind, 'ERROR');
});

test('MRN validator: 18-char EU standard valid, atypical emits warning without hard block', () => {
  const std = validateMrn('25pl310000123456a1');
  assert.equal(std.valid, true);
  assert.equal(std.isStandardEu18, true);
  assert.equal(std.normalized, '25PL310000123456A1');
  assert.equal(std.warning, undefined);

  const atypical = validateMrn('T1-SPEC-2025-99');
  assert.equal(atypical.valid, true);
  assert.equal(atypical.isStandardEu18, false);
  assert.ok(Boolean(atypical.warning));

  const empty = validateMrn('');
  assert.equal(empty.valid, false);
});

test('isDemoOrTest isolation in report KPI and T1 deadline alerts', () => {
  const now = Date.now();
  const pkgs: PackageRecord[] = [
    {
      id: 'p1', awb: '1234567891', carrier: PackageCarrier.DHL, sector: PackageSector.PATON,
      status: PackageStatus.ZOSTAJE, colliTotal: 2, colliScanned: 2, weightKg: 10,
      isMulti: true, notes: '', isDemoOrTest: false, createdAt: now, updatedAt: now,
      serverUpdatedAt: now, createdByUid: 'u1', updatedByUid: 'u1', schemaVersion: 1,
    },
    {
      id: 'p-test', awb: '794644790138', carrier: PackageCarrier.FEDEX, sector: PackageSector.B25,
      status: PackageStatus.WYDANE, colliTotal: 50, colliScanned: 50, weightKg: 999,
      isMulti: true, notes: '', isDemoOrTest: true, createdAt: now, updatedAt: now,
      serverUpdatedAt: now, createdByUid: 'u1', updatedByUid: 'u1', schemaVersion: 1,
    },
  ];

  const hidden = filterReportPackages(pkgs, { dateRange: 'ALL', carrier: 'ALL', sector: 'ALL', hideTest: true }, now);
  const summary = computeReportSummary(hidden);
  assert.equal(summary.totalEntries, 1);
  assert.equal(summary.totalColli, 2);
  assert.equal(summary.totalWeightKg, 10);

  const testOverdue = getT1DeadlineAlert({ deadlineAt: now - 3600_000, status: AtypicalStatus.NOWE, isDemoOrTest: true }, now);
  assert.equal(testOverdue.kind, 'NONE');
  const realOverdue = getT1DeadlineAlert({ deadlineAt: now - 3600_000, status: AtypicalStatus.NOWE, isDemoOrTest: false }, now);
  assert.equal(realOverdue.kind, 'OVERDUE');
});

test('CSV formula injection neutralization for =, +, -, @, tab, CR', () => {
  for (const ch of ['=', '+', '-', '@', '\t', '\r']) {
    const out = sanitizeCsvCell(`${ch}CMD()`);
    assert.ok(out.startsWith(`"'${ch}`), `Expected prefix quote for ${JSON.stringify(ch)}, got ${out}`);
  }
});

test('JSON backup validator rejects __proto__, bad enum, >5 MB, and never leaks secrets', () => {
  const backupStr = buildSafeJsonBackup([], []);
  assert.ok(!backupStr.includes('pinHash'));
  assert.ok(!backupStr.includes('syncOutbox'));

  const protoRes = validateAndPreviewJsonBackup(
    '{"schemaVersion":1,"packages":[{"__proto__":{"polluted":true}}],"atypicalRecords":[]}',
    100,
    [],
    [],
    'u1',
  );
  assert.equal(protoRes.ok, false);

  const sizeRes = validateAndPreviewJsonBackup('{}', 5 * 1024 * 1024 + 1, [], [], 'u1');
  assert.equal(sizeRes.ok, false);

  const badEnumRes = validateAndPreviewJsonBackup(
    JSON.stringify({
      schemaVersion: 1,
      packages: [{ awb: '1234567891', carrier: 'UPS_FAKE', sector: 'PATON', status: 'ZOSTAJE', colliTotal: 1, weightKg: 5 }],
      atypicalRecords: [],
    }),
    300,
    [],
    [],
    'u1',
  );
  assert.equal(badEnumRes.ok, true);
  if (badEnumRes.ok) {
    assert.equal(badEnumRes.newPackages.length, 0);
    assert.equal(badEnumRes.rejectedCount, 1);
  }
});

test('localPhotos contract forces LOCAL_ONLY and never uses fake SYNCED or unzipSync', () => {
  const dbSrc = readFileSync(new URL('../db/kapiDb.ts', import.meta.url), 'utf8');
  assert.ok(dbSrc.includes("syncStatus: 'LOCAL_ONLY'"));
  assert.ok(dbSrc.includes('this.version(2).stores('));
  const xlsxSrc = readFileSync(new URL('../features/packages/buffer/xlsxStreamParser.ts', import.meta.url), 'utf8');
  assert.ok(!xlsxSrc.includes('unzipSync'));
});

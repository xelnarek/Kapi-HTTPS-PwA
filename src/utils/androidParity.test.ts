import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectStructuredImportKind,
  rowsToSectorAssignmentsText,
} from '../features/packages/buffer/fileImportMode';
import {
  parseDelimitedShorthandLine,
  parsePackageFractionToken,
  parseSectorAssignments,
} from '../features/packages/buffer/sectorBatchParser';
import {
  parseBatchLines,
  parseStructuredRows,
} from '../features/packages/parseBatchInput';
import {
  computeRecentOpsCounts,
  filterRecentPackages,
} from '../features/packages/scanRecentFilter';
import {
  PackageCarrier,
  PackageSector,
  PackageStatus,
  type PackageRecord,
} from '../types/packages';
import { classifySingleToken } from './awbValidator';

function makePkg(overrides: Partial<PackageRecord>): PackageRecord {
  return {
    id: overrides.id ?? 'pkg-1',
    awb: overrides.awb ?? '1234567891',
    carrier: overrides.carrier ?? PackageCarrier.DHL,
    sector: overrides.sector ?? PackageSector.PATON,
    status: overrides.status ?? PackageStatus.WYDANE,
    colliTotal: overrides.colliTotal ?? 1,
    colliScanned: overrides.colliScanned ?? 1,
    weightKg: overrides.weightKg ?? 5,
    isMulti: overrides.isMulti ?? false,
    notes: overrides.notes ?? '',
    isDemoOrTest: false,
    createdAt: 1000,
    updatedAt: 1000,
    serverUpdatedAt: null,
    createdByUid: 'u1',
    updatedByUid: 'u1',
    schemaVersion: 1,
  };
}

test('parsePackageFractionToken parses 1/2 and 2/5 while rejecting dates like 06/11 or 21/12', () => {
  assert.equal(parsePackageFractionToken('1/2'), 2);
  assert.equal(parsePackageFractionToken('2/5'), 5);
  assert.equal(parsePackageFractionToken('06/11'), null);
  assert.equal(parsePackageFractionToken('21/12'), null);
});

test('parseDelimitedShorthandLine preserves Polish decimal commas inside ; and | lines and parses fractions', () => {
  const semiDecimal = parseDelimitedShorthandLine('0987654321;2;15,5');
  assert.deepEqual(semiDecimal, {
    awb: '0987654321',
    colliTotal: 2,
    weightKg: 15.5,
    sectorHint: null,
    statusHint: null,
  });

  const pipeDecimal = parseDelimitedShorthandLine('794644790131|1|12,5');
  assert.deepEqual(pipeDecimal, {
    awb: '794644790131',
    colliTotal: 1,
    weightKg: 12.5,
    sectorHint: null,
    statusHint: null,
  });

  const fractionLine = parseDelimitedShorthandLine('111111111111 1/2 20');
  assert.deepEqual(fractionLine, {
    awb: '111111111111',
    colliTotal: 2,
    weightKg: 20,
    sectorHint: null,
    statusHint: null,
  });

  const fractionSemi = parseDelimitedShorthandLine('111111111111;2/5;15,5');
  assert.deepEqual(fractionSemi, {
    awb: '111111111111',
    colliTotal: 5,
    weightKg: 15.5,
    sectorHint: null,
    statusHint: null,
  });
});

test('parseBatchLines and parseStructuredRows handle fraction colli and ignore Data 06/11', () => {
  const empty = new Set<string>();

  const batchWithDate = parseBatchLines(
    '0987654321 15 kg Data: 06/11 PATON',
    empty,
    PackageSector.BRAK,
    PackageStatus.OCZEKIWANIE,
  );
  assert.equal(batchWithDate.length, 1);
  assert.equal(batchWithDate[0].colliTotal, 1);
  assert.equal(batchWithDate[0].weightKg, 15);
  assert.equal(batchWithDate[0].sector, PackageSector.PATON);

  const batchWithFrac = parseBatchLines(
    '0987654321 1/3 15 kg PATON',
    empty,
    PackageSector.BRAK,
    PackageStatus.OCZEKIWANIE,
  );
  assert.equal(batchWithFrac.length, 1);
  assert.equal(batchWithFrac[0].colliTotal, 3);
  assert.equal(batchWithFrac[0].weightKg, 15);

  const rows = [
    ['AWB', 'Colli', 'Waga'],
    ['794644790131', '1/3', '15,5'],
  ];
  const structured = parseStructuredRows(rows, empty, PackageSector.B25, PackageStatus.ZOSTAJE);
  assert.equal(structured.length, 1);
  assert.equal(structured[0].colliTotal, 3);
  assert.equal(structured[0].weightKg, 15.5);
  assert.equal(structured[0].status, PackageStatus.ZOSTAJE);
});

test('parseSectorAssignments keeps both sector and ZOSTAJE statusHint on combined lines', () => {
  const result = parseSectorAssignments('1234567891;PATON;ZOSTAJE\n794644790131 B25');
  assert.equal(result.invalidLines, 0);
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].awb, '1234567891');
  assert.equal(result.entries[0].sector, PackageSector.PATON);
  assert.equal(result.entries[0].statusHint, PackageStatus.ZOSTAJE);
  assert.equal(result.entries[1].sector, PackageSector.B25);
  assert.equal(result.entries[1].statusHint, null);
});

test('classifySingleToken classifies 12-digit FedEx starting with 01 as FEDEX', () => {
  const res = classifySingleToken('012345678902');
  assert.equal(res.valid, true);
  assert.equal(res.carrier, PackageCarrier.FEDEX);
});

test('detectStructuredImportKind & rowsToSectorAssignmentsText distinguish sector sheets from package lists', () => {
  const sectorRows = [
    ['AWB', 'Sektor'],
    ['1234567891', 'PATON'],
    ['794644790131', 'B25'],
  ];
  assert.equal(detectStructuredImportKind(sectorRows, 'AUTO'), 'SECTORS');
  assert.equal(detectStructuredImportKind(sectorRows, 'FORCE_PACKAGES'), 'PACKAGES');
  assert.equal(
    rowsToSectorAssignmentsText(sectorRows),
    '1234567891;PATON\n794644790131;B25',
  );

  const packageRows = [
    ['AWB', 'Colli', 'Waga', 'Sektor'],
    ['1234567891', '2', '10.5', 'PATON'],
  ];
  assert.equal(detectStructuredImportKind(packageRows, 'AUTO'), 'PACKAGES');
  assert.equal(detectStructuredImportKind(packageRows, 'FORCE_SECTORS'), 'SECTORS');
});

test('computeRecentOpsCounts & filterRecentPackages accurately count and filter carriers, sectors, and ZOSTAJE', () => {
  const pkgs: PackageRecord[] = [
    makePkg({ id: '1', awb: '1234567891', carrier: PackageCarrier.DHL, sector: PackageSector.PATON, status: PackageStatus.WYDANE }),
    makePkg({ id: '2', awb: '794644790131', carrier: PackageCarrier.FEDEX, sector: PackageSector.B25, status: PackageStatus.ZOSTAJE }),
    makePkg({ id: '3', awb: '3851305285', carrier: PackageCarrier.DHL, sector: PackageSector.WC, status: PackageStatus.ZOSTAJE }),
  ];

  const counts = computeRecentOpsCounts(pkgs);
  assert.equal(counts.ALL, 3);
  assert.equal(counts.DHL, 2);
  assert.equal(counts.FEDEX, 1);
  assert.equal(counts.PATON, 1);
  assert.equal(counts.B25, 1);
  assert.equal(counts.WC, 1);
  assert.equal(counts.ZOSTAJE, 2);

  assert.equal(filterRecentPackages(pkgs, 'ALL', 2).length, 2);
  assert.equal(filterRecentPackages(pkgs, PackageCarrier.DHL).length, 2);
  assert.equal(filterRecentPackages(pkgs, PackageCarrier.FEDEX).length, 1);
  assert.equal(filterRecentPackages(pkgs, PackageSector.B25).length, 1);
  assert.equal(filterRecentPackages(pkgs, 'ZOSTAJE').length, 2);
});

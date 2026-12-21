import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseDelimitedShorthandLine,
  parseSectorAssignments,
} from '../features/packages/buffer/sectorBatchParser';
import {
  parseBatchLines,
  parseStructuredRows,
} from '../features/packages/parseBatchInput';
import { PackageCarrier, PackageSector, PackageStatus } from '../types/packages';
import { classifySingleToken } from './awbValidator';
import { detectSectorAndStatusInText } from './ocrFuzzy';

test('parseDelimitedShorthandLine handles semicolon, comma, pipe, and space formats', () => {
  const semi = parseDelimitedShorthandLine('0987654321;2;15.5');
  assert.deepEqual(semi, {
    awb: '0987654321',
    colliTotal: 2,
    weightKg: 15.5,
    sectorHint: null,
    statusHint: null,
  });

  const space = parseDelimitedShorthandLine('111111111111 1 20');
  assert.deepEqual(space, {
    awb: '111111111111',
    colliTotal: 1,
    weightKg: 20,
    sectorHint: null,
    statusHint: null,
  });

  const comma = parseDelimitedShorthandLine('111111111111,1,30');
  assert.deepEqual(comma, {
    awb: '111111111111',
    colliTotal: 1,
    weightKg: 30,
    sectorHint: null,
    statusHint: null,
  });

  const pipe = parseDelimitedShorthandLine('111111111111|1|10');
  assert.deepEqual(pipe, {
    awb: '111111111111',
    colliTotal: 1,
    weightKg: 10,
    sectorHint: null,
    statusHint: null,
  });

  const colliOnly = parseDelimitedShorthandLine('111111111111;2');
  assert.deepEqual(colliOnly, {
    awb: '111111111111',
    colliTotal: 2,
    weightKg: null,
    sectorHint: null,
    statusHint: null,
  });

  const withSector = parseDelimitedShorthandLine('1122334455;PATON');
  assert.deepEqual(withSector, {
    awb: '1122334455',
    colliTotal: null,
    weightKg: null,
    sectorHint: PackageSector.PATON,
    statusHint: null,
  });

  const withStatus = parseDelimitedShorthandLine('1122334455;ZOSTAJE');
  assert.deepEqual(withStatus, {
    awb: '1122334455',
    colliTotal: null,
    weightKg: null,
    sectorHint: null,
    statusHint: PackageStatus.ZOSTAJE,
  });
});

test('parseDelimitedShorthandLine rejects multi-AWB lines', () => {
  assert.equal(parseDelimitedShorthandLine('1122334455 0987654321'), null);
  assert.equal(parseDelimitedShorthandLine('1122334455,123456789012'), null);
});

test('parseSectorAssignments parses sectors and keeps ZOSTAJE as statusHint', () => {
  const input = [
    '1122334455 WC',
    '0987654321,PATON',
    '111111111111;B25',
    '222222222222|B10',
    '3851305285 ZOSTAJE',
    'BADLINE',
    '12345',
  ].join('\n');

  const result = parseSectorAssignments(input);
  assert.equal(result.entries.length, 5);
  assert.equal(result.invalidLines, 2);
  assert.equal(result.entries[0].sector, PackageSector.WC);
  assert.equal(result.entries[1].sector, PackageSector.PATON);
  assert.equal(result.entries[2].sector, PackageSector.B25);
  assert.equal(result.entries[3].sector, PackageSector.B10);
  assert.equal(result.entries[4].sector, null);
  assert.equal(result.entries[4].statusHint, PackageStatus.ZOSTAJE);
});

test('defaultStatus propagates through parseBatchLines, parseStructuredRows, and detectSectorAndStatusInText', () => {
  const empty = new Set<string>();

  const batchStay = parseBatchLines('0987654321;2;15.5\n111111111111', empty, PackageSector.BRAK, PackageStatus.ZOSTAJE);
  assert.equal(batchStay.length, 2);
  assert.equal(batchStay[0].status, PackageStatus.ZOSTAJE);
  assert.equal(batchStay[0].colliTotal, 2);
  assert.equal(batchStay[0].weightKg, 15.5);
  assert.equal(batchStay[1].status, PackageStatus.ZOSTAJE);

  const batchWait = parseBatchLines('0987654321;2;15.5', empty, PackageSector.B25, PackageStatus.OCZEKIWANIE);
  assert.equal(batchWait[0].status, PackageStatus.OCZEKIWANIE);
  assert.equal(batchWait[0].sector, PackageSector.B25);

  const rows = [
    ['AWB', 'Colli', 'Waga'],
    ['0987654321', '3', '12.5'],
  ];
  const parsedRows = parseStructuredRows(rows, empty, PackageSector.PATON, PackageStatus.ZOSTAJE);
  assert.equal(parsedRows.length, 1);
  assert.equal(parsedRows[0].status, PackageStatus.ZOSTAJE);
  assert.equal(parsedRows[0].sector, PackageSector.PATON);
  assert.equal(parsedRows[0].colliTotal, 3);
  assert.equal(parsedRows[0].weightKg, 12.5);

  const detected = detectSectorAndStatusInText('przesyłka bez statusu', PackageSector.BRAK, PackageStatus.ZOSTAJE);
  assert.equal(detected.status, PackageStatus.ZOSTAJE);
  assert.equal(detected.sector, PackageSector.BRAK);
});

test('awbValidator accepts 3851305285 as DHL with Mod 7 warning', () => {
  const res = classifySingleToken('3851305285');
  assert.equal(res.valid, true);
  assert.equal(res.carrier, PackageCarrier.DHL);
  assert.match(res.warning ?? '', /Mod 7/);
});

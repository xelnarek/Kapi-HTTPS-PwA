import test from 'node:test';
import assert from 'node:assert/strict';
import { extractColliFraction } from './awbValidator';
import { buildBulkIssuePatch } from '../services/packageIssueHelper';
import { reconcilePackagePush } from '../services/packageFirebaseSync';
import { PackageCarrier, PackageSector, PackageStatus, type PackageRecord } from '../types/packages';

function makePkg(overrides: Partial<PackageRecord> = {}): PackageRecord {
  return {
    id: 'pkg-1',
    awb: '1234567891',
    carrier: PackageCarrier.DHL,
    sector: PackageSector.BRAK,
    status: PackageStatus.OCZEKIWANIE,
    colliTotal: 3,
    colliScanned: 1,
    weightKg: 4,
    isMulti: true,
    notes: '',
    isDemoOrTest: false,
    createdAt: 1000,
    updatedAt: 2000,
    serverUpdatedAt: 1000,
    createdByUid: 'u1',
    updatedByUid: 'u1',
    schemaVersion: 10,
    ...overrides,
  };
}

test('extractColliFraction detects multi-pack counters and skips calendar dates', () => {
  assert.deepEqual(extractColliFraction('794644790131 COLLI 02/05'), { colliIndex: 2, colliTotal: 5 });
  assert.deepEqual(extractColliFraction('JJD00034019283746 (1/4)'), { colliIndex: 1, colliTotal: 4 });
  assert.deepEqual(extractColliFraction('paczka 2 z 5'), { colliIndex: 2, colliTotal: 5 });
  assert.deepEqual(extractColliFraction('piece 3 of 7'), { colliIndex: 3, colliTotal: 7 });
  assert.equal(extractColliFraction('Data nadania 06/11/2026'), null);
  assert.equal(extractColliFraction('06/11 5kg'), null);
});

test('buildBulkIssuePatch issues pending packages to sector and skips already WYDANE', () => {
  const waiting = makePkg({ status: PackageStatus.ZOSTAJE, sector: PackageSector.BRAK, colliTotal: 3, colliScanned: 1 });
  const issued = buildBulkIssuePatch(waiting, PackageSector.PATON, 'u2', 5000, 'MOCK');
  assert.ok(issued);
  assert.equal(issued.status, PackageStatus.WYDANE);
  assert.equal(issued.sector, PackageSector.PATON);
  assert.equal(issued.colliScanned, 3);
  assert.equal(issued.colliTotal, 3);

  const alreadyIssued = makePkg({ status: PackageStatus.WYDANE, sector: PackageSector.B25 });
  assert.equal(buildBulkIssuePatch(alreadyIssued, PackageSector.PATON, 'u2', 5000, 'MOCK'), null);
});

test('reconcilePackagePush merges concurrent multi-pack progress and flags divergent conflicts', () => {
  const local = makePkg({ colliScanned: 1, colliTotal: 3, status: PackageStatus.ZOSTAJE, serverUpdatedAt: 1000 });
  const merged = reconcilePackagePush({
    docId: 'pkg-1',
    localPayload: local,
    remoteData: { status: PackageStatus.ZOSTAJE, sector: PackageSector.BRAK, colliTotal: 3, colliScanned: 2, createdByUid: 'u1' },
    localBaseServerMs: 1000,
    remoteServerMs: 2500,
    uid: 'u1',
  });
  assert.equal(merged.action, 'WRITE');
  assert.equal(merged.mergedPayload?.colliScanned, 2);

  const remoteIssuedConflict = reconcilePackagePush({
    docId: 'pkg-1',
    localPayload: local,
    remoteData: { status: PackageStatus.WYDANE, sector: PackageSector.PATON, colliTotal: 3, colliScanned: 3, createdByUid: 'u2' },
    localBaseServerMs: 1000,
    remoteServerMs: 2500,
    uid: 'u1',
  });
  assert.equal(remoteIssuedConflict.action, 'CONFLICT');
  assert.equal(remoteIssuedConflict.conflict?.entityKey, 'pkg-1');
  assert.equal(remoteIssuedConflict.conflict?.displayKey, '1234567891');

  const divergentSectorConflict = reconcilePackagePush({
    docId: 'pkg-1',
    localPayload: makePkg({ sector: PackageSector.B10, status: PackageStatus.ZOSTAJE, serverUpdatedAt: 1000 }),
    remoteData: { status: PackageStatus.ZOSTAJE, sector: PackageSector.PATON, colliTotal: 3, colliScanned: 1 },
    localBaseServerMs: 1000,
    remoteServerMs: 2500,
    uid: 'u1',
  });
  assert.equal(divergentSectorConflict.action, 'CONFLICT');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { partitionSnapshotChanges } from '../services/listenerBatchHelpers';
import {
  planOutboxCoalesce,
  selectFlushWave,
} from '../sync/syncQueueHelpers';
import { SyncItemStatus, SyncOpType, type SyncOutboxItem } from '../types/sync';

function makeItem(partial: Partial<SyncOutboxItem> & { id: number; entityType: string; entityKey: string }): SyncOutboxItem {
  return {
    clientOpId: `op-${partial.id}`,
    opType: SyncOpType.UPSERT,
    payload: {},
    schemaVersion: 1,
    status: SyncItemStatus.PENDING,
    retryCount: 0,
    nextRetryAt: 0,
    lastError: null,
    createdAt: partial.id * 100,
    ...partial,
  };
}

test('planOutboxCoalesce scala wielokrotne UPSERT dla tego samego klucza i respektuje barierę CLEAR', () => {
  const existing = [
    makeItem({ id: 1, entityType: 'packages', entityKey: 'AWB1', createdAt: 100 }),
    makeItem({ id: 2, entityType: 'packages', entityKey: 'AWB1', createdAt: 200 }),
    makeItem({ id: 3, entityType: 'packages', entityKey: 'AWB2', createdAt: 250 }),
  ];

  const plan = planOutboxCoalesce(existing, 'packages', 'AWB1', SyncOpType.UPSERT);
  assert.equal(plan.insertNew, false);
  assert.equal(plan.updateId, 2);
  assert.deepEqual(plan.deleteIds, [1]);

  // DELETE usuwa oczekujące UPSERT dla tego samego klucza i wstawia DELETE
  const delPlan = planOutboxCoalesce(existing, 'packages', 'AWB1', SyncOpType.DELETE);
  assert.equal(delPlan.insertNew, true);
  assert.deepEqual(delPlan.deleteIds.sort(), [1, 2]);

  // Bariera CLEAR_COLLECTION blokuje scalanie ze starszym wpisem sprzed czyszczenia
  const withBarrier = [
    makeItem({ id: 1, entityType: 'packages', entityKey: 'AWB1', createdAt: 100 }),
    makeItem({ id: 2, entityType: 'packages', entityKey: '*', opType: SyncOpType.CLEAR_COLLECTION, createdAt: 500 }),
  ];
  const afterBarrier = planOutboxCoalesce(withBarrier, 'packages', 'AWB1', SyncOpType.UPSERT);
  assert.equal(afterBarrier.insertNew, true);
  assert.equal(afterBarrier.updateId, undefined);
  assert.deepEqual(afterBarrier.deleteIds, []);
});

test('planOutboxCoalesce nie dotyka wpisów IN_FLIGHT ani DEAD_LETTER', () => {
  const existing = [
    makeItem({ id: 10, entityType: 'packages', entityKey: 'AWB9', status: SyncItemStatus.IN_FLIGHT }),
    makeItem({ id: 11, entityType: 'packages', entityKey: 'AWB9', status: SyncItemStatus.DEAD_LETTER }),
  ];
  const plan = planOutboxCoalesce(existing, 'packages', 'AWB9', SyncOpType.UPSERT);
  assert.equal(plan.insertNew, true);
  assert.equal(plan.updateId, undefined);
  assert.deepEqual(plan.deleteIds, []);
});

test('selectFlushWave ogranicza współbieżność, deduplikuje klucze i izoluje CLEAR_COLLECTION', () => {
  const items = [
    makeItem({ id: 1, entityType: 'packages', entityKey: 'A' }),
    makeItem({ id: 2, entityType: 'packages', entityKey: 'A' }), // duplikat klucza — pominięty w tej fali
    makeItem({ id: 3, entityType: 'packages', entityKey: 'B' }),
    makeItem({ id: 4, entityType: 'gate_units', entityKey: 'U1' }),
    makeItem({ id: 5, entityType: 'gate_drivers', entityKey: 'D1' }),
    makeItem({ id: 6, entityType: 'gate_photos', entityKey: 'P1' }),
  ];
  const wave = selectFlushWave(items, 4);
  assert.deepEqual(wave.map((i) => i.id), [1, 3, 4, 5]);

  const withClearFirst = [
    makeItem({ id: 10, entityType: 'packages', entityKey: '*', opType: SyncOpType.CLEAR_COLLECTION }),
    makeItem({ id: 11, entityType: 'packages', entityKey: 'A' }),
  ];
  assert.deepEqual(selectFlushWave(withClearFirst, 4).map((i) => i.id), [10]);

  const withClearLater = [
    makeItem({ id: 20, entityType: 'gate_units', entityKey: 'U1' }),
    makeItem({ id: 21, entityType: 'packages', entityKey: '*', opType: SyncOpType.CLEAR_COLLECTION }),
    makeItem({ id: 22, entityType: 'packages', entityKey: 'A' }),
  ];
  assert.deepEqual(selectFlushWave(withClearLater, 4).map((i) => i.id), [20]);
});

test('partitionSnapshotChanges grupuje przyrostowe zmiany i chroni klucze oczekujące offline', () => {
  const fakeSnap = {
    docChanges: () => [
      {
        type: 'added',
        doc: { id: 'd1', data: () => ({ name: 'A', serverUpdatedAt: 1000 }) },
      },
      {
        type: 'modified',
        doc: { id: 'd2', data: () => ({ name: 'B', serverUpdatedAt: 2000 }) },
      },
      {
        type: 'removed',
        doc: { id: 'd3', data: () => ({}) },
      },
      {
        type: 'removed',
        doc: { id: 'd4', data: () => ({}) },
      },
    ],
  } as unknown as Parameters<typeof partitionSnapshotChanges>[0];

  const bucket = partitionSnapshotChanges<{ id: string; name?: string; serverUpdatedAt: number | null }>(
    fakeSnap,
    new Set(['d2', 'd4']),
  );
  assert.equal(bucket.hasChanges, true);
  assert.deepEqual(bucket.removedIds, ['d3']);
  assert.deepEqual(bucket.upserts.map((x) => x.id), ['d1']);
  assert.equal(bucket.upserts[0].serverUpdatedAt, 1000);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { executePagedCollectionClear } from '../services/firebasePagination';
import { sliceUpdatedBefore } from '../services/repoHistoryLoaders';

test('executePagedCollectionClear stronicuje kasowanie i chroni rekordy nowsze niż clearedAtMs', async () => {
  const docs = [
    { id: 'd1', updatedAt: 1000 },
    { id: 'd2', updatedAt: 2000 },
    { id: 'd3', updatedAt: 5000 }, // nowszy niż barrier 3000 -> nie kasować!
    { id: 'd4', updatedAt: 1500 },
  ];
  const deleted: string[] = [];

  const res = await executePagedCollectionClear(
    {
      fetchPage: async (cursorId, pageSize) => {
        const start = cursorId ? docs.findIndex((d) => d.id === cursorId) + 1 : 0;
        return docs.slice(start, start + pageSize).map((p) => ({
          id: p.id,
          updatedAtMs: p.updatedAt,
          deleteRef: () => undefined,
        }));
      },
      commitBatch: async (_refs, ids) => {
        deleted.push(...ids);
      },
    },
    3000,
    2,
  );

  assert.equal(res.ok, true);
  assert.equal(res.deletedCount, 3);
  assert.equal(res.skippedNewerCount, 1);
  assert.deepEqual(deleted, ['d1', 'd2', 'd4']);
});

test('executePagedCollectionClear propaguje błędy zamiast zwracać fałszywy sukces', async () => {
  await assert.rejects(
    executePagedCollectionClear(
      {
        fetchPage: async () => {
          throw Object.assign(new Error('Missing or insufficient permissions'), { code: 'permission-denied' });
        },
      },
      3000,
      50,
    ),
    /Missing or insufficient permissions/,
  );
});

test('sliceUpdatedBefore zwraca wpisy starsze niż kursor updatedAt', () => {
  const items = [
    { id: '1', updatedAt: 500 },
    { id: '2', updatedAt: 400 },
    { id: '3', updatedAt: 300 },
    { id: '4', updatedAt: 200 },
  ];
  const older = sliceUpdatedBefore(items, 400, 2);
  assert.deepEqual(
    older.map((x) => x.id),
    ['3', '4'],
  );
});

import { COLLECTIONS, SCHEMA_VERSION } from '../config/constants';
import { kapiDb } from '../db/kapiDb';
import { syncEngine } from '../sync/syncEngine';
import type { PackageRecord, PackageSector, PackageStatus } from '../types/packages';
import { SyncOpType } from '../types/sync';
import type { PackageUpsertInput } from './repository';

export async function savePackageRecordLocal(
  input: PackageUpsertInput,
  mode: 'MOCK' | 'FIREBASE',
): Promise<{ existing: PackageRecord | undefined; record: PackageRecord }> {
  const now = Date.now();
  const existing = input.id
    ? await kapiDb.packages.get(input.id)
    : await kapiDb.packages.where('awb').equals(input.awb).first();

  const record: PackageRecord = existing
    ? {
        ...existing,
        carrier: input.carrier,
        sector: input.sector,
        status: input.status,
        colliTotal: input.colliTotal,
        colliScanned: input.colliScanned,
        weightKg: input.weightKg,
        isMulti: input.isMulti,
        notes: input.notes ?? existing.notes,
        isDemoOrTest: input.isDemoOrTest ?? existing.isDemoOrTest,
        updatedAt: now,
        serverUpdatedAt: mode === 'MOCK' ? now : existing.serverUpdatedAt,
        updatedByUid: input.updatedByUid,
      }
    : {
        id: input.id ?? `pkg-${now}-${Math.random().toString(36).slice(2, 7)}`,
        awb: input.awb,
        carrier: input.carrier,
        sector: input.sector,
        status: input.status,
        colliTotal: input.colliTotal,
        colliScanned: input.colliScanned,
        weightKg: input.weightKg,
        isMulti: input.isMulti,
        notes: input.notes ?? '',
        isDemoOrTest: input.isDemoOrTest ?? false,
        createdAt: now,
        updatedAt: now,
        serverUpdatedAt: mode === 'MOCK' ? now : null,
        createdByUid: input.createdByUid,
        updatedByUid: input.updatedByUid,
        schemaVersion: SCHEMA_VERSION,
      };

  await kapiDb.packages.put(record);
  if (mode === 'MOCK') {
    void syncEngine.enqueue(COLLECTIONS.PACKAGES, record.id, SyncOpType.UPSERT, record);
  } else {
    await syncEngine.enqueue(COLLECTIONS.PACKAGES, record.id, SyncOpType.UPSERT, record);
  }
  return { existing, record };
}

export async function batchUpdatePackagesField(
  ids: string[],
  patch: { status?: PackageStatus; sector?: PackageSector },
  updatedByUid: string,
  mode: 'MOCK' | 'FIREBASE',
): Promise<number> {
  const now = Date.now();
  let count = 0;
  for (const id of ids) {
    const existing = await kapiDb.packages.get(id);
    if (!existing) continue;
    const next: PackageRecord = {
      ...existing,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.sector !== undefined ? { sector: patch.sector } : {}),
      updatedAt: now,
      serverUpdatedAt: mode === 'MOCK' ? now : existing.serverUpdatedAt,
      updatedByUid,
    };
    await kapiDb.packages.put(next);
    count++;
    if (mode === 'MOCK') {
      void syncEngine.enqueue(COLLECTIONS.PACKAGES, next.id, SyncOpType.UPSERT, next);
    } else {
      await syncEngine.enqueue(COLLECTIONS.PACKAGES, next.id, SyncOpType.UPSERT, next);
    }
  }
  return count;
}

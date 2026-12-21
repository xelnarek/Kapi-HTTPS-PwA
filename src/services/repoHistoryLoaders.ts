import { getFirebaseBundle } from '../config/firebase';
import { kapiDb } from '../db/kapiDb';
import type { GateDelivery, GateUnit } from '../types/gate';
import type { AtypicalRecord, PackageRecord } from '../types/packages';
import {
  fetchAtypicalRecordsPage,
  fetchGateDeliveriesPage,
  fetchGateUnitsPage,
  fetchPackagesPage,
} from './firebasePagination';
import { loadGateSnapshot } from './gateRepoHelper';
import type { RepositoryStateListener } from './repository';

export async function emitRepoSnapshotToListeners(
  targets: Iterable<RepositoryStateListener>,
): Promise<void> {
  const [packages, atypicalRecords, auditLogs, gate] = await Promise.all([
    kapiDb.packages.orderBy('updatedAt').reverse().toArray(),
    kapiDb.atypicalRecords.orderBy('updatedAt').reverse().toArray(),
    kapiDb.auditLogs.orderBy('createdAt').reverse().limit(40).toArray(),
    loadGateSnapshot(),
  ]);
  for (const listener of targets) {
    listener.onPackages?.(packages);
    listener.onAtypicalRecords?.(atypicalRecords);
    listener.onAuditLogs?.(auditLogs);
    listener.onGateData?.(gate);
  }
}

export async function loadArchivedPackagesRemote(
  afterUpdatedAt: number | null,
  notify: () => Promise<void>,
): Promise<PackageRecord[]> {
  const bundle = getFirebaseBundle();
  if (!bundle) return [];
  const items = await fetchPackagesPage(bundle.db, { status: 'WYDANE', afterUpdatedAt });
  if (items.length > 0) {
    await kapiDb.packages.bulkPut(items);
    await notify();
  }
  return items;
}

export async function loadOlderPackagesRemote(
  afterUpdatedAt: number | null,
  notify: () => Promise<void>,
): Promise<PackageRecord[]> {
  const bundle = getFirebaseBundle();
  if (!bundle) return [];
  const items = await fetchPackagesPage(bundle.db, { afterUpdatedAt });
  if (items.length > 0) {
    await kapiDb.packages.bulkPut(items);
    await notify();
  }
  return items;
}

export async function loadOlderAtypicalRemote(
  afterUpdatedAt: number | null,
  notify: () => Promise<void>,
): Promise<AtypicalRecord[]> {
  const bundle = getFirebaseBundle();
  if (!bundle) return [];
  const items = await fetchAtypicalRecordsPage(bundle.db, afterUpdatedAt);
  if (items.length > 0) {
    await kapiDb.atypicalRecords.bulkPut(items);
    await notify();
  }
  return items;
}

export async function loadOlderDeliveriesRemote(
  afterUpdatedAt: number | null,
  notify: () => Promise<void>,
): Promise<GateDelivery[]> {
  const bundle = getFirebaseBundle();
  if (!bundle) return [];
  const items = await fetchGateDeliveriesPage(bundle.db, afterUpdatedAt);
  if (items.length > 0) {
    await kapiDb.gateDeliveries.bulkPut(items);
    await notify();
  }
  return items;
}

export async function loadOlderUnitsRemote(
  afterUpdatedAt: number | null,
  notify: () => Promise<void>,
): Promise<GateUnit[]> {
  const bundle = getFirebaseBundle();
  if (!bundle) return [];
  const items = await fetchGateUnitsPage(bundle.db, afterUpdatedAt);
  if (items.length > 0) {
    await kapiDb.gateUnits.bulkPut(items);
    await notify();
  }
  return items;
}

export function sliceUpdatedBefore<T extends { updatedAt: number }>(
  items: T[],
  afterUpdatedAt: number | null,
  pageSize = 150,
): T[] {
  const filtered = afterUpdatedAt ? items.filter((item) => item.updatedAt < afterUpdatedAt) : items;
  return filtered.slice(0, pageSize);
}

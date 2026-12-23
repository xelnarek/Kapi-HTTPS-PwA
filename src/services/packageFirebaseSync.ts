import { doc, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore';
import { COLLECTIONS } from '../config/constants';
import { getFirebaseBundle } from '../config/firebase';
import { kapiDb } from '../db/kapiDb';
import type { GateUnit } from '../types/gate';
import { PackageSector, PackageStatus, type PackageRecord } from '../types/packages';
import { SyncItemStatus, type SyncConflictRecord } from '../types/sync';
import { fetchAtypicalRecordsPage, fetchPackagesPage } from './firebasePagination';

function toMillisValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    const ms = (value as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export interface ReconcilePackagePushResult {
  action: 'WRITE' | 'CONFLICT';
  mergedPayload?: Record<string, unknown>;
  conflict?: SyncConflictRecord;
}

export function reconcilePackagePush(input: {
  docId: string;
  localPayload: PackageRecord;
  remoteData: Partial<PackageRecord> | null;
  localBaseServerMs: number | null;
  remoteServerMs: number | null;
  uid: string;
}): ReconcilePackagePushResult {
  const { docId, localPayload, remoteData, localBaseServerMs, remoteServerMs, uid } = input;
  if (!remoteData) {
    return {
      action: 'WRITE',
      mergedPayload: {
        ...localPayload,
        createdByUid: localPayload.createdByUid || uid,
        updatedByUid: uid,
      },
    };
  }

  const remoteIsNewer =
    remoteServerMs !== null &&
    (localBaseServerMs === null || remoteServerMs > localBaseServerMs);

  if (!remoteIsNewer) {
    return {
      action: 'WRITE',
      mergedPayload: {
        ...localPayload,
        createdByUid: remoteData.createdByUid ?? localPayload.createdByUid ?? uid,
        updatedByUid: uid,
      },
    };
  }

  const remoteStatus = (remoteData.status ?? PackageStatus.OCZEKIWANIE) as PackageStatus;
  const remoteSector = (remoteData.sector ?? PackageSector.BRAK) as PackageSector;
  const remoteTotal = Math.max(1, Number(remoteData.colliTotal ?? 1));
  const remoteScanned = Math.max(0, Number(remoteData.colliScanned ?? 0));

  const localStatus = localPayload.status;
  const localSector = localPayload.sector;
  const localTotal = Math.max(1, Number(localPayload.colliTotal ?? 1));
  const localScanned = Math.max(0, Number(localPayload.colliScanned ?? 0));

  const issuedConflict = remoteStatus === PackageStatus.WYDANE && localStatus !== PackageStatus.WYDANE;
  const sectorConflict =
    remoteSector !== PackageSector.BRAK &&
    localSector !== PackageSector.BRAK &&
    remoteSector !== localSector;

  if (issuedConflict || sectorConflict) {
    const remoteNormalized: PackageRecord = {
      ...(remoteData as PackageRecord),
      id: docId,
      serverUpdatedAt: remoteServerMs,
    };
    return {
      action: 'CONFLICT',
      conflict: {
        id: `${COLLECTIONS.PACKAGES}:${docId}`,
        entityType: COLLECTIONS.PACKAGES,
        entityKey: docId,
        displayKey: localPayload.awb || remoteData.awb || docId,
        localSummary: `${localSector} · ${localStatus} (${localScanned}/${localTotal})`,
        remoteSummary: issuedConflict
          ? `Już wydana na innym urządzeniu (${remoteSector} · ${remoteScanned}/${remoteTotal})`
          : `Inny sektor na serwerze: ${remoteSector} · ${remoteStatus} (${remoteScanned}/${remoteTotal})`,
        localPayload,
        remotePayload: remoteNormalized,
        remoteServerUpdatedAt: remoteServerMs,
        lockedActiveDispatchId: null,
        createdAt: Date.now(),
      },
    };
  }

  const mergedTotal = Math.max(remoteTotal, localTotal);
  const mergedScanned = Math.min(mergedTotal, Math.max(localScanned, remoteScanned));
  const mergedSector = localSector !== PackageSector.BRAK ? localSector : remoteSector;
  const mergedStatus: PackageStatus =
    remoteStatus === PackageStatus.WYDANE ||
    localStatus === PackageStatus.WYDANE ||
    (mergedSector !== PackageSector.BRAK && mergedScanned >= mergedTotal)
      ? PackageStatus.WYDANE
      : remoteStatus === PackageStatus.ZOSTAJE || localStatus === PackageStatus.ZOSTAJE
        ? PackageStatus.ZOSTAJE
        : PackageStatus.OCZEKIWANIE;

  return {
    action: 'WRITE',
    mergedPayload: {
      ...localPayload,
      sector: mergedSector,
      status: mergedStatus,
      colliTotal: mergedTotal,
      colliScanned: mergedScanned,
      isMulti: mergedTotal > 1 || Boolean(localPayload.isMulti) || Boolean(remoteData.isMulti),
      notes: localPayload.notes || remoteData.notes || '',
      createdByUid: remoteData.createdByUid ?? localPayload.createdByUid ?? uid,
      updatedByUid: uid,
    },
  };
}

export async function pushPackageWithTransaction(
  db: Firestore,
  docId: string,
  rawPayload: Record<string, unknown>,
  uid: string,
): Promise<{
  ok: boolean;
  errorCode?: 'unauthenticated' | 'permission-denied' | 'conflict' | 'transient';
  errorMessage?: string;
  conflict?: SyncConflictRecord;
}> {
  const ref = doc(db, COLLECTIONS.PACKAGES, docId);
  const localPayload = rawPayload as unknown as PackageRecord;
  const localBaseServerMs = toMillisValue(rawPayload.serverUpdatedAt);
  let conflictOut: SyncConflictRecord | null = null;

  await runTransaction(db, async (tx) => {
    conflictOut = null;
    const snap = await tx.get(ref);
    const remoteData = snap.exists() ? (snap.data() as Partial<PackageRecord>) : null;
    const remoteServerMs = remoteData ? toMillisValue(remoteData.serverUpdatedAt) : null;
    const reconciled = reconcilePackagePush({
      docId,
      localPayload,
      remoteData,
      localBaseServerMs,
      remoteServerMs,
      uid,
    });
    if (reconciled.action === 'CONFLICT' && reconciled.conflict) {
      conflictOut = reconciled.conflict;
      return;
    }
    tx.set(
      ref,
      {
        ...reconciled.mergedPayload,
        updatedByUid: uid,
        serverUpdatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  });

  if (conflictOut) {
    return {
      ok: false,
      errorCode: 'conflict',
      errorMessage: 'Wykryto konflikt z nowszą zmianą z innego urządzeniu.',
      conflict: conflictOut,
    };
  }
  return { ok: true };
}

export async function acceptServerConflictRecord(conflict: SyncConflictRecord): Promise<void> {
  if (!conflict.remotePayload || typeof conflict.remotePayload !== 'object') return;
  if (conflict.entityType === COLLECTIONS.PACKAGES) {
    const remote = conflict.remotePayload as PackageRecord;
    await kapiDb.packages.put({
      ...remote,
      id: remote.id || conflict.entityKey,
      conflictFlag: false,
      conflictNote: undefined,
    });
  } else if (conflict.entityType === COLLECTIONS.GATE_UNITS) {
    const unit = conflict.remotePayload as GateUnit;
    await kapiDb.gateUnits.put({ ...unit, id: unit.id || conflict.entityKey });
  }
}

export async function pullLatestPackagesAndAtypical(): Promise<{
  packagesPulled: number;
  atypicalPulled: number;
}> {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) {
    return { packagesPulled: 0, atypicalPulled: 0 };
  }

  // Usuń ewentualne pozostałości seedów MOCK przy pracy w trybie Firebase
  const mockSeedPkgs = await kapiDb.packages
    .filter((p) => p.createdByUid === 'seed-ops' || p.isDemoOrTest)
    .primaryKeys();
  if (mockSeedPkgs.length > 0) await kapiDb.packages.bulkDelete(mockSeedPkgs);

  const mockSeedAtypical = await kapiDb.atypicalRecords
    .filter((r) => r.updatedByUid === 'seed-ops' || r.isDemoOrTest)
    .primaryKeys();
  if (mockSeedAtypical.length > 0) await kapiDb.atypicalRecords.bulkDelete(mockSeedAtypical);

  const outboxRows = await kapiDb.syncOutbox.toArray();
  const pendingPkgIds = new Set(
    outboxRows
      .filter((r) => r.entityType === COLLECTIONS.PACKAGES && r.status !== SyncItemStatus.DEAD_LETTER)
      .map((r) => r.entityKey),
  );
  const pendingT1Ids = new Set(
    outboxRows
      .filter((r) => r.entityType === COLLECTIONS.ATYPICAL_RECORDS && r.status !== SyncItemStatus.DEAD_LETTER)
      .map((r) => r.entityKey),
  );

  const [remotePkgs, remoteT1] = await Promise.all([
    fetchPackagesPage(bundle.db, { afterUpdatedAt: null }),
    fetchAtypicalRecordsPage(bundle.db, null),
  ]);

  const pkgsToPut = remotePkgs.filter((p) => !pendingPkgIds.has(p.id));
  if (pkgsToPut.length > 0) await kapiDb.packages.bulkPut(pkgsToPut);

  const t1ToPut = remoteT1.filter((r) => !pendingT1Ids.has(r.id));
  if (t1ToPut.length > 0) {
    const locals = await kapiDb.atypicalRecords.bulkGet(t1ToPut.map((r) => r.id));
    await kapiDb.atypicalRecords.bulkPut(
      t1ToPut.map((r, i) => ({
        ...r,
        hasLocalPhoto: locals[i]?.hasLocalPhoto ?? false,
        localPhotoId: locals[i]?.localPhotoId ?? null,
      })),
    );
  }

  return { packagesPulled: pkgsToPut.length, atypicalPulled: t1ToPut.length };
}

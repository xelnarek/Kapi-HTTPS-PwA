import { SYNC_LIMITS } from '../config/constants';
import {
  SyncItemStatus,
  SyncOpType,
  type SyncConflictRecord,
  type SyncOutboxItem,
} from '../types/sync';

export function computeBackoffMs(retryCount: number, rng: () => number = Math.random): number {
  const exp = Math.min(
    SYNC_LIMITS.MAX_BACKOFF_MS,
    SYNC_LIMITS.INITIAL_BACKOFF_MS * Math.pow(2, Math.max(0, retryCount - 1)),
  );
  const jitter = Math.floor(rng() * Math.min(1_000, exp * 0.25));
  return Math.min(SYNC_LIMITS.MAX_BACKOFF_MS, exp + jitter);
}

export function hasServerTimestampConflict(
  localBaseServerUpdatedAt: number | null,
  remoteServerUpdatedAt: number | null,
): boolean {
  if (localBaseServerUpdatedAt === null || remoteServerUpdatedAt === null) return false;
  return remoteServerUpdatedAt > localBaseServerUpdatedAt;
}

export function isBlockedByClearBarrier(
  item: SyncOutboxItem,
  queue: readonly SyncOutboxItem[],
): boolean {
  if (item.opType === SyncOpType.CLEAR_COLLECTION) return false;
  return queue.some(
    (other) =>
      other.entityType === item.entityType &&
      other.opType === SyncOpType.CLEAR_COLLECTION &&
      other.status !== SyncItemStatus.DEAD_LETTER &&
      other.createdAt <= item.createdAt &&
      (other.id ?? 0) !== (item.id ?? -1),
  );
}

export function resolveSyncConflictChoice(
  conflict: Pick<SyncConflictRecord, 'lockedActiveDispatchId' | 'localPayload' | 'remoteServerUpdatedAt'>,
  choice: 'ACCEPT_SERVER' | 'KEEP_LOCAL',
): {
  allowed: boolean;
  effectiveChoice: 'ACCEPT_SERVER' | 'KEEP_LOCAL';
  nextLocalPayload?: Record<string, unknown>;
  reason?: string;
} {
  if (choice === 'KEEP_LOCAL' && conflict.lockedActiveDispatchId) {
    return {
      allowed: false,
      effectiveChoice: 'ACCEPT_SERVER',
      reason: `Paleta jest zablokowana przez wydanie ${conflict.lockedActiveDispatchId} — wymuszono odświeżenie z serwera.`,
    };
  }
  if (choice === 'ACCEPT_SERVER') return { allowed: true, effectiveChoice: 'ACCEPT_SERVER' };
  const base =
    conflict.localPayload && typeof conflict.localPayload === 'object'
      ? { ...(conflict.localPayload as Record<string, unknown>) }
      : {};
  return {
    allowed: true,
    effectiveChoice: 'KEEP_LOCAL',
    nextLocalPayload: {
      ...base,
      serverUpdatedAt: conflict.remoteServerUpdatedAt,
      updatedAt: Date.now(),
    },
  };
}

export interface CoalescePlan {
  deleteIds: number[];
  updateId?: number;
  insertNew: boolean;
}

/**
 * Planuje scalenie nowej operacji z istniejącymi wpisami oczekującymi w kolejce outbox.
 * - Nigdy nie scala przez barierę CLEAR_COLLECTION ani przez wpisy DEAD_LETTER / IN_FLIGHT.
 * - Powtarzające się UPSERT dla tego samego (entityType, entityKey) nadpisuje najnowszy wpis zamiast tworzyć duplikat.
 * - DELETE usuwa wcześniejsze oczekujące UPSERT dla tego samego klucza.
 */
export function planOutboxCoalesce(
  existingItems: readonly SyncOutboxItem[],
  entityType: string,
  entityKey: string,
  opType: SyncOpType,
): CoalescePlan {
  if (opType === SyncOpType.CLEAR_COLLECTION) {
    return { deleteIds: [], insertNew: true };
  }

  let latestBarrierTs = -1;
  for (const item of existingItems) {
    if (
      item.entityType === entityType &&
      item.opType === SyncOpType.CLEAR_COLLECTION &&
      item.status !== SyncItemStatus.DEAD_LETTER &&
      item.createdAt > latestBarrierTs
    ) {
      latestBarrierTs = item.createdAt;
    }
  }

  const mergeable = existingItems.filter(
    (item) =>
      item.id !== undefined &&
      item.entityType === entityType &&
      item.entityKey === entityKey &&
      item.status !== SyncItemStatus.DEAD_LETTER &&
      item.status !== SyncItemStatus.IN_FLIGHT &&
      item.opType !== SyncOpType.CLEAR_COLLECTION &&
      item.createdAt > latestBarrierTs,
  );

  if (mergeable.length === 0) {
    return { deleteIds: [], insertNew: true };
  }

  if (opType === SyncOpType.DELETE) {
    const deleteIds = mergeable
      .filter((item) => item.opType === SyncOpType.UPSERT || item.opType === SyncOpType.DELETE)
      .map((item) => item.id!);
    return { deleteIds, insertNew: true };
  }

  const latestUpsert = [...mergeable]
    .filter((item) => item.opType === SyncOpType.UPSERT)
    .sort((a, b) => b.createdAt - a.createdAt)[0];

  if (!latestUpsert || latestUpsert.id === undefined) {
    return { deleteIds: [], insertNew: true };
  }

  const redundantUpsertIds = mergeable
    .filter((item) => item.opType === SyncOpType.UPSERT && item.id !== latestUpsert.id)
    .map((item) => item.id!);

  return {
    deleteIds: redundantUpsertIds,
    updateId: latestUpsert.id,
    insertNew: false,
  };
}

/**
 * Wybiera kolejną falę niezależnych operacji do równoległej wysyłki (domyślnie maks. 4).
 * Gwarantuje maks. jedną operację na parę (entityType, entityKey) w jednej fali
 * oraz respektuje kolejność barier CLEAR_COLLECTION.
 */
export function selectFlushWave(
  readyItems: readonly SyncOutboxItem[],
  maxConcurrency = 4,
): SyncOutboxItem[] {
  const wave: SyncOutboxItem[] = [];
  const seenKeys = new Set<string>();
  const clearEntityTypes = new Set<string>();

  for (const item of readyItems) {
    if (wave.length >= maxConcurrency) break;
    if (item.opType === SyncOpType.CLEAR_COLLECTION) {
      if (wave.length === 0) {
        return [item];
      }
      clearEntityTypes.add(item.entityType);
      continue;
    }
    if (clearEntityTypes.has(item.entityType)) continue;
    const compositeKey = `${item.entityType}::${item.entityKey}`;
    if (seenKeys.has(compositeKey)) continue;
    seenKeys.add(compositeKey);
    wave.push(item);
  }

  return wave;
}

import { SCHEMA_VERSION, SYNC_LIMITS } from '../config/constants';
import { safeLog } from '../config/env';
import { isQuotaExceededError, kapiDb } from '../db/kapiDb';
import {
  SyncItemStatus,
  SyncOpType,
  type ConnectionState,
  type SyncConflictRecord,
  type SyncOutboxItem,
  type SyncSnapshot,
} from '../types/sync';
import {
  computeBackoffMs,
  hasServerTimestampConflict,
  isBlockedByClearBarrier,
  planOutboxCoalesce,
  resolveSyncConflictChoice,
  selectFlushWave,
} from './syncQueueHelpers';

export {
  computeBackoffMs,
  hasServerTimestampConflict,
  isBlockedByClearBarrier,
  resolveSyncConflictChoice,
};

const FLUSH_CONCURRENCY = 4;

export type SyncTransportHandler = (item: SyncOutboxItem) => Promise<{
  ok: boolean;
  errorCode?: 'unauthenticated' | 'permission-denied' | 'conflict' | 'transient';
  errorMessage?: string;
  conflict?: SyncConflictRecord;
}>;

export class SyncEngine {
  private transport: SyncTransportHandler | null = null;
  private isFlushing = false;
  private pausedForAuth = false;
  private quotaExceeded = false;
  private lastSyncAt: number | null = null;
  private conflicts = new Map<string, SyncConflictRecord>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(snap: SyncSnapshot) => void>();
  private onAuthRefreshRequested?: () => Promise<boolean>;
  private onConflictAcceptedServer?: (conflict: SyncConflictRecord) => Promise<void>;

  configure(options: {
    transport: SyncTransportHandler;
    onAuthRefreshRequested?: () => Promise<boolean>;
    onConflictAcceptedServer?: (conflict: SyncConflictRecord) => Promise<void>;
  }): void {
    this.transport = options.transport;
    this.onAuthRefreshRequested = options.onAuthRefreshRequested;
    this.onConflictAcceptedServer = options.onConflictAcceptedServer;
    this.pausedForAuth = false;
  }

  subscribe(listener: (snap: SyncSnapshot) => void): () => void {
    this.listeners.add(listener);
    void this.emitSnapshot();
    return () => {
      this.listeners.delete(listener);
    };
  }

  async enqueue(
    entityType: string,
    entityKey: string,
    opType: SyncOpType,
    payload: unknown,
  ): Promise<SyncOutboxItem | null> {
    const now = Date.now();
    const item: SyncOutboxItem = {
      clientOpId:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `op-${now}-${Math.random().toString(36).slice(2, 10)}`,
      entityType,
      entityKey,
      opType,
      payload,
      schemaVersion: SCHEMA_VERSION,
      status: SyncItemStatus.PENDING,
      retryCount: 0,
      nextRetryAt: now,
      lastError: null,
      createdAt: now,
    };

    try {
      const existing = await kapiDb.syncOutbox.where('entityType').equals(entityType).toArray();
      const plan = planOutboxCoalesce(existing, entityType, entityKey, opType);
      if (plan.deleteIds.length > 0) await kapiDb.syncOutbox.bulkDelete(plan.deleteIds);
      if (plan.updateId !== undefined && !plan.insertNew) {
        await kapiDb.syncOutbox.update(plan.updateId, {
          clientOpId: item.clientOpId,
          payload,
          status: SyncItemStatus.PENDING,
          retryCount: 0,
          nextRetryAt: now,
          lastError: null,
          createdAt: now,
        });
        item.id = plan.updateId;
      } else {
        item.id = await kapiDb.syncOutbox.add(item);
      }
      this.quotaExceeded = false;
      await this.emitSnapshot();
      void this.flush();
      return item;
    } catch (err) {
      if (isQuotaExceededError(err)) {
        this.quotaExceeded = true;
        await this.emitSnapshot();
      }
      safeLog('error', 'Błąd zapisu operacji do kolejki offline', err);
      return null;
    }
  }

  async flush(): Promise<void> {
    if (this.isFlushing || !this.transport || this.pausedForAuth) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await this.emitSnapshot();
      return;
    }

    this.isFlushing = true;
    await this.emitSnapshot();

    try {
      while (!this.pausedForAuth) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) break;
        const now = Date.now();
        const allItems = await kapiDb.syncOutbox.orderBy('createdAt').toArray();
        const ready = allItems.filter(
          (item) =>
            item.id !== undefined &&
            item.status !== SyncItemStatus.DEAD_LETTER &&
            item.nextRetryAt <= now &&
            !isBlockedByClearBarrier(item, allItems),
        );
        if (ready.length === 0) break;

        const wave = selectFlushWave(ready, FLUSH_CONCURRENCY);
        if (wave.length === 0) break;

        await Promise.all(
          wave.map((item) => kapiDb.syncOutbox.update(item.id!, { status: SyncItemStatus.IN_FLIGHT })),
        );
        let hitAuthPause = false;
        await Promise.all(
          wave.map(async (item) => {
            const result = await this.transport!(item);
            if (result.ok) {
              await kapiDb.syncOutbox.delete(item.id!);
              this.lastSyncAt = Date.now();
              return;
            }
            if (result.errorCode === 'unauthenticated' || result.errorCode === 'permission-denied') {
              hitAuthPause = true;
              await kapiDb.syncOutbox.update(item.id!, {
                status: SyncItemStatus.PENDING,
                lastError: result.errorMessage ?? 'Wymagane odświeżenie sesji.',
              });
              return;
            }
            if (result.errorCode === 'conflict') {
              await kapiDb.syncOutbox.delete(item.id!);
              if (result.conflict) this.conflicts.set(result.conflict.id, result.conflict);
              return;
            }
            const nextRetryCount = item.retryCount + 1;
            const isDead = nextRetryCount >= SYNC_LIMITS.MAX_RETRIES;
            await kapiDb.syncOutbox.update(item.id!, {
              status: isDead ? SyncItemStatus.DEAD_LETTER : SyncItemStatus.FAILED,
              retryCount: nextRetryCount,
              nextRetryAt: isDead ? Number.MAX_SAFE_INTEGER : Date.now() + computeBackoffMs(nextRetryCount),
              lastError: result.errorMessage ?? 'Błąd wysyłki zmian — ponowię automatycznie.',
            });
          }),
        );

        if (hitAuthPause) {
          this.pausedForAuth = true;
          if (this.onAuthRefreshRequested) {
            const refreshed = await this.onAuthRefreshRequested();
            if (refreshed) this.pausedForAuth = false;
          }
          break;
        }
        await this.emitSnapshot();
      }
    } catch (err) {
      safeLog('warn', 'Przerwano cykl synchronizacji', err);
    } finally {
      this.isFlushing = false;
      this.scheduleNextRetry();
      await this.emitSnapshot();
    }
  }

  async handleReconnect(): Promise<void> {
    await this.resetRetrySchedule();
    this.pausedForAuth = false;
    await this.flush();
  }

  async forceFlush(): Promise<void> {
    await this.resetRetrySchedule();
    this.pausedForAuth = false;
    await this.flush();
  }

  notifyNetworkChange(): void {
    void this.emitSnapshot();
  }

  async cancelDeadLetter(id: number): Promise<void> {
    await kapiDb.syncOutbox.delete(id);
    await this.emitSnapshot();
  }

  async retryDeadLetter(id: number): Promise<void> {
    await kapiDb.syncOutbox.update(id, {
      status: SyncItemStatus.PENDING,
      retryCount: 0,
      nextRetryAt: Date.now(),
      lastError: null,
    });
    this.pausedForAuth = false;
    await this.emitSnapshot();
    void this.flush();
  }

  async retryAllDeadLetters(): Promise<number> {
    const dead = await kapiDb.syncOutbox.where('status').equals(SyncItemStatus.DEAD_LETTER).toArray();
    const now = Date.now();
    await Promise.all(
      dead
        .filter((i) => i.id !== undefined)
        .map((i) =>
          kapiDb.syncOutbox.update(i.id!, {
            status: SyncItemStatus.PENDING,
            retryCount: 0,
            nextRetryAt: now,
            lastError: null,
          }),
        ),
    );
    this.pausedForAuth = false;
    await this.emitSnapshot();
    void this.flush();
    return dead.length;
  }

  reportConflict(conflict: SyncConflictRecord): void {
    this.conflicts.set(conflict.id, conflict);
    void this.emitSnapshot();
  }

  async resolveConflict(
    conflictId: string,
    choice: 'ACCEPT_SERVER' | 'KEEP_LOCAL',
  ): Promise<{ ok: boolean; error?: string }> {
    const conflict = this.conflicts.get(conflictId);
    if (!conflict) return { ok: false, error: 'Nie znaleziono konfliktu.' };
    const resolution = resolveSyncConflictChoice(conflict, choice);
    if (!resolution.allowed) return { ok: false, error: resolution.reason };
    this.conflicts.delete(conflictId);
    if (resolution.effectiveChoice === 'KEEP_LOCAL' && resolution.nextLocalPayload) {
      await this.enqueue(conflict.entityType, conflict.entityKey, SyncOpType.UPSERT, resolution.nextLocalPayload);
    } else if (resolution.effectiveChoice === 'ACCEPT_SERVER') {
      const stale = await kapiDb.syncOutbox
        .where('entityType')
        .equals(conflict.entityType)
        .filter((row) => row.entityKey === conflict.entityKey)
        .toArray();
      const staleIds = stale.map((r) => r.id).filter((id): id is number => id !== undefined);
      if (staleIds.length > 0) await kapiDb.syncOutbox.bulkDelete(staleIds);
      if (this.onConflictAcceptedServer) await this.onConflictAcceptedServer(conflict);
    }
    await this.emitSnapshot();
    return { ok: true };
  }

  resumeAfterAuth(): void {
    this.pausedForAuth = false;
    void this.flush();
  }

  private async resetRetrySchedule(): Promise<void> {
    try {
      const now = Date.now();
      const pending = await kapiDb.syncOutbox
        .where('status')
        .anyOf(SyncItemStatus.PENDING, SyncItemStatus.FAILED, SyncItemStatus.IN_FLIGHT)
        .toArray();
      await Promise.all(
        pending
          .filter((item) => item.id !== undefined)
          .map((item) =>
            kapiDb.syncOutbox.update(item.id!, {
              status: SyncItemStatus.PENDING,
              nextRetryAt: now,
            }),
          ),
      );
    } catch {
      // ignore if db unavailable
    }
  }

  private scheduleNextRetry(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pausedForAuth) return;
    void kapiDb.syncOutbox
      .where('status')
      .anyOf(SyncItemStatus.PENDING, SyncItemStatus.FAILED, SyncItemStatus.IN_FLIGHT)
      .toArray()
      .then((pending) => {
        if (pending.length === 0) return;
        const earliest = Math.min(...pending.map((p) => p.nextRetryAt));
        const delay = Math.max(400, Math.min(SYNC_LIMITS.MAX_BACKOFF_MS, earliest - Date.now()));
        this.timer = setTimeout(() => {
          void this.flush();
        }, delay);
      });
  }

  async getSnapshot(): Promise<SyncSnapshot> {
    let all: SyncOutboxItem[] = [];
    try {
      all = await kapiDb.syncOutbox.toArray();
    } catch {
      all = [];
    }
    const deadLetters = all.filter((i) => i.status === SyncItemStatus.DEAD_LETTER);
    const pendingCount = all.filter((i) => i.status !== SyncItemStatus.DEAD_LETTER).length;
    const conflicts = Array.from(this.conflicts.values());
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;

    let connection: ConnectionState = 'LIVE';
    if (!online || this.pausedForAuth) {
      connection = 'OFFLINE';
    } else if (this.isFlushing || pendingCount > 0) {
      connection = 'SYNC';
    }

    return {
      connection,
      pendingCount,
      deadLetterCount: deadLetters.length,
      conflictCount: conflicts.length,
      pausedForAuth: this.pausedForAuth,
      quotaExceeded: this.quotaExceeded,
      isSyncing: this.isFlushing,
      online,
      lastSyncAt: this.lastSyncAt,
      deadLetters,
      conflicts,
    };
  }

  private async emitSnapshot(): Promise<void> {
    const snap = await this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}

export const syncEngine = new SyncEngine();

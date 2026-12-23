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

export type SyncTransportHandler = (item: SyncOutboxItem) => Promise<{
  ok: boolean;
  errorCode?: 'unauthenticated' | 'permission-denied' | 'conflict' | 'transient';
  errorMessage?: string;
}>;

export function computeBackoffMs(retryCount: number, rng: () => number = Math.random): number {
  const exp = Math.min(
    SYNC_LIMITS.MAX_BACKOFF_MS,
    SYNC_LIMITS.INITIAL_BACKOFF_MS * Math.pow(2, Math.max(0, retryCount - 1)),
  );
  const jitter = Math.floor(rng() * Math.min(1_000, exp * 0.25));
  return Math.min(SYNC_LIMITS.MAX_BACKOFF_MS, exp + jitter);
}

/**
 * Porównuje znaczniki serverUpdatedAt (nie ślepy zegar klienta).
 * Zwraca true, gdy zapis zdalny jest nowszy od bazy lokalnej i nastąpił konflikt.
 */
export function hasServerTimestampConflict(
  localBaseServerUpdatedAt: number | null,
  remoteServerUpdatedAt: number | null,
): boolean {
  if (localBaseServerUpdatedAt === null || remoteServerUpdatedAt === null) {
    return false;
  }
  return remoteServerUpdatedAt > localBaseServerUpdatedAt;
}

/**
 * Sprawdza barierę CLEAR_COLLECTION dla danej kolekcji — blokuje wysyłkę nowszych
 * operacji UPSERT/DELETE tej samej kolekcji do czasu zakończenia/anulowania czyszczenia.
 */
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

/**
 * Rozstrzyga konflikt serverUpdatedAt.
 * Przy blokadzie palety (activeDispatchId) blokuje wybór KEEP_LOCAL i wymusza odświeżenie.
 */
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
  if (choice === 'ACCEPT_SERVER') {
    return { allowed: true, effectiveChoice: 'ACCEPT_SERVER' };
  }
  const base =
    conflict.localPayload && typeof conflict.localPayload === 'object'
      ? { ...(conflict.localPayload as Record<string, unknown>) }
      : {};
  // Przeniesienie aktualnego serverUpdatedAt przerywa pętlę konfliktów przy ponownym zapisie.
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

  configure(options: {
    transport: SyncTransportHandler;
    onAuthRefreshRequested?: () => Promise<boolean>;
  }): void {
    this.transport = options.transport;
    this.onAuthRefreshRequested = options.onAuthRefreshRequested;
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
    const item: SyncOutboxItem = {
      clientOpId:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      entityType,
      entityKey,
      opType,
      payload,
      schemaVersion: SCHEMA_VERSION,
      status: SyncItemStatus.PENDING,
      retryCount: 0,
      nextRetryAt: Date.now(),
      lastError: null,
      createdAt: Date.now(),
    };

    try {
      const id = await kapiDb.syncOutbox.add(item);
      this.quotaExceeded = false;
      item.id = id;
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
      const now = Date.now();
      const allItems = await kapiDb.syncOutbox.orderBy('createdAt').toArray();

      for (const item of allItems) {
        if (item.id === undefined) continue;
        if (item.status === SyncItemStatus.DEAD_LETTER) continue;
        if (item.nextRetryAt > now) continue;
        if (isBlockedByClearBarrier(item, allItems)) continue;

        await kapiDb.syncOutbox.update(item.id, { status: SyncItemStatus.IN_FLIGHT });
        const result = await this.transport(item);

        if (result.ok) {
          await kapiDb.syncOutbox.delete(item.id);
          this.lastSyncAt = Date.now();
          continue;
        }

        if (result.errorCode === 'unauthenticated' || result.errorCode === 'permission-denied') {
          // Zatrzymaj pętlę bez spalania retryCount i odśwież token
          this.pausedForAuth = true;
          await kapiDb.syncOutbox.update(item.id, {
            status: SyncItemStatus.PENDING,
            lastError: result.errorMessage ?? 'Wymagane odświeżenie sesji.',
          });
          if (this.onAuthRefreshRequested) {
            const refreshed = await this.onAuthRefreshRequested();
            if (refreshed) {
              this.pausedForAuth = false;
            }
          }
          break;
        }

        const nextRetryCount = item.retryCount + 1;
        const isDead = nextRetryCount >= SYNC_LIMITS.MAX_RETRIES;
        await kapiDb.syncOutbox.update(item.id, {
          status: isDead ? SyncItemStatus.DEAD_LETTER : SyncItemStatus.FAILED,
          retryCount: nextRetryCount,
          nextRetryAt: isDead ? Number.MAX_SAFE_INTEGER : Date.now() + computeBackoffMs(nextRetryCount),
          lastError: result.errorMessage ?? 'Błąd wysyłki zmian — ponowię automatycznie.',
        });
        // Brak Head-of-Line Blocking: idziemy dalej do niezależnych operacji!
      }
    } catch (err) {
      safeLog('warn', 'Przerwano cykl synchronizacji', err);
    } finally {
      this.isFlushing = false;
      this.scheduleNextRetry();
      await this.emitSnapshot();
    }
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
    if (!resolution.allowed) {
      return { ok: false, error: resolution.reason };
    }
    this.conflicts.delete(conflictId);
    if (resolution.effectiveChoice === 'KEEP_LOCAL' && resolution.nextLocalPayload) {
      await this.enqueue(
        conflict.entityType,
        conflict.entityKey,
        SyncOpType.UPSERT,
        resolution.nextLocalPayload,
      );
    }
    await this.emitSnapshot();
    return { ok: true };
  }

  resumeAfterAuth(): void {
    this.pausedForAuth = false;
    void this.flush();
  }

  private scheduleNextRetry(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pausedForAuth) return;
    void kapiDb.syncOutbox
      .where('status')
      .anyOf(SyncItemStatus.PENDING, SyncItemStatus.FAILED)
      .toArray()
      .then((pending) => {
        if (pending.length === 0) return;
        const earliest = Math.min(...pending.map((p) => p.nextRetryAt));
        const delay = Math.max(500, Math.min(SYNC_LIMITS.MAX_BACKOFF_MS, earliest - Date.now()));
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

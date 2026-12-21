import { isQuotaExceededError, QUOTA_EXCEEDED_MESSAGE_PL } from '../db/kapiDb';

export interface StorageQuotaStatus {
  usageMb: string | null;
  quotaMb: string | null;
  usagePercent: number | null;
  persisted: boolean | null;
  lastError: string | null;
  lastErrorAt: number | null;
}

let lastRecordedError: { message: string; at: number } | null = null;
let persistAttempted = false;

export function recordStorageError(err: unknown): string {
  const msg = isQuotaExceededError(err)
    ? QUOTA_EXCEEDED_MESSAGE_PL
    : err instanceof Error
      ? err.message
      : 'Błąd zapisu w pamięci lokalnej IndexedDB.';
  lastRecordedError = { message: msg, at: Date.now() };
  return msg;
}

export function getLastStorageError(): { message: string; at: number } | null {
  return lastRecordedError;
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function ensurePersistentStorageOnBoot(): Promise<boolean | null> {
  if (persistAttempted) return null;
  persistAttempted = true;
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return null;
  }
  try {
    const already = typeof navigator.storage.persisted === 'function'
      ? await navigator.storage.persisted()
      : false;
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

export async function readStorageQuotaStatus(): Promise<StorageQuotaStatus> {
  let usageMb: string | null = null;
  let quotaMb: string | null = null;
  let usagePercent: number | null = null;
  let persisted: boolean | null = null;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') usageMb = (est.usage / (1024 * 1024)).toFixed(2);
      if (typeof est.quota === 'number') quotaMb = (est.quota / (1024 * 1024)).toFixed(0);
      if (typeof est.usage === 'number' && typeof est.quota === 'number' && est.quota > 0) {
        usagePercent = Math.round((est.usage / est.quota) * 100);
      }
    } catch {
      // ignore
    }
    try {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
    } catch {
      persisted = null;
    }
  }

  return {
    usageMb,
    quotaMb,
    usagePercent,
    persisted,
    lastError: lastRecordedError?.message ?? null,
    lastErrorAt: lastRecordedError?.at ?? null,
  };
}

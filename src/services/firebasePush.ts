import { deleteDoc, doc, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { COLLECTIONS } from '../config/constants';
import { getFirebaseBundle } from '../config/firebase';
import { SyncOpType, type SyncConflictRecord, type SyncOutboxItem } from '../types/sync';
import { buildFirestoreErrorInfo, OperationType } from '../utils/firestoreErrors';
import { safeLog } from '../config/env';
import { clearCollectionRemote } from './firebasePagination';
import { pushPackageWithTransaction } from './packageFirebaseSync';

const FORBIDDEN_AUDIT_PII_KEYS = ['email', 'phone', 'pesel', 'driverName', 'notes'] as const;

const IMMUTABLE_LOG_COLLECTIONS: ReadonlySet<string> = new Set([
  COLLECTIONS.AUDIT_LOGS,
  COLLECTIONS.GATE_AUDIT,
  COLLECTIONS.GATE_DISPATCH_REOPEN_HISTORY,
]);

/**
 * Mapuje Timestamp, liczbę ms, ciąg ISO lub null/undefined na liczbę ms (lub null).
 */
export function toMillis(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === 'object' && typeof (value as Timestamp).toMillis === 'function') {
    const ms = (value as Timestamp).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'object' && typeof (value as { seconds?: unknown }).seconds === 'number') {
    return (value as { seconds: number }).seconds * 1000;
  }
  return null;
}

export function stripAuditPiiKeys(payload: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = { ...payload };
  for (const key of FORBIDDEN_AUDIT_PII_KEYS) {
    if (key in clean) {
      delete clean[key];
    }
  }
  return clean;
}

export function normalizeRetentionFieldForFirestore(
  entityType: string,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  if (entityType !== COLLECTIONS.GATE_DRIVERS && entityType !== COLLECTIONS.GATE_PHOTOS) {
    return payload;
  }
  if (!('retentionExpiresAt' in payload)) return payload;
  const raw = payload.retentionExpiresAt;
  if (raw === null || raw === undefined) {
    return { ...payload, retentionExpiresAt: null };
  }
  const ms = toMillis(raw);
  if (ms === null) {
    return { ...payload, retentionExpiresAt: null };
  }
  return { ...payload, retentionExpiresAt: Timestamp.fromMillis(ms) };
}

export async function pushFirebaseOutboxItem(item: SyncOutboxItem): Promise<{
  ok: boolean;
  errorCode?: 'unauthenticated' | 'permission-denied' | 'conflict' | 'transient';
  errorMessage?: string;
  conflict?: SyncConflictRecord;
}> {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) {
    return { ok: false, errorCode: 'unauthenticated', errorMessage: 'Brak aktywnej sesji.' };
  }
  const uid = bundle.auth.currentUser.uid;
  try {
    if (item.opType === SyncOpType.UPSERT) {
      const ref = doc(bundle.db, item.entityType, item.entityKey);
      const rawPayload = (item.payload ?? {}) as Record<string, unknown>;

      if (IMMUTABLE_LOG_COLLECTIONS.has(item.entityType)) {
        const cleanLog = stripAuditPiiKeys(rawPayload);
        await setDoc(ref, {
          ...cleanLog,
          actorUid: uid,
          updatedByUid: uid,
          createdAt: serverTimestamp(),
          serverUpdatedAt: serverTimestamp(),
        });
        return { ok: true };
      }

      if (item.entityType === COLLECTIONS.PACKAGES) {
        return await pushPackageWithTransaction(bundle.db, item.entityKey, rawPayload, uid);
      }

      const withRetention = normalizeRetentionFieldForFirestore(item.entityType, rawPayload);
      await setDoc(
        ref,
        {
          ...withRetention,
          updatedByUid: uid,
          serverUpdatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      return { ok: true };
    }
    if (item.opType === SyncOpType.DELETE) {
      const ref = doc(bundle.db, item.entityType, item.entityKey);
      await deleteDoc(ref);
      return { ok: true };
    }
    if (item.opType === SyncOpType.CLEAR_COLLECTION) {
      const clearedAtMs =
        toMillis((item.payload as { clearedAt?: unknown } | undefined)?.clearedAt) ?? item.createdAt;
      const res = await clearCollectionRemote(bundle.db, item.entityType, clearedAtMs);
      if (!res.ok) {
        return {
          ok: false,
          errorCode: res.errorCode ?? 'transient',
          errorMessage: res.errorMessage ?? 'Błąd czyszczenia kolekcji w chmurze.',
        };
      }
      return { ok: true };
    }
    return { ok: false, errorCode: 'transient', errorMessage: `Nieobsługiwany typ operacji: ${String(item.opType)}` };
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    const op = item.opType === SyncOpType.DELETE ? OperationType.DELETE : OperationType.WRITE;
    const info = buildFirestoreErrorInfo(err, op, `${item.entityType}/${item.entityKey}`);
    safeLog('warn', 'Błąd synchronizacji Firestore', info);
    if (code === 'unauthenticated' || code === 'permission-denied') {
      return { ok: false, errorCode: code, errorMessage: 'Brak uprawnień — odświeżam sesję.' };
    }
    return {
      ok: false,
      errorCode: 'transient',
      errorMessage: 'Chwilowy problem z połączeniem.',
    };
  }
}

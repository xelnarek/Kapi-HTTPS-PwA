import {
  collection,
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { COLLECTIONS, SYNC_LIMITS } from '../config/constants';
import { safeLog } from '../config/env';
import type { GateDelivery, GateUnit } from '../types/gate';
import type { AtypicalRecord, PackageRecord } from '../types/packages';

export interface ClearCollectionResult {
  ok: boolean;
  deletedCount: number;
  skippedNewerCount: number;
  errorCode?: 'unauthenticated' | 'permission-denied' | 'transient';
  errorMessage?: string;
}

export interface ClearPageExecutor {
  fetchPage: (cursorId: string | null, pageSize: number) => Promise<
    Array<{
      id: string;
      updatedAtMs: number | null;
      deleteRef: () => Promise<void> | void;
    }>
  >;
  commitBatch?: (refs: Array<() => Promise<void> | void>, ids: string[]) => Promise<void>;
}

const MAX_DELETE_BATCH_SIZE = 200;

/**
 * Uniwersalna bezpieczna procedura czyszczenia kolekcji stronami z barierą czasową (updatedAt <= clearedAtMs).
 * Chroni nowsze wpisy powstałe po zainicowaniu czyszczenia przed przypadkowym usunięciem.
 */
export async function executePagedCollectionClear(
  executor: ClearPageExecutor,
  clearedAtMs: number,
  pageSize = MAX_DELETE_BATCH_SIZE,
): Promise<ClearCollectionResult> {
  let cursorId: string | null = null;
  let deletedCount = 0;
  let skippedNewerCount = 0;
  let guardPages = 0;

  while (guardPages < 500) {
    guardPages += 1;
    const docs = await executor.fetchPage(cursorId, pageSize);
    if (docs.length === 0) break;

    const toDelete = docs.filter((entry) => {
      if (clearedAtMs > 0 && entry.updatedAtMs !== null && entry.updatedAtMs > clearedAtMs) {
        skippedNewerCount += 1;
        return false;
      }
      return true;
    });

    if (toDelete.length > 0) {
      if (executor.commitBatch) {
        await executor.commitBatch(
          toDelete.map((d) => d.deleteRef),
          toDelete.map((d) => d.id),
        );
      } else {
        for (const item of toDelete) {
          await item.deleteRef();
        }
      }
      deletedCount += toDelete.length;
    }

    const nextCursor = docs[docs.length - 1].id;
    if (docs.length < pageSize || nextCursor === cursorId) {
      break;
    }
    cursorId = nextCursor;
  }

  return { ok: true, deletedCount, skippedNewerCount };
}

function parseTimestampMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    const ms = (value as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export async function clearCollectionRemote(
  db: Firestore,
  collectionName: string,
  clearedAtMs: number,
): Promise<ClearCollectionResult> {
  const colRef = collection(db, collectionName);
  const snapshotsById = new Map<string, QueryDocumentSnapshot<DocumentData>>();

  try {
    return await executePagedCollectionClear(
      {
        fetchPage: async (cursorId, pageSize) => {
          const prevSnap = cursorId ? snapshotsById.get(cursorId) : undefined;
          const constraints: QueryConstraint[] = prevSnap
            ? [orderBy(documentId()), startAfter(prevSnap), limit(pageSize)]
            : [orderBy(documentId()), limit(pageSize)];
          const snap = await getDocs(query(colRef, ...constraints));
          return snap.docs.map((docSnap) => {
            snapshotsById.set(docSnap.id, docSnap);
            const data = docSnap.data() as Record<string, unknown>;
            const updatedAtMs = parseTimestampMs(data.updatedAt) ?? parseTimestampMs(data.serverUpdatedAt);
            return {
              id: docSnap.id,
              updatedAtMs,
              deleteRef: () => undefined,
            };
          });
        },
        commitBatch: async (_refs, ids) => {
          const batch = writeBatch(db);
          for (const id of ids) {
            const docSnap = snapshotsById.get(id);
            if (docSnap) batch.delete(docSnap.ref);
          }
          await batch.commit();
        },
      },
      clearedAtMs,
    );
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    safeLog('warn', `Błąd czyszczenia kolekcji ${collectionName}`, err);
    if (code === 'unauthenticated' || code === 'permission-denied') {
      return {
        ok: false,
        deletedCount: 0,
        skippedNewerCount: 0,
        errorCode: code,
        errorMessage: 'Brak uprawnień do wyczyszczenia kolekcji na serwerze.',
      };
    }
    return {
      ok: false,
      deletedCount: 0,
      skippedNewerCount: 0,
      errorCode: 'transient',
      errorMessage: 'Błąd sieci podczas czyszczenia kolekcji w chmurze.',
    };
  }
}

export async function fetchPackagesPage(
  db: Firestore,
  opts: { status?: 'WYDANE'; afterUpdatedAt: number | null; pageSize?: number },
): Promise<PackageRecord[]> {
  const colRef = collection(db, COLLECTIONS.PACKAGES);
  const pageLimit = opts.pageSize ?? SYNC_LIMITS.FIRESTORE_PAGE_LIMIT;
  const constraints: QueryConstraint[] = opts.status
    ? [where('status', '==', opts.status), orderBy('updatedAt', 'desc')]
    : [where('isDemoOrTest', '==', false), orderBy('updatedAt', 'desc')];
  if (opts.afterUpdatedAt !== null) {
    constraints.push(startAfter(opts.afterUpdatedAt));
  }
  constraints.push(limit(pageLimit));
  const snap = await getDocs(query(colRef, ...constraints));
  return snap.docs.map((d) => ({
    ...(d.data() as PackageRecord),
    id: d.id,
    serverUpdatedAt: parseTimestampMs(d.data().serverUpdatedAt),
  }));
}

export async function fetchAtypicalRecordsPage(
  db: Firestore,
  afterUpdatedAt: number | null,
): Promise<AtypicalRecord[]> {
  const colRef = collection(db, COLLECTIONS.ATYPICAL_RECORDS);
  const constraints: QueryConstraint[] = [orderBy('updatedAt', 'desc')];
  if (afterUpdatedAt !== null) constraints.push(startAfter(afterUpdatedAt));
  constraints.push(limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT));
  const snap = await getDocs(query(colRef, ...constraints));
  return snap.docs.map((d) => ({
    ...(d.data() as AtypicalRecord),
    id: d.id,
    serverUpdatedAt: parseTimestampMs(d.data().serverUpdatedAt),
  }));
}

export async function fetchGateDeliveriesPage(
  db: Firestore,
  afterUpdatedAt: number | null,
): Promise<GateDelivery[]> {
  const colRef = collection(db, COLLECTIONS.GATE_DELIVERIES);
  const constraints: QueryConstraint[] = [where('isDemoOrTest', '==', false), orderBy('updatedAt', 'desc')];
  if (afterUpdatedAt !== null) constraints.push(startAfter(afterUpdatedAt));
  constraints.push(limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT));
  const snap = await getDocs(query(colRef, ...constraints));
  return snap.docs.map((d) => ({
    ...(d.data() as GateDelivery),
    id: d.id,
    serverUpdatedAt: parseTimestampMs(d.data().serverUpdatedAt),
  }));
}

export async function fetchGateUnitsPage(
  db: Firestore,
  afterUpdatedAt: number | null,
): Promise<GateUnit[]> {
  const colRef = collection(db, COLLECTIONS.GATE_UNITS);
  const constraints: QueryConstraint[] = [where('isDemoOrTest', '==', false), orderBy('updatedAt', 'desc')];
  if (afterUpdatedAt !== null) constraints.push(startAfter(afterUpdatedAt));
  constraints.push(limit(SYNC_LIMITS.FIRESTORE_PAGE_LIMIT));
  const snap = await getDocs(query(colRef, ...constraints));
  return snap.docs.map((d) => ({
    ...(d.data() as GateUnit),
    id: d.id,
    serverUpdatedAt: parseTimestampMs(d.data().serverUpdatedAt),
  }));
}

import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { COLLECTIONS } from '../../../config/constants';
import { getFirebaseBundle } from '../../../config/firebase';
import { kapiDb } from '../../../db/kapiDb';
import { toMillis } from '../../../services/firebasePush';
import {
  appendLogPage,
  type LogSourceKey,
  type LogStreamState,
  type UnifiedLogEntry,
} from './logStreamWatermark';

export const LOG_PAGE_SIZE = 25;

const SOURCE_LABELS: Record<LogSourceKey, string> = {
  PACZKI: 'Paczki',
  GATE: 'Gate',
  REOPEN: 'Otwarcia wydań',
  ADMIN: 'Administracja',
};

export function getLogSourceLabel(source: LogSourceKey): string {
  return SOURCE_LABELS[source];
}

function mapDocToUnified(source: LogSourceKey, docId: string, data: Record<string, unknown>): UnifiedLogEntry {
  const ts = toMillis(data.createdAt) ?? toMillis(data.serverUpdatedAt) ?? 0;
  if (source === 'PACZKI') {
    return {
      id: docId,
      source,
      action: String(data.action ?? 'OPERACJA'),
      entityKey: String(data.entityKey ?? ''),
      summary: String(data.summary ?? ''),
      timestampMs: ts,
      actorLabel: String(data.operatorName ?? data.actorUid ?? data.updatedByUid ?? 'Operator'),
    };
  }
  if (source === 'GATE') {
    return {
      id: docId,
      source,
      action: String(data.action ?? 'GATE'),
      entityKey: String(data.entityId ?? data.deliveryId ?? ''),
      summary: String(data.summary ?? ''),
      timestampMs: ts,
      actorLabel: String(data.actorUid ?? data.updatedByUid ?? 'Operator'),
    };
  }
  if (source === 'ADMIN') {
    return {
      id: docId,
      source,
      action: String(data.action ?? 'ADMIN_ACTION'),
      entityKey: String(data.entityKey ?? data.targetUid ?? ''),
      summary: String(data.summary ?? ''),
      timestampMs: ts,
      actorLabel: String(data.operatorName ?? data.actorUid ?? data.updatedByUid ?? 'Administrator'),
    };
  }
  return {
    id: docId,
    source,
    action: 'REOPEN_DISPATCH',
    entityKey: String(data.dispatchId ?? ''),
    summary: `Ponowne otwarcie wydania — ${String(data.reason ?? '')}`,
    timestampMs: ts,
    actorLabel: String(data.actorUid ?? 'Kierownik'),
  };
}

export async function fetchLogStreamPage(
  source: LogSourceKey,
  prev: LogStreamState<unknown>,
  mode: 'MOCK' | 'FIREBASE',
  pageSize: number = LOG_PAGE_SIZE,
): Promise<LogStreamState<unknown>> {
  try {
    if (mode === 'MOCK') {
      const offset = typeof prev.cursor === 'number' ? prev.cursor : 0;
      const rows =
        source === 'PACZKI'
          ? await kapiDb.auditLogs.orderBy('createdAt').reverse().offset(offset).limit(pageSize + 1).toArray()
          : source === 'GATE'
            ? await kapiDb.gateAudit.orderBy('createdAt').reverse().offset(offset).limit(pageSize + 1).toArray()
            : await kapiDb.gateDispatchReopenHistory.orderBy('createdAt').reverse().offset(offset).limit(pageSize + 1).toArray();

      const hasMore = rows.length > pageSize;
      const pageRows = hasMore ? rows.slice(0, pageSize) : rows;
      const entries = pageRows.map((row) =>
        mapDocToUnified(source, row.id, row as unknown as Record<string, unknown>),
      );
      return appendLogPage(prev, entries, offset + pageRows.length, hasMore);
    }

    const bundle = getFirebaseBundle();
    if (!bundle || !bundle.auth.currentUser) {
      return { ...prev, error: 'Brak aktywnej sesji chmurowej.' };
    }
    const colName =
      source === 'PACZKI'
        ? COLLECTIONS.AUDIT_LOGS
        : source === 'GATE'
          ? COLLECTIONS.GATE_AUDIT
          : source === 'ADMIN'
            ? COLLECTIONS.USER_ADMIN_LOGS
            : COLLECTIONS.GATE_DISPATCH_REOPEN_HISTORY;

    const colRef = collection(bundle.db, colName);
    const cursorSnap = prev.cursor as QueryDocumentSnapshot | null;
    const q = cursorSnap
      ? query(colRef, orderBy('createdAt', 'desc'), startAfter(cursorSnap), limit(pageSize + 1))
      : query(colRef, orderBy('createdAt', 'desc'), limit(pageSize + 1));

    const snap = await getDocs(q);
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const entries = pageDocs.map((d) =>
      mapDocToUnified(source, d.id, d.data() as Record<string, unknown>),
    );
    const nextCursor = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : prev.cursor;
    return appendLogPage(prev, entries, nextCursor, hasMore);
  } catch {
    return {
      ...prev,
      error: `Część logów niedostępna: ${SOURCE_LABELS[source]}`,
    };
  }
}

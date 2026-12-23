import type { QueryDocumentSnapshot, QuerySnapshot } from 'firebase/firestore';
import { toMillis } from './firebasePush';

export interface SnapshotChangeBucket<T extends { id: string }> {
  removedIds: string[];
  upserts: T[];
  hasChanges: boolean;
}

/**
 * Ekstrahuje z QuerySnapshot tylko zmienione dokumenty (dodane/zmodyfikowane/usunięte)
 * przez docChanges(), pomijając klucze czekające w lokalnej kolejce offline.
 * Znacząco zmniejsza liczbę zapisów do IndexedDB przy dużych kolekcjach.
 */
export function partitionSnapshotChanges<T extends { id: string }>(
  snap: QuerySnapshot,
  pendingKeys: ReadonlySet<string>,
  mapDoc?: (docSnap: QueryDocumentSnapshot) => T,
): SnapshotChangeBucket<T> {
  const removedIds: string[] = [];
  const upserts: T[] = [];
  const changes = snap.docChanges();

  for (const change of changes) {
    const id = change.doc.id;
    if (pendingKeys.has(id)) continue;
    if (change.type === 'removed') {
      removedIds.push(id);
      continue;
    }
    const item = mapDoc
      ? mapDoc(change.doc)
      : ({
          ...(change.doc.data() as Record<string, unknown>),
          id,
          serverUpdatedAt: toMillis(change.doc.data().serverUpdatedAt),
        } as unknown as T);
    upserts.push(item);
  }

  return {
    removedIds,
    upserts,
    hasChanges: removedIds.length > 0 || upserts.length > 0,
  };
}

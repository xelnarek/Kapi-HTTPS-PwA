import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { COLLECTIONS } from '../config/constants';
import { safeLog } from '../config/env';
import { getFirebaseBundle } from '../config/firebase';
import { UserRole } from '../config/roles';
import { toMillis } from './firebasePush';
import { buildFirestoreErrorInfo, OperationType } from '../utils/firestoreErrors';
import {
  buildActiveUserDocId,
  createActiveUserRecord,
  getOrCreateInstallationId,
  type ActiveUserPresenceRecord,
} from '../utils/installationIdentity';

const PRESENCE_HEARTBEAT_MS = 60_000;
const ONLINE_WINDOW_MS = 3 * 60_000;

export interface ActivePresenceEntry extends ActiveUserPresenceRecord {
  docId: string;
  isOnline: boolean;
}

function getInitialsSafe(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'OP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export async function upsertOwnPresence(
  uid: string,
  role: UserRole,
  displayName: string,
): Promise<void> {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser || bundle.auth.currentUser.uid !== uid) return;

  const installationId = getOrCreateInstallationId();
  const docId = buildActiveUserDocId(uid, installationId);
  const record = createActiveUserRecord({
    uid,
    role,
    initials: getInitialsSafe(displayName),
    installationId,
  });

  try {
    await setDoc(doc(bundle.db, COLLECTIONS.ACTIVE_USERS, docId), {
      ownerUid: record.ownerUid,
      installationId: record.installationId,
      role: record.role,
      initials: record.initials,
      deviceLabel: record.deviceLabel,
      lastActiveAt: record.lastActiveAt,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      updatedByUid: uid,
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (err) {
    safeLog(
      'warn',
      'Nie udało się zaktualizować obecności urządzenia',
      buildFirestoreErrorInfo(err, OperationType.WRITE, `${COLLECTIONS.ACTIVE_USERS}/${docId}`),
    );
  }
}

export async function removeOwnPresence(uid: string): Promise<void> {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) return;
  const docId = buildActiveUserDocId(uid, getOrCreateInstallationId());
  try {
    await deleteDoc(doc(bundle.db, COLLECTIONS.ACTIVE_USERS, docId));
  } catch {
    // ignoruj brak dokumentu przy wylogowaniu
  }
}

export function startActivePresenceHeartbeat(
  uid: string,
  role: UserRole,
  displayName: string,
): () => void {
  void upsertOwnPresence(uid, role, displayName);

  const onVisibility = () => {
    if (!document.hidden) {
      void upsertOwnPresence(uid, role, displayName);
    }
  };
  const onOnline = () => {
    void upsertOwnPresence(uid, role, displayName);
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);

  const timer = window.setInterval(() => {
    if (!document.hidden) {
      void upsertOwnPresence(uid, role, displayName);
    }
  }, PRESENCE_HEARTBEAT_MS);

  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', onOnline);
    window.clearInterval(timer);
  };
}

export function subscribeActiveUsersFirebase(
  onUpdate: (entries: ActivePresenceEntry[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) {
    onUpdate([]);
    return () => undefined;
  }

  const q = query(
    collection(bundle.db, COLLECTIONS.ACTIVE_USERS),
    orderBy('lastActiveAt', 'desc'),
    limit(50),
  );

  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const entries: ActivePresenceEntry[] = snap.docs.map((d) => {
        const data = d.data();
        const lastActiveAt = toMillis(data.lastActiveAt) ?? toMillis(data.serverUpdatedAt) ?? 0;
        return {
          docId: d.id,
          ownerUid: String(data.ownerUid ?? ''),
          installationId: String(data.installationId ?? ''),
          role: String(data.role ?? UserRole.WAREHOUSE),
          initials: String(data.initials ?? 'OP'),
          deviceLabel: String(data.deviceLabel ?? 'Przeglądarka WMS'),
          lastActiveAt,
          createdAt: toMillis(data.createdAt) ?? lastActiveAt,
          updatedAt: toMillis(data.updatedAt) ?? lastActiveAt,
          isOnline: now - lastActiveAt <= ONLINE_WINDOW_MS,
        };
      });
      onUpdate(entries);
    },
    (err) => {
      safeLog(
        'warn',
        'Błąd subskrypcji aktywnych użytkowników',
        buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.ACTIVE_USERS),
      );
      onError?.(err);
    },
  );
}

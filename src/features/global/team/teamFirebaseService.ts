import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { COLLECTIONS, SCHEMA_VERSION } from '../../../config/constants';
import { safeLog } from '../../../config/env';
import { getFirebaseBundle } from '../../../config/firebase';
import { UserRole } from '../../../config/roles';
import { toMillis } from '../../../services/firebasePush';
import { buildFirestoreErrorInfo, OperationType } from '../../../utils/firestoreErrors';
import type { TeamMember } from './teamGuards';

export interface AccessRequestEntry {
  uid: string;
  email: string;
  displayName: string;
  requestedRole: UserRole;
  isAnonymous?: boolean;
  updatedAt: number;
}

function parseRole(raw: unknown): UserRole {
  const s = String(raw ?? '');
  return Object.values(UserRole).includes(s as UserRole) ? (s as UserRole) : UserRole.WAREHOUSE;
}

function mergeMembersFromMaps(
  authDocs: Array<{ id: string; data: Record<string, unknown> }>,
  roleDocs: Array<{ id: string; data: Record<string, unknown> }>,
): TeamMember[] {
  const roleMap = new Map<string, { role: UserRole; enabled?: boolean; updatedAt?: number; updatedByUid?: string }>();
  for (const d of roleDocs) {
    roleMap.set(d.id, {
      role: parseRole(d.data.role),
      enabled: typeof d.data.enabled === 'boolean' ? d.data.enabled : undefined,
      updatedAt: toMillis(d.data.updatedAt) ?? toMillis(d.data.serverUpdatedAt) ?? 0,
      updatedByUid: String(d.data.updatedByUid ?? ''),
    });
  }

  const members: TeamMember[] = [];
  const seen = new Set<string>();
  for (const d of authDocs) {
    const roleInfo = roleMap.get(d.id);
    const fallbackRole = parseRole(d.data.role);
    members.push({
      uid: d.id,
      displayName: String(d.data.displayName ?? 'Operator'),
      role: roleInfo?.role ?? fallbackRole,
      enabled: roleInfo?.enabled ?? (d.data.enabled !== false),
      updatedAt: roleInfo?.updatedAt ?? toMillis(d.data.updatedAt) ?? toMillis(d.data.serverUpdatedAt) ?? 0,
      updatedByUid: roleInfo?.updatedByUid || String(d.data.updatedByUid ?? ''),
    });
    seen.add(d.id);
  }

  for (const [uid, info] of roleMap.entries()) {
    if (seen.has(uid)) continue;
    members.push({
      uid,
      displayName: 'Operator',
      role: info.role,
      enabled: info.enabled !== false,
      updatedAt: info.updatedAt ?? 0,
      updatedByUid: info.updatedByUid ?? '',
    });
  }

  return members.sort((a, b) => a.displayName.localeCompare(b.displayName, 'pl'));
}

export async function loadTeamMembersFirebase(): Promise<TeamMember[]> {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) return [];

  const [authSnap, roleSnap] = await Promise.all([
    getDocs(collection(bundle.db, COLLECTIONS.AUTHORIZED_USERS)),
    getDocs(collection(bundle.db, COLLECTIONS.GATE_USER_ROLES)),
  ]);

  return mergeMembersFromMaps(
    authSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
    roleSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
  );
}

export function subscribeTeamMembersFirebase(
  onUpdate: (members: TeamMember[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) {
    return () => undefined;
  }

  let authDocs: Array<{ id: string; data: Record<string, unknown> }> = [];
  let roleDocs: Array<{ id: string; data: Record<string, unknown> }> = [];

  const emit = () => {
    onUpdate(mergeMembersFromMaps(authDocs, roleDocs));
  };

  const unsubAuth = onSnapshot(
    query(collection(bundle.db, COLLECTIONS.AUTHORIZED_USERS), limit(150)),
    (snap) => {
      authDocs = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
      emit();
    },
    (err) => {
      safeLog('warn', 'Błąd subskrypcji authorized_users', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.AUTHORIZED_USERS));
      onError?.(err);
    },
  );

  const unsubRole = onSnapshot(
    query(collection(bundle.db, COLLECTIONS.GATE_USER_ROLES), limit(150)),
    (snap) => {
      roleDocs = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
      emit();
    },
    (err) => {
      safeLog('warn', 'Błąd subskrypcji gate_user_roles', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.GATE_USER_ROLES));
      onError?.(err);
    },
  );

  return () => {
    unsubAuth();
    unsubRole();
  };
}

export function subscribeAccessRequestsFirebase(
  onUpdate: (requests: AccessRequestEntry[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) {
    return () => undefined;
  }

  return onSnapshot(
    query(collection(bundle.db, COLLECTIONS.ACCESS_REQUESTS), limit(50)),
    (snap) => {
      const list: AccessRequestEntry[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          uid: d.id,
          email: String(data.email ?? ''),
          displayName: String(data.displayName ?? (data.isAnonymous ? 'Gość (anonim)' : 'Operator')),
          requestedRole: parseRole(data.requestedRole),
          isAnonymous: Boolean(data.isAnonymous || !data.email),
          updatedAt: toMillis(data.updatedAt) ?? toMillis(data.serverUpdatedAt) ?? 0,
        };
      });
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      onUpdate(list);
    },
    (err) => {
      safeLog('warn', 'Błąd subskrypcji access_requests', buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTIONS.ACCESS_REQUESTS));
      onError?.(err);
    },
  );
}

export async function approveAccessRequestAtomic(
  req: AccessRequestEntry,
  role: UserRole,
): Promise<void> {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) {
    throw new Error('Brak aktywnej sesji chmurowej.');
  }
  const now = Date.now();
  const actorUid = bundle.auth.currentUser.uid;
  const batch = writeBatch(bundle.db);

  batch.set(doc(bundle.db, COLLECTIONS.AUTHORIZED_USERS, req.uid), {
    uid: req.uid,
    displayName: req.displayName || (req.email ? req.email.split('@')[0] : 'Gość (anonim)'),
    role,
    enabled: true,
    updatedAt: now,
    updatedByUid: actorUid,
    serverUpdatedAt: serverTimestamp(),
    schemaVersion: SCHEMA_VERSION,
  });

  batch.set(doc(bundle.db, COLLECTIONS.GATE_USER_ROLES, req.uid), {
    uid: req.uid,
    role,
    enabled: true,
    updatedAt: now,
    updatedByUid: actorUid,
    serverUpdatedAt: serverTimestamp(),
    schemaVersion: SCHEMA_VERSION,
  });

  batch.delete(doc(bundle.db, COLLECTIONS.ACCESS_REQUESTS, req.uid));
  await batch.commit();
}

export async function rejectAccessRequest(uid: string): Promise<void> {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) {
    throw new Error('Brak aktywnej sesji chmurowej.');
  }
  await deleteDoc(doc(bundle.db, COLLECTIONS.ACCESS_REQUESTS, uid));
}

/**
 * Zapisuje atomowo rolę i status enabled w OBU kolekcjach (gate_user_roles + authorized_users),
 * eliminując rozjazd uprawnień.
 */
export async function updateTeamMemberFirebaseAtomic(input: {
  target: TeamMember;
  nextRole: UserRole;
  nextEnabled: boolean;
  actorUid: string;
}): Promise<TeamMember> {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) {
    throw new Error('Brak aktywnej sesji chmurowej.');
  }
  const now = Date.now();
  const uid = bundle.auth.currentUser.uid;
  const batch = writeBatch(bundle.db);

  batch.set(
    doc(bundle.db, COLLECTIONS.GATE_USER_ROLES, input.target.uid),
    {
      uid: input.target.uid,
      role: input.nextRole,
      enabled: input.nextEnabled,
      updatedAt: now,
      updatedByUid: uid,
      serverUpdatedAt: serverTimestamp(),
      schemaVersion: SCHEMA_VERSION,
    },
    { merge: true },
  );

  batch.set(
    doc(bundle.db, COLLECTIONS.AUTHORIZED_USERS, input.target.uid),
    {
      uid: input.target.uid,
      displayName: input.target.displayName,
      role: input.nextRole,
      enabled: input.nextEnabled,
      updatedAt: now,
      updatedByUid: uid,
      serverUpdatedAt: serverTimestamp(),
      schemaVersion: SCHEMA_VERSION,
    },
    { merge: true },
  );

  await batch.commit();

  return {
    ...input.target,
    role: input.nextRole,
    enabled: input.nextEnabled,
    updatedAt: now,
    updatedByUid: uid,
  };
}

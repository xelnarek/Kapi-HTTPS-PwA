import {
  collection,
  doc,
  getDocs,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { COLLECTIONS, SCHEMA_VERSION } from '../../../config/constants';
import { getFirebaseBundle } from '../../../config/firebase';
import { UserRole } from '../../../config/roles';
import { toMillis } from '../../../services/firebasePush';
import type { TeamMember } from './teamGuards';

export async function loadTeamMembersFirebase(): Promise<TeamMember[]> {
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) return [];

  const [authSnap, roleSnap] = await Promise.all([
    getDocs(collection(bundle.db, COLLECTIONS.AUTHORIZED_USERS)),
    getDocs(collection(bundle.db, COLLECTIONS.GATE_USER_ROLES)),
  ]);

  const roleMap = new Map<string, { role: UserRole; enabled?: boolean; updatedAt?: number; updatedByUid?: string }>();
  for (const d of roleSnap.docs) {
    const data = d.data();
    const rawRole = String(data.role ?? '');
    const role = Object.values(UserRole).includes(rawRole as UserRole)
      ? (rawRole as UserRole)
      : UserRole.WAREHOUSE;
    roleMap.set(d.id, {
      role,
      enabled: typeof data.enabled === 'boolean' ? data.enabled : undefined,
      updatedAt: toMillis(data.updatedAt) ?? toMillis(data.serverUpdatedAt) ?? 0,
      updatedByUid: String(data.updatedByUid ?? ''),
    });
  }

  const members: TeamMember[] = [];
  const seen = new Set<string>();
  for (const d of authSnap.docs) {
    const data = d.data();
    const roleInfo = roleMap.get(d.id);
    const fallbackRole = Object.values(UserRole).includes(data.role as UserRole)
      ? (data.role as UserRole)
      : UserRole.WAREHOUSE;
    members.push({
      uid: d.id,
      displayName: String(data.displayName ?? 'Operator'),
      role: roleInfo?.role ?? fallbackRole,
      enabled: roleInfo?.enabled ?? (data.enabled !== false),
      updatedAt: roleInfo?.updatedAt ?? toMillis(data.updatedAt) ?? toMillis(data.serverUpdatedAt) ?? 0,
      updatedByUid: roleInfo?.updatedByUid || String(data.updatedByUid ?? ''),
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

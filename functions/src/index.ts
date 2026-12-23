import { timingSafeEqual } from 'node:crypto';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

const app = getApps()[0] ?? initializeApp();
const REGION = 'europe-west1';
const DATABASE_ID = defineString('FIRESTORE_DATABASE_ID', {
  default: 'ai-studio-kapikluskawms-46ec0d18-561c-48fb-a204-488fd1c619a9',
});
const BOOTSTRAP_KEY = defineSecret('WMS_BOOTSTRAP_KEY');
const IDENTITY_DOMAIN = 'users.kapikluska.app';
const VALID_ROLES = new Set(['ADMIN', 'MANAGER', 'OFFICE', 'WAREHOUSE']);
const SCHEMA_VERSION = 1;

function db() {
  return getFirestore(app, DATABASE_ID.value());
}

function normalizeUsername(value: unknown): string {
  if (typeof value !== 'string') throw new HttpsError('invalid-argument', 'Podaj login użytkownika.');
  const username = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,23}$/.test(username)) {
    throw new HttpsError('invalid-argument', 'Login musi mieć 3–24 znaki: litery bez polskich znaków, cyfry, kropkę, myślnik lub podkreślenie.');
  }
  return username;
}

function usernameEmail(username: string): string {
  return username + '@' + IDENTITY_DOMAIN;
}

function validateDisplayName(value: unknown): string {
  if (typeof value !== 'string') throw new HttpsError('invalid-argument', 'Podaj nazwę pracownika.');
  const name = value.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 80 || /[\u0000-\u001f]/.test(name)) {
    throw new HttpsError('invalid-argument', 'Nazwa pracownika musi mieć 2–80 znaków.');
  }
  return name;
}

function validatePassword(value: unknown): string {
  if (typeof value !== 'string' || value.length < 10 || value.length > 128) {
    throw new HttpsError('invalid-argument', 'Hasło musi mieć od 10 do 128 znaków.');
  }
  return value;
}

function validateRole(value: unknown): string {
  if (typeof value !== 'string' || !VALID_ROLES.has(value)) {
    throw new HttpsError('invalid-argument', 'Nieprawidłowa rola użytkownika.');
  }
  return value;
}

function secretMatches(provided: unknown, expected: string): boolean {
  if (typeof provided !== 'string' || !provided || !expected) return false;
  const left = Buffer.from(provided, 'utf8');
  const right = Buffer.from(expected, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

async function assertUsernameAvailable(username: string): Promise<void> {
  const database = db();
  const [authorized, roles] = await Promise.all([
    database.collection('authorized_users').where('username', '==', username).limit(1).get(),
    database.collection('gate_user_roles').where('username', '==', username).limit(1).get(),
  ]);
  if (!authorized.empty || !roles.empty) {
    throw new HttpsError('already-exists', 'Ten login był już używany. Wybierz inny, aby zachować jednoznaczną historię pracownika.');
  }
}

async function recordAdminAudit(input: { actorUid: string; action: string; targetUid: string; username: string; role?: string }): Promise<void> {
  try {
    const actor = await db().collection('authorized_users').doc(input.actorUid).get();
    await db().collection('user_admin_logs').add({
      action: input.action,
      entityType: 'wms_user',
      entityKey: input.username || input.targetUid,
      targetUid: input.targetUid,
      summary: input.role ? 'Konto ' + input.username + ': ' + input.action + ' (' + input.role + ').' : 'Konto ' + input.username + ': ' + input.action + '.',
      actorUid: input.actorUid,
      operatorName: String(actor.data()?.displayName ?? input.actorUid),
      updatedByUid: input.actorUid,
      createdAt: FieldValue.serverTimestamp(),
      serverUpdatedAt: FieldValue.serverTimestamp(),
    });
  } catch {
    // Audyt jest best effort; stan konta nie może zostać cofnięty przez błąd wpisu dziennika.
  }
}

async function assertAdmin(uid: string, token: { email_verified?: unknown }): Promise<void> {
  if (token.email_verified !== true) throw new HttpsError('unauthenticated', 'Wymagane jest zweryfikowane konto Firebase.');
  const database = db();
  const [authDoc, roleDoc] = await Promise.all([
    database.collection('authorized_users').doc(uid).get(),
    database.collection('gate_user_roles').doc(uid).get(),
  ]);
  const role = roleDoc.data()?.role ?? authDoc.data()?.role;
  const enabled = roleDoc.data()?.enabled ?? authDoc.data()?.enabled;
  if (!authDoc.exists || authDoc.data()?.enabled === false || enabled === false
      || authDoc.data()?.deletedAt || roleDoc.data()?.deletedAt || role !== 'ADMIN') {
    throw new HttpsError('permission-denied', 'Tylko aktywny Administrator może zarządzać kontami.');
  }
}

function activeAdminIds(roleDocs: { docs: Array<{ id: string; data: () => { enabled?: unknown } }> },
                        authDocs: { docs: Array<{ id: string; data: () => { enabled?: unknown } }> }): Set<string> {
  const status = new Map<string, boolean>();
  for (const item of roleDocs.docs) status.set(item.id, item.data().enabled !== false);
  for (const item of authDocs.docs) status.set(item.id, (status.get(item.id) ?? true) && item.data().enabled !== false);
  return new Set(Array.from(status.entries()).filter((entry) => entry[1]).map((entry) => entry[0]));
}

async function createIdentity(input: { username: string; displayName: string; password: string; role: string; createdByUid: string }) {
  const auth = getAuth(app);
  let createdUid: string | undefined;
  try {
    await assertUsernameAvailable(input.username);
    const user = await auth.createUser({
      email: usernameEmail(input.username),
      password: input.password,
      displayName: input.displayName,
      emailVerified: true,
      disabled: false,
    });
    createdUid = user.uid;
    await auth.setCustomUserClaims(user.uid, { warehouse: true, role: input.role });
    const database = db();
    const now = Date.now();
    const record = {
      uid: user.uid,
      username: input.username,
      displayName: input.displayName,
      role: input.role,
      enabled: true,
      updatedAt: now,
      updatedByUid: input.createdByUid,
      serverUpdatedAt: FieldValue.serverTimestamp(),
      schemaVersion: SCHEMA_VERSION,
    };
    const batch = database.batch();
    batch.set(database.collection('authorized_users').doc(user.uid), record);
    batch.set(database.collection('gate_user_roles').doc(user.uid), record);
    await batch.commit();
    return { uid: user.uid, username: input.username, displayName: input.displayName, role: input.role, enabled: true, updatedAt: now, updatedByUid: input.createdByUid };
  } catch (error) {
    if (createdUid) await auth.deleteUser(createdUid).catch(() => undefined);
    const code = (error as { code?: string }).code;
    if (code === 'auth/email-already-exists') throw new HttpsError('already-exists', 'Ten login jest już zajęty.');
    if (error instanceof HttpsError) throw error;
    throw new HttpsError('internal', 'Nie udało się utworzyć konta. Operacja została wycofana.');
  }
}

export const bootstrapWmsAdmin = onCall({ region: REGION, secrets: [BOOTSTRAP_KEY] }, async (request) => {
  if (!secretMatches(request.data?.bootstrapKey, BOOTSTRAP_KEY.value())) {
    throw new HttpsError('permission-denied', 'Nieprawidłowy jednorazowy klucz pierwszego uruchomienia.');
  }
  const username = normalizeUsername(request.data?.username);
  const displayName = validateDisplayName(request.data?.displayName);
  const password = validatePassword(request.data?.password);
  const auth = getAuth(app);
  let createdUid: string | undefined;
  try {
    await assertUsernameAvailable(username);
    const user = await auth.createUser({
      email: usernameEmail(username),
      password,
      displayName,
      emailVerified: true,
      disabled: false,
    });
    createdUid = user.uid;
    await auth.setCustomUserClaims(user.uid, { warehouse: true, role: 'ADMIN' });
    const database = db();
    const lockRef = database.collection('system_meta').doc('wms-admin-bootstrap');
    const authRef = database.collection('authorized_users').doc(user.uid);
    const roleRef = database.collection('gate_user_roles').doc(user.uid);
    await database.runTransaction(async (transaction) => {
      const lock = await transaction.get(lockRef);
      if (lock.exists) throw new HttpsError('failed-precondition', 'Administrator WMS jest już skonfigurowany.');
      const now = Date.now();
      const record = {
        uid: user.uid,
        username,
        displayName,
        role: 'ADMIN',
        enabled: true,
        updatedAt: now,
        updatedByUid: user.uid,
        serverUpdatedAt: FieldValue.serverTimestamp(),
        schemaVersion: SCHEMA_VERSION,
      };
      transaction.create(lockRef, { createdAt: FieldValue.serverTimestamp(), createdByUid: user.uid, bootstrapVersion: 1 });
      transaction.create(authRef, record);
      transaction.create(roleRef, record);
    });
    await recordAdminAudit({ actorUid: user.uid, action: 'BOOTSTRAP_ADMIN_CREATED', targetUid: user.uid, username, role: 'ADMIN' });
    return { ok: true, uid: user.uid, username, displayName, role: 'ADMIN' };
  } catch (error) {
    if (createdUid) await auth.deleteUser(createdUid).catch(() => undefined);
    if (error instanceof HttpsError) throw error;
    if ((error as { code?: string }).code === 'auth/email-already-exists') throw new HttpsError('already-exists', 'Ten login jest już zajęty.');
    throw new HttpsError('internal', 'Nie udało się utworzyć pierwszego Administratora.');
  }
});

export const approveWmsAccessRequest = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Zaloguj się.');
  await assertAdmin(request.auth.uid, request.auth.token);
  const targetUid = typeof request.data?.targetUid === 'string' ? request.data.targetUid.trim() : '';
  const role = validateRole(request.data?.role);
  if (!targetUid) throw new HttpsError('invalid-argument', 'Brak UID użytkownika.');
  const database = db();
  const requestRef = database.collection('access_requests').doc(targetUid);
  const requestSnap = await requestRef.get();
  if (!requestSnap.exists || requestSnap.data()?.status !== 'PENDING') {
    throw new HttpsError('not-found', 'Nie znaleziono oczekującej prośby o dostęp.');
  }
  const auth = getAuth(app);
  let firebaseUser;
  try {
    firebaseUser = await auth.getUser(targetUid);
  } catch {
    throw new HttpsError('not-found', 'Konto Firebase użytkownika już nie istnieje.');
  }
  const requestData = requestSnap.data() ?? {};
  const displayName = validateDisplayName(requestData.displayName || firebaseUser.displayName || 'Operator');
  const email = firebaseUser.email ?? '';
  const username = email.endsWith('@' + IDENTITY_DOMAIN) ? email.slice(0, -('@' + IDENTITY_DOMAIN).length) : '';
  const now = Date.now();
  const record = {
    uid: targetUid,
    username,
    displayName,
    role,
    enabled: true,
    updatedAt: now,
    updatedByUid: request.auth.uid,
    serverUpdatedAt: FieldValue.serverTimestamp(),
    schemaVersion: SCHEMA_VERSION,
  };
  const batch = database.batch();
  batch.set(database.collection('authorized_users').doc(targetUid), record);
  batch.set(database.collection('gate_user_roles').doc(targetUid), record);
  batch.delete(requestRef);
  await batch.commit();
  await auth.setCustomUserClaims(targetUid, { ...(firebaseUser.customClaims ?? {}), warehouse: true, role });
  await recordAdminAudit({ actorUid: request.auth.uid, action: 'ACCESS_REQUEST_APPROVED', targetUid, username: username || targetUid, role });
  return { ok: true, targetUid, role, enabled: true };
});

export const createWmsUser = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Zaloguj się.');
  await assertAdmin(request.auth.uid, request.auth.token);
  const username = normalizeUsername(request.data?.username);
  const displayName = validateDisplayName(request.data?.displayName);
  const password = validatePassword(request.data?.password);
  const role = validateRole(request.data?.role);
  const created = await createIdentity({ username, displayName, password, role, createdByUid: request.auth.uid });
  await recordAdminAudit({ actorUid: request.auth.uid, action: 'USER_CREATED', targetUid: created.uid, username, role });
  return created;
});

export const setWmsUserPassword = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Zaloguj się.');
  await assertAdmin(request.auth.uid, request.auth.token);
  const targetUid = typeof request.data?.targetUid === 'string' ? request.data.targetUid.trim() : '';
  const password = validatePassword(request.data?.password);
  if (!targetUid) throw new HttpsError('invalid-argument', 'Brak UID użytkownika.');
  const database = db();
  const authRef = database.collection('authorized_users').doc(targetUid);
  const roleRef = database.collection('gate_user_roles').doc(targetUid);
  const [authDoc, roleDoc] = await Promise.all([authRef.get(), roleRef.get()]);
  if ((!authDoc.exists && !roleDoc.exists) || authDoc.data()?.enabled === false || roleDoc.data()?.enabled === false ||
      authDoc.data()?.deletedAt || roleDoc.data()?.deletedAt) {
    throw new HttpsError('failed-precondition', 'Nie znaleziono aktywnego konta do zmiany hasła.');
  }
  const revokedAt = Math.floor(Date.now() / 1000);
  const patch = {
    sessionRevokedAt: revokedAt,
    updatedAt: Date.now(),
    updatedByUid: request.auth.uid,
    serverUpdatedAt: FieldValue.serverTimestamp(),
  };
  const batch = database.batch();
  batch.set(authRef, patch, { merge: true });
  batch.set(roleRef, patch, { merge: true });
  await batch.commit();
  try {
    await getAuth(app).updateUser(targetUid, { password });
    await getAuth(app).revokeRefreshTokens(targetUid);
  } catch {
    throw new HttpsError('internal', 'Sesje konta zostały unieważnione, ale zmiana hasła nie powiodła się. Spróbuj ponownie.');
  }
  await recordAdminAudit({ actorUid: request.auth.uid, action: 'USER_PASSWORD_CHANGED', targetUid, username: String(authDoc.data()?.username ?? targetUid) });
  return { ok: true, targetUid, refreshTokensRevoked: true };
});

export const setWmsUserRole = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Zaloguj się.');
  await assertAdmin(request.auth.uid, request.auth.token);
  const targetUid = typeof request.data?.targetUid === 'string' ? request.data.targetUid.trim() : '';
  const role = validateRole(request.data?.role);
  const enabled = request.data?.enabled;
  if (!targetUid || typeof enabled !== 'boolean') throw new HttpsError('invalid-argument', 'Nieprawidłowe parametry zmiany dostępu.');
  if (targetUid === request.auth.uid && (!enabled || role !== 'ADMIN')) {
    throw new HttpsError('failed-precondition', 'Nie możesz odebrać sobie uprawnień Administratora.');
  }
  const database = db();
  const roleRef = database.collection('gate_user_roles').doc(targetUid);
  const authRef = database.collection('authorized_users').doc(targetUid);
  const guardRef = database.collection('system_meta').doc('wms-admin-mutation-guard');
  let previousRole = 'WAREHOUSE';
  await database.runTransaction(async (transaction) => {
    const [guard, targetRole, targetAuth, roleAdmins, authAdmins] = await Promise.all([
      transaction.get(guardRef),
      transaction.get(roleRef),
      transaction.get(authRef),
      transaction.get(database.collection('gate_user_roles').where('role', '==', 'ADMIN').limit(200)),
      transaction.get(database.collection('authorized_users').where('role', '==', 'ADMIN').limit(200)),
    ]);
    if (!targetRole.exists && !targetAuth.exists) throw new HttpsError('not-found', 'Nie znaleziono konta pracownika.');
    if (targetRole.data()?.deletedAt || targetAuth.data()?.deletedAt) throw new HttpsError('failed-precondition', 'Usunięte konto nie może być ponownie aktywowane.');
    previousRole = String(targetRole.data()?.role ?? targetAuth.data()?.role ?? 'WAREHOUSE');
    const wasAdmin = previousRole === 'ADMIN' && targetRole.data()?.enabled !== false && targetAuth.data()?.enabled !== false;
    if (wasAdmin && !(role === 'ADMIN' && enabled) && activeAdminIds(roleAdmins, authAdmins).size <= 1) {
      throw new HttpsError('failed-precondition', 'Nie można odebrać uprawnień ostatniemu Administratorowi.');
    }
    const revokedAt = (!enabled || previousRole !== role) ? Math.floor(Date.now() / 1000) : undefined;
    const update: Record<string, unknown> = {
      uid: targetUid, role, enabled, updatedAt: Date.now(), updatedByUid: request.auth!.uid,
      serverUpdatedAt: FieldValue.serverTimestamp(), schemaVersion: SCHEMA_VERSION,
    };
    if (revokedAt !== undefined) update.sessionRevokedAt = revokedAt;
    transaction.set(guardRef, { revision: Number(guard.data()?.revision ?? 0) + 1, updatedAt: FieldValue.serverTimestamp(), updatedByUid: request.auth!.uid }, { merge: true });
    transaction.set(roleRef, update, { merge: true });
    transaction.set(authRef, update, { merge: true });
  });
  const auth = getAuth(app);
  const target = await auth.getUser(targetUid);
  await auth.setCustomUserClaims(targetUid, { ...(target.customClaims ?? {}), warehouse: enabled, role: enabled ? role : 'WAREHOUSE' });
  if (!enabled || previousRole !== role) await auth.revokeRefreshTokens(targetUid);
  await recordAdminAudit({ actorUid: request.auth.uid, action: enabled ? 'USER_ROLE_CHANGED' : 'USER_ACCESS_BLOCKED', targetUid, username: String((await authRef.get()).data()?.username ?? targetUid), role });
  return { ok: true, targetUid, role, enabled };
});

export const deleteWmsUser = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Zaloguj się.');
  await assertAdmin(request.auth.uid, request.auth.token);
  const targetUid = typeof request.data?.targetUid === 'string' ? request.data.targetUid.trim() : '';
  if (!targetUid) throw new HttpsError('invalid-argument', 'Brak UID użytkownika.');
  if (targetUid === request.auth.uid) throw new HttpsError('failed-precondition', 'Nie możesz usunąć własnego konta Administratora.');
  const database = db();
  const roleRef = database.collection('gate_user_roles').doc(targetUid);
  const authRef = database.collection('authorized_users').doc(targetUid);
  const guardRef = database.collection('system_meta').doc('wms-admin-mutation-guard');
  await database.runTransaction(async (transaction) => {
    const [guard, targetRole, targetAuth, roleAdmins, authAdmins] = await Promise.all([
      transaction.get(guardRef), transaction.get(roleRef), transaction.get(authRef),
      transaction.get(database.collection('gate_user_roles').where('role', '==', 'ADMIN').limit(200)),
      transaction.get(database.collection('authorized_users').where('role', '==', 'ADMIN').limit(200)),
    ]);
    if (!targetRole.exists && !targetAuth.exists) throw new HttpsError('not-found', 'Nie znaleziono konta użytkownika.');
    const wasAdmin = (targetRole.data()?.role ?? targetAuth.data()?.role) === 'ADMIN'
      && targetRole.data()?.enabled !== false && targetAuth.data()?.enabled !== false;
    if (wasAdmin && activeAdminIds(roleAdmins, authAdmins).size <= 1) throw new HttpsError('failed-precondition', 'Nie można usunąć ostatniego aktywnego Administratora.');
    const update = {
      uid: targetUid, enabled: false, deletedAt: FieldValue.serverTimestamp(), deletedByUid: request.auth!.uid,
      sessionRevokedAt: Math.floor(Date.now() / 1000), updatedAt: Date.now(), updatedByUid: request.auth!.uid,
      serverUpdatedAt: FieldValue.serverTimestamp(), schemaVersion: SCHEMA_VERSION,
    };
    transaction.set(guardRef, { revision: Number(guard.data()?.revision ?? 0) + 1, updatedAt: FieldValue.serverTimestamp(), updatedByUid: request.auth!.uid }, { merge: true });
    transaction.set(roleRef, update, { merge: true });
    transaction.set(authRef, update, { merge: true });
  });
  const username = String((await authRef.get()).data()?.username ?? targetUid);
  const auth = getAuth(app);
  try {
    await auth.revokeRefreshTokens(targetUid);
    await auth.deleteUser(targetUid);
  } catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') {
      throw new HttpsError('internal', 'Dostęp został zablokowany, ale usunięcie konta Firebase nie powiodło się.');
    }
  }
  await recordAdminAudit({ actorUid: request.auth.uid, action: 'USER_DELETED', targetUid, username });
  return { ok: true, targetUid, deleted: true };
});

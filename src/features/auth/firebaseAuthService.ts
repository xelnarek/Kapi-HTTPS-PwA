import {
  GoogleAuthProvider,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { COLLECTIONS, SCHEMA_VERSION } from '../../config/constants';
import { safeLog } from '../../config/env';
import { getFirebaseBundle } from '../../config/firebase';
import { UserRole } from '../../config/roles';
import { toMillis } from '../../services/firebasePush';
import type { AuthenticatedUser } from '../../types/auth';
import { buildFirestoreErrorInfo, OperationType } from '../../utils/firestoreErrors';
import type { PendingAccessInfo } from './PendingAccessScreen';

export type FirebaseAccessResolution =
  | { kind: 'ACTIVE'; user: AuthenticatedUser }
  | { kind: 'PENDING'; pending: PendingAccessInfo }
  | { kind: 'DEACTIVATED' }
  | { kind: 'ERROR'; error: string };

function normalizeRole(raw: unknown): UserRole {
  return Object.values(UserRole).includes(raw as UserRole)
    ? (raw as UserRole)
    : UserRole.WAREHOUSE;
}

function mapFirebaseUser(
  fbUser: FirebaseUser,
  role: UserRole,
  displayNameOverride?: string,
): AuthenticatedUser {
  const email = fbUser.email ?? '';
  const fallbackName = email ? email.split('@')[0] : fbUser.isAnonymous ? 'Gość (anonim)' : 'Operator';
  return {
    uid: fbUser.uid,
    email,
    displayName: displayNameOverride || fbUser.displayName || fallbackName,
    role,
    isMock: false,
    emailVerified: fbUser.emailVerified,
    authProvider: 'FIREBASE',
  };
}

function mapGoogleAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Okno logowania Google zostało zamknięte przed zakończeniem.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Przeglądarka zablokowała okno logowania Google. Zezwól na wyskakujące okna dla tej strony.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Ta domena nie jest jeszcze dodana do autoryzowanych domen w Firebase Authentication.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Logowanie Google nie jest jeszcze włączone w konsoli Firebase Authentication.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Brak połączenia z serwerem logowania Google. Sprawdź sieć i spróbuj ponownie.';
  }
  return 'Nie udało się zalogować przez Google. Spróbuj ponownie.';
}

export async function signInWithGooglePopup(): Promise<
  { ok: true; user: FirebaseUser } | { ok: false; error: string }
> {
  const bundle = getFirebaseBundle();
  if (!bundle) {
    return { ok: false, error: 'Brak konfiguracji Firebase dla logowania Google.' };
  }
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(bundle.auth, provider);
    return { ok: true, user: cred.user };
  } catch (err) {
    safeLog('warn', 'Błąd logowania Google', err);
    return { ok: false, error: mapGoogleAuthError(err) };
  }
}

export async function signInAnonymouslyFirebase(): Promise<
  { ok: true; user: FirebaseUser } | { ok: false; error: string }
> {
  const bundle = getFirebaseBundle();
  if (!bundle) {
    return { ok: false, error: 'Brak konfiguracji Firebase dla wejścia anonimowego.' };
  }
  try {
    const cred = await signInAnonymously(bundle.auth);
    return { ok: true, user: cred.user };
  } catch (err) {
    safeLog('warn', 'Błąd logowania anonimowego Firebase', err);
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
      return {
        ok: false,
        error: 'Wejścia anonimowe nie są jeszcze włączone w konsoli Firebase (Authentication → Sign-in method → Anonymous).',
      };
    }
    if (code === 'auth/network-request-failed') {
      return { ok: false, error: 'Brak połączenia z serwerem Firebase. Sprawdź sieć.' };
    }
    return { ok: false, error: 'Nie udało się rozpocząć sesji anonimowej. Spróbuj ponownie.' };
  }
}

export async function signOutFirebase(): Promise<void> {
  const bundle = getFirebaseBundle();
  if (!bundle) return;
  try {
    await signOut(bundle.auth);
  } catch (err) {
    safeLog('warn', 'Błąd wylogowania Firebase', err);
  }
}

async function trySelfBootstrapAdmin(fbUser: FirebaseUser): Promise<AuthenticatedUser | null> {
  const bundle = getFirebaseBundle();
  if (!bundle) return null;
  const now = Date.now();
  const displayName = (fbUser.displayName || fbUser.email?.split('@')[0] || 'Administrator').slice(0, 120);
  const batch = writeBatch(bundle.db);
  batch.set(doc(bundle.db, COLLECTIONS.AUTHORIZED_USERS, fbUser.uid), {
    uid: fbUser.uid,
    displayName,
    role: UserRole.ADMIN,
    enabled: true,
    updatedAt: now,
    updatedByUid: fbUser.uid,
    serverUpdatedAt: serverTimestamp(),
    schemaVersion: SCHEMA_VERSION,
  });
  batch.set(doc(bundle.db, COLLECTIONS.GATE_USER_ROLES, fbUser.uid), {
    uid: fbUser.uid,
    role: UserRole.ADMIN,
    enabled: true,
    updatedAt: now,
    updatedByUid: fbUser.uid,
    serverUpdatedAt: serverTimestamp(),
    schemaVersion: SCHEMA_VERSION,
  });
  try {
    await batch.commit();
    return mapFirebaseUser(fbUser, UserRole.ADMIN, displayName);
  } catch {
    return null;
  }
}

async function submitAccessRequest(
  fbUser: FirebaseUser,
  nickname?: string,
): Promise<string> {
  const bundle = getFirebaseBundle();
  const isAnon = Boolean(fbUser.isAnonymous);
  const rawName =
    nickname?.trim() ||
    fbUser.displayName ||
    (fbUser.email ? fbUser.email.split('@')[0] : '') ||
    (isAnon ? 'Gość (anonim)' : 'Operator');
  const displayName = rawName.slice(0, 120);
  if (!bundle || (!isAnon && !fbUser.email)) return displayName;
  const ref = doc(bundle.db, COLLECTIONS.ACCESS_REQUESTS, fbUser.uid);
  try {
    await setDoc(ref, {
      uid: fbUser.uid,
      email: isAnon ? '' : (fbUser.email ?? '').slice(0, 160),
      displayName,
      requestedRole: UserRole.WAREHOUSE,
      status: 'PENDING',
      isAnonymous: isAnon,
      updatedAt: Date.now(),
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (err) {
    safeLog('warn', 'Nie udało się wysłać prośby o dostęp', buildFirestoreErrorInfo(err, OperationType.WRITE, `${COLLECTIONS.ACCESS_REQUESTS}/${fbUser.uid}`));
  }
  return displayName;
}

export async function resolveFirebaseUserAccess(
  fbUser: FirebaseUser,
  nickname?: string,
): Promise<FirebaseAccessResolution> {
  const bundle = getFirebaseBundle();
  if (!bundle) {
    return { kind: 'ERROR', error: 'Brak konfiguracji bazy Firestore.' };
  }
  if (!fbUser.isAnonymous && !fbUser.emailVerified) {
    return {
      kind: 'ERROR',
      error: 'Konto Google nie ma zweryfikowanego adresu e-mail. Użyj zweryfikowanego konta.',
    };
  }

  try {
    const authRef = doc(bundle.db, COLLECTIONS.AUTHORIZED_USERS, fbUser.uid);
    const roleRef = doc(bundle.db, COLLECTIONS.GATE_USER_ROLES, fbUser.uid);
    const [authSnap, roleSnap] = await Promise.all([getDoc(authRef), getDoc(roleRef)]);

    if (authSnap.exists()) {
      const authData = authSnap.data();
      if (authData.enabled === false) {
        return { kind: 'DEACTIVATED' };
      }
      const roleData = roleSnap.exists() ? roleSnap.data() : null;
      if (roleData && roleData.enabled === false) {
        return { kind: 'DEACTIVATED' };
      }
      const role = normalizeRole(roleData?.role ?? authData.role);
      const displayName = typeof authData.displayName === 'string' ? authData.displayName : undefined;
      return { kind: 'ACTIVE', user: mapFirebaseUser(fbUser, role, displayName) };
    }

    if (roleSnap.exists()) {
      const roleData = roleSnap.data();
      if (roleData.enabled === false) {
        return { kind: 'DEACTIVATED' };
      }
      return { kind: 'ACTIVE', user: mapFirebaseUser(fbUser, normalizeRole(roleData.role)) };
    }

    // Automatyczne utworzenie pierwszego Administratora (dozwolone przez reguły tylko dla zweryfikowanego konta bootstrap)
    if (!fbUser.isAnonymous) {
      const bootstrapped = await trySelfBootstrapAdmin(fbUser);
      if (bootstrapped) {
        return { kind: 'ACTIVE', user: bootstrapped };
      }
    }

    // Dla pozostałych użytkowników i sesji anonimowych — automatyczne zgłoszenie prośby do zakładki ZESPÓŁ u Administratora
    const displayName = await submitAccessRequest(fbUser, nickname);
    return {
      kind: 'PENDING',
      pending: {
        uid: fbUser.uid,
        email: fbUser.isAnonymous ? '' : (fbUser.email ?? ''),
        displayName,
        isAnonymous: fbUser.isAnonymous,
      },
    };
  } catch (err) {
    safeLog('warn', 'Błąd sprawdzania uprawnień Firestore', buildFirestoreErrorInfo(err, OperationType.GET, `${COLLECTIONS.AUTHORIZED_USERS}/${fbUser.uid}`));
    return {
      kind: 'ERROR',
      error: 'Nie udało się sprawdzić uprawnień w Firestore. Sprawdź połączenie lub spróbuj ponownie.',
    };
  }
}

export function subscribeOwnFirebaseAccess(
  fbUser: FirebaseUser,
  onChange: (state: {
    active: boolean;
    deactivated: boolean;
    role?: UserRole;
    displayName?: string;
    updatedAt?: number;
  }) => void,
): Unsubscribe {
  const bundle = getFirebaseBundle();
  if (!bundle) return () => undefined;

  let authExists = false;
  let authEnabled = true;
  let authRole: UserRole | null = null;
  let authDisplayName: string | undefined;
  let authUpdatedAt = 0;

  let roleExists = false;
  let roleEnabled = true;
  let roleValue: UserRole | null = null;
  let roleUpdatedAt = 0;

  const emit = () => {
    if (!authExists && !roleExists) {
      onChange({ active: false, deactivated: false });
      return;
    }
    if ((authExists && !authEnabled) || (roleExists && !roleEnabled)) {
      onChange({ active: false, deactivated: true });
      return;
    }
    onChange({
      active: true,
      deactivated: false,
      role: roleValue ?? authRole ?? UserRole.WAREHOUSE,
      displayName: authDisplayName,
      updatedAt: Math.max(authUpdatedAt, roleUpdatedAt),
    });
  };

  const unsubAuth = onSnapshot(
    doc(bundle.db, COLLECTIONS.AUTHORIZED_USERS, fbUser.uid),
    (snap) => {
      authExists = snap.exists();
      if (snap.exists()) {
        const d = snap.data();
        authEnabled = d.enabled !== false;
        authRole = normalizeRole(d.role);
        authDisplayName = typeof d.displayName === 'string' ? d.displayName : undefined;
        authUpdatedAt = toMillis(d.updatedAt) ?? toMillis(d.serverUpdatedAt) ?? 0;
      }
      emit();
    },
    (err) => safeLog('warn', 'Błąd nasłuchu uprawnień użytkownika', buildFirestoreErrorInfo(err, OperationType.GET, `${COLLECTIONS.AUTHORIZED_USERS}/${fbUser.uid}`)),
  );

  const unsubRole = onSnapshot(
    doc(bundle.db, COLLECTIONS.GATE_USER_ROLES, fbUser.uid),
    (snap) => {
      roleExists = snap.exists();
      if (snap.exists()) {
        const d = snap.data();
        roleEnabled = d.enabled !== false;
        roleValue = normalizeRole(d.role);
        roleUpdatedAt = toMillis(d.updatedAt) ?? toMillis(d.serverUpdatedAt) ?? 0;
      }
      emit();
    },
    (err) => safeLog('warn', 'Błąd nasłuchu roli użytkownika', buildFirestoreErrorInfo(err, OperationType.GET, `${COLLECTIONS.GATE_USER_ROLES}/${fbUser.uid}`)),
  );

  return () => {
    unsubAuth();
    unsubRole();
  };
}

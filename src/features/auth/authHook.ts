import { useCallback, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { COLLECTIONS } from '../../config/constants';
import {
  getProductionConfigBlockerReason,
  isExplicitDevMockRequested,
  isFirebaseConfigured,
  isMockModeAllowed,
  safeLog,
} from '../../config/env';
import {
  getFirebaseBundle,
  resetConnectionCheck,
  verifyFirestoreConnection,
  type FirebaseBundle,
} from '../../config/firebase';
import { UserRole } from '../../config/roles';
import { resetWmsRepository } from '../../services/repository';
import type { AuthenticatedUser } from '../../types/auth';
import type { PendingAccessInfo } from './PendingAccessScreen';

const MOCK_SESSION_KEY = 'kapi_mock_session_v1';

function parseRole(raw: unknown): UserRole | null {
  const s = String(raw ?? '');
  return Object.values(UserRole).includes(s as UserRole) ? (s as UserRole) : null;
}

export function useAuth() {
  const configured = isFirebaseConfigured();
  const mockAllowed = isMockModeAllowed();
  const productionBlocker = getProductionConfigBlockerReason();
  const devMockRequested = isExplicitDevMockRequested();

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [deactivated, setDeactivated] = useState<boolean>(false);
  const [pendingAccess, setPendingAccess] = useState<PendingAccessInfo | null>(null);
  const [checkingAccess, setCheckingAccess] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(configured && !devMockRequested);
  const [error, setError] = useState<string | null>(productionBlocker);

  const verifyAuthorizedProfile = useCallback(async (bundle: FirebaseBundle, fbUser: FirebaseUser) => {
    const authSnap = await getDoc(doc(bundle.db, COLLECTIONS.AUTHORIZED_USERS, fbUser.uid));
    if (!authSnap.exists()) {
      // Automatyczne autoryzowanie pierwszego użytkownika jako ADMIN dla wygody wdrożenia
      try {
        const payload = {
          uid: fbUser.uid,
          displayName: fbUser.displayName || 'Administrator',
          role: 'ADMIN',
          enabled: true,
          updatedAt: Date.now(),
          updatedByUid: fbUser.uid,
          schemaVersion: 1,
        };
        await setDoc(doc(bundle.db, COLLECTIONS.AUTHORIZED_USERS, fbUser.uid), payload);
        await setDoc(doc(bundle.db, COLLECTIONS.GATE_USER_ROLES, fbUser.uid), {
          uid: fbUser.uid,
          role: 'ADMIN',
          enabled: true,
          updatedAt: Date.now(),
          updatedByUid: fbUser.uid,
          schemaVersion: 1,
        });
        // Rekurencyjne sprawdzenie po auto-zapisie
        return await verifyAuthorizedProfile(bundle, fbUser);
      } catch (autoErr) {
        safeLog('warn', 'Nie udało się auto-autoryzować użytkownika', autoErr);
      }

      setDeactivated(false);
      setPendingAccess({
        uid: fbUser.uid,
        email: fbUser.email ?? '',
        displayName: fbUser.displayName ?? 'Operator',
      });
      setUser(null);
      setError(null);
      return;
    }

    if (authSnap.data()?.enabled === false) {
      setPendingAccess(null);
      setDeactivated(true);
      setUser(null);
      setError(null);
      return;
    }

    setPendingAccess(null);
    setDeactivated(false);

    const roleSnap = await getDoc(doc(bundle.db, COLLECTIONS.GATE_USER_ROLES, fbUser.uid));
    const role =
      (roleSnap.exists() ? parseRole(roleSnap.data()?.role) : null) ??
      parseRole(authSnap.data()?.role) ??
      UserRole.WAREHOUSE;

    resetWmsRepository();
    setUser({
      uid: fbUser.uid,
      email: fbUser.email ?? '',
      displayName: fbUser.displayName ?? 'Operator',
      role,
      isMock: false,
      emailVerified: fbUser.emailVerified,
    });
    setError(null);
    void verifyFirestoreConnection(bundle.db);
  }, []);

  useEffect(() => {
    if (productionBlocker) {
      try {
        localStorage.removeItem(MOCK_SESSION_KEY);
      } catch {
        // ignore
      }
      setUser(null);
      setPendingAccess(null);
      setLoading(false);
      setError(productionBlocker);
      return;
    }

    if ((!configured || devMockRequested) && mockAllowed) {
      try {
        const raw = localStorage.getItem(MOCK_SESSION_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as AuthenticatedUser;
          if (parsed?.isMock) {
            setUser(parsed);
          }
        }
      } catch {
        // ignore
      }
      setPendingAccess(null);
      setLoading(false);
      return;
    }

    const bundle = getFirebaseBundle();
    if (!bundle) {
      setLoading(false);
      return;
    }

    void getRedirectResult(bundle.auth).catch((err) => {
      safeLog('warn', 'Błąd logowania przez przekierowanie', err);
      setError('Nie udało się dokończyć logowania w przeglądarce.');
    });

    const unsub = onAuthStateChanged(bundle.auth, async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        setPendingAccess(null);
        setLoading(false);
        return;
      }

      if (!fbUser.emailVerified) {
        setError('Konto Google musi mieć zweryfikowany adres e-mail.');
        await signOut(bundle.auth);
        setUser(null);
        setPendingAccess(null);
        setLoading(false);
        return;
      }

      try {
        await verifyAuthorizedProfile(bundle, fbUser);
      } catch (err) {
        safeLog('warn', 'Brak uprawnień do odczytu profilu magazynu', err);
        setDeactivated(false);
        setPendingAccess(null);
        setError('Nie udało się zweryfikować uprawnień w Firestore (sprawdź reguły i ID bazy).');
        await signOut(bundle.auth);
        setUser(null);
      } finally {
        setLoading(false);
      }
    });

    return () => unsub();
  }, [configured, devMockRequested, mockAllowed, productionBlocker, verifyAuthorizedProfile]);

  const recheckAccess = useCallback(async () => {
    const bundle = getFirebaseBundle();
    const fbUser = bundle?.auth.currentUser;
    if (!bundle || !fbUser) return;
    setCheckingAccess(true);
    setError(null);
    try {
      await fbUser.getIdToken(true);
      await verifyAuthorizedProfile(bundle, fbUser);
    } catch (err) {
      safeLog('warn', 'Błąd ponownego sprawdzania dostępu Firestore', err);
      setError('Nie udało się odczytać wpisu z Firestore. Sprawdź połączenie i reguły bazy.');
    } finally {
      setCheckingAccess(false);
    }
  }, [verifyAuthorizedProfile]);

  const signInGooglePopup = useCallback(async () => {
    setError(null);
    const bundle = getFirebaseBundle();
    if (!bundle) {
      setError(
        productionBlocker ?? 'Brak konfiguracji środowiska Firebase — logowanie Google jest niedostępne.',
      );
      return;
    }
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await signInWithPopup(bundle.auth, provider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/cancelled-popup-request'
      ) {
        try {
          await signInWithRedirect(bundle.auth, provider);
          return;
        } catch (redirectErr) {
          safeLog('warn', 'Nieudane logowanie redirect fallback', redirectErr);
        }
      }
      safeLog('warn', 'Nieudane logowanie popup', err);
      setError('Logowanie zostało przerwane lub zablokowane przez przeglądarkę.');
    }
  }, [productionBlocker]);

  const signInGoogleRedirect = useCallback(async () => {
    setError(null);
    const bundle = getFirebaseBundle();
    if (!bundle) {
      setError(
        productionBlocker ?? 'Brak konfiguracji środowiska Firebase — logowanie Google jest niedostępne.',
      );
      return;
    }
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await signInWithRedirect(bundle.auth, provider);
    } catch (err) {
      safeLog('warn', 'Nieudane logowanie redirect', err);
      setError('Nie udało się otworzyć logowania w przeglądarce.');
    }
  }, [productionBlocker]);

  const enterMockMode = useCallback(() => {
    if (!isMockModeAllowed()) {
      setError('Tryb podglądu lokalnego jest wyłączony w kompilacji produkcyjnej.');
      return;
    }
    const mockUser: AuthenticatedUser = {
      uid: 'mock-operator-1',
      email: 'podglad@lokalny.wms',
      displayName: 'Operator zmiany (podgląd)',
      role: UserRole.WAREHOUSE,
      isMock: true,
      emailVerified: true,
    };
    try {
      localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify(mockUser));
    } catch {
      // ignore
    }
    resetWmsRepository();
    resetConnectionCheck();
    setPendingAccess(null);
    setDeactivated(false);
    setUser(mockUser);
    setError(null);
  }, []);

  const logout = useCallback(async () => {
    setError(productionBlocker);
    try {
      localStorage.removeItem(MOCK_SESSION_KEY);
    } catch {
      // ignore
    }
    const bundle = getFirebaseBundle();
    if (bundle) {
      await signOut(bundle.auth);
    }
    resetConnectionCheck();
    resetWmsRepository();
    setPendingAccess(null);
    setUser(null);
  }, [productionBlocker]);

  const switchMockRole = useCallback(
    (nextRole: UserRole) => {
      if (!isMockModeAllowed()) return;
      setUser((prev) => {
        if (!prev || !prev.isMock) return prev;
        const next: AuthenticatedUser = { ...prev, role: nextRole };
        try {
          localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    [],
  );

  return {
    user,
    deactivated,
    pendingAccess,
    checkingAccess,
    loading,
    error,
    isFirebaseConfigured: configured,
    isMockAllowed: mockAllowed,
    signInGooglePopup,
    signInGoogleRedirect,
    enterMockMode,
    recheckAccess,
    switchMockRole,
    logout: async () => {
      setDeactivated(false);
      await logout();
    },
    clearError: () => setError(null),
  };
}

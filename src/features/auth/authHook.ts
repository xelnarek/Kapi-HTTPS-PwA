import { useCallback, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { COLLECTIONS } from '../../config/constants';
import {
  getProductionConfigBlockerReason,
  isExplicitDevMockRequested,
  isFirebaseConfigured,
  isMockModeAllowed,
  safeLog,
} from '../../config/env';
import { getFirebaseBundle } from '../../config/firebase';
import { UserRole } from '../../config/roles';
import { resetWmsRepository } from '../../services/repository';
import type { AuthenticatedUser } from '../../types/auth';

const MOCK_SESSION_KEY = 'kapi_mock_session_v1';

export function useAuth() {
  const configured = isFirebaseConfigured();
  const mockAllowed = isMockModeAllowed();
  const productionBlocker = getProductionConfigBlockerReason();
  const devMockRequested = isExplicitDevMockRequested();

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [deactivated, setDeactivated] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(configured && !devMockRequested);
  const [error, setError] = useState<string | null>(productionBlocker);

  useEffect(() => {
    if (productionBlocker) {
      try {
        localStorage.removeItem(MOCK_SESSION_KEY);
      } catch {
        // ignore
      }
      setUser(null);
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
        setLoading(false);
        return;
      }

      if (!fbUser.emailVerified) {
        setError('Konto Google musi mieć zweryfikowany adres e-mail.');
        await signOut(bundle.auth);
        setUser(null);
        setLoading(false);
        return;
      }

      try {
        const authSnap = await getDoc(doc(bundle.db, COLLECTIONS.AUTHORIZED_USERS, fbUser.uid));
        if (authSnap.exists() && authSnap.data()?.enabled === false) {
          setDeactivated(true);
          setUser(null);
          setError(null);
          return;
        }
        setDeactivated(false);

        const roleSnap = await getDoc(doc(bundle.db, COLLECTIONS.GATE_USER_ROLES, fbUser.uid));
        const rawRole = roleSnap.exists() ? String(roleSnap.data()?.role ?? '') : '';
        const role = Object.values(UserRole).includes(rawRole as UserRole)
          ? (rawRole as UserRole)
          : UserRole.WAREHOUSE;

        setUser({
          uid: fbUser.uid,
          email: fbUser.email ?? '',
          displayName: fbUser.displayName ?? 'Operator',
          role,
          isMock: false,
          emailVerified: fbUser.emailVerified,
        });
        setError(null);
      } catch (err) {
        safeLog('warn', 'Brak uprawnień do odczytu profilu magazynu', err);
        setDeactivated(false);
        setError('To konto nie znajduje się na liście uprawnionych operatorów magazynu.');
        await signOut(bundle.auth);
        setUser(null);
      } finally {
        setLoading(false);
      }
    });

    return () => unsub();
  }, [configured, devMockRequested, mockAllowed, productionBlocker]);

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
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        await signInWithRedirect(bundle.auth, provider);
        return;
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
    resetWmsRepository();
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
    loading,
    error,
    isFirebaseConfigured: configured,
    isMockAllowed: mockAllowed,
    signInGooglePopup,
    signInGoogleRedirect,
    enterMockMode,
    switchMockRole,
    logout: async () => {
      setDeactivated(false);
      await logout();
    },
    clearError: () => setError(null),
  };
}

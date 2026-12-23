import { useCallback, useEffect, useRef, useState } from 'react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { onAuthStateChanged, signInWithEmailAndPassword, type User as FirebaseUser } from 'firebase/auth';
import { getProductionConfigBlockerReason, getFirebaseEnv, isExplicitDevMockRequested, isFirebaseConfigured, isMockModeAllowed, safeLog } from '../../config/env';
import { getFirebaseBundle, resetConnectionCheck, verifyFirestoreConnection } from '../../config/firebase';
import { UserRole } from '../../config/roles';
import { removeOwnPresence } from '../../services/activePresenceService';
import { resetWmsRepository, setRepositoryAuthProvider } from '../../services/repository';
import { syncEngine } from '../../sync/syncEngine';
import type { AuthenticatedUser } from '../../types/auth';
import { resolveFirebaseUserAccess, signOutFirebase, subscribeOwnFirebaseAccess } from './firebaseAuthService';
import { MOCK_SESSION_KEY } from './localAuthActions';
import { validateWmsPassword, wmsUsernameToEmail } from '../../utils/wmsIdentity';

interface BootstrapPayload {
  bootstrapKey: string;
  username: string;
  displayName: string;
  password: string;
}

function mapAuthError(error: unknown): string {
  const code = String((error as { code?: string })?.code ?? '');
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') return 'Nieprawidłowy login lub hasło.';
  if (code === 'auth/too-many-requests') return 'Zbyt wiele prób logowania. Odczekaj przed ponowną próbą.';
  if (code === 'auth/network-request-failed') return 'Brak połączenia z usługą logowania. Sprawdź internet.';
  if (code === 'auth/operation-not-allowed') return 'Logowanie hasłem nie jest włączone w Firebase Authentication.';
  if (code === 'auth/invalid-email') return 'Nieprawidłowy login.';
  if (code === 'functions/permission-denied') return 'Nieprawidłowy klucz pierwszego uruchomienia albo brak uprawnień.';
  if (code === 'functions/failed-precondition') return 'Administrator został już utworzony. Użyj istniejącego konta.';
  if (code === 'functions/unavailable' || code === 'functions/deadline-exceeded') return 'Usługa kont jest niedostępna. Sprawdź wdrożenie Firebase Functions.';
  return error instanceof Error && error.message ? 'Błąd logowania: ' + error.message : 'Nie udało się wykonać operacji logowania.';
}

export function useWmsAuth() {
  const mockAllowed = isMockModeAllowed();
  const devMockRequested = isExplicitDevMockRequested();
  const firebaseConfigured = isFirebaseConfigured();
  const productionBlocker = getProductionConfigBlockerReason();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [deactivated, setDeactivated] = useState(false);
  const [pendingAccess, setPendingAccess] = useState<null>(null);
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(productionBlocker);
  const localOrMockRef = useRef(false);
  const activeFirebaseUserRef = useRef<FirebaseUser | null>(null);
  const resolvingUidRef = useRef<string | null>(null);
  const accessUnsubRef = useRef<(() => void) | null>(null);

  const stopAccessListener = useCallback(() => {
    accessUnsubRef.current?.();
    accessUnsubRef.current = null;
  }, []);

  const applyFirebaseUser = useCallback(async (fbUser: FirebaseUser, isStillValid?: () => boolean) => {
    if (resolvingUidRef.current === fbUser.uid) return;
    resolvingUidRef.current = fbUser.uid;
    activeFirebaseUserRef.current = fbUser;
    setCheckingAccess(true);
    setRepositoryAuthProvider('FIREBASE');
    resetWmsRepository();
    try {
      const result = await resolveFirebaseUserAccess(fbUser);
      if (isStillValid && !isStillValid()) return;
      if (result.kind === 'ERROR') {
        setUser(null);
        setError(result.error);
        return;
      }
      if (result.kind === 'DEACTIVATED') {
        setUser(null);
        setDeactivated(true);
        return;
      }
      if (result.kind === 'PENDING') {
        setUser(null);
        setError('To konto nie ma jeszcze nadanych uprawnień do WMS.');
        return;
      }
      setUser({ ...result.user, authProvider: 'FIREBASE', login: fbUser.email?.split('@')[0] ?? '' });
      setError(null);
      setDeactivated(false);
      void verifyFirestoreConnection();
      syncEngine.resumeAfterAuth();
      stopAccessListener();
      accessUnsubRef.current = subscribeOwnFirebaseAccess(fbUser, (state) => {
        if (localOrMockRef.current) return;
        if (state.deactivated) {
          setUser(null);
          setDeactivated(true);
          return;
        }
        if (state.sessionRevokedAt) {
          void fbUser.getIdTokenResult().then((tokenResult) => {
            const authTime = Number(tokenResult.claims.auth_time ?? 0);
            if (authTime > 0 && authTime * 1000 <= state.sessionRevokedAt!) {
              setUser(null);
              setDeactivated(false);
              setError('Administrator zmienił Twoje hasło lub uprawnienia. Zaloguj się ponownie.');
              void signOutFirebase();
            }
          }).catch(() => undefined);
        }
        if (state.active && state.role) {
          setUser((previous) => ({
            uid: fbUser.uid,
            email: fbUser.email ?? '',
            login: fbUser.email?.split('@')[0] ?? '',
            displayName: state.displayName || previous?.displayName || fbUser.displayName || 'Operator',
            role: state.role!,
            isMock: false,
            emailVerified: fbUser.emailVerified,
            authProvider: 'FIREBASE',
          }));
        }
      });
    } finally {
      if (resolvingUidRef.current === fbUser.uid) resolvingUidRef.current = null;
      if (!isStillValid || isStillValid()) setCheckingAccess(false);
      setLoading(false);
    }
  }, [stopAccessListener]);

  useEffect(() => {
    let active = true;
    if (devMockRequested && mockAllowed) {
      try {
        const raw = localStorage.getItem(MOCK_SESSION_KEY);
        const parsed = raw ? (JSON.parse(raw) as AuthenticatedUser) : null;
        if (parsed?.isMock) {
          localOrMockRef.current = true;
          setRepositoryAuthProvider('MOCK');
          setUser({ ...parsed, authProvider: 'MOCK' });
        }
      } catch {
        // Ignore invalid development mock session.
      }
      setLoading(false);
      return () => { active = false; };
    }
    const bundle = firebaseConfigured ? getFirebaseBundle() : null;
    if (!bundle) {
      setLoading(false);
      return () => { active = false; };
    }
    const unsubscribe = onAuthStateChanged(bundle.auth, (fbUser) => {
      if (!active || localOrMockRef.current) return;
      if (!fbUser) {
        stopAccessListener();
        activeFirebaseUserRef.current = null;
        setUser(null);
        setDeactivated(false);
        setLoading(false);
        return;
      }
      const hasPasswordProvider = fbUser.providerData.some((provider) => provider.providerId === 'password');
      if (!hasPasswordProvider) {
        setUser(null);
        setError('Logowanie Google i anonimowe zostało wyłączone. Zaloguj się loginem i hasłem WMS.');
        setLoading(false);
        void signOutFirebase();
        return;
      }
      void applyFirebaseUser(fbUser, () => active && !localOrMockRef.current);
    });
    return () => {
      active = false;
      unsubscribe();
      stopAccessListener();
    };
  }, [applyFirebaseUser, devMockRequested, firebaseConfigured, mockAllowed, stopAccessListener]);

  const signIn = useCallback(async (username: string, password: string) => {
    setError(null);
    setLoading(true);
    if (!firebaseConfigured) {
      setError(productionBlocker ?? 'Brak konfiguracji Firebase.');
      setLoading(false);
      return;
    }
    const bundle = getFirebaseBundle();
    if (!bundle) {
      setError('Nie udało się uruchomić Firebase Authentication.');
      setLoading(false);
      return;
    }
    try {
      const credential = await signInWithEmailAndPassword(bundle.auth, wmsUsernameToEmail(username), password);
      await applyFirebaseUser(credential.user);
    } catch (err) {
      safeLog('warn', 'Logowanie loginem WMS nie powiodło się', err);
      setError(mapAuthError(err));
      setLoading(false);
    }
  }, [applyFirebaseUser, firebaseConfigured, productionBlocker]);

  const bootstrapAdmin = useCallback(async (payload: BootstrapPayload) => {
    setError(null);
    setLoading(true);
    if (!firebaseConfigured) {
      setError(productionBlocker ?? 'Brak konfiguracji Firebase.');
      setLoading(false);
      return;
    }
    if (!validateWmsPassword(payload.password)) {
      setError('Hasło Administratora musi mieć od 10 do 128 znaków.');
      setLoading(false);
      return;
    }
    const bundle = getFirebaseBundle();
    if (!bundle) {
      setError('Nie udało się uruchomić Firebase.');
      setLoading(false);
      return;
    }
    try {
      const functions = getFunctions(bundle.app, getFirebaseEnv().functionsRegion);
      const callable = httpsCallable<BootstrapPayload, { ok: boolean }>(functions, 'bootstrapWmsAdmin');
      await callable(payload);
      const credential = await signInWithEmailAndPassword(bundle.auth, wmsUsernameToEmail(payload.username), payload.password);
      await applyFirebaseUser(credential.user);
    } catch (err) {
      safeLog('warn', 'Bootstrap pierwszego Administratora nie powiódł się', err);
      setError(mapAuthError(err));
      setLoading(false);
    }
  }, [applyFirebaseUser, firebaseConfigured, productionBlocker]);

  const enterMockMode = useCallback(() => {
    if (!mockAllowed) {
      setError('Tryb lokalny jest wyłączony w kompilacji produkcyjnej.');
      return;
    }
    localOrMockRef.current = true;
    stopAccessListener();
    const mockUser: AuthenticatedUser = {
      uid: 'mock-operator-1',
      email: 'podglad@lokalny.wms',
      login: 'podglad',
      displayName: 'Operator zmiany (podgląd)',
      role: UserRole.WAREHOUSE,
      isMock: true,
      emailVerified: true,
      authProvider: 'MOCK',
    };
    try { localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify(mockUser)); } catch { /* ignore */ }
    setRepositoryAuthProvider('MOCK');
    resetWmsRepository();
    resetConnectionCheck();
    setPendingAccess(null);
    setDeactivated(false);
    setUser(mockUser);
    setError(null);
  }, [mockAllowed, stopAccessListener]);

  const recheckAccess = useCallback(async () => {
    const fbUser = activeFirebaseUserRef.current ?? getFirebaseBundle()?.auth.currentUser ?? null;
    if (fbUser) await applyFirebaseUser(fbUser);
  }, [applyFirebaseUser]);

  const logout = useCallback(async () => {
    const fbUser = activeFirebaseUserRef.current ?? getFirebaseBundle()?.auth.currentUser ?? null;
    stopAccessListener();
    if (fbUser) {
      try {
        await removeOwnPresence(fbUser.uid);
      } catch (err) {
        safeLog('warn', 'Nie udało się usunąć obecności urządzenia przed wylogowaniem', err);
      }
      await signOutFirebase();
    }
    localOrMockRef.current = false;
    activeFirebaseUserRef.current = null;
    setUser(null);
    setDeactivated(false);
    setError(null);
    resetConnectionCheck();
    resetWmsRepository();
    try { localStorage.removeItem(MOCK_SESSION_KEY); } catch { /* ignore */ }
  }, [stopAccessListener]);

  const switchMockRole = useCallback((nextRole: UserRole) => {
    if (!mockAllowed) return;
    setUser((previous) => {
      if (!previous?.isMock) return previous;
      const next = { ...previous, role: nextRole };
      try { localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [mockAllowed]);

  return {
    user,
    deactivated,
    pendingAccess,
    checkingAccess,
    loading,
    error,
    firebaseConfigured,
    isMockAllowed: mockAllowed,
    signIn,
    bootstrapAdmin,
    enterMockMode,
    recheckAccess,
    switchMockRole,
    logout,
    clearError: () => setError(null),
  };
}

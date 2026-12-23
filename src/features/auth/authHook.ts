import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  isExplicitDevMockRequested,
  isFirebaseConfigured,
  isMockModeAllowed,
} from '../../config/env';
import { getFirebaseBundle, resetConnectionCheck, verifyFirestoreConnection } from '../../config/firebase';
import { UserRole } from '../../config/roles';
import { removeOwnPresence } from '../../services/activePresenceService';
import { resetWmsRepository, setRepositoryAuthProvider } from '../../services/repository';
import { syncEngine } from '../../sync/syncEngine';
import type { AuthenticatedUser } from '../../types/auth';
import {
  resolveFirebaseUserAccess,
  signInAnonymouslyFirebase,
  signInWithGooglePopup,
  signOutFirebase,
  subscribeOwnFirebaseAccess,
} from './firebaseAuthService';
import {
  mapLocalUser,
  MOCK_SESSION_KEY,
  runRegisterLocal,
  runSetupFirstAdmin,
  runSignInLocal,
} from './localAuthActions';
import { fetchLocalAuthStatus, setLocalAuthToken, type LocalUserRecord } from './localAuthClient';
import type { PendingAccessInfo } from './PendingAccessScreen';

export function useAuth() {
  const mockAllowed = isMockModeAllowed();
  const devMockRequested = isExplicitDevMockRequested();
  const firebaseConfigured = isFirebaseConfigured();

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [needsSetup, setNeedsSetup] = useState<boolean>(false);
  const [statusLoading, setStatusLoading] = useState<boolean>(!devMockRequested);
  const [loading, setLoading] = useState<boolean>(false);
  const [checkingAccess, setCheckingAccess] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingAccess, setPendingAccess] = useState<PendingAccessInfo | null>(null);
  const [deactivated, setDeactivated] = useState<boolean>(false);

  const localOrMockRef = useRef(false);
  const accessUnsubRef = useRef<(() => void) | null>(null);
  const activeFbUserRef = useRef<FirebaseUser | null>(null);
  const resolvingUidRef = useRef<string | null>(null);
  const anonNicknameRef = useRef<string>('');

  const stopAccessListener = useCallback(() => {
    if (accessUnsubRef.current) {
      accessUnsubRef.current();
      accessUnsubRef.current = null;
    }
  }, []);

  const loadStatus = useCallback(async (isActive?: () => boolean) => {
    setStatusLoading(true);
    const res = await fetchLocalAuthStatus();
    if (isActive && !isActive()) return;
    if (res.ok) {
      setNeedsSetup(res.data.needsSetup);
      setError(null);
    } else {
      setNeedsSetup(false);
    }
    setStatusLoading(false);
  }, []);

  const applyFirebaseUser = useCallback(
    async (fbUser: FirebaseUser, isStillValid?: () => boolean, nickname?: string) => {
      if (resolvingUidRef.current === fbUser.uid) return;
      resolvingUidRef.current = fbUser.uid;
      activeFbUserRef.current = fbUser;
      setCheckingAccess(true);
      setError(null);
      setRepositoryAuthProvider('FIREBASE');
      resetWmsRepository();

      const resolution = await resolveFirebaseUserAccess(fbUser, nickname || anonNicknameRef.current || undefined);
      if (resolvingUidRef.current === fbUser.uid) resolvingUidRef.current = null;
      if (isStillValid && !isStillValid()) return;
      setCheckingAccess(false);

      if (resolution.kind === 'ERROR') {
        setUser(null);
        setPendingAccess(null);
        setDeactivated(false);
        setError(resolution.error);
        return;
      }
      if (resolution.kind === 'DEACTIVATED') {
        setUser(null);
        setPendingAccess(null);
        setDeactivated(true);
        return;
      }
      if (resolution.kind === 'PENDING') {
        setUser(null);
        setDeactivated(false);
        setPendingAccess(resolution.pending);
      } else {
        void verifyFirestoreConnection();
        syncEngine.resumeAfterAuth();
        setPendingAccess(null);
        setDeactivated(false);
        setNotice(null);
        setUser(resolution.user);
      }

      stopAccessListener();
      accessUnsubRef.current = subscribeOwnFirebaseAccess(fbUser, (state) => {
        if (localOrMockRef.current) return;
        if (state.deactivated) {
          setUser(null);
          setPendingAccess(null);
          setDeactivated(true);
          return;
        }
        if (state.active && state.role) {
          const nextRole = state.role;
          void verifyFirestoreConnection();
          syncEngine.resumeAfterAuth();
          setPendingAccess(null);
          setDeactivated(false);
          setUser((prev) => {
            if (prev && prev.authProvider === 'FIREBASE' && prev.uid === fbUser.uid) {
              const nextName = state.displayName || prev.displayName;
              if (prev.role === nextRole && prev.displayName === nextName) return prev;
              return { ...prev, role: nextRole, displayName: nextName };
            }
            return {
              uid: fbUser.uid,
              email: fbUser.email ?? '',
              displayName: state.displayName || fbUser.displayName || (fbUser.isAnonymous ? 'Gość (anonim)' : fbUser.email?.split('@')[0] || 'Operator'),
              role: nextRole,
              isMock: false,
              emailVerified: fbUser.emailVerified,
              authProvider: 'FIREBASE',
            };
          });
        }
      });
    },
    [stopAccessListener],
  );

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
      } catch { /* ignore */ }
      setStatusLoading(false);
      return;
    }

    void loadStatus(() => active);
    const bundle = firebaseConfigured ? getFirebaseBundle() : null;
    if (!bundle) return () => { active = false; };

    const unsubAuth = onAuthStateChanged(bundle.auth, (fbUser) => {
      if (!active || localOrMockRef.current) return;
      if (!fbUser) {
        stopAccessListener();
        activeFbUserRef.current = null;
        setPendingAccess(null);
        setDeactivated(false);
        setUser((prev) => (prev?.authProvider === 'FIREBASE' ? null : prev));
        return;
      }
      void applyFirebaseUser(fbUser, () => active && !localOrMockRef.current);
    });

    return () => {
      active = false;
      unsubAuth();
      stopAccessListener();
    };
  }, [applyFirebaseUser, devMockRequested, firebaseConfigured, loadStatus, mockAllowed, stopAccessListener]);

  const finishLocalSession = useCallback(
    (rec: LocalUserRecord) => {
      localOrMockRef.current = true;
      stopAccessListener();
      try { localStorage.removeItem(MOCK_SESSION_KEY); } catch { /* ignore */ }
      setRepositoryAuthProvider('LOCAL_PASS');
      resetWmsRepository();
      resetConnectionCheck();
      setPendingAccess(null);
      setDeactivated(false);
      setError(null);
      setNotice(null);
      setNeedsSetup(false);
      setUser(mapLocalUser(rec));
    },
    [stopAccessListener],
  );

  const signInGoogle = useCallback(async () => {
    setError(null);
    setNotice(null);
    anonNicknameRef.current = '';
    localOrMockRef.current = false;
    setLocalAuthToken(null);
    setLoading(true);
    try {
      const res = await signInWithGooglePopup();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      await applyFirebaseUser(res.user);
    } finally {
      setLoading(false);
    }
  }, [applyFirebaseUser]);

  const signInAnonymous = useCallback(async (nickname?: string) => {
    setError(null);
    setNotice(null);
    anonNicknameRef.current = (nickname ?? '').trim();
    localOrMockRef.current = false;
    setLocalAuthToken(null);
    setLoading(true);
    try {
      const res = await signInAnonymouslyFirebase();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      await applyFirebaseUser(res.user, undefined, anonNicknameRef.current);
    } finally {
      setLoading(false);
    }
  }, [applyFirebaseUser]);

  const setupFirstAdmin = useCallback(
    async (login: string, password: string, displayName?: string) => {
      setError(null);
      setNotice(null);
      setLoading(true);
      try {
        const res = await runSetupFirstAdmin(login, password, displayName);
        if (!res.ok) { setError(res.error); return; }
        finishLocalSession(res.user);
      } finally { setLoading(false); }
    },
    [finishLocalSession],
  );

  const signInLocal = useCallback(
    async (login: string, password: string) => {
      setError(null);
      setNotice(null);
      setLoading(true);
      try {
        const res = await runSignInLocal(login, password);
        if (!res.ok) { setError(res.error); return; }
        finishLocalSession(res.user);
      } finally { setLoading(false); }
    },
    [finishLocalSession],
  );

  const registerLocal = useCallback(async (login: string, password: string, displayName?: string): Promise<boolean> => {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await runRegisterLocal(login, password, displayName);
      if (!res.ok) { setError(res.error); return false; }
      setNotice(res.message);
      return true;
    } finally { setLoading(false); }
  }, []);

  const enterMockMode = useCallback(() => {
    if (!isMockModeAllowed()) {
      setError('Tryb podglądu lokalnego jest wyłączony w kompilacji produkcyjnej.');
      return;
    }
    localOrMockRef.current = true;
    stopAccessListener();
    const mockUser: AuthenticatedUser = {
      uid: 'mock-operator-1',
      email: 'podglad@lokalny.wms',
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
    setNotice(null);
  }, [stopAccessListener]);

  const recheckAccess = useCallback(async () => {
    const fbUser = activeFbUserRef.current ?? getFirebaseBundle()?.auth.currentUser ?? null;
    if (fbUser) await applyFirebaseUser(fbUser);
  }, [applyFirebaseUser]);

  const logout = useCallback(async () => {
    const currentFb = activeFbUserRef.current ?? getFirebaseBundle()?.auth.currentUser ?? null;
    stopAccessListener();
    if (currentFb && user?.authProvider === 'FIREBASE') {
      await removeOwnPresence(currentFb.uid);
      await signOutFirebase();
    }
    localOrMockRef.current = false;
    activeFbUserRef.current = null;
    setLocalAuthToken(null);
    setError(null);
    setNotice(null);
    try { localStorage.removeItem(MOCK_SESSION_KEY); } catch { /* ignore */ }
    resetConnectionCheck();
    resetWmsRepository();
    setPendingAccess(null);
    setDeactivated(false);
    setUser(null);
    void loadStatus();
  }, [loadStatus, stopAccessListener, user?.authProvider]);

  const switchMockRole = useCallback((nextRole: UserRole) => {
    if (!isMockModeAllowed()) return;
    setUser((prev) => {
      if (!prev || !prev.isMock) return prev;
      const next: AuthenticatedUser = { ...prev, role: nextRole };
      try { localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  return {
    user,
    deactivated,
    pendingAccess,
    checkingAccess,
    needsSetup,
    statusLoading,
    loading,
    error,
    notice,
    isMockAllowed: mockAllowed,
    firebaseConfigured,
    signInGoogle,
    signInAnonymous,
    setupFirstAdmin,
    signInLocal,
    registerLocal,
    enterMockMode,
    recheckAccess,
    switchMockRole,
    logout,
    clearError: () => { setError(null); setNotice(null); },
  };
}

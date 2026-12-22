import { useCallback, useEffect, useState } from 'react';
import {
  isExplicitDevMockRequested,
  isMockModeAllowed,
} from '../../config/env';
import { resetConnectionCheck } from '../../config/firebase';
import { UserRole } from '../../config/roles';
import { resetWmsRepository, setRepositoryAuthProvider } from '../../services/repository';
import type { AuthenticatedUser } from '../../types/auth';
import {
  fetchLocalAuthStatus,
  loginLocalUser,
  registerLocalUser,
  setLocalAuthToken,
  setupLocalAdmin,
  type LocalUserRecord,
} from './localAuthClient';
import type { PendingAccessInfo } from './PendingAccessScreen';

const MOCK_SESSION_KEY = 'kapi_mock_session_v1';

function mapLocalUser(rec: LocalUserRecord): AuthenticatedUser {
  return {
    uid: rec.id,
    login: rec.login,
    email: '',
    displayName: rec.displayName || rec.login,
    role: rec.role,
    isMock: false,
    emailVerified: true,
    authProvider: 'LOCAL_PASS',
  };
}

export function useAuth() {
  const mockAllowed = isMockModeAllowed();
  const devMockRequested = isExplicitDevMockRequested();

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [needsSetup, setNeedsSetup] = useState<boolean>(false);
  const [statusLoading, setStatusLoading] = useState<boolean>(!devMockRequested);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingAccess] = useState<PendingAccessInfo | null>(null);
  const [deactivated, setDeactivated] = useState<boolean>(false);

  const loadStatus = useCallback(async (isActive?: () => boolean) => {
    setStatusLoading(true);
    const res = await fetchLocalAuthStatus();
    if (isActive && !isActive()) return;
    if (res.ok) {
      setNeedsSetup(res.data.needsSetup);
      setError(null);
    } else {
      setNeedsSetup(false);
      setError(res.error);
    }
    setStatusLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    if (devMockRequested && mockAllowed) {
      try {
        const raw = localStorage.getItem(MOCK_SESSION_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as AuthenticatedUser;
          if (parsed?.isMock) {
            setRepositoryAuthProvider('MOCK');
            setUser({ ...parsed, authProvider: 'MOCK' });
          }
        }
      } catch {
        // ignore
      }
      setStatusLoading(false);
      return;
    }
    void loadStatus(() => active);
    return () => {
      active = false;
    };
  }, [devMockRequested, loadStatus, mockAllowed]);

  const finishLocalSession = useCallback((rec: LocalUserRecord) => {
    try {
      localStorage.removeItem(MOCK_SESSION_KEY);
    } catch {
      // ignore
    }
    setRepositoryAuthProvider('LOCAL_PASS');
    resetWmsRepository();
    resetConnectionCheck();
    setDeactivated(false);
    setError(null);
    setNotice(null);
    setNeedsSetup(false);
    setUser(mapLocalUser(rec));
  }, []);

  const setupFirstAdmin = useCallback(
    async (login: string, password: string, displayName?: string) => {
      setError(null);
      setNotice(null);
      const cleanLogin = login.trim();
      if (cleanLogin.length < 2) {
        setError('Login musi mieć co najmniej 2 znaki.');
        return;
      }
      if (password.length < 4) {
        setError('Hasło musi mieć co najmniej 4 znaki.');
        return;
      }
      setLoading(true);
      try {
        const res = await setupLocalAdmin({ login: cleanLogin, password, displayName });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        finishLocalSession(res.data.user);
      } finally {
        setLoading(false);
      }
    },
    [finishLocalSession],
  );

  const signInLocal = useCallback(
    async (login: string, password: string) => {
      setError(null);
      setNotice(null);
      const cleanLogin = login.trim();
      if (!cleanLogin || !password) {
        setError('Wpisz login oraz hasło.');
        return;
      }
      setLoading(true);
      try {
        const res = await loginLocalUser({ login: cleanLogin, password });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        finishLocalSession(res.data.user);
      } finally {
        setLoading(false);
      }
    },
    [finishLocalSession],
  );

  const registerLocal = useCallback(
    async (login: string, password: string, displayName?: string): Promise<boolean> => {
      setError(null);
      setNotice(null);
      const cleanLogin = login.trim();
      if (cleanLogin.length < 2) {
        setError('Login musi mieć co najmniej 2 znaki.');
        return false;
      }
      if (password.length < 4) {
        setError('Hasło musi mieć co najmniej 4 znaki.');
        return false;
      }
      setLoading(true);
      try {
        const res = await registerLocalUser({ login: cleanLogin, password, displayName });
        if (!res.ok) {
          setError(res.error);
          return false;
        }
        setNotice(res.data.message);
        return true;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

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
      authProvider: 'MOCK',
    };
    try {
      localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify(mockUser));
    } catch {
      // ignore
    }
    setRepositoryAuthProvider('MOCK');
    resetWmsRepository();
    resetConnectionCheck();
    setDeactivated(false);
    setUser(mockUser);
    setError(null);
    setNotice(null);
  }, []);

  const logout = useCallback(async () => {
    setLocalAuthToken(null);
    setError(null);
    setNotice(null);
    try {
      localStorage.removeItem(MOCK_SESSION_KEY);
    } catch {
      // ignore
    }
    resetConnectionCheck();
    resetWmsRepository();
    setDeactivated(false);
    setUser(null);
    void loadStatus();
  }, [loadStatus]);

  const switchMockRole = useCallback((nextRole: UserRole) => {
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
  }, []);

  return {
    user,
    deactivated,
    pendingAccess,
    checkingAccess: false,
    needsSetup,
    statusLoading,
    loading,
    error,
    notice,
    isMockAllowed: mockAllowed,
    setupFirstAdmin,
    signInLocal,
    registerLocal,
    enterMockMode,
    recheckAccess: async () => undefined,
    switchMockRole,
    logout,
    clearError: () => {
      setError(null);
      setNotice(null);
    },
  };
}

import type { AuthenticatedUser } from '../../types/auth';
import {
  loginLocalUser,
  registerLocalUser,
  setupLocalAdmin,
  type LocalUserRecord,
} from './localAuthClient';

export const MOCK_SESSION_KEY = 'kapi_mock_session_v1';

export function mapLocalUser(rec: LocalUserRecord): AuthenticatedUser {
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

export async function runSetupFirstAdmin(
  login: string,
  password: string,
  displayName?: string,
): Promise<{ ok: true; user: LocalUserRecord } | { ok: false; error: string }> {
  const cleanLogin = login.trim();
  if (cleanLogin.length < 2) return { ok: false, error: 'Login musi mieć co najmniej 2 znaki.' };
  if (password.length < 4) return { ok: false, error: 'Hasło musi mieć co najmniej 4 znaki.' };
  const res = await setupLocalAdmin({ login: cleanLogin, password, displayName });
  return res.ok ? { ok: true, user: res.data.user } : { ok: false, error: res.error };
}

export async function runSignInLocal(
  login: string,
  password: string,
): Promise<{ ok: true; user: LocalUserRecord } | { ok: false; error: string }> {
  const cleanLogin = login.trim();
  if (!cleanLogin || !password) return { ok: false, error: 'Wpisz login oraz hasło.' };
  const res = await loginLocalUser({ login: cleanLogin, password });
  return res.ok ? { ok: true, user: res.data.user } : { ok: false, error: res.error };
}

export async function runRegisterLocal(
  login: string,
  password: string,
  displayName?: string,
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const cleanLogin = login.trim();
  if (cleanLogin.length < 2) return { ok: false, error: 'Login musi mieć co najmniej 2 znaki.' };
  if (password.length < 4) return { ok: false, error: 'Hasło musi mieć co najmniej 4 znaki.' };
  const res = await registerLocalUser({ login: cleanLogin, password, displayName });
  return res.ok ? { ok: true, message: res.data.message } : { ok: false, error: res.error };
}

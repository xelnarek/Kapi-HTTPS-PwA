import type { UserRole } from '../../config/roles';

export interface LocalAuthStatus {
  needsSetup: boolean;
  configuredViaEnv: boolean;
  hasUsers: boolean;
}

export interface LocalUserRecord {
  id: string;
  login: string;
  displayName: string;
  role: UserRole;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  updatedById: string;
  fromEnv?: boolean;
}

interface ApiResult<T> {
  ok: true;
  data: T;
}

interface ApiFailure {
  ok: false;
  error: string;
  status: number;
}

export type LocalAuthApiResult<T> = ApiResult<T> | ApiFailure;

// Token sesji trzymany wyłącznie w pamięci RAM (nigdy w localStorage/sessionStorage).
let memoryToken: string | null = null;

export function getLocalAuthToken(): string | null {
  return memoryToken;
}

export function setLocalAuthToken(token: string | null): void {
  memoryToken = token;
}

function getBaseUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  const clean = base.endsWith('/') ? base.slice(0, -1) : base;
  return `${clean}/api/local-auth`;
}

async function requestJson<T>(
  subPath: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<LocalAuthApiResult<T>> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.auth && memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  try {
    const resp = await fetch(`${getBaseUrl()}${subPath}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const parsed = (await resp.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    if (!resp.ok || parsed.ok === false) {
      return {
        ok: false,
        status: resp.status,
        error: typeof parsed.error === 'string' && parsed.error ? parsed.error : `Błąd serwera (HTTP ${resp.status}).`,
      };
    }
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Brak połączenia z serwerem logowania.',
    };
  }
}

export async function fetchLocalAuthStatus(): Promise<LocalAuthApiResult<LocalAuthStatus>> {
  return requestJson<LocalAuthStatus>('/status');
}

export async function setupLocalAdmin(input: {
  login: string;
  displayName?: string;
  password: string;
}): Promise<LocalAuthApiResult<{ token: string; user: LocalUserRecord }>> {
  const res = await requestJson<{ token: string; user: LocalUserRecord }>('/setup', {
    method: 'POST',
    body: input,
  });
  if (res.ok) setLocalAuthToken(res.data.token);
  return res;
}

export async function loginLocalUser(input: {
  login: string;
  password: string;
}): Promise<LocalAuthApiResult<{ token: string; user: LocalUserRecord }>> {
  const res = await requestJson<{ token: string; user: LocalUserRecord }>('/login', {
    method: 'POST',
    body: input,
  });
  if (res.ok) setLocalAuthToken(res.data.token);
  return res;
}

export async function registerLocalUser(input: {
  login: string;
  displayName?: string;
  password: string;
}): Promise<LocalAuthApiResult<{ pending: boolean; message: string }>> {
  return requestJson<{ pending: boolean; message: string }>('/register', {
    method: 'POST',
    body: input,
  });
}

export async function listLocalUsers(): Promise<LocalAuthApiResult<{ users: LocalUserRecord[] }>> {
  return requestJson<{ users: LocalUserRecord[] }>('/users', { auth: true });
}

export async function createLocalUserByAdmin(input: {
  login: string;
  displayName?: string;
  password: string;
  role: UserRole;
  enabled: boolean;
}): Promise<LocalAuthApiResult<{ user: LocalUserRecord }>> {
  return requestJson<{ user: LocalUserRecord }>('/users', {
    method: 'POST',
    auth: true,
    body: input,
  });
}

export async function updateLocalUserAccess(input: {
  id: string;
  role: UserRole;
  enabled: boolean;
}): Promise<LocalAuthApiResult<{ user: LocalUserRecord }>> {
  return requestJson<{ user: LocalUserRecord }>(`/users/${encodeURIComponent(input.id)}/access`, {
    method: 'PATCH',
    auth: true,
    body: { role: input.role, enabled: input.enabled },
  });
}

export async function resetLocalUserPassword(input: {
  id: string;
  newPassword: string;
}): Promise<LocalAuthApiResult<{ ok: true }>> {
  return requestJson<{ ok: true }>(`/users/${encodeURIComponent(input.id)}/password`, {
    method: 'POST',
    auth: true,
    body: { newPassword: input.newPassword },
  });
}

export async function deleteLocalUserByAdmin(id: string): Promise<LocalAuthApiResult<{ ok: true }>> {
  return requestJson<{ ok: true }>(`/users/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    auth: true,
  });
}

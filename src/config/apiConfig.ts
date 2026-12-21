const BACKEND_URL_STORAGE_KEY = 'kapi_backend_url_v1';

export interface BackendUrlValidation {
  ok: boolean;
  normalizedUrl?: string;
  error?: string;
}

function isPrivateOrLocalHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1') return true;
  const parts = h.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^(0|[1-9]\d{0,2})$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = nums;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * Waliduje bazowy URL backendu HTTPS PWA lub lokalnego serwera Control Tower / Bridge LAN.
 */
export function validateBackendBaseUrl(rawUrl: string): BackendUrlValidation {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Podaj adres URL serwera API (np. https://api.twoja-domena.pl).' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Nieprawidłowy format adresu URL.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Dozwolone są wyłącznie protokoły https:// lub http://.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Adres serwera nie może zawierać loginu ani hasła.' };
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, error: 'Adres serwera nie może zawierać parametrów ani #.' };
  }
  if (parsed.protocol === 'http:' && !isPrivateOrLocalHost(parsed.hostname)) {
    return {
      ok: false,
      error: 'Nieszyfrowany http:// dozwolony jest wyłącznie dla localhost lub sieci prywatnej LAN.',
    };
  }
  const pathname = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
  return {
    ok: true,
    normalizedUrl: `${parsed.protocol}//${parsed.host}${pathname}`,
  };
}

export function getSavedBackendUrl(): string {
  try {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem(BACKEND_URL_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function saveBackendUrl(rawUrl: string): BackendUrlValidation {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    clearSavedBackendUrl();
    return { ok: true, normalizedUrl: '' };
  }
  const valid = validateBackendBaseUrl(trimmed);
  if (!valid.ok || !valid.normalizedUrl) return valid;
  try {
    window.localStorage.setItem(BACKEND_URL_STORAGE_KEY, valid.normalizedUrl);
  } catch {
    // ignore storage errors
  }
  return valid;
}

export function clearSavedBackendUrl(): void {
  try {
    window.localStorage.removeItem(BACKEND_URL_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function appendApiSuffix(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '');
  if (clean.endsWith('/api')) return clean;
  return `${clean}/api`;
}

export function getActiveApiBaseUrl(): string {
  const saved = getSavedBackendUrl();
  if (saved) {
    const valid = validateBackendBaseUrl(saved);
    if (valid.ok && valid.normalizedUrl) return appendApiSuffix(valid.normalizedUrl);
  }

  const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
  const envUrl = meta.env?.VITE_BACKEND_URL?.trim() ?? '';
  if (envUrl) {
    const valid = validateBackendBaseUrl(envUrl);
    if (valid.ok && valid.normalizedUrl) return appendApiSuffix(valid.normalizedUrl);
  }

  return '/Kapi-HTTPS-PwA/api';
}

export async function checkBackendHealth(overrideBaseUrl?: string): Promise<{
  ok: boolean;
  url: string;
  error?: string;
}> {
  const apiBase = overrideBaseUrl
    ? appendApiSuffix(overrideBaseUrl)
    : getActiveApiBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${apiBase}/health`, {
      method: 'GET',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, url: apiBase, error: `HTTP ${res.status}` };
    }
    const body = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    return {
      ok: Boolean(body?.ok),
      url: apiBase,
      error: body?.ok ? undefined : 'Nieprawidłowa odpowiedź /api/health',
    };
  } catch (err) {
    return {
      ok: false,
      url: apiBase,
      error: err instanceof Error && err.name === 'AbortError' ? 'Timeout 4.5 s' : 'Brak połączenia z backendem',
    };
  } finally {
    clearTimeout(timer);
  }
}

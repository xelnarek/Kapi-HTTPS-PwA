export interface BridgeValidationResult {
  ok: boolean;
  normalizedUrl?: string;
  error?: string;
  warning?: string;
}

const BRIDGE_TIMEOUT_MS = 4000;

function parseStrictIpv4Octet(part: string): number | null {
  if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
  const num = Number(part);
  if (!Number.isInteger(num) || num < 0 || num > 255) return null;
  return num;
}

function isAllowedPrivateIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const octets = parts.map(parseStrictIpv4Octet);
  if (octets.some((o) => o === null)) return false;
  const [a, b] = octets as [number, number, number, number];
  if (a === 127) return host === '127.0.0.1';
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function detectMixedContentWarning(normalizedUrl: string): string | undefined {
  try {
    const parsed = new URL(normalizedUrl);
    const host = parsed.hostname.toLowerCase();
    const isLocal = host === 'localhost' || host === '127.0.0.1';
    const isHttpsPage =
      typeof window !== 'undefined' && window.location && window.location.protocol === 'https:';
    if (isHttpsPage && parsed.protocol === 'http:' && !isLocal) {
      return 'Uwaga Mixed Content / CORS: strona HTTPS może zablokować połączenie HTTP do drukarki LAN. Użyj HTTPS na mostku lub lokalnego localhost.';
    }
  } catch {
    // ignore
  }
  return undefined;
}

/**
 * Rygorystyczny walidator URL mostka LAN dla drukarki Zebra (wywoływany przy zapisie i przed każdą wysyłką).
 */
export function validateZebraBridgeUrl(rawUrl: string): BridgeValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Podaj adres URL lokalnego mostka drukarki Zebra.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Nieprawidłowy format adresu URL.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Dozwolone są wyłącznie protokoły http:// oraz https://.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Adres mostka nie może zawierać loginu ani hasła.' };
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, error: 'Adres mostka nie może zawierać parametrów zapytania ani fragmentu #.' };
  }
  if (parsed.port === '9100') {
    return { ok: false, error: 'Port 9100 (surowy TCP) nie jest obsługiwany z przeglądarki — użyj mostka HTTP.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host.endsWith('.') || host.includes(':') || host.includes('[')) {
    return { ok: false, error: 'Dozwolony jest wyłącznie localhost, 127.0.0.1 lub prywatny adres IPv4 LAN.' };
  }

  if (host !== 'localhost' && !isAllowedPrivateIpv4(host)) {
    return {
      ok: false,
      error: 'Dozwolone są wyłącznie adresy prywatne LAN (10.x, 172.16–31.x, 192.168.x), 127.0.0.1 lub localhost.',
    };
  }

  const normalizedUrl = `${parsed.protocol}//${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}`.replace(
    /\/+$/,
    '',
  );
  return {
    ok: true,
    normalizedUrl,
    warning: detectMixedContentWarning(normalizedUrl),
  };
}

export interface BridgeRequestResult {
  ok: boolean;
  status?: number;
  error?: string;
  hostStatus?: {
    online: boolean;
    paused?: boolean;
    paperOut?: boolean;
    ribbonOut?: boolean;
    headUp?: boolean;
  };
}

export async function pingZebraBridge(rawUrl: string): Promise<BridgeRequestResult> {
  const valid = validateZebraBridgeUrl(rawUrl);
  if (!valid.ok || !valid.normalizedUrl) {
    return { ok: false, error: valid.error ?? 'Nieprawidłowy adres mostka.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BRIDGE_TIMEOUT_MS);
  try {
    const res = await fetch(`${valid.normalizedUrl}/health`, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => null)) as { status?: BridgeRequestResult['hostStatus'] } | null;
    if (res.status >= 200 && res.status < 300) {
      return { ok: true, status: res.status, hostStatus: body?.status };
    }
    return { ok: false, status: res.status, error: `Mostek odpowiedział statusem HTTP ${res.status}.` };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort
        ? 'Przekroczono limit czasu (4 s) połączenia z mostkiem LAN.'
        : 'Brak odpowiedzi z mostka LAN (sprawdź uruchomienie, CORS lub certyfikat).',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendZplToBridge(rawUrl: string, zplPayload: string): Promise<BridgeRequestResult> {
  const valid = validateZebraBridgeUrl(rawUrl);
  if (!valid.ok || !valid.normalizedUrl) {
    return { ok: false, error: valid.error ?? 'Nieprawidłowy adres mostka.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BRIDGE_TIMEOUT_MS);
  try {
    const res = await fetch(`${valid.normalizedUrl}/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: zplPayload,
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    });
    if (res.status >= 200 && res.status < 300) {
      return { ok: true, status: res.status };
    }
    return { ok: false, status: res.status, error: `Mostek odrzucił wydruk (HTTP ${res.status}).` };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort
        ? 'Przekroczono limit czasu (4 s) podczas wysyłki etykiety.'
        : 'Nie udało się wysłać ZPL do mostka LAN.',
    };
  } finally {
    clearTimeout(timer);
  }
}

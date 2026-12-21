export const INSTALLATION_ID_STORAGE_KEY = 'kapi_installation_id_v1';

/**
 * Zwraca lub tworzy trwały identyfikator instalacji CSPRNG (crypto.randomUUID())
 * per profil przeglądarki / Dual App. Zero fingerprintingu sprzętowego.
 */
export function getOrCreateInstallationId(): string {
  if (typeof window === 'undefined') {
    return 'server-instance-0000-0000';
  }
  try {
    const existing = window.localStorage.getItem(INSTALLATION_ID_STORAGE_KEY);
    if (existing && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(existing)) {
      return existing;
    }
    const fresh = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `inst-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(INSTALLATION_ID_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return 'fallback-session-identity';
  }
}

/**
 * Format identyfikatora dokumentu w kolekcji active_users: {uid}__{installationId}
 * Pozwala na jednoczesne działanie 2 urządzeń (np. Dual App / telefon + tablet)
 * bez kasowania lub nadpisywania cudzych sesji.
 */
export function buildActiveUserDocId(uid: string, installationId: string): string {
  const cleanUid = uid.trim();
  const cleanInst = installationId.trim();
  return `${cleanUid}__${cleanInst}`;
}

export function parseActiveUserDocId(docId: string): { uid: string; installationId: string } | null {
  const parts = docId.split('__');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }
  return { uid: parts[0], installationId: parts[1] };
}

/**
 * Zwraca neutralną etykietę urządzenia bez ujawniania danych osobowych.
 */
export function getDeviceLabel(): string {
  if (typeof window === 'undefined') return 'Serwer';
  const ua = window.navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android WMS';
  if (/iPhone|iPad/i.test(ua)) return 'iOS Terminal';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Mac/i.test(ua)) return 'macOS Workstation';
  if (/Linux/i.test(ua)) return 'Linux Terminal';
  return 'Przeglądarka WMS';
}

export interface ActiveUserPresenceInput {
  uid: string;
  role: string;
  initials: string;
  deviceLabel?: string;
  installationId?: string;
}

export interface ActiveUserPresenceRecord {
  ownerUid: string;
  installationId: string;
  role: string;
  initials: string;
  deviceLabel: string;
  lastActiveAt: number;
  createdAt: number;
  updatedAt: number;
}

/**
 * Tworzy rekord obecności bez pól PII (zero email, zero telefonu).
 */
export function createActiveUserRecord(input: ActiveUserPresenceInput): ActiveUserPresenceRecord {
  const now = Date.now();
  const instId = input.installationId || getOrCreateInstallationId();
  return {
    ownerUid: input.uid.trim(),
    installationId: instId,
    role: input.role,
    initials: input.initials.trim().slice(0, 8),
    deviceLabel: (input.deviceLabel || getDeviceLabel()).slice(0, 32),
    lastActiveAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

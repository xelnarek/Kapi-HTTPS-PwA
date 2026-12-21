import firebaseAppletConfig from '../../firebase-applet-config.json' with { type: 'json' };

export interface FirebaseEnvConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  databaseId: string;
  region: string;
  functionsRegion: string;
  recaptchaSiteKey: string;
}

const MOCK_SESSION_KEY = 'kapi_mock_session_v1';

function readEnv(key: string): string {
  const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
  const val = meta.env?.[key];
  return typeof val === 'string' ? val.trim() : '';
}

export function getBackendEnvUrl(): string {
  return readEnv('VITE_BACKEND_URL');
}

function readBundled(key: keyof typeof firebaseAppletConfig): string {
  const raw = firebaseAppletConfig?.[key];
  return typeof raw === 'string' ? raw.trim() : '';
}

export function getFirebaseEnv(): FirebaseEnvConfig {
  const envDbId = readEnv('VITE_FIREBASE_DATABASE_ID');
  const bundledDbId = readBundled('firestoreDatabaseId');
  const databaseId =
    (envDbId && envDbId !== '(default)' ? envDbId : '') ||
    bundledDbId ||
    envDbId ||
    '(default)';

  return {
    apiKey: readEnv('VITE_FIREBASE_API_KEY') || readBundled('apiKey'),
    authDomain: readEnv('VITE_FIREBASE_AUTH_DOMAIN') || readBundled('authDomain'),
    projectId: readEnv('VITE_FIREBASE_PROJECT_ID') || readBundled('projectId'),
    storageBucket: readEnv('VITE_FIREBASE_STORAGE_BUCKET') || readBundled('storageBucket'),
    messagingSenderId: readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID') || readBundled('messagingSenderId'),
    appId: readEnv('VITE_FIREBASE_APP_ID') || readBundled('appId'),
    databaseId,
    region: readEnv('VITE_FIREBASE_REGION') || 'eur3',
    functionsRegion: readEnv('VITE_FIREBASE_FUNCTIONS_REGION') || 'europe-west1',
    recaptchaSiteKey: readEnv('VITE_RECAPTCHA_SITE_KEY') || readBundled('recaptchaSiteKey'),
  };
}

export function hasValidFirebaseConfig(env: FirebaseEnvConfig = getFirebaseEnv()): boolean {
  return Boolean(
    env.apiKey &&
      env.authDomain &&
      env.projectId &&
      env.appId,
  );
}

export function isFirebaseConfigured(): boolean {
  return hasValidFirebaseConfig();
}

export function isProd(): boolean {
  const meta = import.meta as unknown as { env?: { PROD?: boolean } };
  return Boolean(meta.env?.PROD);
}

export function isMockModeAllowed(prodMode: boolean = isProd()): boolean {
  return !prodMode;
}

export function isExplicitDevMockRequested(): boolean {
  if (!isMockModeAllowed()) return false;
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('mock') === '1' || params.get('autostart') === '1') {
    return true;
  }
  try {
    const raw = window.localStorage.getItem(MOCK_SESSION_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { isMock?: unknown };
    return parsed?.isMock === true;
  } catch {
    return false;
  }
}

export function getProductionConfigBlockerReason(
  prodMode: boolean = isProd(),
  configured: boolean = isFirebaseConfigured(),
): string | null {
  if (prodMode && !configured) {
    return 'Brak konfiguracji produkcyjnej Firebase (apiKey / authDomain / projectId / appId). Ciche przejście do trybu MOCK jest zablokowane.';
  }
  return null;
}

export function safeLog(level: 'warn' | 'error' | 'info', message: string, detail?: unknown): void {
  if (isProd()) {
    if (level === 'error') {
      console.error(`[WMS] ${message}`);
    } else if (level === 'warn') {
      console.warn(`[WMS] ${message}`);
    }
    return;
  }
  if (detail !== undefined) {
    console[level](`[WMS] ${message}`, detail);
  } else {
    console[level](`[WMS] ${message}`);
  }
}

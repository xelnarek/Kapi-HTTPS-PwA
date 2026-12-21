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

function readEnv(key: string): string {
  const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
  const val = meta.env?.[key];
  return typeof val === 'string' ? val.trim() : '';
}

export function getFirebaseEnv(): FirebaseEnvConfig {
  return {
    apiKey: readEnv('VITE_FIREBASE_API_KEY'),
    authDomain: readEnv('VITE_FIREBASE_AUTH_DOMAIN'),
    projectId: readEnv('VITE_FIREBASE_PROJECT_ID'),
    storageBucket: readEnv('VITE_FIREBASE_STORAGE_BUCKET'),
    messagingSenderId: readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID'),
    appId: readEnv('VITE_FIREBASE_APP_ID'),
    databaseId: readEnv('VITE_FIREBASE_DATABASE_ID') || '(default)',
    region: readEnv('VITE_FIREBASE_REGION') || 'eur3',
    functionsRegion: readEnv('VITE_FIREBASE_FUNCTIONS_REGION') || 'europe-west1',
    recaptchaSiteKey: readEnv('VITE_RECAPTCHA_SITE_KEY'),
  };
}

export function isFirebaseConfigured(): boolean {
  const env = getFirebaseEnv();
  return Boolean(
    env.apiKey &&
      env.authDomain &&
      env.projectId &&
      env.appId,
  );
}

export function isProd(): boolean {
  const meta = import.meta as unknown as { env?: { PROD?: boolean } };
  return Boolean(meta.env?.PROD);
}

/**
 * Logs diagnostic messages safely without leaking PII (email, uid, displayName) in production.
 */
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

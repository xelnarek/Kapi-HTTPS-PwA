import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check';
import { getFirebaseEnv, isFirebaseConfigured, safeLog } from './env';

export interface FirebaseBundle {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  storage: FirebaseStorage;
  appCheck: AppCheck | null;
}

let cachedBundle: FirebaseBundle | null = null;
let connectionCheckPromise: Promise<void> | null = null;

export async function verifyFirestoreConnection(db?: Firestore): Promise<void> {
  const targetDb = db ?? cachedBundle?.db;
  if (!targetDb || !cachedBundle?.auth.currentUser) return;
  if (connectionCheckPromise) return connectionCheckPromise;
  connectionCheckPromise = (async () => {
    try {
      await getDocFromServer(doc(targetDb, 'test', 'connection'));
    } catch (error) {
      if (error instanceof Error && error.message.includes('the client is offline')) {
        safeLog('warn', 'Brak połączenia z serwerem Firestore przy inicjalizacji (tryb offline).');
      }
      connectionCheckPromise = null;
    }
  })();
  return connectionCheckPromise;
}

export function resetConnectionCheck(): void {
  connectionCheckPromise = null;
}

export function getFirebaseBundle(): FirebaseBundle | null {
  if (!isFirebaseConfigured()) {
    return null;
  }
  if (cachedBundle) {
    return cachedBundle;
  }

  const env = getFirebaseEnv();
  const app = initializeApp({
    apiKey: env.apiKey,
    authDomain: env.authDomain,
    projectId: env.projectId,
    storageBucket: env.storageBucket || undefined,
    messagingSenderId: env.messagingSenderId || undefined,
    appId: env.appId,
  });

  let appCheck: AppCheck | null = null;
  if (env.recaptchaSiteKey) {
    try {
      appCheck = initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(env.recaptchaSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch (err) {
      safeLog('warn', 'Nie udało się zainicjalizować ochrony App Check', err);
    }
  }

  const auth = getAuth(app);
  const dbId = env.databaseId && env.databaseId !== '(default)' ? env.databaseId : undefined;
  let db: Firestore;
  try {
    db = initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      dbId,
    );
  } catch (err) {
    safeLog('warn', 'Używam domyślnej pamięci Firestore (fallback)', err);
    db = dbId ? getFirestore(app, dbId) : getFirestore(app);
  }
  const storage = getStorage(app);

  cachedBundle = { app, auth, db, storage, appCheck };
  return cachedBundle;
}

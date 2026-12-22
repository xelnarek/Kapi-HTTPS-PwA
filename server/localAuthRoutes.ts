import express, { type NextFunction, type Request, type Response } from 'express';
import { UserRole } from '../src/config/roles';
import {
  getEnvAdminCredentials,
  isValidRole,
  LocalAuthStore,
  makeEnvAdminPublicUser,
  normalizeLoginKey,
  signSessionToken,
  timingSafeEqualText,
  toPublicUser,
  verifyPassword,
  verifySessionToken,
  type PublicLocalUser,
} from './localAuthStore';

interface LocalAuthedRequest extends Request {
  localUser?: PublicLocalUser;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 60_000;
const MAX_FAILED_MAP_ENTRIES = 2048;

export function createLocalAuthRouter(customStore?: LocalAuthStore): express.Router {
  const router = express.Router();
  const store = customStore ?? new LocalAuthStore();
  const failedMap = new Map<string, { count: number; lockedUntil: number; updatedAt: number }>();

  const pruneFailedMap = (now: number): void => {
    if (failedMap.size < MAX_FAILED_MAP_ENTRIES) return;
    for (const [k, v] of failedMap.entries()) {
      if ((v.lockedUntil > 0 && v.lockedUntil <= now) || now - v.updatedAt > LOCK_DURATION_MS * 10) {
        failedMap.delete(k);
      }
    }
    if (failedMap.size >= MAX_FAILED_MAP_ENTRIES) {
      const firstKey = failedMap.keys().next().value;
      if (firstKey !== undefined) failedMap.delete(firstKey);
    }
  };

  const getRateKey = (req: Request, login: string): string => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    return `${ip}:${normalizeLoginKey(login)}`;
  };

  const checkLock = (key: string): number => {
    const entry = failedMap.get(key);
    if (!entry) return 0;
    const now = Date.now();
    if (entry.lockedUntil > now) {
      return Math.ceil((entry.lockedUntil - now) / 1000);
    }
    if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
      failedMap.delete(key);
    }
    return 0;
  };

  const recordFailure = (key: string): void => {
    const now = Date.now();
    pruneFailedMap(now);
    const prev = failedMap.get(key) ?? { count: 0, lockedUntil: 0, updatedAt: now };
    const count = prev.count + 1;
    const lockedUntil = count >= MAX_FAILED_ATTEMPTS ? now + LOCK_DURATION_MS : 0;
    failedMap.set(key, { count, lockedUntil, updatedAt: now });
  };

  const resolveBearerUser = (req: Request): PublicLocalUser | null => {
    const header = req.header('authorization') ?? '';
    const m = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (!m) return null;
    const payload = verifySessionToken(m[1]);
    if (!payload) return null;

    if (payload.env) {
      const envAdmin = getEnvAdminCredentials();
      if (!envAdmin || envAdmin.loginKey !== normalizeLoginKey(payload.login)) {
        return null;
      }
      return makeEnvAdminPublicUser(envAdmin.login);
    }

    const rec = store.findById(payload.sub);
    if (!rec || !rec.enabled) return null;
    if ((payload.ver ?? 1) !== (rec.tokenVersion ?? 1)) return null;
    return toPublicUser(rec);
  };

  const requireLocalAuth = (req: LocalAuthedRequest, res: Response, next: NextFunction): void => {
    const user = resolveBearerUser(req);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Sesja wygasła lub konto jest nieaktywne.' });
      return;
    }
    req.localUser = user;
    next();
  };

  const requireLocalAdmin = (req: LocalAuthedRequest, res: Response, next: NextFunction): void => {
    requireLocalAuth(req, res, () => {
      if (req.localUser?.role !== UserRole.ADMIN) {
        res.status(403).json({ ok: false, error: 'Wymagane uprawnienia Administratora.' });
        return;
      }
      next();
    });
  };

  router.get('/status', (_req, res) => {
    const envAdmin = getEnvAdminCredentials();
    const hasUsers = store.hasUsers();
    res.json({
      ok: true,
      configuredViaEnv: Boolean(envAdmin),
      hasUsers,
      needsSetup: !envAdmin && !hasUsers,
    });
  });

  router.post('/setup', (req, res) => {
    const envAdmin = getEnvAdminCredentials();
    if (envAdmin || store.hasUsers()) {
      res.status(409).json({
        ok: false,
        error: 'Konto administratora zostało już skonfigurowane. Zaloguj się istniejącym loginem i hasłem.',
      });
      return;
    }
    const login = typeof req.body?.login === 'string' ? req.body.login : '';
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const created = store.createUser({
      login,
      displayName,
      password,
      role: UserRole.ADMIN,
      enabled: true,
      updatedById: 'initial-setup',
    });
    if (!created.ok) {
      res.status(created.status).json({ ok: false, error: created.error });
      return;
    }
    const token = signSessionToken(created.user);
    res.status(201).json({ ok: true, token, user: created.user });
  });

  router.post('/login', (req, res) => {
    const login = typeof req.body?.login === 'string' ? req.body.login.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!login || !password) {
      res.status(400).json({ ok: false, error: 'Wpisz login oraz hasło.' });
      return;
    }

    const rateKey = getRateKey(req, login);
    const lockSec = checkLock(rateKey);
    if (lockSec > 0) {
      res.status(429).json({
        ok: false,
        error: `Zbyt wiele nieudanych prób logowania. Odczekaj ${lockSec} s.`,
      });
      return;
    }

    const envAdmin = getEnvAdminCredentials();
    if (envAdmin && envAdmin.loginKey === normalizeLoginKey(login)) {
      if (timingSafeEqualText(password, envAdmin.passcode)) {
        failedMap.delete(rateKey);
        const user = makeEnvAdminPublicUser(envAdmin.login);
        res.json({ ok: true, token: signSessionToken(user), user });
        return;
      }
      recordFailure(rateKey);
      res.status(401).json({ ok: false, error: 'Nieprawidłowy login lub hasło.' });
      return;
    }

    const rec = store.findByLogin(login);
    if (!rec || !verifyPassword(password, rec.passwordHash)) {
      recordFailure(rateKey);
      res.status(401).json({ ok: false, error: 'Nieprawidłowy login lub hasło.' });
      return;
    }

    failedMap.delete(rateKey);
    if (!rec.enabled) {
      res.status(403).json({
        ok: false,
        error: 'Konto oczekuje na akceptację administratora lub zostało dezaktywowane.',
      });
      return;
    }

    const user = toPublicUser(rec);
    res.json({ ok: true, token: signSessionToken(user), user });
  });

  router.post('/register', (req, res) => {
    const login = typeof req.body?.login === 'string' ? req.body.login : '';
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const envAdmin = getEnvAdminCredentials();
    if (!envAdmin && !store.hasUsers()) {
      res.status(409).json({
        ok: false,
        error: 'Najpierw utwórz konto administratora w formularzu pierwszego uruchomienia.',
      });
      return;
    }
    const created = store.createUser({
      login,
      displayName,
      password,
      role: UserRole.WAREHOUSE,
      enabled: false,
      updatedById: 'self-registration',
    });
    if (!created.ok) {
      res.status(created.status).json({ ok: false, error: created.error });
      return;
    }
    res.status(201).json({
      ok: true,
      pending: true,
      message: 'Prośba o dostęp została wysłana. Administrator musi zatwierdzić Twoje konto w zakładce ZESPÓŁ.',
    });
  });

  router.get('/me', requireLocalAuth, (req: LocalAuthedRequest, res) => {
    res.json({ ok: true, user: req.localUser });
  });

  router.get('/users', requireLocalAdmin, (_req, res) => {
    res.json({ ok: true, users: store.listPublicUsers() });
  });

  router.post('/users', requireLocalAdmin, (req: LocalAuthedRequest, res) => {
    const login = typeof req.body?.login === 'string' ? req.body.login : '';
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role = isValidRole(req.body?.role) ? req.body.role : UserRole.WAREHOUSE;
    const enabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : true;

    const created = store.createUser({
      login,
      displayName,
      password,
      role,
      enabled,
      updatedById: req.localUser!.id,
    });
    if (!created.ok) {
      res.status(created.status).json({ ok: false, error: created.error });
      return;
    }
    res.status(201).json({ ok: true, user: created.user });
  });

  router.patch('/users/:id/access', requireLocalAdmin, (req: LocalAuthedRequest, res) => {
    const role = req.body?.role;
    const enabled = req.body?.enabled;
    if (!isValidRole(role) || typeof enabled !== 'boolean') {
      res.status(400).json({ ok: false, error: 'Nieprawidłowa rola lub status konta.' });
      return;
    }
    const updated = store.updateAccess({
      actorId: req.localUser!.id,
      targetId: String(req.params.id),
      role,
      enabled,
    });
    if (!updated.ok) {
      res.status(updated.status).json({ ok: false, error: updated.error });
      return;
    }
    res.json({ ok: true, user: updated.user });
  });

  router.post('/users/:id/password', requireLocalAdmin, (req: LocalAuthedRequest, res) => {
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const updated = store.resetPassword({
      actorId: req.localUser!.id,
      targetId: String(req.params.id),
      newPassword,
    });
    if (!updated.ok) {
      res.status(updated.status).json({ ok: false, error: updated.error });
      return;
    }
    res.json({ ok: true });
  });

  router.delete('/users/:id', requireLocalAdmin, (req: LocalAuthedRequest, res) => {
    const removed = store.deleteUser({
      actorId: req.localUser!.id,
      targetId: String(req.params.id),
    });
    if (!removed.ok) {
      res.status(removed.status).json({ ok: false, error: removed.error });
      return;
    }
    res.json({ ok: true });
  });

  return router;
}

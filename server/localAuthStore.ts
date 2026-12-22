import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UserRole } from '../src/config/roles';

export interface LocalAuthRecord {
  id: string;
  login: string;
  loginKey: string;
  displayName: string;
  passwordHash: string;
  role: UserRole;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  updatedById: string;
  tokenVersion?: number;
}

export interface PublicLocalUser {
  id: string;
  login: string;
  displayName: string;
  role: UserRole;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  updatedById: string;
  fromEnv?: boolean;
  tokenVersion?: number;
}

export interface LocalSessionPayload {
  sub: string;
  login: string;
  displayName: string;
  role: UserRole;
  exp: number;
  iat: number;
  ver?: number;
  env?: boolean;
}

const DEFAULT_STORE_PATH = path.resolve(process.cwd(), 'data', 'local-auth.json');
const SESSION_TTL_SEC = 12 * 60 * 60;
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

export function normalizeLoginKey(raw: string): string {
  return raw.trim().toLowerCase();
}

export function sanitizeLogin(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 64);
}

export function sanitizeDisplayName(raw: string, fallback: string): string {
  const clean = raw.trim().replace(/\s+/g, ' ').slice(0, 80);
  return clean || fallback;
}

export function isValidRole(raw: unknown): raw is UserRole {
  return (
    raw === UserRole.ADMIN ||
    raw === UserRole.MANAGER ||
    raw === UserRole.OFFICE ||
    raw === UserRole.WAREHOUSE
  );
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex || expectedHex.length !== 128) return false;
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function timingSafeEqualText(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getSigningSecret(): string {
  const envSecret = process.env.LOCAL_AUTH_SECRET?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : EPHEMERAL_SECRET;
}

function toBase64Url(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(seg: string): Buffer {
  const norm = seg.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  return Buffer.from(`${norm}${pad}`, 'base64');
}

export function signSessionToken(user: PublicLocalUser): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: LocalSessionPayload = {
    sub: user.id,
    login: user.login,
    displayName: user.displayName,
    role: user.role,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SEC,
    ver: user.tokenVersion ?? 1,
    env: Boolean(user.fromEnv),
  };
  const headerB64 = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'KAPI-LOCAL' }));
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const data = `${headerB64}.${payloadB64}`;
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(data).digest();
  return `${data}.${toBase64Url(sig)}`;
}

export function verifySessionToken(token: string): LocalSessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;
  try {
    const data = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(data).digest();
    const actualSig = fromBase64Url(sigB64);
    if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
      return null;
    }
    const header = JSON.parse(fromBase64Url(headerB64).toString('utf8')) as { alg?: string; typ?: string };
    if (header.alg !== 'HS256' || header.typ !== 'KAPI-LOCAL') return null;
    const payload = JSON.parse(fromBase64Url(payloadB64).toString('utf8')) as LocalSessionPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      typeof payload.sub !== 'string' ||
      !payload.sub ||
      typeof payload.login !== 'string' ||
      !isValidRole(payload.role) ||
      typeof payload.iat !== 'number' ||
      payload.iat > nowSec + 300 ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function toPublicUser(rec: LocalAuthRecord): PublicLocalUser {
  return {
    id: rec.id,
    login: rec.login,
    displayName: rec.displayName,
    role: rec.role,
    enabled: rec.enabled,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    updatedById: rec.updatedById,
    tokenVersion: rec.tokenVersion ?? 1,
  };
}

export function getEnvAdminCredentials(): { login: string; loginKey: string; passcode: string } | null {
  const login = sanitizeLogin(process.env.ADMIN_LOGIN ?? '');
  const passcode = process.env.ADMIN_PASSCODE ?? '';
  if (!login || !passcode) return null;
  return { login, loginKey: normalizeLoginKey(login), passcode };
}

export function makeEnvAdminPublicUser(login: string): PublicLocalUser {
  const now = Date.now();
  return {
    id: 'env-admin',
    login,
    displayName: login,
    role: UserRole.ADMIN,
    enabled: true,
    createdAt: now,
    updatedAt: now,
    updatedById: 'env-system',
    fromEnv: true,
  };
}

export class LocalAuthStore {
  private readonly filePath: string;
  private users: LocalAuthRecord[] = [];
  private loaded = false;

  constructor(customFilePath?: string) {
    this.filePath = customFilePath ?? DEFAULT_STORE_PATH;
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as { users?: unknown };
        if (Array.isArray(parsed.users)) {
          this.users = parsed.users.filter(
            (u): u is LocalAuthRecord =>
              Boolean(u) &&
              typeof u === 'object' &&
              typeof (u as LocalAuthRecord).id === 'string' &&
              typeof (u as LocalAuthRecord).loginKey === 'string' &&
              typeof (u as LocalAuthRecord).passwordHash === 'string' &&
              isValidRole((u as LocalAuthRecord).role),
          );
        }
      }
    } catch {
      this.users = [];
    }
  }

  private persist(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    const body = JSON.stringify({ version: 1, users: this.users }, null, 2);
    fs.writeFileSync(tmp, body, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  hasUsers(): boolean {
    this.ensureLoaded();
    return this.users.length > 0;
  }

  listPublicUsers(): PublicLocalUser[] {
    this.ensureLoaded();
    const list = this.users.map(toPublicUser);
    const envAdmin = getEnvAdminCredentials();
    if (envAdmin) {
      return [makeEnvAdminPublicUser(envAdmin.login), ...list];
    }
    return list;
  }

  findByLogin(login: string): LocalAuthRecord | null {
    this.ensureLoaded();
    const key = normalizeLoginKey(login);
    return this.users.find((u) => u.loginKey === key) ?? null;
  }

  findById(id: string): LocalAuthRecord | null {
    this.ensureLoaded();
    return this.users.find((u) => u.id === id) ?? null;
  }

  countActiveAdmins(includeEnv: boolean = true): number {
    this.ensureLoaded();
    const storedAdmins = this.users.filter((u) => u.enabled && u.role === UserRole.ADMIN).length;
    return storedAdmins + (includeEnv && getEnvAdminCredentials() ? 1 : 0);
  }

  createUser(input: {
    login: string;
    displayName?: string;
    password: string;
    role: UserRole;
    enabled: boolean;
    updatedById: string;
  }): { ok: true; user: PublicLocalUser } | { ok: false; status: number; error: string } {
    this.ensureLoaded();
    const login = sanitizeLogin(input.login);
    const loginKey = normalizeLoginKey(login);
    if (login.length < 2) {
      return { ok: false, status: 400, error: 'Login musi mieć co najmniej 2 znaki.' };
    }
    if (input.password.length < 4) {
      return { ok: false, status: 400, error: 'Hasło musi mieć co najmniej 4 znaki.' };
    }
    if (input.password.length > 128) {
      return { ok: false, status: 400, error: 'Hasło jest zbyt długie (maks. 128 znaków).' };
    }
    const envAdmin = getEnvAdminCredentials();
    if (envAdmin && envAdmin.loginKey === loginKey) {
      return { ok: false, status: 409, error: 'Ten login jest zarezerwowany przez administratora serwera.' };
    }
    if (this.users.some((u) => u.loginKey === loginKey)) {
      return { ok: false, status: 409, error: 'Taki login już istnieje.' };
    }
    const now = Date.now();
    const rec: LocalAuthRecord = {
      id: `loc-${crypto.randomUUID()}`,
      login,
      loginKey,
      displayName: sanitizeDisplayName(input.displayName ?? '', login),
      passwordHash: hashPassword(input.password),
      role: input.role,
      enabled: input.enabled,
      createdAt: now,
      updatedAt: now,
      updatedById: input.updatedById,
      tokenVersion: 1,
    };
    this.users.push(rec);
    this.persist();
    return { ok: true, user: toPublicUser(rec) };
  }

  updateAccess(input: {
    actorId: string;
    targetId: string;
    role: UserRole;
    enabled: boolean;
  }): { ok: true; user: PublicLocalUser } | { ok: false; status: number; error: string } {
    this.ensureLoaded();
    const rec = this.users.find((u) => u.id === input.targetId);
    if (!rec) return { ok: false, status: 404, error: 'Nie znaleziono użytkownika.' };
    if (input.actorId === rec.id && !input.enabled) {
      return { ok: false, status: 400, error: 'Nie możesz dezaktywować własnego konta.' };
    }
    if (input.actorId === rec.id && input.role !== rec.role) {
      return { ok: false, status: 400, error: 'Nie możesz zmienić własnej roli.' };
    }
    const losesAdmin =
      rec.enabled && rec.role === UserRole.ADMIN && (!input.enabled || input.role !== UserRole.ADMIN);
    if (losesAdmin && this.countActiveAdmins(true) <= 1) {
      return { ok: false, status: 400, error: 'Nie można odebrać uprawnień ostatniemu aktywnemu Administratorowi.' };
    }
    rec.role = input.role;
    rec.enabled = input.enabled;
    rec.updatedAt = Date.now();
    rec.updatedById = input.actorId;
    this.persist();
    return { ok: true, user: toPublicUser(rec) };
  }

  resetPassword(input: {
    actorId: string;
    targetId: string;
    newPassword: string;
  }): { ok: true } | { ok: false; status: number; error: string } {
    this.ensureLoaded();
    if (input.newPassword.length < 4 || input.newPassword.length > 128) {
      return { ok: false, status: 400, error: 'Nowe hasło musi mieć od 4 do 128 znaków.' };
    }
    const rec = this.users.find((u) => u.id === input.targetId);
    if (!rec) return { ok: false, status: 404, error: 'Nie znaleziono użytkownika.' };
    rec.passwordHash = hashPassword(input.newPassword);
    rec.tokenVersion = (rec.tokenVersion ?? 1) + 1;
    rec.updatedAt = Date.now();
    rec.updatedById = input.actorId;
    this.persist();
    return { ok: true };
  }

  deleteUser(input: {
    actorId: string;
    targetId: string;
  }): { ok: true } | { ok: false; status: number; error: string } {
    this.ensureLoaded();
    const idx = this.users.findIndex((u) => u.id === input.targetId);
    if (idx === -1) return { ok: false, status: 404, error: 'Nie znaleziono użytkownika.' };
    const rec = this.users[idx];
    if (rec.id === input.actorId) {
      return { ok: false, status: 400, error: 'Nie możesz usunąć własnego konta.' };
    }
    if (rec.enabled && rec.role === UserRole.ADMIN && this.countActiveAdmins(true) <= 1) {
      return { ok: false, status: 400, error: 'Nie możesz usunąć ostatniego aktywnego Administratora.' };
    }
    this.users.splice(idx, 1);
    this.persist();
    return { ok: true };
  }
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { UserRole } from '../src/config/roles';

export interface VerifiedAuthUser {
  uid: string;
  role: UserRole;
  emailVerified: boolean;
}

export interface AuthedRequest extends Request {
  authUser?: VerifiedAuthUser;
}

const SECURE_TOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;
let customVerifierForTests: ((token: string) => Promise<VerifiedAuthUser | null>) | null = null;

export function setTokenVerifierForTests(
  fn: ((token: string) => Promise<VerifiedAuthUser | null>) | null,
): void {
  customVerifierForTests = fn;
}

export function getFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId) return parsed.projectId;
    }
  } catch {
    // ignore
  }
  return 'kapi-kluska';
}

function decodeBase64Url(segment: string): Buffer {
  const norm = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  return Buffer.from(`${norm}${pad}`, 'base64');
}

async function fetchPublicCerts(): Promise<Record<string, string>> {
  if (cachedCerts && Date.now() < cachedCerts.expiresAt) {
    return cachedCerts.certs;
  }
  const resp = await fetch(SECURE_TOKEN_CERTS_URL);
  if (!resp.ok) {
    throw new Error(`Nie udało się pobrać certyfikatów Google Auth (HTTP ${resp.status}).`);
  }
  const cc = resp.headers.get('cache-control') ?? '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3_600_000;
  const certs = (await resp.json()) as Record<string, string>;
  cachedCerts = { certs, expiresAt: Date.now() + Math.max(60_000, ttlMs) };
  return certs;
}

function normalizeRole(raw: unknown): UserRole {
  const r = typeof raw === 'string' ? raw.toUpperCase() : '';
  if (r === 'ADMIN') return UserRole.ADMIN;
  if (r === 'MANAGER') return UserRole.MANAGER;
  if (r === 'OFFICE') return UserRole.OFFICE;
  return UserRole.WAREHOUSE;
}

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedAuthUser | null> {
  if (customVerifierForTests) {
    return customVerifierForTests(token);
  }
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email_verified?: boolean;
    role?: string;
    warehouse?: boolean;
  };
  try {
    header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8'));
    payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8'));
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || !header.kid) return null;

  const projectId = getFirebaseProjectId();
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300 ||
    payload.email_verified !== true
  ) {
    return null;
  }

  const certs = await fetchPublicCerts();
  const pem = certs[header.kid];
  if (!pem) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const sigBuf = decodeBase64Url(parts[2]);
  const valid = verifier.verify(pem, sigBuf);
  if (!valid) return null;

  return {
    uid: payload.sub,
    role: normalizeRole(payload.role),
    emailVerified: true,
  };
}

export function requireFirebaseAuth(allowedRoles?: readonly UserRole[]) {
  return async (req: AuthedRequest, res: Response, next: NextFunction): Promise<void> => {
    // Awaryjny bypass wyłącznie lokalnie w trybie dev (nigdy na produkcji!)
    if (process.env.NODE_ENV !== 'production' && process.env.DEV_AUTH_BYPASS === 'true') {
      const devRole = normalizeRole(req.header('x-dev-role'));
      if (allowedRoles && !allowedRoles.includes(devRole)) {
        res.status(403).json({ ok: false, error: 'Brak wymaganych uprawnień RBAC.' });
        return;
      }
      req.authUser = { uid: 'dev-local', role: devRole, emailVerified: true };
      next();
      return;
    }

    const authHeader = req.header('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!match) {
      res.status(401).json({ ok: false, error: 'Wymagana autoryzacja Firebase Bearer Token.' });
      return;
    }

    try {
      const verified = await verifyFirebaseIdToken(match[1]);
      if (!verified) {
        res.status(401).json({ ok: false, error: 'Nieprawidłowy lub wygasły token Firebase.' });
        return;
      }
      if (allowedRoles && !allowedRoles.includes(verified.role)) {
        res.status(403).json({ ok: false, error: 'Brak wymaganej roli magazynowej.' });
        return;
      }
      req.authUser = verified;
      next();
    } catch {
      res.status(401).json({ ok: false, error: 'Błąd weryfikacji sesji Firebase.' });
    }
  };
}

const BUILTIN_TRUSTED_ORIGINS = new Set(['https://xelnarek.github.io']);

function normalizeOriginUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return `${parsed.protocol}//${parsed.host}`.toLowerCase();
  } catch {
    return null;
  }
}

export function checkTrustedOrigin(req: Request): boolean {
  const origin = req.header('origin');
  if (!origin) return true; // same-origin / server-to-server
  try {
    const parsed = new URL(origin);
    const normalizedOrigin = `${parsed.protocol}//${parsed.host}`.toLowerCase();
    const parsedHost = parsed.host.toLowerCase();
    const h = parsed.hostname.toLowerCase();
    if (h === 'localhost' || h === '127.0.0.1') return true;
    if (BUILTIN_TRUSTED_ORIGINS.has(normalizedOrigin)) return true;

    // Żądania same-origin kierowane przez proxy Cloud Run / AI Studio / własną domenę
    const candidateHosts = [req.header('x-forwarded-host'), req.header('host')]
      .flatMap((val) => (val ?? '').split(','))
      .map((val) => val.trim().toLowerCase())
      .filter(Boolean);
    if (candidateHosts.includes(parsedHost)) return true;

    // Jeśli proxy wewnętrzne nadpisało nagłówek Host, przeglądarka wysyła chroniony nagłówek Sec-Fetch-Site: same-origin
    if ((req.header('sec-fetch-site') ?? '').trim().toLowerCase() === 'same-origin') {
      return true;
    }

    // Adresy aplikacji wstrzykiwane środowiskowo (APP_URL / SHARED_APP_URL)
    const envAppOrigins = [process.env.APP_URL, process.env.SHARED_APP_URL]
      .map((val) => normalizeOriginUrl(val))
      .filter((val): val is string => Boolean(val));
    if (envAppOrigins.includes(normalizedOrigin)) return true;

    const extra = (process.env.CONTROL_TOWER_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    return extra.includes(normalizedOrigin) || extra.includes(origin);
  } catch {
    return false;
  }
}

export function applyCorsHeaders(req: Request, res: Response, extraHeaders?: string): boolean {
  if (!checkTrustedOrigin(req)) {
    res.status(403).json({ ok: false, error: 'Niedozwolony Origin żądania.' });
    return false;
  }
  const origin = req.header('origin');
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      `Content-Type, Authorization, X-Dev-Role${extraHeaders ? `, ${extraHeaders}` : ''}`,
    );
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return false;
  }
  return true;
}

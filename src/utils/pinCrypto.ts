import { PIN_LIMITS } from '../config/constants';
import type { ShiftOperator } from '../types/auth';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function isValidPinFormat(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_LIMITS.LENGTH}}$`).test(pin);
}

export function generateSaltBase64(): string {
  const salt = new Uint8Array(PIN_LIMITS.SALT_BYTES);
  globalThis.crypto.getRandomValues(salt);
  return toBase64(salt);
}

export async function hashPinPbkdf2(pin: string, saltBase64: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const saltBytes = fromBase64(saltBase64);
  const saltBuffer = saltBytes.buffer.slice(
    saltBytes.byteOffset,
    saltBytes.byteOffset + saltBytes.byteLength,
  ) as ArrayBuffer;
  const derived = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations: PIN_LIMITS.PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return toBase64(new Uint8Array(derived));
}

export async function createPinCredentials(pin: string): Promise<{ pinHash: string; pinSalt: string }> {
  if (!isValidPinFormat(pin)) {
    throw new Error('PIN musi składać się dokładnie z 4 cyfr.');
  }
  const pinSalt = generateSaltBase64();
  const pinHash = await hashPinPbkdf2(pin, pinSalt);
  return { pinHash, pinSalt };
}

export interface PinVerifyResult {
  ok: boolean;
  lockedUntil: number | null;
  failedAttempts: number;
  error?: string;
}

export async function verifyOperatorPin(
  operator: ShiftOperator,
  candidatePin: string,
  now: number = Date.now(),
): Promise<PinVerifyResult> {
  if (operator.lockedUntil && operator.lockedUntil > now) {
    return {
      ok: false,
      lockedUntil: operator.lockedUntil,
      failedAttempts: operator.failedAttempts,
      error: 'Konto PIN jest czasowo zablokowane po 5 nieudanych próbach.',
    };
  }

  if (!operator.pinHash || !operator.pinSalt) {
    return {
      ok: false,
      lockedUntil: null,
      failedAttempts: operator.failedAttempts,
      error: 'Dla tego operatora nie ustawiono jeszcze PIN-u.',
    };
  }

  if (!isValidPinFormat(candidatePin)) {
    return {
      ok: false,
      lockedUntil: null,
      failedAttempts: operator.failedAttempts,
      error: 'Wprowadź 4-cyfrowy kod PIN.',
    };
  }

  const expectedBytes = fromBase64(operator.pinHash);
  const actualHash = await hashPinPbkdf2(candidatePin, operator.pinSalt);
  const actualBytes = fromBase64(actualHash);

  if (constantTimeEqual(expectedBytes, actualBytes)) {
    return { ok: true, lockedUntil: null, failedAttempts: 0 };
  }

  const nextAttempts = (operator.failedAttempts || 0) + 1;
  const shouldLock = nextAttempts >= PIN_LIMITS.MAX_ATTEMPTS;
  return {
    ok: false,
    failedAttempts: nextAttempts,
    lockedUntil: shouldLock ? now + PIN_LIMITS.LOCKOUT_MS : null,
    error: shouldLock
      ? 'Przekroczono limit 5 prób. Przełączanie PIN zablokowane na 5 minut.'
      : `Nieprawidłowy PIN (próba ${nextAttempts}/${PIN_LIMITS.MAX_ATTEMPTS}).`,
  };
}

export async function verifyPinChange(
  operator: ShiftOperator,
  currentPin: string,
  newPin: string,
): Promise<{ ok: boolean; error?: string; creds?: { pinHash: string; pinSalt: string } }> {
  if (operator.pinHash && operator.pinSalt) {
    const check = await verifyOperatorPin(operator, currentPin);
    if (!check.ok) {
      return { ok: false, error: check.error || 'Obecny PIN jest nieprawidłowy.' };
    }
  }
  if (!isValidPinFormat(newPin)) {
    return { ok: false, error: 'Nowy PIN musi mieć dokładnie 4 cyfry.' };
  }
  const creds = await createPinCredentials(newPin);
  return { ok: true, creds };
}

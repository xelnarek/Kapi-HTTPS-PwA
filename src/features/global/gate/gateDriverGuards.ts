import { PHOTO_LIMITS } from '../../../config/constants';
import { UserRole } from '../../../config/roles';
import type { GateDriver, GateDriverStatus } from '../../../types/gate';

export const GATE_RETENTION_DAYS = PHOTO_LIMITS.RETENTION_DAYS;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const RETENTION_MS = GATE_RETENTION_DAYS * DAY_MS;
export const ANONYMIZED_PLACEHOLDER = '[ZANONIMIZOWANO]';

export const GATE_DRIVER_STATUS_LABELS: Record<GateDriverStatus, string> = {
  OCZEKUJE: 'Oczekuje',
  NA_PLACU: 'Na placu',
  NA_RAMPIE: 'Na rampie',
  WYJECHAL: 'Wyjechał',
};

const ELEVEN_DIGITS_RE = /(?<!\d)\d{11}(?!\d)/;
const ID_CARD_RE = /(?<![A-Z0-9])[A-Z]{3}\s?\d{6}(?!\d)/i;

export function isDriverManagerOrAdmin(role: UserRole): boolean {
  return role === UserRole.ADMIN || role === UserRole.MANAGER;
}

/**
 * Łagodny warning RODO (bez blokady): wykrywa ciąg 11 cyfr (np. PESEL)
 * lub wzorzec numeru dowodu ([A-Z]{3}\s?\d{6}) WYŁĄCZNIE w driverName i notes.
 * Nigdy nie uruchamiać na tablicach rejestracyjnych!
 */
export function detectRodoWarningInFreeText(input: {
  driverName?: string;
  notes?: string;
}): string | null {
  const name = (input.driverName ?? '').trim();
  const notes = (input.notes ?? '').trim();
  const combined = `${name} ${notes}`;
  if (ELEVEN_DIGITS_RE.test(combined)) {
    return 'W polu kierowcy lub uwagach wykryto ciąg 11 cyfr — usuń dane wrażliwe (np. PESEL), jeśli nie są potrzebne.';
  }
  if (ID_CARD_RE.test(combined)) {
    return 'W polu kierowcy lub uwagach wykryto wzorzec numeru dowodu — nie wpisuj numerów dokumentów tożsamości.';
  }
  return null;
}

export function normalizePlate(raw: string): string {
  return raw.trim().toUpperCase();
}

export function getOpenEntryAgeWarning(driver: GateDriver, now: number = Date.now()): 'NONE' | 'OVER_7D' | 'OVER_90D' {
  if (driver.status === 'WYJECHAL' || driver.anonymizedAt) return 'NONE';
  const ageMs = now - driver.createdAt;
  if (ageMs >= 90 * DAY_MS) return 'OVER_90D';
  if (ageMs >= 7 * DAY_MS) return 'OVER_7D';
  return 'NONE';
}

export function isDriverRetentionExpired(driver: GateDriver, now: number = Date.now()): boolean {
  if (driver.anonymizedAt) return false;
  if (driver.status !== 'WYJECHAL' || driver.retentionExpiresAt === null) return false;
  return driver.retentionExpiresAt <= now;
}

export function applyDriverCheckout(driver: GateDriver, now: number = Date.now()): GateDriver {
  if (driver.anonymizedAt) return driver;
  return {
    ...driver,
    status: 'WYJECHAL',
    checkedOutAt: now,
    retentionExpiresAt: now + RETENTION_MS,
    updatedAt: now,
  };
}

export function canUndoDriverCheckout(
  driver: GateDriver,
  userRole: UserRole,
): { allowed: boolean; reason?: string } {
  if (!isDriverManagerOrAdmin(userRole)) {
    return { allowed: false, reason: 'Cofnięcie wyjazdu wymaga uprawnień Kierownika lub Administratora.' };
  }
  if (driver.anonymizedAt) {
    return { allowed: false, reason: 'Rekord został już zanonimizowany — cofnięcie wyjazdu jest zablokowane.' };
  }
  if (driver.status !== 'WYJECHAL') {
    return { allowed: false, reason: 'Wpis nie ma statusu Wyjechał.' };
  }
  return { allowed: true };
}

export function applyDriverUndoCheckout(driver: GateDriver, now: number = Date.now()): GateDriver {
  return {
    ...driver,
    status: 'NA_PLACU',
    checkedOutAt: null,
    retentionExpiresAt: null,
    updatedAt: now,
  };
}

export function canEditDriver(driver: GateDriver): { allowed: boolean; reason?: string } {
  if (driver.anonymizedAt) {
    return { allowed: false, reason: 'Zanonimizowany wpis jest tylko do odczytu.' };
  }
  return { allowed: true };
}

export function anonymizeDriverRecord(driver: GateDriver, now: number = Date.now()): GateDriver {
  return {
    ...driver,
    tractorPlate: ANONYMIZED_PLACEHOLDER,
    trailerPlate: driver.trailerPlate ? ANONYMIZED_PLACEHOLDER : '',
    driverName: '',
    notes: '',
    anonymizedAt: now,
    updatedAt: now,
  };
}

/**
 * Buduje opis do gate_audit bez jakichkolwiek danych osobowych (ZERO driverName, tablic i notes!).
 * Format APK v10: prefiks "Rampa:" i sufiks " • <op>".
 */
export function buildGateDriverAuditSummary(
  action: string,
  recordId: string,
  status: GateDriverStatus,
  operatorLabel = 'system',
): string {
  const safeOp = operatorLabel.trim().slice(0, 48) || 'system';
  return `Rampa: [${recordId}] · ${action} · status: ${GATE_DRIVER_STATUS_LABELS[status]} • ${safeOp}`;
}

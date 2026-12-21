import { AtypicalStatus, type AtypicalRecord } from '../../../types/packages';

export interface MrnValidationResult {
  normalized: string;
  valid: boolean;
  isStandardEu18: boolean;
  warning?: string;
  error?: string;
}

const EU_MRN_18_RE = /^\d{2}[A-Z]{2}[A-Z0-9]{14}$/;

export function normalizeMrn(raw: string): string {
  return raw.replace(/\s+/g, '').trim().toUpperCase();
}

export function validateMrn(raw: string): MrnValidationResult {
  const normalized = normalizeMrn(raw);
  if (!normalized) {
    return {
      normalized,
      valid: false,
      isStandardEu18: false,
      error: 'Numer MRN jest wymagany.',
    };
  }
  if (normalized.length < 6) {
    return {
      normalized,
      valid: false,
      isStandardEu18: false,
      error: 'Numer MRN jest za krótki (min. 6 znaków).',
    };
  }
  if (normalized.length > 32) {
    return {
      normalized,
      valid: false,
      isStandardEu18: false,
      error: 'Numer MRN jest za długi (maks. 32 znaki).',
    };
  }
  if (EU_MRN_18_RE.test(normalized)) {
    return {
      normalized,
      valid: true,
      isStandardEu18: true,
    };
  }
  return {
    normalized,
    valid: true,
    isStandardEu18: false,
    warning: 'Nietypowy format MRN (standard UE ma 18 znaków: RR + kod kraju + 14 znaków).',
  };
}

export type T1DeadlineAlertKind = 'NONE' | 'SOON' | 'OVERDUE';

export function getT1DeadlineAlert(
  record: Pick<AtypicalRecord, 'deadlineAt' | 'status' | 'isDemoOrTest'>,
  now: number = Date.now(),
): { kind: T1DeadlineAlertKind; label: string } {
  if (record.isDemoOrTest) return { kind: 'NONE', label: '' };
  if (record.status === AtypicalStatus.ZWOLNIONE) return { kind: 'NONE', label: '' };
  if (!record.deadlineAt) return { kind: 'NONE', label: '' };

  const diffMs = record.deadlineAt - now;
  if (diffMs < 0) {
    return { kind: 'OVERDUE', label: 'Po terminie' };
  }
  if (diffMs <= 24 * 60 * 60 * 1000) {
    const hours = Math.max(1, Math.ceil(diffMs / (60 * 60 * 1000)));
    return { kind: 'SOON', label: `Termin za ${hours} godz.` };
  }
  return { kind: 'NONE', label: '' };
}

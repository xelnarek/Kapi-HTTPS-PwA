import { getActiveApiBaseUrl } from '../config/apiConfig';
import { getFirebaseBundle } from '../config/firebase';
import type { ParsedAwbResult } from '../utils/awbValidator';

async function buildAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  try {
    const user = getFirebaseBundle()?.auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Brak zalogowanego użytkownika Live — serwer zwróci 401
  }
  return headers;
}

export interface ServerOcrResponse {
  ok: boolean;
  results?: ParsedAwbResult[];
  rawText?: string;
  modelUsed?: string;
  retryAfterSec?: number;
  error?: string;
}

function fileToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const comma = dataUrl.indexOf(',');
      if (comma < 0) {
        reject(new Error('Nie udało się odczytać danych obrazu.'));
        return;
      }
      resolve({
        base64: dataUrl.slice(comma + 1),
        mimeType: file.type || 'image/jpeg',
      });
    };
    reader.onerror = () => reject(new Error('Błąd odczytu pliku obrazu.'));
    reader.readAsDataURL(file);
  });
}

export async function requestServerLabelOcr(
  file: File,
  operatorConsent: boolean,
): Promise<ServerOcrResponse> {
  if (!operatorConsent) {
    return { ok: false, error: 'Zaznacz zgodę operatora na wysłanie zdjęcia do AI OCR.' };
  }
  try {
    const apiBase = getActiveApiBaseUrl();
    const { base64, mimeType } = await fileToBase64(file);
    const headers = await buildAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(`${apiBase}/ocr/label`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ imageBase64: base64, mimeType, operatorConsent }),
    });
    const data = (await res.json().catch(() => ({}))) as ServerOcrResponse;
    if (res.status === 429) {
      const headerRetry = Number(res.headers.get('Retry-After') || data.retryAfterSec || 60);
      return {
        ok: false,
        retryAfterSec: Number.isFinite(headerRetry) ? headerRetry : 60,
        error: data.error ?? 'Limit AI OCR (429) — odczekaj przed ponowieniem.',
      };
    }
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error ?? `Błąd serwera OCR (HTTP ${res.status}).` };
    }
    return data;
  } catch {
    return { ok: false, error: 'Brak łączności z serwerowym proxy OCR.' };
  }
}

export interface ServerMailStatus {
  ok: boolean;
  imapConfigured: boolean;
  smtpConfigured: boolean;
  imapHost: string | null;
  smtpHost: string | null;
}

export async function fetchServerMailStatus(): Promise<ServerMailStatus | null> {
  try {
    const headers = await buildAuthHeaders();
    if (!headers.Authorization) return null;
    const res = await fetch(`${getActiveApiBaseUrl()}/mail/status`, { headers });
    if (!res.ok) return null;
    return (await res.json()) as ServerMailStatus;
  } catch {
    return null;
  }
}

export async function testServerImapConnection(): Promise<{
  ok: boolean;
  mailbox?: string;
  totalMessages?: number;
  error?: string;
}> {
  try {
    const headers = await buildAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(`${getActiveApiBaseUrl()}/mail/test`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      mailbox?: string;
      totalMessages?: number;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error ?? `Test IMAP nieudany (HTTP ${res.status}).` };
    }
    return { ok: true, mailbox: data.mailbox, totalMessages: data.totalMessages };
  } catch {
    return { ok: false, error: 'Brak łączności z backendem IMAP.' };
  }
}

export async function fetchServerImapEmails(
  input: string | { subjectFilter?: string; unseenOnly?: boolean; maxMessages?: number },
): Promise<{
  ok: boolean;
  awbs: ParsedAwbResult[];
  messagesCount: number;
  error?: string;
}> {
  const opts = typeof input === 'string' ? { subjectFilter: input } : input;
  try {
    const headers = await buildAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(`${getActiveApiBaseUrl()}/mail/fetch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        subjectFilter: opts.subjectFilter ?? '',
        unseenOnly: opts.unseenOnly ?? false,
        maxMessages: opts.maxMessages ?? 15,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      messages?: Array<{ awbs?: ParsedAwbResult[] }>;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, awbs: [], messagesCount: 0, error: data.error ?? `Błąd IMAP (HTTP ${res.status}).` };
    }
    const msgs = data.messages ?? [];
    const awbs = msgs.flatMap((m) => m.awbs ?? []);
    return { ok: true, awbs, messagesCount: msgs.length };
  } catch {
    return { ok: false, awbs: [], messagesCount: 0, error: 'Brak łączności z serwerem IMAP backendu.' };
  }
}

export async function sendServerSmtpReport(input: {
  to: string;
  subject: string;
  bodyText: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const headers = await buildAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(`${getActiveApiBaseUrl()}/mail/send-report`, {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error ?? `Błąd SMTP (HTTP ${res.status}).` };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Brak łączności z serwerem SMTP backendu.' };
  }
}

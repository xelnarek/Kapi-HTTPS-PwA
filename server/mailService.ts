import tls from 'node:tls';
import express, { type Router } from 'express';
import { UserRole } from '../src/config/roles';
import { parseAwbInput, type ParsedAwbResult } from '../src/utils/awbValidator';
import { requireFirebaseAuth } from './authMiddleware';

export interface ImapConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  mailbox: string;
  rejectUnauthorized: boolean;
}

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  rejectUnauthorized: boolean;
}

export interface MailFetchMessage {
  uid: string;
  subject: string;
  from: string;
  awbs: ParsedAwbResult[];
}

export interface MailAuditLog {
  id: string;
  kind: 'IMAP_FETCH' | 'SMTP_SEND';
  ok: boolean;
  detail: string;
  at: number;
}

const recentLogs: MailAuditLog[] = [];
const processedImapUids = new Set<string>();

function addLog(kind: MailAuditLog['kind'], ok: boolean, detail: string): void {
  recentLogs.unshift({
    id: `mail-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind,
    ok,
    detail: detail.slice(0, 220),
    at: Date.now(),
  });
  if (recentLogs.length > 50) recentLogs.length = 50;
}

export function getImapConfigFromEnv(): ImapConfig | null {
  const host = process.env.IMAP_HOST?.trim() ?? '';
  const user = process.env.IMAP_USER?.trim() ?? '';
  const pass = process.env.IMAP_PASS?.trim() ?? '';
  if (!host || !user || !pass) return null;
  const port = Number(process.env.IMAP_PORT || 993);
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 993,
    user,
    pass,
    mailbox: process.env.IMAP_MAILBOX?.trim() || 'INBOX',
    rejectUnauthorized: process.env.MAIL_TLS_ALLOW_SELF_SIGNED !== 'true',
  };
}

export function getSmtpConfigFromEnv(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim() ?? '';
  const user = process.env.SMTP_USER?.trim() ?? '';
  const pass = process.env.SMTP_PASS?.trim() ?? '';
  if (!host || !user || !pass) return null;
  const port = Number(process.env.SMTP_PORT || 465);
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 465,
    user,
    pass,
    from: process.env.SMTP_FROM?.trim() || user,
    rejectUnauthorized: process.env.MAIL_TLS_ALLOW_SELF_SIGNED !== 'true',
  };
}

function escapeImapQuoted(val: string): string {
  return `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function extractHeaderField(rawMime: string, headerName: string): string {
  const re = new RegExp(`^${headerName}:\\s*(.+)$`, 'im');
  const m = re.exec(rawMime);
  return m ? m[1].trim() : '';
}

function stripMimeBodyText(rawMime: string): string {
  const splitIdx = rawMime.indexOf('\r\n\r\n');
  const splitAlt = splitIdx >= 0 ? splitIdx : rawMime.indexOf('\n\n');
  const body = splitAlt >= 0 ? rawMime.slice(splitAlt).trim() : rawMime;
  return body
    .replace(/=\r?\n/g, '')
    .replace(/<[^>]+>/g, ' ')
    .slice(0, 64_000);
}

class TlsLineReader {
  private buffer = '';
  private waiters: Array<(line: string) => void> = [];

  constructor(socket: tls.TLSSocket) {
    socket.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8');
      this.flush();
    });
  }

  private flush(): void {
    while (this.waiters.length > 0) {
      const idx = this.buffer.indexOf('\n');
      if (idx < 0) break;
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      const resolve = this.waiters.shift()!;
      resolve(line);
    }
  }

  nextLine(timeoutMs = 8000): Promise<string> {
    const idx = this.buffer.indexOf('\n');
    if (idx >= 0) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      return Promise.resolve(line);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Limit czasu odpowiedzi serwera poczty (TLS).')), timeoutMs);
      this.waiters.push((line) => {
        clearTimeout(timer);
        resolve(line);
      });
    });
  }
}

export async function fetchImapMessages(
  cfg: ImapConfig,
  opts?: { subjectFilter?: string; maxMessages?: number; skipDedup?: boolean },
): Promise<MailFetchMessage[]> {
  const socket = tls.connect({
    host: cfg.host,
    port: cfg.port,
    rejectUnauthorized: cfg.rejectUnauthorized,
  });

  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Timeout połączenia IMAP TLS 993.')), 8000);
    socket.once('secureConnect', () => { clearTimeout(t); resolve(); });
    socket.once('error', (e) => { clearTimeout(t); reject(e); });
  });

  const reader = new TlsLineReader(socket);
  let tagSeq = 1;

  const execCommand = async (cmd: string): Promise<string[]> => {
    const tag = `A${String(tagSeq++).padStart(3, '0')}`;
    socket.write(`${tag} ${cmd}\r\n`);
    const lines: string[] = [];
    while (true) {
      const line = await reader.nextLine();
      lines.push(line);
      if (line.startsWith(`${tag} OK`)) return lines;
      if (line.startsWith(`${tag} NO`) || line.startsWith(`${tag} BAD`)) {
        throw new Error(`IMAP error: ${line}`);
      }
    }
  };

  try {
    const greeting = await reader.nextLine();
    if (!greeting.startsWith('* OK')) throw new Error(`Nieoczekiwane powitanie IMAP: ${greeting}`);

    await execCommand(`LOGIN ${escapeImapQuoted(cfg.user)} ${escapeImapQuoted(cfg.pass)}`);
    await execCommand(`SELECT ${escapeImapQuoted(cfg.mailbox)}`);
    const searchLines = await execCommand('SEARCH ALL');
    const searchHit = searchLines.find((l) => l.startsWith('* SEARCH'));
    const allSeqs = (searchHit ? searchHit.replace('* SEARCH', '').trim().split(/\s+/) : [])
      .filter((s) => /^\d+$/.test(s));

    const limit = Math.min(20, Math.max(1, opts?.maxMessages ?? 10));
    const slice = allSeqs.slice(-limit);
    const messages: MailFetchMessage[] = [];
    const filterUpper = opts?.subjectFilter?.trim().toUpperCase() ?? '';

    for (const seq of slice) {
      const fetchLines = await execCommand(`FETCH ${seq} (UID BODY.PEEK[])`);
      const joined = fetchLines.join('\r\n');
      const uidMatch = /UID\s+(\d+)/i.exec(joined);
      const uid = uidMatch ? uidMatch[1] : `seq-${seq}`;
      if (!opts?.skipDedup && processedImapUids.has(`${cfg.user}:${uid}`)) continue;

      const subject = extractHeaderField(joined, 'Subject');
      const from = extractHeaderField(joined, 'From');
      const bodyText = stripMimeBodyText(joined);
      if (filterUpper && !`${subject}\n${bodyText}`.toUpperCase().includes(filterUpper)) continue;

      const awbs = parseAwbInput(`${subject}\n${bodyText}`);
      processedImapUids.add(`${cfg.user}:${uid}`);
      messages.push({ uid, subject, from, awbs });
    }

    await execCommand('LOGOUT').catch(() => undefined);
    addLog('IMAP_FETCH', true, `Przeskanowano ${slice.length} wiadomości (${messages.length} pasujących) z ${cfg.host}`);
    return messages;
  } catch (err) {
    addLog('IMAP_FETCH', false, err instanceof Error ? err.message : 'Błąd IMAP');
    throw err;
  } finally {
    socket.destroy();
  }
}

export async function sendSmtpReport(
  cfg: SmtpConfig,
  input: { to: string; subject: string; bodyText: string },
): Promise<void> {
  const to = input.to.trim();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)) {
    throw new Error('Nieprawidłowy adres odbiorcy e-mail.');
  }

  const socket = tls.connect({
    host: cfg.host,
    port: cfg.port,
    rejectUnauthorized: cfg.rejectUnauthorized,
  });

  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Timeout połączenia SMTP TLS 465.')), 8000);
    socket.once('secureConnect', () => { clearTimeout(t); resolve(); });
    socket.once('error', (e) => { clearTimeout(t); reject(e); });
  });

  const reader = new TlsLineReader(socket);

  const readSmtpCode = async (): Promise<number> => {
    while (true) {
      const line = await reader.nextLine();
      if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
        return Number(line.slice(0, 3));
      }
    }
  };

  const sendCmd = async (cmd: string, expectedCode: number): Promise<void> => {
    socket.write(`${cmd}\r\n`);
    const code = await readSmtpCode();
    if (code !== expectedCode) {
      throw new Error(`SMTP error (${cmd.split(' ')[0]}): oczekiwano ${expectedCode}, otrzymano ${code}`);
    }
  };

  try {
    const greet = await readSmtpCode();
    if (greet !== 220) throw new Error(`Nieoczekiwany status SMTP powitania: ${greet}`);
    await sendCmd('EHLO kapikluska.local', 250);
    const authToken = Buffer.from(`\0${cfg.user}\0${cfg.pass}`, 'utf8').toString('base64');
    await sendCmd(`AUTH PLAIN ${authToken}`, 235);
    await sendCmd(`MAIL FROM:<${cfg.from}>`, 250);
    await sendCmd(`RCPT TO:<${to}>`, 250);
    await sendCmd('DATA', 354);

    const safeSubject = input.subject.replace(/[\r\n]/g, ' ').slice(0, 180);
    const safeBody = input.bodyText.replace(/^\./gm, '..');
    const mime =
      `From: <${cfg.from}>\r\n` +
      `To: <${to}>\r\n` +
      `Subject: ${safeSubject}\r\n` +
      `Content-Type: text/plain; charset=utf-8\r\n\r\n` +
      `${safeBody}\r\n.`;
    await sendCmd(mime, 250);
    await sendCmd('QUIT', 221).catch(() => undefined);
    addLog('SMTP_SEND', true, `Wysłano raport do ${to}`);
  } catch (err) {
    addLog('SMTP_SEND', false, err instanceof Error ? err.message : 'Błąd SMTP');
    throw err;
  } finally {
    socket.destroy();
  }
}

export function createMailRouter(): Router {
  const router = express.Router();

  router.get('/status', requireFirebaseAuth(), (_req, res) => {
    const imap = getImapConfigFromEnv();
    const smtp = getSmtpConfigFromEnv();
    res.json({
      ok: true,
      imapConfigured: Boolean(imap),
      smtpConfigured: Boolean(smtp),
      imapHost: imap ? `${imap.host}:${imap.port}` : null,
      smtpHost: smtp ? `${smtp.host}:${smtp.port}` : null,
      recentLogs: recentLogs.slice(0, 12),
    });
  });

  router.post('/fetch', requireFirebaseAuth([UserRole.ADMIN, UserRole.MANAGER, UserRole.OFFICE, UserRole.WAREHOUSE]), async (req, res) => {
    const cfg = getImapConfigFromEnv();
    if (!cfg) {
      res.status(503).json({
        ok: false,
        code: 'IMAP_NOT_CONFIGURED',
        error: 'Brak zmiennych środowiskowych IMAP_HOST / IMAP_USER / IMAP_PASS na serwerze.',
      });
      return;
    }
    const body = (req.body ?? {}) as { subjectFilter?: string; maxMessages?: number; skipDedup?: boolean };
    try {
      const messages = await fetchImapMessages(cfg, {
        subjectFilter: typeof body.subjectFilter === 'string' ? body.subjectFilter : '',
        maxMessages: typeof body.maxMessages === 'number' ? body.maxMessages : 10,
        skipDedup: Boolean(body.skipDedup),
      });
      res.json({ ok: true, messages });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Błąd pobierania wiadomości IMAP TLS 993.',
      });
    }
  });

  router.post('/send-report', requireFirebaseAuth([UserRole.ADMIN, UserRole.MANAGER, UserRole.OFFICE]), async (req, res) => {
    const cfg = getSmtpConfigFromEnv();
    if (!cfg) {
      res.status(503).json({
        ok: false,
        code: 'SMTP_NOT_CONFIGURED',
        error: 'Brak zmiennych środowiskowych SMTP_HOST / SMTP_USER / SMTP_PASS na serwerze.',
      });
      return;
    }
    const body = (req.body ?? {}) as { to?: string; subject?: string; bodyText?: string };
    if (!body.to || !body.subject || !body.bodyText) {
      res.status(400).json({ ok: false, error: 'Wymagane pola: to, subject, bodyText.' });
      return;
    }
    try {
      await sendSmtpReport(cfg, { to: body.to, subject: body.subject, bodyText: body.bodyText });
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Błąd wysyłki raportu SMTP TLS 465.',
      });
    }
  });

  return router;
}

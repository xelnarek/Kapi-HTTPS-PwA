import express, { type Router } from 'express';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { UserRole } from '../src/config/roles';
import { parseAwbInput, type ParsedAwbResult } from '../src/utils/awbValidator';
import { requireFirebaseAuth } from './authMiddleware';
import { parseRawEmailBuffer } from './mailMimeParser';

export interface ImapConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  mailbox: string;
  rejectUnauthorized: boolean;
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  rejectUnauthorized: boolean;
}

export interface MailFetchMessage {
  uid: string;
  subject: string;
  from: string;
  attachments: string[];
  awbs: ParsedAwbResult[];
}

export interface MailAuditLog {
  id: string;
  kind: 'IMAP_TEST' | 'IMAP_FETCH' | 'SMTP_SEND';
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
  const validPort = Number.isFinite(port) && port > 0 ? port : 993;
  // Port 993 używa bezpośredniego TLS; port 143 używa STARTTLS (secure: false -> imapflow upgrade)
  const secure = process.env.IMAP_SECURE ? process.env.IMAP_SECURE === 'true' : validPort === 993;
  return {
    host,
    port: validPort,
    secure,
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
  const validPort = Number.isFinite(port) && port > 0 ? port : 465;
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : validPort === 465;
  return {
    host,
    port: validPort,
    secure,
    user,
    pass,
    from: process.env.SMTP_FROM?.trim() || user,
    rejectUnauthorized: process.env.MAIL_TLS_ALLOW_SELF_SIGNED !== 'true',
  };
}

function buildImapClient(cfg: ImapConfig): ImapFlow {
  return new ImapFlow({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
    tls: { rejectUnauthorized: cfg.rejectUnauthorized },
    logger: false,
    connectionTimeout: 10_000,
    greetingTimeout: 8_000,
    socketTimeout: 15_000,
  });
}

export async function testImapConnection(
  cfg: ImapConfig,
): Promise<{ ok: true; mailbox: string; totalMessages: number }> {
  const client = buildImapClient(cfg);
  try {
    await client.connect();
    const lock = await client.getMailboxLock(cfg.mailbox);
    try {
      const exists = typeof client.mailbox === 'object' && client.mailbox ? Number(client.mailbox.exists ?? 0) : 0;
      addLog('IMAP_TEST', true, `Połączono z ${cfg.host}:${cfg.port} (${cfg.mailbox}, ${exists} wiad.)`);
      return { ok: true, mailbox: cfg.mailbox, totalMessages: exists };
    } finally {
      lock.release();
    }
  } catch (err) {
    addLog('IMAP_TEST', false, err instanceof Error ? err.message : 'Błąd testu IMAP');
    throw err;
  } finally {
    await client.logout().catch(() => client.close());
  }
}

export async function fetchImapMessages(
  cfg: ImapConfig,
  opts?: { subjectFilter?: string; maxMessages?: number; unseenOnly?: boolean; skipDedup?: boolean },
): Promise<MailFetchMessage[]> {
  const client = buildImapClient(cfg);
  const filterUpper = opts?.subjectFilter?.trim().toUpperCase() ?? '';
  const limit = Math.min(25, Math.max(1, opts?.maxMessages ?? 12));

  try {
    await client.connect();
    const lock = await client.getMailboxLock(cfg.mailbox);
    try {
      const criteria = opts?.unseenOnly ? { seen: false } : { all: true };
      const uidsRaw = await client.search(criteria, { uid: true });
      const uids = Array.isArray(uidsRaw) ? uidsRaw : [];
      const slice = uids.slice(-limit);
      const messages: MailFetchMessage[] = [];

      if (slice.length > 0) {
        for await (const msg of client.fetch(slice, { uid: true, source: true }, { uid: true })) {
          const uidStr = String(msg.uid);
          const dedupKey = `${cfg.user}:${cfg.mailbox}:${uidStr}`;
          if (!opts?.skipDedup && processedImapUids.has(dedupKey)) continue;

          const rawBuf = msg.source ?? Buffer.alloc(0);
          const parsedMime = await parseRawEmailBuffer(rawBuf);
          const searchable = `${parsedMime.subject}\n${parsedMime.combinedText}`.toUpperCase();
          if (filterUpper && !searchable.includes(filterUpper)) continue;

          const awbs = parseAwbInput(parsedMime.combinedText);
          processedImapUids.add(dedupKey);
          messages.push({
            uid: uidStr,
            subject: parsedMime.subject,
            from: parsedMime.from,
            attachments: parsedMime.attachmentNames,
            awbs,
          });
        }
      }

      addLog(
        'IMAP_FETCH',
        true,
        `Pobrano ${slice.length} wiad. (${messages.length} pasujących) z ${cfg.host}:${cfg.port}`,
      );
      return messages;
    } finally {
      lock.release();
    }
  } catch (err) {
    addLog('IMAP_FETCH', false, err instanceof Error ? err.message : 'Błąd IMAP');
    throw err;
  } finally {
    await client.logout().catch(() => client.close());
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

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
    tls: { rejectUnauthorized: cfg.rejectUnauthorized },
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  });

  try {
    await transporter.sendMail({
      from: cfg.from,
      to,
      subject: input.subject.replace(/[\r\n]/g, ' ').slice(0, 180),
      text: input.bodyText,
    });
    addLog('SMTP_SEND', true, `Wysłano raport do ${to} (${cfg.host}:${cfg.port})`);
  } catch (err) {
    addLog('SMTP_SEND', false, err instanceof Error ? err.message : 'Błąd SMTP');
    throw err;
  } finally {
    transporter.close();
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

  router.post(
    '/test',
    requireFirebaseAuth([UserRole.ADMIN, UserRole.MANAGER, UserRole.OFFICE, UserRole.WAREHOUSE]),
    async (_req, res) => {
      const cfg = getImapConfigFromEnv();
      if (!cfg) {
        res.status(503).json({
          ok: false,
          code: 'IMAP_NOT_CONFIGURED',
          error: 'Brak zmiennych środowiskowych IMAP_HOST / IMAP_USER / IMAP_PASS na serwerze.',
        });
        return;
      }
      try {
        const result = await testImapConnection(cfg);
        res.json(result);
      } catch (err) {
        res.status(502).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Nie udało się połączyć z serwerem IMAP.',
        });
      }
    },
  );

  router.post(
    '/fetch',
    requireFirebaseAuth([UserRole.ADMIN, UserRole.MANAGER, UserRole.OFFICE, UserRole.WAREHOUSE]),
    async (req, res) => {
      const cfg = getImapConfigFromEnv();
      if (!cfg) {
        res.status(503).json({
          ok: false,
          code: 'IMAP_NOT_CONFIGURED',
          error: 'Brak zmiennych środowiskowych IMAP_HOST / IMAP_USER / IMAP_PASS na serwerze.',
        });
        return;
      }
      const body = (req.body ?? {}) as {
        subjectFilter?: string;
        maxMessages?: number;
        unseenOnly?: boolean;
        skipDedup?: boolean;
      };
      try {
        const messages = await fetchImapMessages(cfg, {
          subjectFilter: typeof body.subjectFilter === 'string' ? body.subjectFilter : '',
          maxMessages: typeof body.maxMessages === 'number' ? body.maxMessages : 12,
          unseenOnly: Boolean(body.unseenOnly),
          skipDedup: Boolean(body.skipDedup),
        });
        res.json({ ok: true, messages });
      } catch (err) {
        res.status(502).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Błąd pobierania wiadomości IMAP.',
        });
      }
    },
  );

  router.post(
    '/send-report',
    requireFirebaseAuth([UserRole.ADMIN, UserRole.MANAGER, UserRole.OFFICE]),
    async (req, res) => {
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
          error: err instanceof Error ? err.message : 'Błąd wysyłki raportu SMTP.',
        });
      }
    },
  );

  return router;
}

import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { type Express, type Router } from 'express';
import { checkTrustedOrigin } from './authMiddleware';

export interface ZebraHostStatus {
  online: boolean;
  host: string;
  port: number;
  paused?: boolean;
  paperOut?: boolean;
  ribbonOut?: boolean;
  headUp?: boolean;
  labelsRemaining?: number;
  raw?: string;
  error?: string;
}

export interface ZebraPrintLog {
  id: string;
  at: number;
  action: 'STATUS' | 'PRINT';
  ok: boolean;
  target: string;
  bytes?: number;
  detail: string;
}

const zebraLogs: ZebraPrintLog[] = [];
let tcpMutex: Promise<void> = Promise.resolve();

function appendZebraLog(entry: Omit<ZebraPrintLog, 'id' | 'at'>): void {
  zebraLogs.unshift({
    ...entry,
    id: `zbr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
  });
  if (zebraLogs.length > 50) zebraLogs.length = 50;
}

function withZebraMutex<T>(task: () => Promise<T>): Promise<T> {
  const next = tcpMutex.then(task, task);
  tcpMutex = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function getZebraPrinterTarget(): { host: string; port: number } | null {
  const host = process.env.ZEBRA_PRINTER_HOST?.trim() ?? '';
  if (!host) return null;
  const port = Number(process.env.ZEBRA_PRINTER_PORT || 9100);
  return { host, port: Number.isFinite(port) && port > 0 ? port : 9100 };
}

/**
 * Parsuje standardową odpowiedź Zebra `~HS` (3 linie rozdzielone przecinkami).
 */
export function parseZebraHostStatusResponse(raw: string, host: string, port: number): ZebraHostStatus {
  const clean = raw.replace(/[\x02\x03]/g, '').trim();
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    return { online: true, host, port, raw: clean };
  }
  const line1 = lines[0]?.split(',') ?? [];
  const line2 = lines[1]?.split(',') ?? [];
  return {
    online: true,
    host,
    port,
    paperOut: line1[1] === '1',
    paused: line1[2] === '1',
    labelsRemaining: Number.isFinite(Number(line1[4])) ? Number(line1[4]) : undefined,
    headUp: line2[2] === '1',
    ribbonOut: line2[3] === '1',
    raw: clean,
  };
}

function tcpExchange(
  host: string,
  port: number,
  payload: string,
  expectReply: boolean,
  timeoutMs = 3500,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let data = '';
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(data);
    };

    const timer = setTimeout(() => {
      if (expectReply && data.length > 0) finish();
      else finish(new Error(`Limit czasu TCP 9100 dla drukarki ${host}:${port}.`));
    }, timeoutMs);

    socket.on('connect', () => {
      socket.write(payload, 'utf8', () => {
        if (!expectReply) {
          setTimeout(() => finish(), 80);
        }
      });
    });

    socket.on('data', (chunk: Buffer) => {
      data += chunk.toString('utf8');
      if (expectReply && (data.includes('\x03') || data.split(/\r?\n/).length >= 3)) {
        finish();
      }
    });

    socket.on('error', (err) => finish(err));
    socket.on('end', () => finish());
  });
}

export async function queryZebraHostStatus(host: string, port = 9100): Promise<ZebraHostStatus> {
  return withZebraMutex(async () => {
    try {
      const raw = await tcpExchange(host, port, '~HS\r\n', true, 3000);
      const parsed = parseZebraHostStatusResponse(raw, host, port);
      appendZebraLog({ action: 'STATUS', ok: true, target: `${host}:${port}`, detail: 'OK (~HS)' });
      return parsed;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Drukarka Zebra nieosiągalna';
      appendZebraLog({ action: 'STATUS', ok: false, target: `${host}:${port}`, detail: message });
      return { online: false, host, port, error: message };
    }
  });
}

export async function sendRawZplTcp(
  host: string,
  port: number,
  zplPayload: string,
): Promise<{ ok: boolean; bytesSent: number; error?: string }> {
  const bytesSent = Buffer.byteLength(zplPayload, 'utf8');
  return withZebraMutex(async () => {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await tcpExchange(host, port, zplPayload, false, 4000);
        appendZebraLog({
          action: 'PRINT',
          ok: true,
          target: `${host}:${port}`,
          bytes: bytesSent,
          detail: `Wysłano ${bytesSent} B ZPL (próba ${attempt})`,
        });
        return { ok: true, bytesSent };
      } catch (err) {
        if (attempt === 2) {
          const message = err instanceof Error ? err.message : 'Błąd transmisji TCP 9100';
          appendZebraLog({
            action: 'PRINT',
            ok: false,
            target: `${host}:${port}`,
            bytes: bytesSent,
            detail: message,
          });
          return { ok: false, bytesSent: 0, error: message };
        }
      }
    }
    return { ok: false, bytesSent: 0, error: 'Nieznany błąd wysyłki ZPL' };
  });
}

export function createZebraBridgeRouter(
  overrideTarget?: () => { host: string; port: number } | null,
): Router {
  const router = express.Router();
  const resolveTarget = overrideTarget ?? getZebraPrinterTarget;

  router.use((req, res, next) => {
    if (!checkTrustedOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Niedozwolony Origin dla mostka Zebra.' });
      return;
    }
    const origin = req.header('origin');
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    next();
  });

  router.get('/health', async (_req, res) => {
    const target = resolveTarget();
    if (!target) {
      res.status(503).json({
        ok: false,
        configured: false,
        error: 'Brak ZEBRA_PRINTER_HOST w konfiguracji mostka.',
      });
      return;
    }
    const status = await queryZebraHostStatus(target.host, target.port);
    res.status(status.online ? 200 : 503).json({ ok: status.online, configured: true, status });
  });

  router.get('/status', async (_req, res) => {
    const target = resolveTarget();
    if (!target) {
      res.status(503).json({ ok: false, online: false, error: 'Brak ZEBRA_PRINTER_HOST.' });
      return;
    }
    const status = await queryZebraHostStatus(target.host, target.port);
    res.status(status.online ? 200 : 503).json(status);
  });

  router.get('/logs', (_req, res) => {
    res.json({ ok: true, logs: zebraLogs.slice(0, 30) });
  });

  router.post('/print', express.text({ type: '*/*', limit: '512kb' }), async (req, res) => {
    const target = resolveTarget();
    if (!target) {
      res.status(503).json({ ok: false, error: 'Brak skonfigurowanej drukarki ZEBRA_PRINTER_HOST.' });
      return;
    }
    const payload = typeof req.body === 'string' ? req.body : '';
    if (!payload.includes('^XA') || !payload.includes('^XZ')) {
      res.status(400).json({ ok: false, error: 'Nieprawidłowy ładunek ZPL (wymagane ^XA...^XZ).' });
      return;
    }
    const result = await sendRawZplTcp(target.host, target.port, payload);
    res.status(result.ok ? 200 : 503).json(result);
  });

  return router;
}

export function createStandaloneZebraApp(): Express {
  const app = express();
  app.use('/', createZebraBridgeRouter());
  return app;
}

const isEntry =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isEntry) {
  const port = Number(process.env.ZEBRA_BRIDGE_PORT || 9101);
  const app = createStandaloneZebraApp();
  app.listen(port, '127.0.0.1', () => {
    console.log(`[ZebraBridge] Nasłuchiwanie HTTP->TCP9100 na http://127.0.0.1:${port}`);
  });
}

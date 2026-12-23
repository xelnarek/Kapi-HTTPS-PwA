import net from 'node:net';
import { timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { type Express, type Request, type Router } from 'express';
import { applyCorsHeaders } from './authMiddleware';

export interface ZebraHostStatus {
  online: boolean;
  host: string;
  port: number;
  paused?: boolean;
  paperOut?: boolean;
  ribbonOut?: boolean;
  headUp?: boolean;
  bufferFull?: boolean;
  ramCorrupt?: boolean;
  underTemp?: boolean;
  overTemp?: boolean;
  labelsRemaining?: number;
  hasBlockingAlert?: boolean;
  summaryMessage?: string;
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
  uncertainDelivery?: boolean;
  detail: string;
}

export interface SendRawZplResult {
  ok: boolean;
  bytesSent: number;
  uncertainDelivery?: boolean;
  blockedReason?: string;
  error?: string;
}

const zebraLogs: ZebraPrintLog[] = [];
const recentJobKeys = new Map<string, number>();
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

function verifyZebraBridgeAuth(req: Request): boolean {
  const expected = process.env.ZEBRA_BRIDGE_TOKEN?.trim() ?? '';
  if (!expected) return false;
  const auth = req.header('authorization') ?? '';
  const bearer = /^Bearer\s+(.+)$/i.exec(auth.trim())?.[1]?.trim() ?? '';
  const alt = (req.header('x-zebra-token') ?? '').trim();
  const supplied = bearer || alt;
  if (!supplied) return false;
  const suppliedBytes = Buffer.from(supplied, 'utf8');
  const expectedBytes = Buffer.from(expected, 'utf8');
  return suppliedBytes.length === expectedBytes.length && timingSafeEqual(suppliedBytes, expectedBytes);
}

/**
 * Parsuje pełną 3-liniową odpowiedź Zebra `~HS` wraz z alarmami temperatury, bufora i RAM.
 */
export function parseZebraHostStatusResponse(raw: string, host: string, port: number): ZebraHostStatus {
  const clean = raw.replace(/[\x02\x03]/g, '').trim();
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    return { online: true, host, port, hasBlockingAlert: false, summaryMessage: 'Gotowa', raw: clean };
  }
  const line1 = lines[0]?.split(',') ?? [];
  const line2 = lines[1]?.split(',') ?? [];

  const paperOut = line1[1] === '1';
  const paused = line1[2] === '1';
  const bufferFull = line1[5] === '1';
  const ramCorrupt = line1[9] === '1';
  const underTemp = line1[10] === '1';
  const overTemp = line1[11] === '1';
  const headUp = line2[2] === '1';
  const ribbonOut = line2[3] === '1';

  const rem1 = Number(line1[4]);
  const rem2 = Number(line2[8]);
  const labelsRemaining = Number.isFinite(rem1) ? rem1 : Number.isFinite(rem2) ? rem2 : undefined;

  const alerts = [
    paperOut ? 'brak etykiet' : '',
    ribbonOut ? 'brak taśmy' : '',
    headUp ? 'głowica otwarta' : '',
    paused ? 'pauza' : '',
    bufferFull ? 'bufor pełny' : '',
    overTemp ? 'przegrzanie głowicy' : '',
    underTemp ? 'niska temperatura' : '',
    ramCorrupt ? 'błąd pamięci RAM' : '',
  ].filter(Boolean);

  return {
    online: true,
    host,
    port,
    paperOut,
    paused,
    bufferFull,
    ramCorrupt,
    underTemp,
    overTemp,
    headUp,
    ribbonOut,
    labelsRemaining,
    hasBlockingAlert: alerts.length > 0,
    summaryMessage: alerts.length > 0 ? alerts.join(', ') : 'Gotowa',
    raw: clean,
  };
}

interface TcpExchangeError extends Error {
  writeStarted?: boolean;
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
    let writeStarted = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) {
        (err as TcpExchangeError).writeStarted = writeStarted;
        reject(err);
      } else {
        resolve(data);
      }
    };

    const timer = setTimeout(() => {
      if (expectReply && data.length > 0) finish();
      else finish(new Error(`Limit czasu TCP 9100 dla drukarki ${host}:${port}.`));
    }, timeoutMs);

    socket.on('connect', () => {
      writeStarted = true;
      socket.write(payload, 'utf8', () => {
        if (!expectReply) {
          setTimeout(() => finish(), 90);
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
      appendZebraLog({
        action: 'STATUS',
        ok: true,
        target: `${host}:${port}`,
        detail: parsed.summaryMessage ?? 'OK (~HS)',
      });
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
  opts?: { verifyBeforePrint?: boolean; jobKey?: string },
): Promise<SendRawZplResult> {
  const bytesSent = Buffer.byteLength(zplPayload, 'utf8');
  return withZebraMutex(async () => {
    const now = Date.now();
    if (opts?.jobKey) {
      const prevTs = recentJobKeys.get(opts.jobKey);
      if (prevTs && now - prevTs < 60_000) {
        return {
          ok: false,
          bytesSent: 0,
          blockedReason: 'Odrzucono duplikat wydruku w oknie 60 s (użyj jawnego ponowienia).',
          error: 'Zduplikowane zadanie wydruku — potwierdź przed ponownym wysłaniem.',
        };
      }
    }

    if (opts?.verifyBeforePrint) {
      try {
        const hsRaw = await tcpExchange(host, port, '~HS\r\n', true, 2500);
        const status = parseZebraHostStatusResponse(hsRaw, host, port);
        if (status.hasBlockingAlert) {
          const reason = `Drukarka zgłasza blokadę: ${status.summaryMessage}.`;
          appendZebraLog({ action: 'PRINT', ok: false, target: `${host}:${port}`, bytes: 0, detail: reason });
          return { ok: false, bytesSent: 0, blockedReason: reason, error: reason };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Nie można sprawdzić stanu ~HS przed drukiem.';
        appendZebraLog({ action: 'PRINT', ok: false, target: `${host}:${port}`, bytes: 0, detail: msg });
        return { ok: false, bytesSent: 0, error: msg };
      }
    }

    // JEDNORAZOWA transmisja ZPL: nigdy nie powtarzaj ślepo zapisu, jeśli wysyłka mogła już dotrzeć do drukarki.
    try {
      await tcpExchange(host, port, zplPayload, false, 4000);
      if (opts?.jobKey) recentJobKeys.set(opts.jobKey, now);
      appendZebraLog({
        action: 'PRINT',
        ok: true,
        target: `${host}:${port}`,
        bytes: bytesSent,
        detail: `Wysłano ${bytesSent} B ZPL`,
      });
      return { ok: true, bytesSent };
    } catch (err) {
      const writeStarted = Boolean((err as TcpExchangeError)?.writeStarted);
      const baseMsg = err instanceof Error ? err.message : 'Błąd transmisji TCP 9100';
      const detail = writeStarted
        ? `Połączenie przerwane po rozpoczęciu transmisji (${baseMsg}) — sprawdź etykietę przed ponownym drukiem.`
        : baseMsg;
      appendZebraLog({
        action: 'PRINT',
        ok: false,
        target: `${host}:${port}`,
        bytes: writeStarted ? bytesSent : 0,
        uncertainDelivery: writeStarted,
        detail,
      });
      return {
        ok: false,
        bytesSent: writeStarted ? bytesSent : 0,
        uncertainDelivery: writeStarted,
        error: detail,
      };
    }
  });
}

export function createZebraBridgeRouter(
  overrideTarget?: () => { host: string; port: number } | null,
): Router {
  const router = express.Router();
  const resolveTarget = overrideTarget ?? getZebraPrinterTarget;

  router.use((req, res, next) => {
    if (!applyCorsHeaders(req, res, 'X-Zebra-Token')) {
      return;
    }
    if (!(process.env.ZEBRA_BRIDGE_TOKEN?.trim() ?? '')) {
      res.status(503).json({ ok: false, error: 'Mostek Zebra nie jest skonfigurowany: ustaw ZEBRA_BRIDGE_TOKEN na serwerze.' });
      return;
    }
    if (!verifyZebraBridgeAuth(req)) {
      res.status(401).json({ ok: false, error: 'Wymagany poprawny token mostka Zebra (Bearer / X-Zebra-Token).' });
      return;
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
    const verifyBeforePrint = req.header('x-zebra-verify') === '1';
    const jobKey = req.header('x-zebra-job-key')?.trim() || undefined;
    const result = await sendRawZplTcp(target.host, target.port, payload, { verifyBeforePrint, jobKey });
    res.status(result.ok ? 200 : result.uncertainDelivery ? 504 : 503).json(result);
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

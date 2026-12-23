import assert from 'node:assert/strict';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import { UserRole } from '../src/config/roles';
import { applyCorsHeaders, setTokenVerifierForTests } from './authMiddleware';
import { createControlTowerApp } from './controlTower';
import { parseRawEmailBuffer } from './mailMimeParser';
import { executeOcrWithFallback, type OcrCallClient } from './ocrService';
import {
  createZebraBridgeRouter,
  parseZebraHostStatusResponse,
  sendRawZplTcp,
} from './zebraBridge';

async function withServer(app: express.Express, fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const srv = await new Promise<ReturnType<express.Express['listen']>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = srv.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

test('Control Tower RBAC: enforces auth, OFFICE vs WAREHOUSE boundaries, pagination, gate REOPEN, and BOM CSV', async () => {
  setTokenVerifierForTests(async (tok) => {
    if (tok === 'tok-warehouse') return { uid: 'u-wh', role: UserRole.WAREHOUSE, emailVerified: true };
    if (tok === 'tok-office') return { uid: 'u-off', role: UserRole.OFFICE, emailVerified: true };
    if (tok === 'tok-manager') return { uid: 'u-mgr', role: UserRole.MANAGER, emailVerified: true };
    return null;
  });

  try {
    const app = createControlTowerApp();
    await withServer(app, async (base) => {
      // Unauthenticated health exposes zero PII; protected routes return 401
      const health = await fetch(`${base}/api/tower/health`);
      assert.equal(health.status, 200);
      const unauthStatus = await fetch(`${base}/api/tower/status`);
      assert.equal(unauthStatus.status, 401);

      // WAREHOUSE cannot add packages (/add) or read logs (/logs)
      const whAdd = await fetch(`${base}/api/tower/add`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-warehouse', 'Content-Type': 'application/json' },
        body: JSON.stringify({ awb: '1234567890', carrier: 'DHL' }),
      });
      assert.equal(whAdd.status, 403);

      const whLogs = await fetch(`${base}/api/tower/logs`, {
        headers: { Authorization: 'Bearer tok-warehouse' },
      });
      assert.equal(whLogs.status, 403);

      // OFFICE registers packages via /add + /bulk_add, paginated /packages returns cursor
      const offAdd = await fetch(`${base}/api/tower/add`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-office', 'Content-Type': 'application/json' },
        body: JSON.stringify({ awb: '1234567890', carrier: 'DHL', sector: 'B25', status: 'OCZEKIWANIE' }),
      });
      assert.equal(offAdd.status, 200);

      const offBulk = await fetch(`${base}/api/tower/bulk_add`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-office', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            { awb: '794644790131', carrier: 'FEDEX' },
            { awb: '05012345678901', carrier: 'DPD' },
          ],
        }),
      });
      assert.equal(offBulk.status, 200);

      const page1 = await fetch(`${base}/api/tower/packages?limit=2&offset=0`, {
        headers: { Authorization: 'Bearer tok-warehouse' },
      });
      const page1Json = (await page1.json()) as { items: unknown[]; total: number };
      assert.equal(page1Json.items.length, 2);
      assert.equal(page1Json.total, 3);

      // Gate SCHEDULE -> CLOSE -> REOPEN (OFFICE denied REOPEN, MANAGER requires >= 8 chars reason)
      const sch = await fetch(`${base}/api/tower/gate/action`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-office', 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'g1', action: 'SCHEDULE', reference: 'REF-100', palletsTotal: 4 }),
      });
      assert.equal(sch.status, 200);

      await fetch(`${base}/api/tower/gate/action`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-warehouse', 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'g1', action: 'CLOSE' }),
      });

      const offReopen = await fetch(`${base}/api/tower/gate/action`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-office', 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'g1', action: 'REOPEN', reason: 'Dodatkowa paleta' }),
      });
      assert.equal(offReopen.status, 403);

      const shortReopen = await fetch(`${base}/api/tower/gate/action`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-manager', 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'g1', action: 'REOPEN', reason: 'Krótko' }),
      });
      assert.equal(shortReopen.status, 400);

      const okReopen = await fetch(`${base}/api/tower/gate/action`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-manager', 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'g1', action: 'REOPEN', reason: 'Brakująca paleta ze strefy B25' }),
      });
      assert.equal(okReopen.status, 200);

      const csvRes = await fetch(`${base}/api/tower/gate/export.csv`, {
        headers: { Authorization: 'Bearer tok-office' },
      });
      const csvBuf = Buffer.from(await csvRes.arrayBuffer());
      assert.deepEqual(Array.from(csvBuf.subarray(0, 3)), [0xef, 0xbb, 0xbf]);
      assert.ok(csvBuf.toString('utf8').includes('REF-100'));

      // Delete restricted to MANAGER/ADMIN
      const offDel = await fetch(`${base}/api/tower/delete`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-office', 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'pkg-1234567890' }),
      });
      assert.equal(offDel.status, 403);
    });
  } finally {
    setTokenVerifierForTests(null);
  }
});

test('CORS middleware allows xelnarek.github.io and rejects untrusted origins', async () => {
  const app = express();
  app.use((req, res, next) => {
    if (applyCorsHeaders(req, res)) next();
  });
  app.get('/ping', (_req, res) => res.json({ ok: true }));

  await withServer(app, async (base) => {
    const trusted = await fetch(`${base}/ping`, { headers: { Origin: 'https://xelnarek.github.io' } });
    assert.equal(trusted.status, 200);
    assert.equal(trusted.headers.get('access-control-allow-origin'), 'https://xelnarek.github.io');

    const cloudRunHost = 'ais-dev-example.europe-west3.run.app';
    const sameOriginViaProxy = await fetch(`${base}/ping`, {
      headers: {
        Origin: `https://${cloudRunHost}`,
        'X-Forwarded-Host': cloudRunHost,
      },
    });
    assert.equal(sameOriginViaProxy.status, 200);
    assert.equal(sameOriginViaProxy.headers.get('access-control-allow-origin'), `https://${cloudRunHost}`);

    const sameOriginViaFetchSite = await fetch(`${base}/ping`, {
      headers: {
        Origin: 'https://ais-pre-example.europe-west3.run.app',
        'Sec-Fetch-Site': 'same-origin',
      },
    });
    assert.equal(sameOriginViaFetchSite.status, 200);

    const untrusted = await fetch(`${base}/ping`, { headers: { Origin: 'https://evil.example.org' } });
    assert.equal(untrusted.status, 403);
  });
});

test('ocrService: executes primary->fallback on 503 and classifies 429 Retry-After / 401 auth errors', async () => {
  const calls: string[] = [];
  const fallbackClient: OcrCallClient = {
    async extractFromImage(model) {
      calls.push(model);
      if (model === 'gemini-helium') {
        const err = new Error('Transient unavailable') as Error & { status?: number };
        err.status = 503;
        throw err;
      }
      return {
        trackingCode: '1234567890',
        carrier: 'DHL',
        colli: 2,
        weightKg: 8.5,
        confidence: 0.94,
        rawText: 'DHL 1234567890 2 colli 8.5 kg',
      };
    },
  };

  const ok = await executeOcrWithFallback(fallbackClient, 'Zm9v', 'image/jpeg');
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(calls, ['gemini-helium', 'gemini-3.5-flash-lite']);
    assert.equal(ok.modelUsed, 'gemini-3.5-flash-lite');
    assert.equal(ok.results[0]?.awb, '1234567890');
    assert.equal(ok.results[0]?.valid, true);
  }

  const rateLimited = await executeOcrWithFallback(
    {
      async extractFromImage() {
        const err = new Error('Rate limit Retry-After 45s') as Error & { status?: number };
        err.status = 429;
        throw err;
      },
    },
    'Zm9v',
    'image/jpeg',
  );
  assert.equal(rateLimited.ok, false);
  if (!rateLimited.ok) {
    assert.equal(rateLimited.httpStatus, 429);
    assert.equal(rateLimited.retryAfterSec, 45);
  }

  const authFail = await executeOcrWithFallback(
    {
      async extractFromImage() {
        const err = new Error('Unauthorized') as Error & { status?: number };
        err.status = 401;
        throw err;
      },
    },
    'Zm9v',
    'image/jpeg',
  );
  assert.equal(authFail.ok, false);
  if (!authFail.ok) {
    assert.equal(authFail.code, 'OCR_AUTH_ERROR');
  }
});

test('mailMimeParser parses multipart MIME HTML body and CSV attachments into AWB lines', async () => {
  const rawMime = [
    'From: Dyspozycja <dispatch@example.test>',
    'Subject: Awizo poranne DHL / FedEx',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="B1"',
    '',
    '--B1',
    'Content-Type: text/html; charset="utf-8"',
    '',
    '<html><body><p>Lista przesylek:</p><p>DHL 1234567890 B25</p></body></html>',
    '--B1',
    'Content-Type: text/csv; name="awb.csv"',
    'Content-Disposition: attachment; filename="awb.csv"',
    '',
    '794644790131;2;12.5',
    '--B1--',
  ].join('\r\n');

  const parsed = await parseRawEmailBuffer(Buffer.from(rawMime, 'utf8'));
  assert.equal(parsed.subject, 'Awizo poranne DHL / FedEx');
  assert.deepEqual(parsed.attachmentNames, ['awb.csv']);
  assert.ok(parsed.combinedText.includes('1234567890'));
  assert.ok(parsed.combinedText.includes('794644790131;2;12.5'));
});

test('zebraBridge parses full ~HS telemetry, prevents silent retry on drop, blocks 60s duplicates, and enforces bearer token', async () => {
  const hsRaw =
    '\x02030,1,1,0240,000,1,0,0,000,1,1,1\r\n' +
    '001,0,1,1,0,2,6,0,00000012,1,000\r\n' +
    '1234,0\x03';
  const status = parseZebraHostStatusResponse(hsRaw, '192.168.1.99', 9100);
  assert.equal(status.paperOut, true);
  assert.equal(status.paused, true);
  assert.equal(status.bufferFull, true);
  assert.equal(status.ramCorrupt, true);
  assert.equal(status.underTemp, true);
  assert.equal(status.overTemp, true);
  assert.equal(status.headUp, true);
  assert.equal(status.ribbonOut, true);
  assert.equal(status.hasBlockingAlert, true);

  // Mock TCP server: counts connections; drops immediately when ZPL arrives -> must NOT auto-retry
  let tcpConnections = 0;
  const mockPrinter = net.createServer((sock) => {
    tcpConnections += 1;
    sock.on('error', () => {
      // ignore expected abrupt reset on mock printer
    });
    sock.on('data', () => {
      sock.resetAndDestroy();
    });
  });
  await new Promise<void>((resolve) => mockPrinter.listen(0, '127.0.0.1', resolve));
  const printerPort = (mockPrinter.address() as AddressInfo).port;

  try {
    const failed = await sendRawZplTcp('127.0.0.1', printerPort, '^XA^FD123^XZ', {
      jobKey: `drop-test-${Date.now()}`,
    });
    assert.equal(failed.ok, false);
    assert.equal(failed.uncertainDelivery, true);
    assert.equal(tcpConnections, 1, 'Must never auto-retry TCP after writeStarted');
  } finally {
    await new Promise<void>((resolve) => mockPrinter.close(() => resolve()));
  }

  // Healthy mock printer verifies 60s duplicate suppression + token auth on HTTP router
  const healthyPrinter = net.createServer((sock) => {
    sock.on('data', (buf) => {
      if (buf.toString('utf8').includes('~HS')) {
        sock.write('\x02030,0,0,0240,000,0,0,0,000,0,0,0\r\n000,0,0,0,0,2,6,0,00000050,1,000\r\n1234,0\x03');
      }
    });
  });
  await new Promise<void>((resolve) => healthyPrinter.listen(0, '127.0.0.1', resolve));
  const healthyPort = (healthyPrinter.address() as AddressInfo).port;

  const prevToken = process.env.ZEBRA_BRIDGE_TOKEN;
  process.env.ZEBRA_BRIDGE_TOKEN = 'zbr-secret-test';
  try {
    const app = express();
    app.use('/', createZebraBridgeRouter(() => ({ host: '127.0.0.1', port: healthyPort })));
    await withServer(app, async (base) => {
      const noAuth = await fetch(`${base}/status`);
      assert.equal(noAuth.status, 401);

      const jobKey = `job-dup-${Date.now()}`;
      const first = await fetch(`${base}/print`, {
        method: 'POST',
        headers: { Authorization: 'Bearer zbr-secret-test', 'x-zebra-job-key': jobKey },
        body: '^XA^FDOK^XZ',
      });
      assert.equal(first.status, 200);

      const dup = await fetch(`${base}/print`, {
        method: 'POST',
        headers: { Authorization: 'Bearer zbr-secret-test', 'x-zebra-job-key': jobKey },
        body: '^XA^FDOK^XZ',
      });
      assert.equal(dup.status, 503);
    });
  } finally {
    if (prevToken === undefined) delete process.env.ZEBRA_BRIDGE_TOKEN;
    else process.env.ZEBRA_BRIDGE_TOKEN = prevToken;
    await new Promise<void>((resolve) => healthyPrinter.close(() => resolve()));
  }
});

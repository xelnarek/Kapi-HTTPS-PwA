import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import assert from 'node:assert/strict';
import test from 'node:test';
import { UserRole } from '../src/config/roles';
import { getProductionConfigBlockerReason } from '../src/config/env';
import { setTokenVerifierForTests } from './authMiddleware';
import { createControlTowerApp } from './controlTower';
import { fetchImapMessages, sendSmtpReport } from './mailService';
import { parseZebraHostStatusResponse, queryZebraHostStatus, sendRawZplTcp } from './zebraBridge';

function generateSelfSignedCert(): { key: string; cert: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kapi-tls-test-'));
  const keyPath = path.join(dir, 'key.pem');
  const certPath = path.join(dir, 'cert.pem');
  execFileSync('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    keyPath,
    '-out',
    certPath,
    '-days',
    '1',
    '-subj',
    '/CN=127.0.0.1',
  ]);
  return {
    key: fs.readFileSync(keyPath, 'utf8'),
    cert: fs.readFileSync(certPath, 'utf8'),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test('Zebra TCP 9100 bridge wysyła ZPL, parsuje ~HS status oraz zwraca błąd przy offline', async () => {
  const received: string[] = [];
  const server = net.createServer((sock) => {
    sock.on('data', (chunk) => {
      const txt = chunk.toString('utf8');
      received.push(txt);
      if (txt.includes('~HS')) {
        sock.write('\x02030,0,0,1234,005,0,0,0,000,0,0,0\r\n001,0,0,0,1,2,6,0,00000000,1,000\r\n1234,0\x03');
      }
    });
  });

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const addr = server.address() as net.AddressInfo;

  try {
    const hs = await queryZebraHostStatus('127.0.0.1', addr.port);
    assert.equal(hs.online, true);
    assert.equal(hs.paperOut, false);
    assert.equal(hs.labelsRemaining, 5);

    const parsedFlags = parseZebraHostStatusResponse('030,1,1,1234,000\r\n001,0,1,1,0\r\n1234,0', '10.0.0.2', 9100);
    assert.equal(parsedFlags.paperOut, true);
    assert.equal(parsedFlags.paused, true);
    assert.equal(parsedFlags.headUp, true);
    assert.equal(parsedFlags.ribbonOut, true);

    const printRes = await sendRawZplTcp('127.0.0.1', addr.port, '^XA^FO20,20^FDTEST^FS^XZ');
    assert.equal(printRes.ok, true);
    assert.ok(printRes.bytesSent > 10);
    assert.ok(received.some((m) => m.includes('^XA')));
  } finally {
    server.close();
  }

  // Offline / nieosiągalny port -> nigdy nie udaje connected
  const offline = await queryZebraHostStatus('127.0.0.1', 1);
  assert.equal(offline.online, false);
});

test('IMAP TLS 993 oraz SMTP TLS 465 działają z prawdziwym serwerem TLS i parsują AWB', async () => {
  const certBundle = generateSelfSignedCert();

  // Mock TLS IMAP Server
  const imapServer = tls.createServer({ key: certBundle.key, cert: certBundle.cert }, (sock) => {
    sock.write('* OK IMAP4rev1 KapiTest Ready\r\n');
    let buf = '';
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      while (buf.includes('\n')) {
        const idx = buf.indexOf('\n');
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        const tag = line.split(' ')[0];
        if (line.includes('LOGIN') || line.includes('SELECT')) {
          sock.write(`${tag} OK done\r\n`);
        } else if (line.includes('SEARCH')) {
          sock.write('* SEARCH 1\r\n');
          sock.write(`${tag} OK SEARCH completed\r\n`);
        } else if (line.includes('FETCH')) {
          sock.write('* 1 FETCH (UID 42 BODY[] {90}\r\n');
          sock.write('Subject: Awizacja DHL\r\nFrom: biuro@example.com\r\n\r\nNumery: 1234567894\r\n)\r\n');
          sock.write(`${tag} OK FETCH completed\r\n`);
        } else if (line.includes('LOGOUT')) {
          sock.write('* BYE\r\n');
          sock.write(`${tag} OK LOGOUT\r\n`);
        }
      }
    });
  });

  // Mock TLS SMTP Server
  const smtpServer = tls.createServer({ key: certBundle.key, cert: certBundle.cert }, (sock) => {
    sock.write('220 smtp.test ESMTP\r\n');
    let inData = false;
    let buf = '';
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      while (buf.includes('\n')) {
        const idx = buf.indexOf('\n');
        const line = buf.slice(0, idx).replace(/\r$/, '');
        buf = buf.slice(idx + 1);
        if (inData) {
          if (line === '.') {
            inData = false;
            sock.write('250 2.0.0 OK queued\r\n');
          }
          continue;
        }
        if (line.startsWith('EHLO')) sock.write('250 OK\r\n');
        else if (line.startsWith('AUTH')) sock.write('235 Authentication successful\r\n');
        else if (line.startsWith('MAIL FROM') || line.startsWith('RCPT TO')) sock.write('250 OK\r\n');
        else if (line === 'DATA') { inData = true; sock.write('354 End data with .\r\n'); }
        else if (line === 'QUIT') sock.write('221 Bye\r\n');
      }
    });
  });

  await new Promise<void>((r) => imapServer.listen(0, '127.0.0.1', r));
  await new Promise<void>((r) => smtpServer.listen(0, '127.0.0.1', r));

  try {
    const imapPort = (imapServer.address() as net.AddressInfo).port;
    const smtpPort = (smtpServer.address() as net.AddressInfo).port;

    const msgs = await fetchImapMessages(
      { host: '127.0.0.1', port: imapPort, user: 'ops', pass: 'secret', mailbox: 'INBOX', rejectUnauthorized: false },
      { skipDedup: true },
    );
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].awbs[0]?.awb, '1234567894');

    await sendSmtpReport(
      { host: '127.0.0.1', port: smtpPort, user: 'ops', pass: 'secret', from: 'ops@local', rejectUnauthorized: false },
      { to: 'shift@example.com', subject: 'Raport zmiany', bodyText: 'Paczki OK' },
    );
  } finally {
    imapServer.close();
    smtpServer.close();
    certBundle.cleanup();
  }
});

test('Control Tower egzekwuje Firebase Auth + RBAC oraz produkcja blokuje brak konfiguracji', async () => {
  assert.ok(getProductionConfigBlockerReason(true, false));
  assert.equal(getProductionConfigBlockerReason(true, true), null);

  setTokenVerifierForTests(async (tok) => {
    if (tok === 'wh-tok') return { uid: 'u-wh', role: UserRole.WAREHOUSE, emailVerified: true };
    if (tok === 'admin-tok') return { uid: 'u-adm', role: UserRole.ADMIN, emailVerified: true };
    return null;
  });

  const app = createControlTowerApp();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => srv.once('listening', r));
  const port = (srv.address() as net.AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;

  try {
    const h = await fetch(`${base}/api/tower/health`);
    assert.equal(h.status, 200);

    const noAuth = await fetch(`${base}/api/tower/status`);
    assert.equal(noAuth.status, 401);

    const whLogs = await fetch(`${base}/api/tower/logs`, {
      headers: { Authorization: 'Bearer wh-tok' },
    });
    assert.equal(whLogs.status, 403);

    const admLogs = await fetch(`${base}/api/tower/logs`, {
      headers: { Authorization: 'Bearer admin-tok' },
    });
    assert.equal(admLogs.status, 200);
  } finally {
    setTokenVerifierForTests(null);
    srv.closeAllConnections?.();
    srv.close();
  }
});

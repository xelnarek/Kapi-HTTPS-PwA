import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { UserRole } from '../src/config/roles';
import { createLocalAuthRouter } from './localAuthRoutes';
import {
  hashPassword,
  LocalAuthStore,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './localAuthStore';

function createTempStore(): { store: LocalAuthStore; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kapi-local-auth-'));
  const filePath = path.join(dir, 'users.json');
  return {
    store: new LocalAuthStore(filePath),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

async function withServer(
  store: LocalAuthStore,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use('/api/local-auth', createLocalAuthRouter(store));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}/api/local-auth`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('scrypt hashing and HMAC session tokens reject tampering', () => {
  const h = hashPassword('pass-sample-1');
  assert.ok(h.startsWith('scrypt$'));
  assert.equal(verifyPassword('pass-sample-1', h), true);
  assert.equal(verifyPassword('wrong-pass', h), false);

  const token = signSessionToken({
    id: 'u1',
    login: 'op1',
    displayName: 'Operator',
    role: UserRole.ADMIN,
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
    updatedById: 'sys',
  });
  const ok = verifySessionToken(token);
  assert.equal(ok?.sub, 'u1');
  assert.equal(ok?.role, UserRole.ADMIN);

  const parts = token.split('.');
  const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -1)}X`;
  assert.equal(verifySessionToken(tampered), null);
});

test('first-run setup claims admin once, locks setup, supports pending registration and admin approval', async () => {
  const { store, cleanup } = createTempStore();
  try {
    await withServer(store, async (base) => {
      // 1. Fresh state needs setup
      const s0 = await (await fetch(`${base}/status`)).json() as { needsSetup: boolean };
      assert.equal(s0.needsSetup, true);

      // 2. First-run admin setup succeeds and returns Bearer token
      const setupResp = await fetch(`${base}/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: 'AdminUser', password: 'pw12', displayName: 'Boss' }),
      });
      assert.equal(setupResp.status, 201);
      const setupJson = await setupResp.json() as { token: string; user: { id: string; role: string } };
      assert.equal(setupJson.user.role, UserRole.ADMIN);
      const adminToken = setupJson.token;

      // 3. Second setup attempt is locked (409)
      const setupAgain = await fetch(`${base}/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: 'Attacker', password: 'pw99' }),
      });
      assert.equal(setupAgain.status, 409);

      // 4. Operator self-registers -> pending (enabled: false)
      const regResp = await fetch(`${base}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: 'WorkerA', password: 'pw34', displayName: 'Worker A' }),
      });
      assert.equal(regResp.status, 201);

      // 5. Pending operator cannot log in until approved (403)
      const pendingLogin = await fetch(`${base}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: 'workera', password: 'pw34' }),
      });
      assert.equal(pendingLogin.status, 403);

      // 6. Unauthenticated request to /users is rejected (401)
      const unauthUsers = await fetch(`${base}/users`);
      assert.equal(unauthUsers.status, 401);

      // 7. Admin lists users (no passwordHash exposed!)
      const listResp = await fetch(`${base}/users`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(listResp.status, 200);
      const listJson = await listResp.json() as { users: Array<{ id: string; login: string; passwordHash?: string }> };
      assert.equal(listJson.users.length, 2);
      assert.equal(listJson.users.every((u) => u.passwordHash === undefined), true);

      const worker = listJson.users.find((u) => u.login === 'WorkerA')!;

      // 8. Admin cannot disable self (self-lockout guard)
      const selfDisable = await fetch(`${base}/users/${setupJson.user.id}/access`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ role: UserRole.ADMIN, enabled: false }),
      });
      assert.equal(selfDisable.status, 400);

      // 9. Admin approves WorkerA as WAREHOUSE
      const approveResp = await fetch(`${base}/users/${worker.id}/access`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ role: UserRole.WAREHOUSE, enabled: true }),
      });
      assert.equal(approveResp.status, 200);

      // 10. Approved WorkerA can log in, but cannot access admin /users (403)
      const workerLogin = await fetch(`${base}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: 'WorkerA', password: 'pw34' }),
      });
      assert.equal(workerLogin.status, 200);
      const workerJson = await workerLogin.json() as { token: string };
      const forbiddenUsers = await fetch(`${base}/users`, {
        headers: { Authorization: `Bearer ${workerJson.token}` },
      });
      assert.equal(forbiddenUsers.status, 403);

      // 11. Admin disables WorkerA -> existing token immediately rejected on /me (401)
      const blockResp = await fetch(`${base}/users/${worker.id}/access`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ role: UserRole.WAREHOUSE, enabled: false }),
      });
      assert.equal(blockResp.status, 200);
      const meAfterBlock = await fetch(`${base}/me`, {
        headers: { Authorization: `Bearer ${workerJson.token}` },
      });
      assert.equal(meAfterBlock.status, 401);

      // 12. Admin resets WorkerA password and re-enables -> old token stays revoked (tokenVersion bump!)
      const resetResp = await fetch(`${base}/users/${worker.id}/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ newPassword: 'pw56' }),
      });
      assert.equal(resetResp.status, 200);
      await fetch(`${base}/users/${worker.id}/access`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ role: UserRole.OFFICE, enabled: true }),
      });
      const meAfterReset = await fetch(`${base}/me`, {
        headers: { Authorization: `Bearer ${workerJson.token}` },
      });
      assert.equal(meAfterReset.status, 401);
      const oldPwLogin = await fetch(`${base}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: 'WorkerA', password: 'pw34' }),
      });
      assert.equal(oldPwLogin.status, 401);
      const newPwLogin = await fetch(`${base}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: 'WorkerA', password: 'pw56' }),
      });
      assert.equal(newPwLogin.status, 200);

      // 13. Admin deletes WorkerA
      const delResp = await fetch(`${base}/users/${worker.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(delResp.status, 200);
    });
  } finally {
    cleanup();
  }
});

test('brute-force rate limit locks login after 5 failures and env admin overrides setup', async () => {
  const { store, cleanup } = createTempStore();
  const prevLogin = process.env.ADMIN_LOGIN;
  const prevPass = process.env.ADMIN_PASSCODE;
  process.env.ADMIN_LOGIN = 'EnvBoss';
  process.env.ADMIN_PASSCODE = 'env-pass-42';
  try {
    await withServer(store, async (base) => {
      const s = await (await fetch(`${base}/status`)).json() as { needsSetup: boolean; configuredViaEnv: boolean };
      assert.equal(s.needsSetup, false);
      assert.equal(s.configuredViaEnv, true);

      const okResp = await fetch(`${base}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: 'envboss', password: 'env-pass-42' }),
      });
      assert.equal(okResp.status, 200);

      for (let i = 0; i < 5; i += 1) {
        const fail = await fetch(`${base}/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ login: 'EnvBoss', password: 'wrong' }),
        });
        assert.equal(fail.status, 401);
      }
      const locked = await fetch(`${base}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: 'EnvBoss', password: 'env-pass-42' }),
      });
      assert.equal(locked.status, 429);
    });
  } finally {
    if (prevLogin === undefined) delete process.env.ADMIN_LOGIN;
    else process.env.ADMIN_LOGIN = prevLogin;
    if (prevPass === undefined) delete process.env.ADMIN_PASSCODE;
    else process.env.ADMIN_PASSCODE = prevPass;
    cleanup();
  }
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { isChunkLoadError } from '../components/ErrorBoundary';
import { UserRole } from '../config/roles';
import { isManagerOrAdminRole } from '../features/global/dispatchGuards';
import { resolveSyncConflictChoice } from '../sync/syncEngine';

test('SyncEngine conflict resolution: KEEP_LOCAL przenosi serverUpdatedAt, a blokada activeDispatchId wymusza odświeżenie', () => {
  const accept = resolveSyncConflictChoice(
    {
      lockedActiveDispatchId: null,
      localPayload: { awb: '00340123456789012345', notes: 'lokalna zmiana' },
      remoteServerUpdatedAt: 2000,
    },
    'ACCEPT_SERVER',
  );
  assert.equal(accept.allowed, true);
  assert.equal(accept.effectiveChoice, 'ACCEPT_SERVER');

  const keep = resolveSyncConflictChoice(
    {
      lockedActiveDispatchId: null,
      localPayload: { awb: '00340123456789012345', serverUpdatedAt: 1000, notes: 'lokalna zmiana' },
      remoteServerUpdatedAt: 2000,
    },
    'KEEP_LOCAL',
  );
  assert.equal(keep.allowed, true);
  assert.equal(keep.effectiveChoice, 'KEEP_LOCAL');
  assert.equal(keep.nextLocalPayload?.serverUpdatedAt, 2000);
  assert.equal(keep.nextLocalPayload?.notes, 'lokalna zmiana');

  const locked = resolveSyncConflictChoice(
    {
      lockedActiveDispatchId: 'disp-42',
      localPayload: { id: 'unit-1', location: 'A1' },
      remoteServerUpdatedAt: 3000,
    },
    'KEEP_LOCAL',
  );
  assert.equal(locked.allowed, false);
  assert.equal(locked.effectiveChoice, 'ACCEPT_SERVER');
  assert.ok(locked.reason?.includes('disp-42'));

  const lockedAccept = resolveSyncConflictChoice(
    {
      lockedActiveDispatchId: 'disp-42',
      localPayload: { id: 'unit-1', location: 'A1' },
      remoteServerUpdatedAt: 3000,
    },
    'ACCEPT_SERVER',
  );
  assert.equal(lockedAccept.allowed, true);
  assert.equal(lockedAccept.effectiveChoice, 'ACCEPT_SERVER');
});

test('ErrorBoundary: isChunkLoadError rozpoznaje błędy dynamicznego importu', () => {
  assert.equal(isChunkLoadError(new Error('ChunkLoadError: Loading chunk 5 failed')), true);
  assert.equal(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/app.js')), true);
  assert.equal(isChunkLoadError(new Error('Importing a module script failed.')), true);
  assert.equal(isChunkLoadError(new Error('Błąd walidacji AWB')), false);
  assert.equal(isChunkLoadError(null), false);
});

test('Krok 4 audyt RBAC, PWA, PNG, .gitignore i docs/FIREBASE_SETUP.md', () => {
  const root = process.cwd();

  // RBAC: tylko ADMIN / MANAGER mogą usuwać paczki/T1/palety/dostawy
  assert.equal(isManagerOrAdminRole(UserRole.ADMIN), true);
  assert.equal(isManagerOrAdminRole(UserRole.MANAGER), true);
  assert.equal(isManagerOrAdminRole(UserRole.OFFICE), false);
  assert.equal(isManagerOrAdminRole(UserRole.WAREHOUSE), false);

  const crudSrc = fs.readFileSync(path.join(root, 'src/services/gateCrudHelper.ts'), 'utf8');
  assert.ok(crudSrc.includes('deleteGateUnitOp'));
  assert.ok(crudSrc.includes('if (!isManagerOrAdminRole(userRole))'));
  assert.ok(crudSrc.includes('SyncOpType.DELETE'));

  const listenersSrc = fs.readFileSync(path.join(root, 'src/services/firebaseListeners.ts'), 'utf8');
  assert.ok(listenersSrc.includes('reportConflict'));
  assert.ok(listenersSrc.includes('lockedActiveDispatchId'));

  // vite.config.ts: denylist /__/, woff2, osobne ikony any i maskable, manualChunks
  const viteCfg = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
  assert.ok(viteCfg.includes('navigateFallbackDenylist'));
  assert.ok(viteCfg.includes('/^\\/__\\//'));
  assert.ok(viteCfg.includes('woff2'));
  assert.ok(viteCfg.includes("purpose: 'any'"));
  assert.ok(viteCfg.includes("purpose: 'maskable'"));
  assert.ok(viteCfg.includes('manualChunks'));

  // firebase.json: brak X-Frame-Options: DENY
  const firebaseJson = fs.readFileSync(path.join(root, 'firebase.json'), 'utf8');
  assert.ok(!/X-Frame-Options.*DENY/i.test(firebaseJson));

  // .gitignore
  const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  for (const entry of ['.env', '.env.*', '!.env.example', '.firebase/', '.playwright-cli/', 'playwright-report/', 'test-results/']) {
    assert.ok(gitignore.includes(entry), `Missing ${entry} in .gitignore`);
  }

  // Realne pliki PNG z poprawnym nagłówkiem
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const icon of ['apple-touch-icon.png', 'pwa-192.png', 'pwa-512.png', 'pwa-maskable-512.png']) {
    const buf = fs.readFileSync(path.join(root, 'public', icon));
    assert.ok(buf.length > 500, `Icon ${icon} is unexpectedly small`);
    assert.equal(buf.subarray(0, 8).equals(pngMagic), true, `Icon ${icon} lacks valid PNG header`);
  }

  // docs/FIREBASE_SETUP.md: bezpieczna retencja Storage + Blaze + Emulator
  const fbDoc = fs.readFileSync(path.join(root, 'docs/FIREBASE_SETUP.md'), 'utf8');
  assert.ok(fbDoc.includes('onDocumentDeleted'));
  assert.ok(fbDoc.includes('customTime'));
  assert.ok(fbDoc.includes('Blaze'));
  assert.ok(/emulator/i.test(fbDoc));
  assert.ok(!/Age:\s*90\s*dni/i.test(fbDoc));
  assert.ok(fbDoc.includes('NIE używaj ślepego `Age > 90 dni`'));

  // Wszystkie pliki w src/ < 400 linii
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
      const full = path.join(dir, d.name);
      return d.isDirectory() ? walk(full) : [full];
    });
  for (const file of walk(path.join(root, 'src'))) {
    if (!/\.(ts|tsx)$/.test(file)) continue;
    const raw = fs.readFileSync(file, 'utf8').replace(/\r?\n$/, '');
    const lines = raw.length === 0 ? 0 : raw.split(/\r?\n/).length;
    assert.ok(lines < 400, `${path.relative(root, file)} exceeds 400 lines (${lines})`);
  }
});

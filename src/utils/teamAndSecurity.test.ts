import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { UserRole } from '../config/roles';
import {
  appendLogPage,
  computeLogWatermark,
  createEmptyLogStream,
  createInitialLogStreams,
  getStreamsToFetchNext,
  mergeLogStreamsWithWatermark,
} from '../features/global/team/logStreamWatermark';
import {
  canUpdateTeamMember,
  createMockTeamSeed,
  getInitials,
  type TeamMember,
} from '../features/global/team/teamGuards';
import {
  normalizeRetentionFieldForFirestore,
  stripAuditPiiKeys,
  toMillis,
} from '../services/firebasePush';

test('ZESPÓŁ RBAC: blokada nie-ADMINa, blokada self-lockout i ostatniego ADMINa', () => {
  const members: TeamMember[] = [
    { uid: 'u-admin', displayName: 'Adam Admin', role: UserRole.ADMIN, enabled: true, updatedAt: 1, updatedByUid: 'u-admin' },
    { uid: 'u-mgr', displayName: 'Marta Kierownik', role: UserRole.MANAGER, enabled: true, updatedAt: 1, updatedByUid: 'u-admin' },
    { uid: 'u-wh', displayName: 'Wojtek Magazyn', role: UserRole.WAREHOUSE, enabled: true, updatedAt: 1, updatedByUid: 'u-admin' },
  ];

  // Nie-ADMIN nie może zmieniać ról
  assert.equal(
    canUpdateTeamMember({
      actorUid: 'u-mgr',
      actorRole: UserRole.MANAGER,
      target: members[2],
      nextRole: UserRole.OFFICE,
      nextEnabled: true,
      members,
    }).allowed,
    false,
  );

  // Self-lockout: nie można siebie dezaktywować ani zmienić sobie roli
  assert.equal(
    canUpdateTeamMember({
      actorUid: 'u-admin',
      actorRole: UserRole.ADMIN,
      target: members[0],
      nextRole: UserRole.ADMIN,
      nextEnabled: false,
      members,
    }).allowed,
    false,
  );
  assert.equal(
    canUpdateTeamMember({
      actorUid: 'u-admin',
      actorRole: UserRole.ADMIN,
      target: members[0],
      nextRole: UserRole.MANAGER,
      nextEnabled: true,
      members,
    }).allowed,
    false,
  );

  // Drugi ADMIN nie może zdezaktywować/zdegradować ostatniego aktywnego ADMINa
  const twoAdmins: TeamMember[] = [
    ...members,
    { uid: 'u-admin-2', displayName: 'Ewa Druga', role: UserRole.ADMIN, enabled: true, updatedAt: 1, updatedByUid: 'u-admin' },
  ];
  assert.equal(
    canUpdateTeamMember({
      actorUid: 'u-admin-2',
      actorRole: UserRole.ADMIN,
      target: members[0],
      nextRole: UserRole.OFFICE,
      nextEnabled: true,
      members: twoAdmins,
    }).allowed,
    true,
  );

  const oneActiveAdmin: TeamMember[] = [
    members[0],
    { ...members[1], role: UserRole.ADMIN, enabled: false },
  ];
  assert.equal(
    canUpdateTeamMember({
      actorUid: 'other-admin',
      actorRole: UserRole.ADMIN,
      target: members[0],
      nextRole: UserRole.WAREHOUSE,
      nextEnabled: true,
      members: oneActiveAdmin,
    }).allowed,
    false,
  );

  // Brak prawdziwych maili w danych podglądu + poprawne inicjały
  const seed = createMockTeamSeed();
  assert.ok(seed.length >= 4);
  assert.equal(getInitials('Jan Kowalski'), 'JK');
  assert.equal(getInitials('Operator'), 'OP');
});

test('LOG WATERMARK: zajęty dziennik A nie przepuszcza starszego wpisu z B + remis czasu (id desc) + awaria 1 strumienia', () => {
  const streams = createInitialLogStreams<number>();
  // Strumień A (PACZKI) ma nowsze wpisy 1000, 900, 800 i hasMore=true
  streams.PACZKI = appendLogPage(
    createEmptyLogStream<number>(),
    [
      { id: 'a-1', source: 'PACZKI', action: 'SCAN', entityKey: '1', summary: '', timestampMs: 1000, actorLabel: 'u' },
      { id: 'a-2', source: 'PACZKI', action: 'SCAN', entityKey: '2', summary: '', timestampMs: 900, actorLabel: 'u' },
      { id: 'a-3', source: 'PACZKI', action: 'SCAN', entityKey: '3', summary: '', timestampMs: 800, actorLabel: 'u' },
    ],
    3,
    true,
  );
  // Strumień B (GATE) ma wpis 950 (widoczny!) oraz 700 (starszy niż watermark 800 -> wstrzymany!)
  streams.GATE = appendLogPage(
    createEmptyLogStream<number>(),
    [
      { id: 'b-1', source: 'GATE', action: 'CREATE', entityKey: 'd1', summary: '', timestampMs: 950, actorLabel: 'u' },
      { id: 'b-2', source: 'GATE', action: 'CREATE', entityKey: 'd2', summary: '', timestampMs: 700, actorLabel: 'u' },
    ],
    2,
    false,
  );
  // Strumień C (REOPEN) uległ częściowej awarii (hasMore=false po błędzie dla testu widoku)
  streams.REOPEN = {
    items: [],
    cursor: null,
    hasMore: false,
    lastTimestampMs: null,
    error: 'Część logów niedostępna: Otwarcia wydań',
  };
  // Ten test obejmuje wyłącznie trzy istniejące strumienie operacyjne;
  // administracyjny strumień jest jawnie wyłączony w tym scenariuszu.
  streams.ADMIN = { ...streams.ADMIN, hasMore: false };

  const wm = computeLogWatermark(streams);
  assert.equal(wm, 800);

  const merged = mergeLogStreamsWithWatermark(streams, 'ALL');
  // Widoczne wyłącznie timestampMs > 800 (brak przecieku b-2=700 przed pobraniem kolejnej strony z A)
  assert.deepEqual(
    merged.entries.map((e) => e.id),
    ['a-1', 'b-1', 'a-2'],
  );
  assert.deepEqual(getStreamsToFetchNext(streams, 'ALL'), ['PACZKI']);

  // Po wyczerpaniu strumienia A (hasMore=false) i remisie czasu -> sortowanie id desc
  streams.PACZKI = appendLogPage(
    streams.PACZKI,
    [
      { id: 'a-4', source: 'PACZKI', action: 'SCAN', entityKey: '4', summary: '', timestampMs: 700, actorLabel: 'u' },
    ],
    4,
    false,
  );
  const finalMerged = mergeLogStreamsWithWatermark(streams, 'ALL');
  assert.equal(finalMerged.watermark, -Infinity);
  const tieIds = finalMerged.entries.filter((e) => e.timestampMs === 700).map((e) => e.id);
  assert.deepEqual(tieIds, ['b-2', 'a-4']);
});

test('toMillis(), stripAuditPiiKeys() oraz normalizeRetentionFieldForFirestore()', () => {
  assert.equal(toMillis(1700000000000), 1700000000000);
  assert.equal(toMillis({ toMillis: () => 1700000005000 }), 1700000005000);
  assert.equal(toMillis('2026-01-15T12:00:00.000Z'), Date.parse('2026-01-15T12:00:00.000Z'));
  assert.equal(toMillis(null), null);
  assert.equal(toMillis(undefined), null);
  assert.equal(toMillis('nie-data'), null);

  const stripped = stripAuditPiiKeys({
    action: 'SCAN',
    entityKey: 'AWB123',
    email: 'a@b.pl',
    phone: '123456789',
    pesel: '90010112345',
    driverName: 'Jan K.',
    notes: 'tajne',
  });
  assert.deepEqual(stripped, { action: 'SCAN', entityKey: 'AWB123' });

  // Otwarty wjazd w gate_drivers zachowuje null (nigdy nie ustawia Timestamp!)
  const openDriver = normalizeRetentionFieldForFirestore('gate_drivers', {
    status: 'NA_PLACU',
    retentionExpiresAt: null,
  });
  assert.equal(openDriver.retentionExpiresAt, null);

  const closedDriver = normalizeRetentionFieldForFirestore('gate_drivers', {
    status: 'WYJECHAL',
    retentionExpiresAt: 1700000000000,
  });
  assert.equal(typeof (closedDriver.retentionExpiresAt as { toMillis?: () => number }).toMillis, 'function');
  assert.equal((closedDriver.retentionExpiresAt as { toMillis: () => number }).toMillis(), 1700000000000);
});

test('Kontrola statyczna: firebase.json, firestore.indexes.json, firestore.rules, storage.rules i brak PII/maili', () => {
  const root = process.cwd();
  const firebaseJsonRaw = fs.readFileSync(path.join(root, 'firebase.json'), 'utf8');
  const firebaseJson = JSON.parse(firebaseJsonRaw) as {
    hosting: {
      public: string;
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
  };
  assert.equal(firebaseJson.hosting.public, 'dist');

  const globalHeaders = firebaseJson.hosting.headers.find((h) => h.source === '**')?.headers ?? [];
  const csp = globalHeaders.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
  const coop = globalHeaders.find((h) => h.key === 'Cross-Origin-Opener-Policy')?.value ?? '';
  assert.ok(csp.includes('blob:'));
  assert.ok(csp.includes('wss://'));
  assert.ok(csp.includes('frame-src'));
  assert.ok(!csp.includes('unsafe-eval'));
  assert.ok(!csp.includes('http://*'));
  assert.equal(coop, 'same-origin-allow-popups');

  for (const noCachePath of ['/index.html', '/sw.js', '/registerSW.js', '/manifest.webmanifest']) {
    const entry = firebaseJson.hosting.headers.find((h) => h.source === noCachePath);
    const cc = entry?.headers.find((h) => h.key === 'Cache-Control')?.value ?? '';
    assert.ok(cc.includes('no-cache') && cc.includes('no-store') && cc.includes('must-revalidate'), `Missing no-cache on ${noCachePath}`);
  }
  const assetsCc = firebaseJson.hosting.headers
    .find((h) => h.source === '/assets/**')
    ?.headers.find((h) => h.key === 'Cache-Control')?.value ?? '';
  assert.ok(assetsCc.includes('immutable'));

  const indexes = JSON.parse(fs.readFileSync(path.join(root, 'firestore.indexes.json'), 'utf8')) as {
    indexes: Array<{ collectionGroup: string }>;
  };
  const indexedCols = new Set(indexes.indexes.map((i) => i.collectionGroup));
  for (const col of ['audit_logs', 'gate_audit', 'gate_dispatch_reopen_history', 'gate_drivers', 'gate_photos']) {
    assert.ok(indexedCols.has(col), `Missing index for ${col}`);
  }

  const fsRules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  assert.ok(!fsRules.includes('gate_photo_blobs'));
  assert.ok(fsRules.includes('enabled != false'));
  assert.ok(fsRules.includes('allow update, delete: if false;'));
  assert.ok(fsRules.includes('hasNoAuditPii()'));
  assert.ok(fsRules.includes('request.resource.data.retentionExpiresAt == null'));
  assert.ok(fsRules.includes('request.resource.data.retentionExpiresAt == resource.data.retentionExpiresAt'));
  assert.ok(fsRules.includes('!(request.auth.uid == uid && request.resource.data.enabled == false)'));

  const stRules = fs.readFileSync(path.join(root, 'storage.rules'), 'utf8');
  assert.ok(stRules.includes('allow get: if isAuthorized();'));
  assert.ok(stRules.includes('allow list: if false;'));
  assert.ok(stRules.includes('allow update: if false;'));
  assert.ok(stRules.includes("hasClaim('warehouse')"));
  assert.ok(!stRules.includes('gate_photo_blobs'));

  // Brak prawdziwych maili i console.log PII w src/
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
      const full = path.join(dir, d.name);
      return d.isDirectory() ? walk(full) : [full];
    });
  for (const file of walk(path.join(root, 'src'))) {
    if (!/\.(ts|tsx)$/.test(file) || file.endsWith('.test.ts')) continue;
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!text.includes('gate_photo_blobs'), `Forbidden gate_photo_blobs in ${file}`);
    assert.ok(!/@(gmail|wp|o2|onet|outlook|yahoo)\./i.test(text), `Hardcoded real email in ${file}`);
    if (!file.endsWith('env.ts')) {
      assert.ok(!/console\.log\s*\(/.test(text), `Unexpected console.log in ${file}`);
    }
  }
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before, beforeEach } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const PROJECT_ID = 'demo-kapikluska-wms';
const RULES_PATH = path.resolve(process.cwd(), '../../firestore.rules');

let testEnv;

function ctxFor(uid, role = 'WAREHOUSE', extra = {}) {
  return testEnv.authenticatedContext(uid, {
    email_verified: true,
    warehouse: true,
    role,
    ...extra,
  });
}

async function seedAuthUser(uid, role, enabled = true) {
  await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
    const db = adminCtx.firestore();
    await setDoc(doc(db, 'authorized_users', uid), {
      uid,
      displayName: `Operator ${uid}`,
      role,
      enabled,
      updatedAt: Date.now(),
      updatedByUid: uid,
      serverUpdatedAt: Timestamp.now(),
      schemaVersion: 1,
    });
    await setDoc(doc(db, 'gate_user_roles', uid), {
      uid,
      role,
      enabled,
      updatedAt: Date.now(),
      updatedByUid: uid,
      serverUpdatedAt: Timestamp.now(),
      schemaVersion: 1,
    });
  });
}

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(RULES_PATH, 'utf8'),
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

after(async () => {
  await testEnv?.cleanup();
});

test('1. Unauthenticated and unverified users are denied', async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(unauthDb, 'packages', 'p1')));

  const unverifiedDb = testEnv
    .authenticatedContext('u-unver', { email_verified: false, warehouse: true, role: 'WAREHOUSE' })
    .firestore();
  await assertFails(getDoc(doc(unverifiedDb, 'packages', 'p1')));
});

test('2. Missing warehouse claim or enabled=false is denied', async () => {
  const noClaimDb = testEnv
    .authenticatedContext('u-noclaim', { email_verified: true })
    .firestore();
  await assertFails(getDoc(doc(noClaimDb, 'packages', 'p1')));

  await seedAuthUser('u-disabled', 'WAREHOUSE', false);
  const disabledDb = ctxFor('u-disabled', 'WAREHOUSE').firestore();
  await assertFails(getDoc(doc(disabledDb, 'packages', 'p1')));
  // Own authorized_users doc remains readable so UI can display deactivation screen.
  await assertSucceeds(getDoc(doc(disabledDb, 'authorized_users', 'u-disabled')));
});

test('3. Dual App / multi-device active_users allows separate {uid}__{installationId} docs', async () => {
  await seedAuthUser('u1', 'WAREHOUSE');
  await seedAuthUser('u2', 'OFFICE');
  const db1 = ctxFor('u1', 'WAREHOUSE').firestore();
  const db2 = ctxFor('u2', 'OFFICE').firestore();

  const phoneDoc = {
    ownerUid: 'u1',
    installationId: 'inst-phone-001',
    role: 'WAREHOUSE',
    initials: 'OP',
    deviceLabel: 'Skaner 1',
    lastActiveAt: Date.now(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    updatedByUid: 'u1',
    serverUpdatedAt: serverTimestamp(),
  };
  const tabletDoc = {
    ...phoneDoc,
    installationId: 'inst-tablet-002',
    deviceLabel: 'Tablet 2',
  };

  await assertSucceeds(setDoc(doc(db1, 'active_users', 'u1__inst-phone-001'), phoneDoc));
  await assertSucceeds(setDoc(doc(db1, 'active_users', 'u1__inst-tablet-002'), tabletDoc));
  // Wrong docId prefix must fail.
  await assertFails(setDoc(doc(db1, 'active_users', 'u2__spoof-003'), phoneDoc));
  // Another user cannot overwrite or delete u1's device doc.
  await assertFails(updateDoc(doc(db2, 'active_users', 'u1__inst-phone-001'), { deviceLabel: 'X', updatedByUid: 'u2', serverUpdatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(db2, 'active_users', 'u1__inst-phone-001')));
  // Owner can delete only own doc.
  await assertSucceeds(deleteDoc(doc(db1, 'active_users', 'u1__inst-phone-001')));
});

test('4. Invalid enums and missing serverUpdatedAt are denied', async () => {
  await seedAuthUser('u1', 'OFFICE');
  const db = ctxFor('u1', 'OFFICE').firestore();

  await assertFails(
    setDoc(doc(db, 'packages', 'bad-enum'), {
      awb: '1234567890',
      carrier: 'UPS_INVALID',
      sector: 'PATON',
      status: 'OCZEKIWANIE',
      createdByUid: 'u1',
      updatedByUid: 'u1',
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  await assertFails(
    setDoc(doc(db, 'packages', 'bad-ts'), {
      awb: '1234567890',
      carrier: 'DHL',
      sector: 'PATON',
      status: 'OCZEKIWANIE',
      createdByUid: 'u1',
      updatedByUid: 'u1',
      serverUpdatedAt: Date.now(),
    }),
  );

  await assertSucceeds(
    setDoc(doc(db, 'packages', 'ok-1'), {
      awb: '1234567890',
      carrier: 'DHL',
      sector: 'PATON',
      status: 'OCZEKIWANIE',
      createdByUid: 'u1',
      updatedByUid: 'u1',
      serverUpdatedAt: serverTimestamp(),
    }),
  );
});

test('5. Audit logs are append-only and reject PII fields', async () => {
  await seedAuthUser('u1', 'ADMIN');
  const db = ctxFor('u1', 'ADMIN').firestore();

  await assertFails(
    setDoc(doc(db, 'audit_logs', 'log-pii'), {
      actorUid: 'u1',
      createdAt: serverTimestamp(),
      action: 'TEST',
      driverName: 'Jan Kowalski',
    }),
  );

  await assertSucceeds(
    setDoc(doc(db, 'audit_logs', 'log-ok'), {
      actorUid: 'u1',
      createdAt: serverTimestamp(),
      action: 'PACKAGE_SCAN',
    }),
  );

  await assertFails(updateDoc(doc(db, 'audit_logs', 'log-ok'), { action: 'TAMPER' }));
  await assertFails(deleteDoc(doc(db, 'audit_logs', 'log-ok')));

  await assertSucceeds(
    setDoc(doc(db, 'gate_audit', 'g-ok'), {
      actorUid: 'u1',
      createdAt: serverTimestamp(),
      action: 'DRIVER_CHECKOUT',
    }),
  );
  await assertFails(deleteDoc(doc(db, 'gate_audit', 'g-ok')));
});

test('6. Reopen history enforces MANAGER/ADMIN role and minimum 8-char reason', async () => {
  await seedAuthUser('u-wh', 'WAREHOUSE');
  await seedAuthUser('u-mgr', 'MANAGER');
  const whDb = ctxFor('u-wh', 'WAREHOUSE').firestore();
  const mgrDb = ctxFor('u-mgr', 'MANAGER').firestore();

  await assertFails(
    setDoc(doc(whDb, 'gate_dispatch_reopen_history', 'r1'), {
      actorUid: 'u-wh',
      createdAt: serverTimestamp(),
      reason: 'Dlugi powod otwarcia',
    }),
  );
  await assertFails(
    setDoc(doc(mgrDb, 'gate_dispatch_reopen_history', 'r2'), {
      actorUid: 'u-mgr',
      createdAt: serverTimestamp(),
      reason: 'krotki',
    }),
  );
  await assertSucceeds(
    setDoc(doc(mgrDb, 'gate_dispatch_reopen_history', 'r3'), {
      actorUid: 'u-mgr',
      createdAt: serverTimestamp(),
      reason: 'Poprawka plomby na rampie R-02',
    }),
  );
  await assertFails(deleteDoc(doc(mgrDb, 'gate_dispatch_reopen_history', 'r3')));
});

test('7. Delete RBAC restricts destructive actions to MANAGER/ADMIN', async () => {
  await seedAuthUser('u-wh', 'WAREHOUSE');
  await seedAuthUser('u-mgr', 'MANAGER');
  await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
    const db = adminCtx.firestore();
    await setDoc(doc(db, 'packages', 'p-del'), { awb: '1234567890', carrier: 'DHL', sector: 'PATON', status: 'OCZEKIWANIE' });
    await setDoc(doc(db, 'gate_dispatches', 'd-del'), { truckPlate: 'WA12345', status: 'ZALADUNEK' });
  });

  const whDb = ctxFor('u-wh', 'WAREHOUSE').firestore();
  const mgrDb = ctxFor('u-mgr', 'MANAGER').firestore();
  await assertFails(deleteDoc(doc(whDb, 'packages', 'p-del')));
  await assertFails(deleteDoc(doc(whDb, 'gate_dispatches', 'd-del')));
  await assertSucceeds(deleteDoc(doc(mgrDb, 'packages', 'p-del')));
  await assertSucceeds(deleteDoc(doc(mgrDb, 'gate_dispatches', 'd-del')));
});

test('8. Admin self-lockout is blocked in authorized_users and gate_user_roles', async () => {
  await seedAuthUser('u-admin', 'ADMIN');
  const db = ctxFor('u-admin', 'ADMIN').firestore();

  await assertFails(
    updateDoc(doc(db, 'authorized_users', 'u-admin'), {
      enabled: false,
      updatedByUid: 'u-admin',
      serverUpdatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(doc(db, 'gate_user_roles', 'u-admin'), {
      role: 'WAREHOUSE',
      updatedByUid: 'u-admin',
      serverUpdatedAt: serverTimestamp(),
    }),
  );
});

test('9. gate_drivers requires retentionExpiresAt == null for open visits', async () => {
  await seedAuthUser('u-off', 'OFFICE');
  const db = ctxFor('u-off', 'OFFICE').firestore();
  const future = Timestamp.fromMillis(Date.now() + 30 * 24 * 60 * 60 * 1000);

  await assertFails(
    setDoc(doc(db, 'gate_drivers', 'drv-bad'), {
      status: 'NA_PLACU',
      retentionExpiresAt: future,
      updatedByUid: 'u-off',
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  await assertSucceeds(
    setDoc(doc(db, 'gate_drivers', 'drv-open'), {
      status: 'NA_PLACU',
      retentionExpiresAt: null,
      updatedByUid: 'u-off',
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  await assertSucceeds(
    setDoc(doc(db, 'gate_drivers', 'drv-closed'), {
      status: 'WYJECHAL',
      retentionExpiresAt: future,
      updatedByUid: 'u-off',
      serverUpdatedAt: serverTimestamp(),
    }),
  );
});

test('10. gate_deliveries RBAC restricts create/export-report to OFFICE/MANAGER/ADMIN while WAREHOUSE can close forming', async () => {
  await seedAuthUser('u-wh', 'WAREHOUSE');
  await seedAuthUser('u-off', 'OFFICE');
  const whDb = ctxFor('u-wh', 'WAREHOUSE').firestore();
  const offDb = ctxFor('u-off', 'OFFICE').firestore();

  // WAREHOUSE cannot create a delivery
  await assertFails(
    setDoc(doc(whDb, 'gate_deliveries', 'del-wh'), {
      reference: 'KK-2026-01',
      supplier: 'Dostawca Test',
      stage: 'PRZYJECIE',
      updatedByUid: 'u-wh',
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  // OFFICE can create a delivery
  await assertSucceeds(
    setDoc(doc(offDb, 'gate_deliveries', 'del-1'), {
      reference: 'KK-2026-01',
      supplier: 'Dostawca Test',
      stage: 'PRZYJECIE',
      formingDone: false,
      hasExportReport: false,
      updatedByUid: 'u-off',
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  // WAREHOUSE cannot modify reference or approve export report
  await assertFails(
    updateDoc(doc(whDb, 'gate_deliveries', 'del-1'), {
      hasExportReport: true,
      exportReportRef: 'EXP-HACK',
      updatedByUid: 'u-wh',
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  // WAREHOUSE CAN close forming (stage, formingDone, closedAt only)
  await assertSucceeds(
    updateDoc(doc(whDb, 'gate_deliveries', 'del-1'), {
      stage: 'ZAMKNIECIE',
      formingDone: true,
      closedAt: Date.now(),
      updatedAt: Date.now(),
      updatedByUid: 'u-wh',
      serverUpdatedAt: serverTimestamp(),
    }),
  );
});

test('11. Packages rules accept DPD, GLS, and INPOST carriers', async () => {
  await seedAuthUser('u-wh', 'WAREHOUSE');
  const db = ctxFor('u-wh', 'WAREHOUSE').firestore();
  for (const [id, carrier, awb] of [
    ['pkg-dpd', 'DPD', '05221234567890'],
    ['pkg-gls', 'GLS', '12345678901'],
    ['pkg-inpost', 'INPOST', '630123456789012345678901'],
  ]) {
    await assertSucceeds(
      setDoc(doc(db, 'packages', id), {
        awb,
        carrier,
        sector: 'PATON',
        status: 'OCZEKIWANIE',
        createdByUid: 'u-wh',
        updatedByUid: 'u-wh',
        serverUpdatedAt: serverTimestamp(),
      }),
    );
  }
});


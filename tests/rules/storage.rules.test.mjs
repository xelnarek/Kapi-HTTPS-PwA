import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteObject, getBytes, listAll, ref, uploadBytes } from 'firebase/storage';

const PROJECT_ID = 'demo-kapikluska-wms';
const RULES_PATH = path.resolve(process.cwd(), '../../storage.rules');
const PREFIXES = ['gate_photos', 'gate_dispatch_photos', 'atypical_photos'];
const TINY_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

let testEnv;

function ctxFor(uid, role = 'WAREHOUSE') {
  return testEnv.authenticatedContext(uid, {
    email_verified: true,
    warehouse: true,
    role,
  });
}

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    storage: {
      rules: fs.readFileSync(RULES_PATH, 'utf8'),
    },
  });
});

after(async () => {
  await testEnv?.cleanup();
});

test('1. Denies unauthenticated, wrong MIME, oversize >5MB, list, and update across all 3 prefixes', async () => {
  const unauthStorage = testEnv.unauthenticatedContext().storage();
  const whStorage = ctxFor('u-wh', 'WAREHOUSE').storage();

  for (const prefix of PREFIXES) {
    const fileRef = ref(whStorage, `${prefix}/owner_1/photo_1.jpg`);
    await assertFails(uploadBytes(ref(unauthStorage, `${prefix}/owner_1/photo_1.jpg`), TINY_JPEG, { contentType: 'image/jpeg' }));
    await assertFails(uploadBytes(fileRef, TINY_JPEG, { contentType: 'image/png' }));
    await assertFails(uploadBytes(ref(whStorage, `${prefix}/owner_1/bad.txt`), TINY_JPEG, { contentType: 'image/jpeg' }));
    await assertFails(uploadBytes(fileRef, new Uint8Array(5 * 1024 * 1024 + 1), { contentType: 'image/jpeg' }));
    await assertFails(listAll(ref(whStorage, `${prefix}/owner_1`)));

    await assertSucceeds(uploadBytes(fileRef, TINY_JPEG, { contentType: 'image/jpeg' }));
    // update (overwrite) must fail
    await assertFails(uploadBytes(fileRef, TINY_JPEG, { contentType: 'image/jpeg' }));
  }
});

test('2. Allows get for authorized users and restricts delete to ADMIN/MANAGER across all 3 prefixes', async () => {
  const whStorage = ctxFor('u-wh', 'WAREHOUSE').storage();
  const offStorage = ctxFor('u-off', 'OFFICE').storage();
  const mgrStorage = ctxFor('u-mgr', 'MANAGER').storage();

  for (const prefix of PREFIXES) {
    const pathStr = `${prefix}/owner_2/photo_2.jpg`;
    await assertSucceeds(uploadBytes(ref(whStorage, pathStr), TINY_JPEG, { contentType: 'image/jpeg' }));
    await assertSucceeds(getBytes(ref(offStorage, pathStr)));
    await assertFails(deleteObject(ref(whStorage, pathStr)));
    await assertFails(deleteObject(ref(offStorage, pathStr)));
    await assertSucceeds(deleteObject(ref(mgrStorage, pathStr)));
  }
});

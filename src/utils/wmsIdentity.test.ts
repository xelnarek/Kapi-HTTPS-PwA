import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidWmsUsername, normalizeWmsUsername, validateWmsPassword, wmsUsernameToEmail } from './wmsIdentity';

test('normalizuje login niezależnie od wielkości liter i spacji', () => {
  assert.equal(normalizeWmsUsername('  Piotr  '), 'piotr');
  assert.equal(wmsUsernameToEmail(' Piotr '), 'piotr@users.kapikluska.app');
});

test('odrzuca nieprawidłowe loginy', () => {
  assert.equal(isValidWmsUsername('pi'), false);
  assert.equal(isValidWmsUsername('żan'), false);
  assert.equal(isValidWmsUsername('piotr nowak'), false);
  assert.equal(isValidWmsUsername('piotr'), true);
});

test('wymaga silnego hasła do nowych kont', () => {
  assert.equal(validateWmsPassword('1234'), false);
  assert.equal(validateWmsPassword('haslo-operatora-2026'), true);
  assert.equal(validateWmsPassword('x'.repeat(129)), false);
});

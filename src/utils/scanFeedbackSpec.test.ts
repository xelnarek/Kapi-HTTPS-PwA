import assert from 'node:assert/strict';
import test from 'node:test';
import { getScanFeedbackSpec } from './feedback';

test('getScanFeedbackSpec zwraca wznoszący dwuton OK, ostrzegawczy WARN i niski ERR', () => {
  const ok = getScanFeedbackSpec('ok');
  assert.equal(ok.pulseClass, 'pulse-ok');
  assert.equal(ok.tones.length, 2);
  assert.ok(ok.tones[1].freq > ok.tones[0].freq, 'OK chime should rise in pitch');
  assert.ok(ok.tones[1].startOffset > ok.tones[0].startOffset);

  const warn = getScanFeedbackSpec('warn');
  assert.equal(warn.pulseClass, 'pulse-warn');
  assert.equal(warn.tones.length, 2);
  assert.ok(warn.tones[1].freq < warn.tones[0].freq);

  const err = getScanFeedbackSpec('err');
  assert.equal(err.pulseClass, 'pulse-err');
  assert.equal(err.tones.length, 2);
  assert.equal(err.tones[0].wave, 'sawtooth');
  assert.ok(err.tones[0].freq < warn.tones[0].freq);
});

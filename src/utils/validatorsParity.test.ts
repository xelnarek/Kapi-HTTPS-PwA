import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createHidBuffer,
  processHidKeyEvent,
  type HidProcessResult,
} from '../hooks/useHidScanner';
import {
  DEFAULT_HID_CONFIG,
  HID_READER_PROFILES,
  parseHidRawScan,
  sanitizeHidConfig,
} from '../services/hidConfig';
import {
  classifyCameraError,
  DESIRED_NATIVE_FORMATS,
  ZXING_POSSIBLE_FORMATS,
} from '../services/scannerFormats';
import { PackageCarrier } from '../types/packages';
import { classifySingleToken, parseAwbInput, selectBestAwbCandidate } from './awbValidator';
import { computeGs1Mod10CheckDigit, parseGs1Barcode, verifyGs1Mod10 } from './gs1Parser';

test('HID: parsowanie AIM (]C1, ]E0, ]d2), prefiksów/sufiksów i zachowanie pełnych cyfr AWB', () => {
  const cfg = sanitizeHidConfig({
    ...DEFAULT_HID_CONFIG,
    profile: 'ZEBRA_HID',
    prefixEnabled: true,
    prefix: '##',
    suffixEnabled: true,
    suffix: ';;',
    stripAimIdentifier: true,
  });

  const scan1 = parseHidRawScan(']C1##00340412345678901238;;\r\n', cfg);
  assert.equal(scan1.aimIdentifier, ']C1');
  assert.equal(scan1.trimmedPrefix, '##');
  assert.equal(scan1.trimmedSuffix, ';;');
  assert.equal(scan1.normalized, '00340412345678901238');

  // Jeśli AIM wyłączone w konfiguracji — identyfikator nie jest samowolnie ucinany bez wiedzy operatora
  const noAimStrip = parseHidRawScan(']d2JJD00034011223344', {
    ...DEFAULT_HID_CONFIG,
    stripAimIdentifier: false,
  });
  assert.equal(noAimStrip.aimIdentifier, ']d2');
  assert.equal(noAimStrip.normalized, ']d2JJD00034011223344');

  // Profile czytników zachowują bezpieczne progi czasowe
  assert.ok(HID_READER_PROFILES.BLUETOOTH_HID.defaults.interCharTimeoutMs > HID_READER_PROFILES.ZEBRA_HID.defaults.interCharTimeoutMs);
});

test('HID KeyEvent: obsługa CRLF, sufiksu CUSTOM oraz okna duplikatów bez przerywania zwykłego pisania', () => {
  const cfg = sanitizeHidConfig({
    ...DEFAULT_HID_CONFIG,
    suffixMode: 'CUSTOM',
    suffixEnabled: true,
    suffix: '|',
    duplicateWindowMs: 2000,
    stripAimIdentifier: true,
  });

  const buf = createHidBuffer();
  const payload = ']C11234567891|';
  let lastRes: HidProcessResult = { completedCode: null, activeBurst: false };
  for (let i = 0; i < payload.length; i++) {
    lastRes = processHidKeyEvent(buf, { key: payload[i], ctrlKey: false, altKey: false, metaKey: false }, 1000 + i * 10, cfg);
  }
  assert.equal(lastRes.completedCode, '1234567891');

  // Powtórny identyczny skan w oknie duplikatów 2000ms zostaje stłumiony
  for (let i = 0; i < payload.length; i++) {
    lastRes = processHidKeyEvent(buf, { key: payload[i], ctrlKey: false, altKey: false, metaKey: false }, 1500 + i * 10, cfg);
  }
  assert.equal(lastRes.completedCode, null);
  assert.equal(lastRes.duplicateSuppressed, true);
});

test('GS1 Parser: obliczenie Mod-10 SSCC, nawiasy AI (00)/(420) oraz wykrywanie błędnej cyfry kontrolnej', () => {
  // 17 cyfr bazy SSCC -> Mod 10 check digit
  const base17 = '34041234567890123';
  const check = computeGs1Mod10CheckDigit(base17);
  const fullSscc = `${base17}${check}`;
  assert.equal(fullSscc.length, 18);
  assert.equal(verifyGs1Mod10(fullSscc), true);

  const gs1 = parseGs1Barcode(`]C1(00)${fullSscc}`);
  assert.equal(gs1.isGs1, true);
  assert.equal(gs1.sscc, fullSscc);
  assert.equal(gs1.ssccCheckDigitValid, true);
  assert.equal(gs1.warning, undefined);

  const badSscc = `${base17}${(check + 1) % 10}`;
  const gs1Bad = parseGs1Barcode(`00${badSscc}`);
  assert.equal(gs1Bad.ssccCheckDigitValid, false);
  assert.ok(gs1Bad.warning);

  const fdx420 = parseGs1Barcode(']C142090210\u001D794644790138');
  assert.equal(fdx420.isGs1, true);
  assert.equal(fdx420.postalCode, '90210');
  assert.equal(fdx420.trackingTail, '794644790138');
});

test('Walidator AWB: wszystkie 5 stanów, daty, numery telefonów, szum manifestu i ranking wielu kodów', () => {
  // Poprawne DHL JJD -> VALID
  const jjd = classifySingleToken('JJD00034011223344', 'DHL', { isBarcode: true });
  assert.equal(jjd.validationStatus, 'VALID');

  // Poprawny FedEx 12-cyfrowy (3,1,7 mod 11): 794644790131
  const fdx12 = classifySingleToken('794644790131', 'FEDEX');
  assert.equal(fdx12.carrier, PackageCarrier.FEDEX);
  assert.equal(fdx12.validationStatus, 'VALID');

  // Błędna suma kontrolna FedEx 12 -> VALID_WARNING
  const fdx12Bad = classifySingleToken('794644790130', 'FEDEX');
  assert.equal(fdx12Bad.valid, true);
  assert.equal(fdx12Bad.validationStatus, 'VALID_WARNING');

  // Nieznany kod alfanumeryczny bez kontekstu przewoźnika -> UNRECOGNIZED_CARRIER
  const unknown = classifySingleToken('XYZ99887766', '');
  assert.equal(unknown.carrier, PackageCarrier.INNE);
  assert.equal(unknown.validationStatus, 'UNRECOGNIZED_CARRIER');

  // Daty i numery telefonów odrzucane jako INVALID
  assert.equal(classifySingleToken('20261221', '').validationStatus, 'INVALID');
  assert.equal(classifySingleToken('21122026', '').validationStatus, 'INVALID');
  assert.equal(classifySingleToken('6005004001', '+48 6005004001').validationStatus, 'INVALID');

  // Szum z tekstu i separatorem colli/kg nie tworzy fałszywych paczek
  const bulk = parseAwbInput('Data: 21/12 Tel: +48 501202303 2 colli 14,5 kg DHL 1234567891');
  assert.equal(bulk.length, 1);
  assert.equal(bulk[0].awb, '1234567891');
  assert.equal(bulk[0].colliTotal, 2);
  assert.equal(bulk[0].weightKg, 14.5);

  // Ranking wielu kodów z kamery preferuje ścisły GS1 DHL ponad zwykły kod alfanumeryczny
  const ranked = selectBestAwbCandidate([
    { rawValue: 'XYZ1234567', format: 'code_39' },
    { rawValue: '00340412345678901238', format: 'code_128' },
  ], { isBarcode: true });
  assert.equal(ranked?.awb, '00340412345678901238');
  assert.equal(ranked?.barcodeFormat, 'code_128');
});

test('ScannerService: obsługiwane symbologie 1D/2D i precyzyjne komunikaty błędów kamery', () => {
  assert.ok(DESIRED_NATIVE_FORMATS.includes('code_128'));
  assert.ok(DESIRED_NATIVE_FORMATS.includes('code_93'));
  assert.ok(DESIRED_NATIVE_FORMATS.includes('codabar'));
  assert.ok(DESIRED_NATIVE_FORMATS.includes('data_matrix'));
  assert.ok(DESIRED_NATIVE_FORMATS.includes('pdf417'));
  assert.ok(DESIRED_NATIVE_FORMATS.includes('aztec'));
  assert.ok(ZXING_POSSIBLE_FORMATS.length >= 12);

  assert.match(classifyCameraError({ name: 'NotAllowedError' }), /zgod/i);
  assert.match(classifyCameraError({ name: 'NotReadableError' }), /zajęt/i);
  assert.match(classifyCameraError({ name: 'OverconstrainedError' }), /720p/i);
  assert.match(classifyCameraError({ name: 'SecurityError' }), /HTTPS/i);
});

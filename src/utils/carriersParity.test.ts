import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySingleToken } from './awbValidator';
import { cleanDhlOnly, isDemoOrTestText, repairOcrAwbToken, scoreCarrierForToken } from './ocrFuzzy';
import { PACKAGE_CARRIERS, PackageCarrier, PackageSector, PackageStatus, type PackageRecord } from '../types/packages';
import { computeReportSummary } from '../features/packages/report/reportAnalytics';
import { buildSafeTrackingUrls } from '../features/packages/TrackingModal';
import { parseXlsxBytesStreaming } from '../features/packages/buffer/xlsxStreamParser';
import { compute429CooldownMs, parseRetryAfterSecondsFromText } from '../features/packages/buffer/ocrAdapterContract';
import { clampCooldownMs } from '../services/scannerService';

test('PACKAGE_CARRIERS zawiera wszystkie 6 udokumentowanych przewoźników (DHL, FEDEX, DPD, GLS, INPOST, INNE)', () => {
  assert.deepEqual(
    [...PACKAGE_CARRIERS],
    [
      PackageCarrier.DHL,
      PackageCarrier.FEDEX,
      PackageCarrier.DPD,
      PackageCarrier.GLS,
      PackageCarrier.INPOST,
      PackageCarrier.INNE,
    ],
  );
});

test('GS1 00/01/0034 zawsze rozpoznawany jako DHL z pełnym AWB bez ucinania i weryfikacją Mod-10', () => {
  const gs1Valid = '00340412345678901234';
  const resValid = classifySingleToken(gs1Valid, gs1Valid, { isBarcode: true });
  assert.equal(resValid.valid, true);
  assert.equal(resValid.carrier, PackageCarrier.DHL);
  assert.equal(resValid.awb, gs1Valid);
  assert.equal(resValid.validationStatus, 'VALID');
  assert.equal(scoreCarrierForToken(gs1Valid, '').confidence, 0.99);

  const gs1Corrupted = '00340412345678901238';
  const resBad = classifySingleToken(gs1Corrupted, gs1Corrupted, { isBarcode: true });
  assert.equal(resBad.valid, true);
  assert.equal(resBad.carrier, PackageCarrier.DHL);
  assert.equal(resBad.validationStatus, 'VALID_WARNING');
  assert.match(resBad.warning ?? '', /Mod 10/i);
});

test('DHL 10 cyfr sprawdza Mod 7 oraz odrzuca kontekst telefoniczny', () => {
  const validDhl = classifySingleToken('1234567891', 'DHL 1234567891');
  assert.equal(validDhl.valid, true);
  assert.equal(validDhl.carrier, PackageCarrier.DHL);
  assert.equal(validDhl.validationStatus, 'VALID');
  assert.equal(validDhl.warning, undefined);

  const phone = classifySingleToken('6001234560', 'tel: 6001234560');
  assert.equal(phone.valid, false);
  assert.equal(phone.validationStatus, 'INVALID');
});

test('FedEx 12, 15, 14-cyfrowy fallback i nie-GS1 >=26 cyfr działają zgodnie z regułami', () => {
  const fdx14 = classifySingleToken('12345678901234', 'FEDEX 12345678901234');
  assert.equal(fdx14.valid, true);
  assert.equal(fdx14.carrier, PackageCarrier.FEDEX);
  assert.equal(fdx14.validationStatus, 'NEEDS_CONFIRMATION');
  assert.match(fdx14.warning ?? '', /14 cyfr/i);

  const longNonGs1 = '9612020000000000794644790132';
  const tailRes = classifySingleToken(longNonGs1, longNonGs1);
  assert.equal(tailRes.valid, true);
  assert.equal(tailRes.carrier, PackageCarrier.FEDEX);
  assert.equal(tailRes.awb, '794644790132');
});

test('Udokumentowane reguły DPD/GLS/InPost bez zmyślonych sum kontrolnych zwracają jawny status', () => {
  const dpdLike = classifySingleToken('0522123456789U', 'DPD');
  assert.equal(dpdLike.carrier, PackageCarrier.DPD);
  assert.equal(dpdLike.validationStatus, 'NEEDS_CONFIRMATION');

  const glsLike = classifySingleToken('12345678901', 'GLS 12345678901');
  assert.equal(glsLike.carrier, PackageCarrier.GLS);
  assert.equal(glsLike.validationStatus, 'NEEDS_CONFIRMATION');

  const inpostCtx = classifySingleToken('630123456789012345678901', 'INPOST');
  assert.equal(inpostCtx.carrier, PackageCarrier.INPOST);
  assert.equal(inpostCtx.validationStatus, 'VALID');

  const inpostNoCtx = classifySingleToken('630123456789012345678901', '');
  assert.equal(inpostNoCtx.carrier, PackageCarrier.INPOST);
  assert.equal(inpostNoCtx.validationStatus, 'NEEDS_CONFIRMATION');
});

test('isDemoOrTestText, cleanDhlOnly i repairOcrAwbToken (>=60% digit-like)', () => {
  assert.equal(isDemoOrTestText('awb_TEST_123'), true);
  assert.equal(isDemoOrTestText('MOCK dostawa'), true);
  assert.equal(isDemoOrTestText('normalny dokument DHL'), false);

  assert.equal(cleanDhlOnly('DHL JJD00034011223344 OK'), 'JJD00034011223344');
  assert.equal(cleanDhlOnly('nr: 1234567891'), '1234567891');
  assert.equal(cleanDhlOnly('brak'), null);

  assert.equal(repairOcrAwbToken('1234S6Z89G'), '1234562896');
  assert.equal(repairOcrAwbToken('ABCDE123'), 'ABCDE123');
});

test('TrackingModal generuje bezpieczne URL HTTPS dla DHL, FedEx, DPD, GLS i InPost', () => {
  const urls = buildSafeTrackingUrls('JJD00034011223344');
  assert.equal(urls.valid, true);
  assert.ok(urls.dhlUrl?.startsWith('https://www.dhl.com/'));
  assert.ok(urls.fedexUrl?.startsWith('https://www.fedex.com/'));
  assert.ok(urls.dpdUrl?.startsWith('https://tracktrace.dpd.com.pl/'));
  assert.ok(urls.glsUrl?.startsWith('https://gls-group.com/'));
  assert.ok(urls.inpostUrl?.startsWith('https://inpost.pl/'));
});

test('xlsxStreamParser odrzuca plik bez nagłówka PK\\x03\\x04, OCR 429 cooldown 5..600s i scanner cooldown', () => {
  const fakeXlsx = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04]);
  const xlsxRes = parseXlsxBytesStreaming(fakeXlsx);
  assert.equal(xlsxRes.ok, false);
  assert.match(xlsxRes.ok ? '' : xlsxRes.error, /PK/);

  assert.equal(compute429CooldownMs('10'), 10_000);
  assert.equal(compute429CooldownMs('retry in 25s'), 25_000);
  assert.equal(parseRetryAfterSecondsFromText('Please retry-after: 45 sec'), 45);
  assert.equal(compute429CooldownMs(null, 1), 60_000);
  assert.equal(clampCooldownMs(1000, 'single'), 2500);
  assert.equal(clampCooldownMs(600, 'continuous'), 600);
  assert.equal(clampCooldownMs(200, 'continuous'), 500);
});

test('computeReportSummary zlicza poprawnie aktywnych przewoźników i zachowuje kompatybilność wsteczną', () => {
  const mk = (carrier: PackageCarrier, i: number): PackageRecord => ({
    id: `p-${i}`,
    awb: `AWB00000${i}`,
    carrier,
    sector: PackageSector.PATON,
    status: PackageStatus.OCZEKIWANIE,
    colliTotal: 1,
    colliScanned: 1,
    weightKg: 2,
    isMulti: false,
    notes: '',
    isDemoOrTest: false,
    createdAt: 1000,
    updatedAt: 1000,
    serverUpdatedAt: null,
    createdByUid: 'u1',
    updatedByUid: 'u1',
    schemaVersion: 1,
  });
  const summary = computeReportSummary([
    mk(PackageCarrier.DHL, 1),
    mk(PackageCarrier.FEDEX, 2),
    mk(PackageCarrier.INNE, 3),
    mk(PackageCarrier.DPD, 4),
  ]);
  assert.equal(summary.totalEntries, 4);
  assert.equal(summary.byCarrier[PackageCarrier.DHL], 1);
  assert.equal(summary.byCarrier[PackageCarrier.FEDEX], 1);
  assert.equal(summary.byCarrier[PackageCarrier.INNE], 1);
  assert.equal(summary.byCarrier[PackageCarrier.DPD], 1);
});

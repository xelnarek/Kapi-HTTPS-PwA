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

test('PACKAGE_CARRIERS aktywnie zawiera wyłącznie DHL, FEDEX i INNE (APK v10)', () => {
  assert.deepEqual([...PACKAGE_CARRIERS], [PackageCarrier.DHL, PackageCarrier.FEDEX, PackageCarrier.INNE]);
});

test('GS1 00/01/0034 zawsze rozpoznawany jako DHL z pełnym AWB bez ucinania', () => {
  const gs1 = '00340412345678901234';
  const res = classifySingleToken(gs1, gs1, { isBarcode: true });
  assert.equal(res.valid, true);
  assert.equal(res.carrier, PackageCarrier.DHL);
  assert.equal(res.awb, gs1);
  assert.equal(scoreCarrierForToken(gs1, '').confidence, 0.99);
});

test('DHL 10 cyfr sprawdza Mod 7 oraz odrzuca kontekst telefoniczny', () => {
  const validDhl = classifySingleToken('1234567891', 'DHL 1234567891');
  assert.equal(validDhl.valid, true);
  assert.equal(validDhl.carrier, PackageCarrier.DHL);
  assert.equal(validDhl.warning, undefined);

  const phone = classifySingleToken('6001234560', 'tel: 6001234560');
  assert.equal(phone.valid, false);
});

test('FedEx 12, 15, 14-cyfrowy fallback i nie-GS1 >=26 cyfr działają zgodnie z APK v10', () => {
  const fdx14 = classifySingleToken('12345678901234', 'FEDEX 12345678901234');
  assert.equal(fdx14.valid, true);
  assert.equal(fdx14.carrier, PackageCarrier.FEDEX);
  assert.match(fdx14.warning ?? '', /14 cyfr/i);

  const longNonGs1 = '9612020000000000794644790132';
  const tailRes = classifySingleToken(longNonGs1, longNonGs1);
  assert.equal(tailRes.valid, true);
  assert.equal(tailRes.carrier, PackageCarrier.FEDEX);
  assert.equal(tailRes.awb, '794644790132');
});

test('Brak aktywnej klasyfikacji DPD/GLS/InPost: 11 i 24 cyfry nie-GS1 nie są mapowane na DPD/GLS/INPOST', () => {
  const dpdLike = classifySingleToken('0522123456789U', '');
  assert.notEqual(dpdLike.carrier, PackageCarrier.DPD);

  const glsLike = classifySingleToken('12345678901', 'GLS 12345678901');
  assert.notEqual(glsLike.carrier, PackageCarrier.GLS);

  const inpostLike = classifySingleToken('630123456789012345678901', 'INPOST');
  assert.notEqual(inpostLike.carrier, PackageCarrier.INPOST);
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

test('TrackingModal generuje bezpieczne URL HTTPS wyłącznie dla DHL i FedEx', () => {
  const urls = buildSafeTrackingUrls('JJD00034011223344');
  assert.equal(urls.valid, true);
  assert.ok(urls.dhlUrl?.startsWith('https://www.dhl.com/'));
  assert.ok(urls.fedexUrl?.startsWith('https://www.fedex.com/'));
  assert.equal('dpdUrl' in urls, false);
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

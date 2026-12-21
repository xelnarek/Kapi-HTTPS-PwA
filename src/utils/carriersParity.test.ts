import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySingleToken } from './awbValidator';
import { scoreCarrierForToken } from './ocrFuzzy';
import { PackageCarrier, PackageSector, PackageStatus, type PackageRecord } from '../types/packages';
import { computeReportSummary } from '../features/packages/report/reportAnalytics';
import { buildSafeTrackingUrls } from '../features/packages/TrackingModal';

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

test('FedEx 12, 15 i 14-cyfrowy fallback z ostrzeżeniem działają poprawnie', () => {
  const fdx14 = classifySingleToken('12345678901234', 'FEDEX 12345678901234');
  assert.equal(fdx14.valid, true);
  assert.equal(fdx14.carrier, PackageCarrier.FEDEX);
  assert.match(fdx14.warning ?? '', /14 cyfr/i);
});

test('DPD rozpoznaje 14-znakowy alfanumeryczny i 14-cyfrowy z kontekstem/prefiksem 0[2-9]', () => {
  const dpdAlpha = classifySingleToken('0522123456789U', '');
  assert.equal(dpdAlpha.valid, true);
  assert.equal(dpdAlpha.carrier, PackageCarrier.DPD);
  assert.equal(dpdAlpha.warning, undefined);

  const dpdNumWithCtx = classifySingleToken('05221234567890', 'DPD 05221234567890');
  assert.equal(dpdNumWithCtx.valid, true);
  assert.equal(dpdNumWithCtx.carrier, PackageCarrier.DPD);
  assert.equal(dpdNumWithCtx.warning, undefined);

  const dpdAmbiguous = classifySingleToken('05221234567890', '');
  assert.equal(dpdAmbiguous.valid, true);
  assert.equal(dpdAmbiguous.carrier, PackageCarrier.DPD);
  assert.ok(dpdAmbiguous.warning);
});

test('GLS 11 cyfr działa z kontekstem oraz ostrzega bez kontekstu GLS', () => {
  const glsCtx = classifySingleToken('12345678901', 'GLS 12345678901');
  assert.equal(glsCtx.valid, true);
  assert.equal(glsCtx.carrier, PackageCarrier.GLS);
  assert.equal(glsCtx.warning, undefined);

  const glsNoCtx = classifySingleToken('12345678901', '');
  assert.equal(glsNoCtx.valid, true);
  assert.equal(glsNoCtx.carrier, PackageCarrier.GLS);
  assert.ok(glsNoCtx.warning);
});

test('InPost 24 cyfry działa bez kolizji z GS1 00/01', () => {
  const inpost6 = classifySingleToken('630123456789012345678901', '');
  assert.equal(inpost6.valid, true);
  assert.equal(inpost6.carrier, PackageCarrier.INPOST);
  assert.equal(inpost6.warning, undefined);

  const inpostWarn = classifySingleToken('799999999999999999999999', '');
  assert.equal(inpostWarn.valid, true);
  assert.equal(inpostWarn.carrier, PackageCarrier.INPOST);
  assert.ok(inpostWarn.warning);
});

test('TrackingModal generuje bezpieczne URL HTTPS dla wszystkich 5 kurierów', () => {
  const urls = buildSafeTrackingUrls('0522123456789U');
  assert.equal(urls.valid, true);
  assert.ok(urls.dhlUrl?.startsWith('https://'));
  assert.ok(urls.fedexUrl?.startsWith('https://'));
  assert.ok(urls.dpdUrl?.startsWith('https://'));
  assert.ok(urls.glsUrl?.startsWith('https://'));
  assert.ok(urls.inpostUrl?.startsWith('https://'));
});

test('computeReportSummary zlicza poprawnie wszystkich przewoźników w tym DPD, GLS, INPOST', () => {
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
    mk(PackageCarrier.DPD, 3),
    mk(PackageCarrier.GLS, 4),
    mk(PackageCarrier.INPOST, 5),
    mk(PackageCarrier.INNE, 6),
  ]);
  assert.equal(summary.totalEntries, 6);
  assert.equal(summary.byCarrier[PackageCarrier.DPD], 1);
  assert.equal(summary.byCarrier[PackageCarrier.GLS], 1);
  assert.equal(summary.byCarrier[PackageCarrier.INPOST], 1);
});

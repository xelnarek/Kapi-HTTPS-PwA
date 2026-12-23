import {
  PackageCarrier,
  type CarrierScanMode,
} from '../types/packages';
import { checkFedex12, checkFedex15, classifyNumericAwb } from './awbCarrierRules';
import {
  buildRejectVerdict,
  DHLValidator,
  FedExValidator,
  isPhoneContext,
  ISO_DATE_RE,
  PL_DATE_RE,
  type CarrierValidationVerdict,
} from './carrierRulesDhlFedex';
import { isGs1DhlNumber, scoreCarrierForToken } from './ocrFuzzy';
import { extractTrackingCode } from './trackingExtractor';
import {
  normalizeTrackingNumber,
  type NormalizeTrackingOptions,
} from './trackingNormalizer';

export { DHLValidator, FedExValidator, type CarrierValidationVerdict };

const GLS_CTX_RE = /\b(GLS|PARCELSHOP)\b/i;

export interface UniversalValidateOptions extends NormalizeTrackingOptions {
  mode?: CarrierScanMode;
}

export const UniversalAwbValidator = {
  validate(rawValue: string, opts?: UniversalValidateOptions): CarrierValidationVerdict {
    const mode: CarrierScanMode = opts?.mode ?? 'ALL';
    const norm = normalizeTrackingNumber(rawValue, opts);
    const extracted = extractTrackingCode(norm);
    const code = extracted.extractedTrackingNumber;
    const ctx = norm.context;

    if (extracted.isAmbiguous) {
      return buildRejectVerdict(
        rawValue,
        norm.normalizedValue,
        code,
        'AMBIGUOUS',
        `Niejednoznaczny odczyt — wykryto kilka możliwych numerów AWB (${extracted.ambiguousCandidates.join(', ')}).`,
        'AMBIGUOUS',
        extracted.ambiguousCandidates,
      );
    }

    if (!code || code.length < 6) {
      return buildRejectVerdict(
        rawValue,
        norm.normalizedValue,
        code,
        norm.extractionMethod,
        'Kod AWB jest za krótki (min. 6 znaków).',
      );
    }

    if (ISO_DATE_RE.test(code) || PL_DATE_RE.test(code)) {
      return buildRejectVerdict(
        rawValue,
        norm.normalizedValue,
        code,
        extracted.extractionMethod,
        'Odrzucono ciąg wyglądający na datę (DDMMRRRR / RRRRMMDD).',
      );
    }

    if (isPhoneContext(code, ctx)) {
      return buildRejectVerdict(
        rawValue,
        norm.normalizedValue,
        code,
        extracted.extractionMethod,
        'Odrzucono numer w kontekście telefonicznym (tel/kom/+48).',
      );
    }

    if (mode === 'DHL') {
      return DHLValidator.validate(code, ctx, rawValue, norm.normalizedValue, extracted.extractionMethod);
    }
    if (mode === 'FEDEX') {
      return FedExValidator.validate(code, ctx, rawValue, norm.normalizedValue, extracted.extractionMethod);
    }

    if (/^JJD\d{8,22}$/.test(code) || isGs1DhlNumber(code) || Boolean(norm.gs1Info?.gtin) || /^\d{10}$/.test(code)) {
      return DHLValidator.validate(code, ctx, rawValue, norm.normalizedValue, extracted.extractionMethod);
    }

    if (code === 'JJD' || /^JJD\d{0,7}$/.test(code)) {
      return buildRejectVerdict(
        rawValue,
        norm.normalizedValue,
        code,
        extracted.extractionMethod,
        'Niekompletny numer DHL JJD.',
      );
    }

    if (/^\d{11}$/.test(code) && GLS_CTX_RE.test(ctx.toUpperCase())) {
      return {
        rawValue,
        normalizedValue: norm.normalizedValue,
        extractedTrackingNumber: code,
        carrier: PackageCarrier.GLS,
        serviceLabel: 'GLS PARCEL',
        extractionMethod: extracted.extractionMethod,
        confidence: 0.78,
        validationResult: 'NEEDS_CONFIRMATION',
        warning: 'Format 11-cyfrowy GLS — brak jawnej sumy kontrolnej, sprawdź etykietę.',
        formatValid: true,
        carrierRecognized: true,
        structureValid: true,
        checksumValid: null,
        carrierSystemVerified: false,
        ambiguousCandidates: [],
      };
    }

    if (/^\d+$/.test(code)) {
      const numeric = classifyNumericAwb(code, rawValue, ctx, null, null);
      if (numeric) {
        if (!numeric.valid) {
          return buildRejectVerdict(
            rawValue,
            norm.normalizedValue,
            code,
            extracted.extractionMethod,
            numeric.error ?? 'Nieprawidłowy numer AWB.',
          );
        }
        const chk =
          numeric.carrier === PackageCarrier.FEDEX && code.length === 12
            ? checkFedex12(code)
            : numeric.carrier === PackageCarrier.FEDEX && code.length === 15
              ? checkFedex15(code)
              : null;
        return {
          rawValue,
          normalizedValue: norm.normalizedValue,
          extractedTrackingNumber: numeric.awb,
          carrier: numeric.carrier,
          serviceLabel:
            numeric.carrier === PackageCarrier.FEDEX
              ? [11, 15, 20, 22].includes(numeric.awb.length)
                ? 'FEDEX GROUND'
                : 'FEDEX EXPRESS'
              : numeric.carrier,
          extractionMethod: extracted.extractionMethod,
          confidence: numeric.validationStatus === 'VALID' ? 0.92 : 0.74,
          validationResult: numeric.validationStatus,
          warning: numeric.warning,
          formatValid: true,
          carrierRecognized: numeric.carrier !== PackageCarrier.INNE,
          structureValid: true,
          checksumValid: chk,
          carrierSystemVerified: false,
          ambiguousCandidates: [],
        };
      }
    }

    if (/^\d{12,14}[A-Z]$/.test(code)) {
      const scored = scoreCarrierForToken(code, ctx);
      const carrier =
        scored.carrier === PackageCarrier.DPD || code.length === 14 ? PackageCarrier.DPD : scored.carrier;
      return {
        rawValue,
        normalizedValue: norm.normalizedValue,
        extractedTrackingNumber: code,
        carrier,
        serviceLabel: carrier,
        extractionMethod: extracted.extractionMethod,
        confidence: 0.72,
        validationResult: 'NEEDS_CONFIRMATION',
        warning: 'Alfanumeryczny format DPD — sprawdź numer paczki na etykietę.',
        formatValid: true,
        carrierRecognized: carrier !== PackageCarrier.INNE,
        structureValid: true,
        checksumValid: null,
        carrierSystemVerified: false,
        ambiguousCandidates: [],
      };
    }

    if (/^[A-Z0-9-]{8,35}$/.test(code) && /\d{4,}/.test(code)) {
      const scored = scoreCarrierForToken(code, ctx);
      const recognized = scored.carrier !== PackageCarrier.INNE;
      return {
        rawValue,
        normalizedValue: norm.normalizedValue,
        extractedTrackingNumber: code,
        carrier: scored.carrier,
        serviceLabel: recognized ? scored.carrier : 'NIEZNANY PRZEWOŹNIK',
        extractionMethod: extracted.extractionMethod,
        confidence: scored.confidence,
        validationResult: recognized ? 'VALID_WARNING' : 'UNRECOGNIZED_CARRIER',
        warning: recognized
          ? undefined
          : 'Nie rozpoznano automatycznie przewoźnika — zapis jako INNE po weryfikacji.',
        formatValid: true,
        carrierRecognized: recognized,
        structureValid: true,
        checksumValid: null,
        carrierSystemVerified: false,
        ambiguousCandidates: [],
      };
    }

    return buildRejectVerdict(
      rawValue,
      norm.normalizedValue,
      code,
      extracted.extractionMethod,
      'Nierozpoznany format numeru AWB.',
    );
  },
};

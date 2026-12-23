import {
  PackageCarrier,
  type ScanValidationStatus,
} from '../types/packages';
import { checkDhlMod7, checkFedex12, checkFedex15 } from './awbCarrierRules';
import { parseGs1Barcode } from './gs1Parser';
import { isGs1DhlNumber } from './ocrFuzzy';
import type { ExtractionMethod } from './trackingNormalizer';

export interface CarrierValidationVerdict {
  rawValue: string;
  normalizedValue: string;
  extractedTrackingNumber: string;
  carrier: PackageCarrier;
  serviceLabel: string;
  extractionMethod: ExtractionMethod;
  confidence: number;
  validationResult: ScanValidationStatus;
  rejectionReason?: string;
  warning?: string;
  formatValid: boolean;
  carrierRecognized: boolean;
  structureValid: boolean;
  checksumValid: boolean | null;
  carrierSystemVerified: false;
  ambiguousCandidates: string[];
}

export const ISO_DATE_RE = /^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/;
export const PL_DATE_RE = /^(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])(?:19|20)\d{2}$/;
const PHONE_NEARBY_RE = /(?:tel\.?|telefon|kom\.?|mob\.?|phone|fax|\+48|0048)/i;

export function isPhoneContext(code: string, context: string): boolean {
  if (code.length < 8 || code.length > 12 || !/^\d+$/.test(code)) return false;
  const idx = context.indexOf(code);
  const nearby =
    idx >= 0 ? context.slice(Math.max(0, idx - 22), idx + code.length + 6) : context;
  return PHONE_NEARBY_RE.test(nearby);
}

export function buildRejectVerdict(
  rawValue: string,
  normalizedValue: string,
  extractedTrackingNumber: string,
  extractionMethod: ExtractionMethod,
  rejectionReason: string,
  validationResult: ScanValidationStatus = 'INVALID',
  ambiguousCandidates: string[] = [],
): CarrierValidationVerdict {
  return {
    rawValue,
    normalizedValue,
    extractedTrackingNumber,
    carrier: PackageCarrier.INNE,
    serviceLabel: 'NIEPRAWIDŁOWY',
    extractionMethod,
    confidence: 0,
    validationResult,
    rejectionReason,
    formatValid: false,
    carrierRecognized: false,
    structureValid: false,
    checksumValid: null,
    carrierSystemVerified: false,
    ambiguousCandidates,
  };
}

export const DHLValidator = {
  validate(
    code: string,
    context: string,
    rawValue: string,
    normalizedValue: string,
    extractionMethod: ExtractionMethod,
  ): CarrierValidationVerdict {
    if (!code || code === 'JJD' || /^JJD\d{0,7}$/.test(code)) {
      return buildRejectVerdict(
        rawValue,
        normalizedValue,
        code,
        extractionMethod,
        'Niekompletny numer DHL JJD (wymagane JJD + 8–22 cyfry).',
      );
    }
    if (ISO_DATE_RE.test(code) || PL_DATE_RE.test(code)) {
      return buildRejectVerdict(
        rawValue,
        normalizedValue,
        code,
        extractionMethod,
        'Odrzucono ciąg wyglądający na datę (DDMMRRRR / RRRRMMDD).',
      );
    }
    if (isPhoneContext(code, context)) {
      return buildRejectVerdict(
        rawValue,
        normalizedValue,
        code,
        extractionMethod,
        'Odrzucono numer w kontekście telefonicznym (tel/kom/+48).',
      );
    }

    if (/^JJD\d{8,22}$/.test(code)) {
      return {
        rawValue,
        normalizedValue,
        extractedTrackingNumber: code,
        carrier: PackageCarrier.DHL,
        serviceLabel: 'DHL PARCEL / JJD',
        extractionMethod,
        confidence: 0.96,
        validationResult: 'VALID',
        formatValid: true,
        carrierRecognized: true,
        structureValid: true,
        checksumValid: null,
        carrierSystemVerified: false,
        ambiguousCandidates: [],
      };
    }

    if (isGs1DhlNumber(code) || (extractionMethod === 'GS1_AI' && /^\d{14}$/.test(code))) {
      const gs1 = parseGs1Barcode(code.length === 14 ? `]d2(01)${code}` : code);
      const validMod10 = gs1.ssccCheckDigitValid ?? gs1.gtinCheckDigitValid;
      return {
        rawValue,
        normalizedValue,
        extractedTrackingNumber: code,
        carrier: PackageCarrier.DHL,
        serviceLabel: 'DHL GS1 / SSCC',
        extractionMethod,
        confidence: 0.99,
        validationResult: validMod10 === false ? 'VALID_WARNING' : 'VALID',
        warning: gs1.warning,
        formatValid: true,
        carrierRecognized: true,
        structureValid: true,
        checksumValid: validMod10,
        carrierSystemVerified: false,
        ambiguousCandidates: [],
      };
    }

    if (/^\d{10}$/.test(code)) {
      const mod7 = checkDhlMod7(code);
      return {
        rawValue,
        normalizedValue,
        extractedTrackingNumber: code,
        carrier: PackageCarrier.DHL,
        serviceLabel: 'DHL EXPRESS',
        extractionMethod,
        confidence: mod7 ? 0.95 : 0.78,
        validationResult: mod7 ? 'VALID' : 'VALID_WARNING',
        warning: mod7 ? undefined : 'Suma kontrolna DHL (Mod 7) nie zgadza się — sprawdź etykietę.',
        formatValid: true,
        carrierRecognized: true,
        structureValid: true,
        checksumValid: mod7,
        carrierSystemVerified: false,
        ambiguousCandidates: [],
      };
    }

    return buildRejectVerdict(
      rawValue,
      normalizedValue,
      code,
      extractionMethod,
      'Tryb DHL: kod nie pasuje do formatu DHL (10 cyfr, JJD lub GS1 00/01/0034).',
    );
  },
};

export const FedExValidator = {
  validate(
    code: string,
    context: string,
    rawValue: string,
    normalizedValue: string,
    extractionMethod: ExtractionMethod,
  ): CarrierValidationVerdict {
    if (ISO_DATE_RE.test(code) || PL_DATE_RE.test(code)) {
      return buildRejectVerdict(
        rawValue,
        normalizedValue,
        code,
        extractionMethod,
        'Odrzucono ciąg wyglądający na datę (DDMMRRRR / RRRRMMDD).',
      );
    }
    if (isPhoneContext(code, context)) {
      return buildRejectVerdict(
        rawValue,
        normalizedValue,
        code,
        extractionMethod,
        'Odrzucono numer w kontekście telefonicznym (tel/kom/+48).',
      );
    }
    const isGs1Prefix = code.startsWith('0034') || code.startsWith('00') || code.startsWith('01');
    if (
      !/^\d+$/.test(code) ||
      (code.length === 12 || code.length === 15 ? code.startsWith('0034') : isGs1Prefix) ||
      ![11, 12, 14, 15, 20, 22].includes(code.length)
    ) {
      return buildRejectVerdict(
        rawValue,
        normalizedValue,
        code,
        extractionMethod,
        'Tryb FedEx: kod nie pasuje do formatu FedEx (11, 12, 14, 15, 20 lub 22 cyfry).',
      );
    }

    if (code.length === 11) {
      return {
        rawValue,
        normalizedValue,
        extractedTrackingNumber: code,
        carrier: PackageCarrier.FEDEX,
        serviceLabel: 'FEDEX GROUND',
        extractionMethod,
        confidence: 0.72,
        validationResult: 'NEEDS_CONFIRMATION',
        warning: 'Numer 11-cyfrowy FedEx Ground (bez publicznej sumy kontrolnej) — sprawdź etykietę.',
        formatValid: true,
        carrierRecognized: true,
        structureValid: true,
        checksumValid: null,
        carrierSystemVerified: false,
        ambiguousCandidates: [],
      };
    }

    const chk =
      code.length === 12 ? checkFedex12(code) : code.length === 15 ? checkFedex15(code) : null;
    const is14 = code.length === 14;
    const warn =
      chk === false
        ? `Suma kontrolna FedEx (${code.length} cyfr) wymaga weryfikacji wzrokowej.`
        : is14
          ? 'Nietypowy numer FedEx (14 cyfr) — wymaga ręcznej weryfikacji.'
          : extractionMethod === 'FEDEX_LONG_TAIL'
            ? 'Wyodrębniono numer śledzenia z długiego kodu etykiety FedEx.'
            : undefined;
    const validationResult: ScanValidationStatus = is14
      ? 'NEEDS_CONFIRMATION'
      : warn
        ? 'VALID_WARNING'
        : 'VALID';

    return {
      rawValue,
      normalizedValue,
      extractedTrackingNumber: code,
      carrier: PackageCarrier.FEDEX,
      serviceLabel:
        code.length === 15 || code.length === 20 || code.length === 22
          ? 'FEDEX GROUND'
          : 'FEDEX EXPRESS',
      extractionMethod,
      confidence: chk === true ? 0.96 : chk === false ? 0.75 : 0.85,
      validationResult,
      warning: warn,
      formatValid: true,
      carrierRecognized: true,
      structureValid: true,
      checksumValid: chk,
      carrierSystemVerified: false,
      ambiguousCandidates: [],
    };
  },
};

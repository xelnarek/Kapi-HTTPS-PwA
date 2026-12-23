import { PackageCarrier, type ScanValidationStatus } from '../types/packages';
import { parseGs1Barcode } from './gs1Parser';
import { isGs1DhlNumber } from './ocrFuzzy';

export interface BaseParsedAwb {
  raw: string;
  awb: string;
  carrier: PackageCarrier;
  valid: boolean;
  validationStatus: ScanValidationStatus;
  colliTotal: number | null;
  weightKg: number | null;
  warning?: string;
  error?: string;
}

const PHONE_CONTEXT_RE = /(?:tel\.?|telefon|kom\.?|mob\.?|phone|\+48)/i;
const DPD_CONTEXT_RE = /\b(DPD|DPD\.PL|DPDGROUP)\b/i;
const GLS_CONTEXT_RE = /\b(GLS|PARCELSHOP)\b/i;
const INPOST_CONTEXT_RE = /\b(INPOST|PACZKOMAT|APM)\b/i;
const FEDEX_CONTEXT_RE = /\b(FEDEX|FDX)\b|TRK#/i;

export function checkDhlMod7(tenDigits: string): boolean {
  if (!/^\d{10}$/.test(tenDigits)) return false;
  const body = Number(tenDigits.slice(0, 9));
  const check = Number(tenDigits[9]);
  return body % 7 === check;
}

/**
 * FedEx Express 12-digit check digit (weights 3,1,7 repeating mod 11 -> 10 => 0).
 */
export function checkFedex12(digits: string): boolean {
  if (!/^\d{12}$/.test(digits)) return false;
  const weights = [3, 1, 7];
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    sum += Number(digits[i]) * weights[i % 3];
  }
  const rem = sum % 11;
  const expected = rem === 10 ? 0 : rem;
  return expected === Number(digits[11]);
}

/**
 * FedEx Ground/SmartPost 15-digit mod 10 check digit (weights 3,1 from right).
 */
export function checkFedex15(digits: string): boolean {
  if (!/^\d{15}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const posFromRight = 13 - i;
    const weight = posFromRight % 2 === 0 ? 3 : 1;
    sum += Number(digits[i]) * weight;
  }
  const expected = (10 - (sum % 10)) % 10;
  return expected === Number(digits[14]);
}

/**
 * Klasyfikuje numeryczne kody AWB: GS1/SSCC (z weryfikacją Mod-10), DHL Mod 7,
 * FedEx 12/14/15/20/22 oraz długie >=26, a także udokumentowane formaty InPost (24 cyfry),
 * GLS (11 cyfr w kontekście GLS) i DPD (14 cyfr w kontekście DPD).
 */
export function classifyNumericAwb(
  cleaned: string,
  rawToken: string,
  fullContext: string,
  colliTotal: number | null,
  weightKg: number | null,
): BaseParsedAwb | null {
  const ctxUpper = `${rawToken} ${fullContext}`.toUpperCase();

  // 1. GS1-18 / SSCC (00, 01, 0034...) — zawsze DHL z prawdziwą weryfikacją cyfry kontrolnej GS1 Mod-10
  if (isGs1DhlNumber(cleaned)) {
    const gs1 = parseGs1Barcode(cleaned);
    const hasWarn = Boolean(gs1.warning);
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.DHL,
      valid: true,
      validationStatus: hasWarn ? 'VALID_WARNING' : 'VALID',
      colliTotal,
      weightKg,
      warning: gs1.warning,
    };
  }

  // 2. DHL 10 cyfr -> Mod 7 + odrzucenie kontekstu telefonu / +48
  if (cleaned.length === 10) {
    const idx = fullContext.indexOf(rawToken);
    const nearby = idx >= 0
      ? fullContext.slice(Math.max(0, idx - 18), idx + rawToken.length + 6)
      : fullContext;
    if (PHONE_CONTEXT_RE.test(nearby)) {
      return {
        raw: rawToken,
        awb: cleaned,
        carrier: PackageCarrier.INNE,
        valid: false,
        validationStatus: 'INVALID',
        colliTotal,
        weightKg,
        error: 'Odrzucono numer w kontekście telefonicznym (tel/kom/+48).',
      };
    }
    const mod7Ok = checkDhlMod7(cleaned);
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.DHL,
      valid: true,
      validationStatus: mod7Ok ? 'VALID' : 'VALID_WARNING',
      colliTotal,
      weightKg,
      warning: mod7Ok
        ? undefined
        : 'Suma kontrolna DHL (Mod 7) nie zgadza się — sprawdź etykietę.',
    };
  }

  const isGs1Prefix = cleaned.startsWith('0034') || cleaned.startsWith('00') || cleaned.startsWith('01');

  // 3. InPost: dokładnie 24 cyfry nie-GS1 (format Paczkomat/Kurier; brak publicznego algorytmu sumy kontrolnej -> jawny status)
  if (cleaned.length === 24 && !isGs1Prefix) {
    const hasCtx = INPOST_CONTEXT_RE.test(ctxUpper);
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.INPOST,
      valid: true,
      validationStatus: hasCtx ? 'VALID' : 'NEEDS_CONFIRMATION',
      colliTotal,
      weightKg,
      warning: hasCtx
        ? undefined
        : 'Numer 24-cyfrowy sklasyfikowany jako InPost — wymaga potwierdzenia etykiety.',
    };
  }

  // 4. GLS: 11 cyfr w jawnym kontekście GLS (brak zmyślonej sumy kontrolnej -> weryfikacja wzrokowa)
  if (cleaned.length === 11 && !isGs1Prefix && GLS_CONTEXT_RE.test(ctxUpper)) {
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.GLS,
      valid: true,
      validationStatus: 'NEEDS_CONFIRMATION',
      colliTotal,
      weightKg,
      warning: 'Format 11-cyfrowy GLS — brak jawnej sumy kontrolnej, sprawdź etykietę.',
    };
  }

  // 4b. FedEx Ground: 11 cyfr poza kontekstem GLS (i niebędące numerem telefonu)
  if (cleaned.length === 11 && !isGs1Prefix) {
    const idx = fullContext.indexOf(rawToken);
    const nearby = idx >= 0
      ? fullContext.slice(Math.max(0, idx - 18), idx + rawToken.length + 6)
      : fullContext;
    if (PHONE_CONTEXT_RE.test(nearby)) {
      return {
        raw: rawToken,
        awb: cleaned,
        carrier: PackageCarrier.INNE,
        valid: false,
        validationStatus: 'INVALID',
        colliTotal,
        weightKg,
        error: 'Odrzucono numer w kontekście telefonicznym (tel/kom/+48).',
      };
    }
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.FEDEX,
      valid: true,
      validationStatus: 'NEEDS_CONFIRMATION',
      colliTotal,
      weightKg,
      warning: 'Numer 11-cyfrowy FedEx Ground — sprawdź etykietę (brak publicznej sumy kontrolnej).',
    };
  }

  // 5. FedEx 12, 15, 20, 22 cyfry (wyklucz 0034 GS1 oraz 20/22-cyfrowe 00/01 GS1 DHL)
  const isFedexNonGs1 =
    cleaned.length === 12 || cleaned.length === 15
      ? !cleaned.startsWith('0034')
      : !isGs1Prefix;
  if (
    (cleaned.length === 12 || cleaned.length === 15 || cleaned.length === 20 || cleaned.length === 22) &&
    isFedexNonGs1
  ) {
    let warning: string | undefined;
    if (cleaned.length === 12 && !checkFedex12(cleaned)) {
      warning = 'Suma kontrolna FedEx (12 cyfr) wymaga weryfikacji wzrokowej.';
    } else if (cleaned.length === 15 && !checkFedex15(cleaned)) {
      warning = 'Suma kontrolna FedEx (15 cyfr) wymaga weryfikacji wzrokowej.';
    }
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.FEDEX,
      valid: true,
      validationStatus: warning ? 'VALID_WARNING' : 'VALID',
      colliTotal,
      weightKg,
      warning,
    };
  }

  // 6. 14 cyfr (wyklucz GS1): DPD jeśli jest jawny sygnał DPD bez FedEx; w pozostałych przypadkach FedEx 14-cyfrowy
  if (cleaned.length === 14 && !isGs1Prefix) {
    if (DPD_CONTEXT_RE.test(ctxUpper) && !FEDEX_CONTEXT_RE.test(ctxUpper)) {
      return {
        raw: rawToken,
        awb: cleaned,
        carrier: PackageCarrier.DPD,
        valid: true,
        validationStatus: 'NEEDS_CONFIRMATION',
        colliTotal,
        weightKg,
        warning: 'Numer 14-cyfrowy DPD — potwierdź etykietę (brak publicznej sumy kontrolnej).',
      };
    }
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.FEDEX,
      valid: true,
      validationStatus: 'NEEDS_CONFIRMATION',
      colliTotal,
      weightKg,
      warning: 'Nietypowy numer FedEx (14 cyfr) — wymaga ręcznej weryfikacji.',
    };
  }

  // 7. GS1 krótszy prefix bez pełnych 18 cyfr
  if (isGs1Prefix && cleaned.length >= 14) {
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.DHL,
      valid: true,
      validationStatus: 'VALID_WARNING',
      colliTotal,
      weightKg,
      warning: 'Nietypowa długość kodu GS1 — rozpoznano jako DHL.',
    };
  }

  // 8. Bardzo długi kod nie-GS1 (>=26 cyfr, np. etykieta FedEx PDF417/1D): ostatnie 12 cyfr
  if (!isGs1Prefix && cleaned.length >= 26) {
    const tail12 = cleaned.slice(-12);
    return {
      raw: rawToken,
      awb: tail12,
      carrier: PackageCarrier.FEDEX,
      valid: true,
      validationStatus: 'VALID_WARNING',
      colliTotal,
      weightKg,
      warning: checkFedex12(tail12)
        ? 'Wyodrębniono końcowe 12 cyfr z długiego kodu nie-GS1.'
        : 'Wyodrębniono 12 cyfr z długiego kodu — sprawdź etykietę.',
    };
  }

  return null;
}

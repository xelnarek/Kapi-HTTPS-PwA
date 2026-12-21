import { PackageCarrier } from '../types/packages';
import { isGs1DhlNumber } from './ocrFuzzy';

export interface BaseParsedAwb {
  raw: string;
  awb: string;
  carrier: PackageCarrier;
  valid: boolean;
  colliTotal: number | null;
  weightKg: number | null;
  warning?: string;
  error?: string;
}

const PHONE_CONTEXT_RE = /(?:tel\.?|telefon|kom\.?|mob\.?|phone|\+48)/i;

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
 * Klasyfikuje wyłącznie numeryczne kody AWB wg reguł APK v10:
 * GS1/SSCC (DHL), DHL 10-cyfr Mod 7, FedEx 12/15/20/22 oraz 14-cyfrowe z ostrzeżeniem.
 */
export function classifyNumericAwb(
  cleaned: string,
  rawToken: string,
  fullContext: string,
  colliTotal: number | null,
  weightKg: number | null,
): BaseParsedAwb | null {
  // 1. GS1-18 / SSCC (00, 01, 0034...) — zawsze DHL, nigdy FedEx i bez przycinania do 12 znaków!
  if (isGs1DhlNumber(cleaned)) {
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.DHL,
      valid: true,
      colliTotal,
      weightKg,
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
        colliTotal,
        weightKg,
        error: 'Odrzucono numer w kontekście telefonicznym (tel/kom/+48).',
      };
    }
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.DHL,
      valid: true,
      colliTotal,
      weightKg,
      warning: checkDhlMod7(cleaned)
        ? undefined
        : 'Suma kontrolna DHL (Mod 7) nie zgadza się — sprawdź etykietę.',
    };
  }

  const isGs1Prefix = cleaned.startsWith('0034') || cleaned.startsWith('00') || cleaned.startsWith('01');

  // 3. FedEx 12, 15, 20, 22 cyfry (wyklucz 0034/00/01 GS1 DHL!)
  if (
    (cleaned.length === 12 || cleaned.length === 15 || cleaned.length === 20 || cleaned.length === 22) &&
    !isGs1Prefix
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
      colliTotal,
      weightKg,
      warning,
    };
  }

  // 4. 14 cyfr (wyklucz GS1): FedEx z ostrzeżeniem o ręcznej weryfikacji
  if (cleaned.length === 14 && !isGs1Prefix) {
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.FEDEX,
      valid: true,
      colliTotal,
      weightKg,
      warning: 'Nietypowy numer FedEx (14 cyfr) — wymaga ręcznej weryfikacji.',
    };
  }

  // 5. GS1 krótszy prefix bez pełnych 18 cyfr
  if (isGs1Prefix && cleaned.length >= 14) {
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.DHL,
      valid: true,
      colliTotal,
      weightKg,
      warning: 'Nietypowa długość kodu GS1 — rozpoznano jako DHL.',
    };
  }

  // 6. Bardzo długi kod nie-GS1 (>=26 cyfr, np. etykieta FedEx PDF417/1D): ostatnie 12 cyfr
  if (!isGs1Prefix && cleaned.length >= 26) {
    const tail12 = cleaned.slice(-12);
    return {
      raw: rawToken,
      awb: tail12,
      carrier: PackageCarrier.FEDEX,
      valid: true,
      colliTotal,
      weightKg,
      warning: checkFedex12(tail12)
        ? 'Wyodrębniono końcowe 12 cyfr z długiego kodu nie-GS1.'
        : 'Wyodrębniono 12 cyfr z długiego kodu — sprawdź etykietę.',
    };
  }

  return null;
}

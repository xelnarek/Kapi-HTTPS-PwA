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
 * Klasyfikuje wyłącznie numeryczne kody AWB: GS1/SSCC (DHL), DHL 10-cyfr, InPost 24-cyfry,
 * GLS 11-cyfr, FedEx 12/15/20/22 oraz 14-cyfrowe DPD/FedEx.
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

  // 3. InPost: 24 cyfry (preferowane prefiksy 6/52/59 lub kontekst INPOST/PACZKOMAT)
  if (/^\d{24}$/.test(cleaned) && !cleaned.startsWith('00') && !cleaned.startsWith('01')) {
    const hasInpostCtx = /\b(INPOST|PACZKOMAT)\b/i.test(fullContext) || /^(?:6|52|59)/.test(cleaned);
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.INPOST,
      valid: true,
      colliTotal,
      weightKg,
      warning: hasInpostCtx ? undefined : 'Numer 24-cyfrowy bez kontekstu InPost — potwierdź przewoźnika.',
    };
  }

  // 4. GLS: 11 cyfr (bez kontekstu GLS emituje ostrzeżenie weryfikacyjne)
  if (cleaned.length === 11) {
    const hasGlsCtx = /\bGLS\b/i.test(fullContext);
    return {
      raw: rawToken,
      awb: cleaned,
      carrier: PackageCarrier.GLS,
      valid: true,
      colliTotal,
      weightKg,
      warning: hasGlsCtx ? undefined : 'Numer 11-cyfrowy (GLS) — potwierdź przewoźnika na etykiecie.',
    };
  }

  // 5. FedEx 12, 15, 20, 22 cyfry (wyklucz 0034/00/01 GS1 DHL!)
  const isGs1Prefix = cleaned.startsWith('0034') || cleaned.startsWith('00') || cleaned.startsWith('01');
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

  // 6. 14 cyfr (wyklucz GS1 0034/00/01): DPD przy jawnym kontekście/prefiksie 0[2-9], inaczej ostrzeżenie FedEx
  if (cleaned.length === 14 && !isGs1Prefix) {
    const hasDpdCtx = /\b(DPD|CHRONOPOST)\b/i.test(fullContext);
    const isDpdPlPrefix = /^0[2-9]\d{12}$/.test(cleaned);
    if (hasDpdCtx || isDpdPlPrefix) {
      return {
        raw: rawToken,
        awb: cleaned,
        carrier: PackageCarrier.DPD,
        valid: true,
        colliTotal,
        weightKg,
        warning: hasDpdCtx ? undefined : 'Numer 14-cyfrowy (DPD) — potwierdź przewoźnika na etykiecie.',
      };
    }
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

  // GS1 krótszy prefix bez pełnych 18 cyfr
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

  return null;
}

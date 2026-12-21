import type { BarcodeSymbology } from '../../types/gate';

export interface BarcodeValidationResult {
  ok: boolean;
  sanitized: string;
  error?: string;
}

export const SYMBOLOGY_LABELS: Record<BarcodeSymbology, string> = {
  code128: 'Code 128',
  code39: 'Code 39',
  ean13: 'EAN-13',
  itf14: 'ITF-14',
  qrcode: 'QR Code',
  datamatrix: 'DataMatrix',
  pdf417: 'PDF417',
};

function stripZplControls(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const code = input.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || ch === '^' || ch === '~') continue;
    out += ch;
  }
  return out.trim();
}

function isValidMod10CheckDigit(digits: string): boolean {
  const len = digits.length;
  let sum = 0;
  for (let i = 0; i < len - 1; i++) {
    const d = Number(digits[i]);
    const weight = (len - 1 - i) % 2 === 1 ? 3 : 1;
    sum += d * weight;
  }
  const expected = (10 - (sum % 10)) % 10;
  return expected === Number(digits[len - 1]);
}

export function validateBarcodePayload(
  symbology: BarcodeSymbology,
  rawValue: string,
): BarcodeValidationResult {
  const cleanText = stripZplControls(rawValue);
  if (!cleanText) {
    return { ok: false, sanitized: '', error: `Pusta wartość dla kodu ${SYMBOLOGY_LABELS[symbology]}.` };
  }

  if (symbology === 'code128') {
    if (cleanText.length > 48) {
      return { ok: false, sanitized: '', error: 'Code 128 obsługuje maksymalnie 48 znaków.' };
    }
    for (let i = 0; i < cleanText.length; i++) {
      const code = cleanText.charCodeAt(i);
      if (code < 0x20 || code > 0x7e) {
        return { ok: false, sanitized: '', error: 'Code 128 wymaga wyłącznie drukowalnych znaków ASCII.' };
      }
    }
    return { ok: true, sanitized: cleanText.toUpperCase() };
  }

  if (symbology === 'code39') {
    const up = cleanText.toUpperCase();
    if (up.length > 40) {
      return { ok: false, sanitized: '', error: 'Code 39 obsługuje maksymalnie 40 znaków.' };
    }
    if (!/^[A-Z0-9 \-.$/+%]+$/.test(up)) {
      return {
        ok: false,
        sanitized: '',
        error: 'Code 39 dopuszcza wyłącznie A-Z, 0-9, spację oraz znaki - . $ / + %.',
      };
    }
    return { ok: true, sanitized: up };
  }

  if (symbology === 'ean13') {
    if (!/^\d{12,13}$/.test(cleanText)) {
      return { ok: false, sanitized: '', error: 'EAN-13 wymaga dokładnie 12 lub 13 cyfr (0–9).' };
    }
    if (cleanText.length === 13 && !isValidMod10CheckDigit(cleanText)) {
      return { ok: false, sanitized: '', error: 'Nieprawidłowa cyfra kontrolna EAN-13 (13. cyfra).' };
    }
    return { ok: true, sanitized: cleanText };
  }

  if (symbology === 'itf14') {
    if (!/^\d{2,14}$/.test(cleanText)) {
      return { ok: false, sanitized: '', error: 'ITF-14 wymaga wyłącznie cyfr (2–14 cyfr).' };
    }
    if (cleanText.length === 14 && !isValidMod10CheckDigit(cleanText)) {
      return { ok: false, sanitized: '', error: 'Nieprawidłowa cyfra kontrolna ITF-14 (14. cyfra).' };
    }
    const padded = cleanText.length % 2 === 1 ? `0${cleanText}` : cleanText;
    return { ok: true, sanitized: padded };
  }

  // 2D symbologies: qrcode, datamatrix, pdf417
  if (cleanText.length > 128) {
    return {
      ok: false,
      sanitized: '',
      error: `${SYMBOLOGY_LABELS[symbology]} obsługuje maksymalnie 128 znaków w etykiecie.`,
    };
  }
  return { ok: true, sanitized: cleanText };
}

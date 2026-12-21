export interface Gs1ParseResult {
  isGs1: boolean;
  cleanDigits: string;
  sscc: string | null;
  ssccCheckDigitValid: boolean | null;
  gtin: string | null;
  gtinCheckDigitValid: boolean | null;
  postalCode: string | null;
  trackingTail: string | null;
  aimStripped: boolean;
  warning?: string;
}

/**
 * Oblicza cyfrę kontrolną GS1 Mod 10 (wagi 3, 1 od prawej do lewej).
 */
export function computeGs1Mod10CheckDigit(dataWithoutCheckDigit: string): number {
  let sum = 0;
  let weight = 3;
  for (let i = dataWithoutCheckDigit.length - 1; i >= 0; i--) {
    const d = Number(dataWithoutCheckDigit[i]);
    if (!Number.isFinite(d)) return -1;
    sum += d * weight;
    weight = weight === 3 ? 1 : 3;
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Weryfikuje ciąg cyfr GS1 (np. 18-cyfrowe SSCC lub 14-cyfrowy GTIN) algorytmem Mod 10.
 */
export function verifyGs1Mod10(fullDigitsWithCheck: string): boolean {
  if (!/^\d{8,20}$/.test(fullDigitsWithCheck)) return false;
  const expected = computeGs1Mod10CheckDigit(fullDigitsWithCheck.slice(0, -1));
  if (expected < 0) return false;
  return expected === Number(fullDigitsWithCheck[fullDigitsWithCheck.length - 1]);
}

/**
 * Rozpoznaje i waliduje ciągi GS1-128 / GS1 DataMatrix / SSCC-18 z obsługą FNC1 (\u001D), AIM ]C1/]d2 i nawiasów (00)/(01)/(420).
 */
export function parseGs1Barcode(rawInput: string): Gs1ParseResult {
  const empty: Gs1ParseResult = {
    isGs1: false,
    cleanDigits: '',
    sscc: null,
    ssccCheckDigitValid: null,
    gtin: null,
    gtinCheckDigitValid: null,
    postalCode: null,
    trackingTail: null,
    aimStripped: false,
  };

  if (!rawInput || typeof rawInput !== 'string') return empty;

  let work = rawInput.trim();
  let aimStripped = false;
  if (/^\](C1|d2|Q3)/i.test(work)) {
    aimStripped = true;
    work = work.slice(3);
  }

  // Znormalizuj separatory grup FNC1 (ASCII 29) oraz nawiasy AI: (00) / (01) / (420)
  const hadGs1Markers =
    aimStripped ||
    work.includes('\u001D') ||
    /^\((00|01|420|400)\)/.test(work);

  const normalizedParens = work.replace(/^\u001D+/, '').replace(/\(([0-9]{2,4})\)/g, '$1');
  const firstSegment = normalizedParens.split('\u001D')[0] ?? normalizedParens;
  const digits = firstSegment.replace(/[^0-9]/g, '');

  // AI (00) + 18-cyfrowe SSCC = 20 cyfr zaczynających się od 00 (lub bez AI 18 cyfr SSCC)
  if (/^00\d{18}$/.test(digits)) {
    const sscc = digits.slice(2, 20);
    const ssccValid = verifyGs1Mod10(sscc);
    return {
      isGs1: true,
      cleanDigits: digits,
      sscc,
      ssccCheckDigitValid: ssccValid,
      gtin: null,
      gtinCheckDigitValid: null,
      postalCode: null,
      trackingTail: digits,
      aimStripped,
      warning: ssccValid
        ? undefined
        : 'Cyfra kontrolna SSCC-18 (GS1 Mod 10) nie zgadza się — sprawdź etykietę.',
    };
  }

  // AI (01) + 14-cyfrowy GTIN (np. 16 cyfr lub więcej z kolejnym AI)
  if (hadGs1Markers && /^01\d{14}/.test(digits)) {
    const gtin = digits.slice(2, 16);
    const gtinValid = verifyGs1Mod10(gtin);
    return {
      isGs1: true,
      cleanDigits: digits,
      sscc: null,
      ssccCheckDigitValid: null,
      gtin,
      gtinCheckDigitValid: gtinValid,
      postalCode: null,
      trackingTail: digits.length >= 18 ? digits : gtin,
      aimStripped,
      warning: gtinValid ? undefined : 'Nieprawidłowa cyfra kontrolna GTIN-14 (GS1 Mod 10).',
    };
  }

  // AI (420) + kod pocztowy (np. 5 lub 9 cyfr) + numer śledzenia po FNC1
  const segments = normalizedParens.split('\u001D').filter(Boolean);
  if (segments.length >= 2 && /^420\d{5,9}$/.test(segments[0])) {
    const postalCode = segments[0].slice(3);
    const restDigits = segments.slice(1).join('').replace(/[^0-9]/g, '');
    return {
      isGs1: true,
      cleanDigits: `${segments[0]}${restDigits}`,
      sscc: null,
      ssccCheckDigitValid: null,
      gtin: null,
      gtinCheckDigitValid: null,
      postalCode,
      trackingTail: restDigits || null,
      aimStripped,
    };
  }

  // GS1-18/22 zaczynające się od 0034 / 00 / 01 w etykietach DHL (często 18-22 cyfr bez FNC1)
  if (/^(0034|00|01)\d{14,20}$/.test(digits)) {
    const ssccCandidate = digits.length >= 20 && digits.startsWith('00') ? digits.slice(2, 20) : null;
    const ssccValid = ssccCandidate ? verifyGs1Mod10(ssccCandidate) : null;
    return {
      isGs1: true,
      cleanDigits: digits,
      sscc: ssccCandidate,
      ssccCheckDigitValid: ssccValid,
      gtin: null,
      gtinCheckDigitValid: null,
      postalCode: null,
      trackingTail: digits,
      aimStripped,
      warning:
        ssccValid === false
          ? 'Cyfra kontrolna SSCC (GS1 Mod 10) nie zgadza się — sprawdź etykietę.'
          : undefined,
    };
  }

  return empty;
}

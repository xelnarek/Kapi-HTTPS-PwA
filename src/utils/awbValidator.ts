import { PackageCarrier } from '../types/packages';
import {
  cleanAwbToken,
  isGs1DhlNumber,
  repairOcrAwbToken,
  scoreCarrierForToken,
  scoreOcrCandidate,
} from './ocrFuzzy';

export interface ParsedAwbResult {
  raw: string;
  awb: string;
  carrier: PackageCarrier;
  valid: boolean;
  colliTotal: number | null;
  weightKg: number | null;
  confidence?: number;
  ocrScore?: number;
  isBarcode?: boolean;
  warning?: string;
  error?: string;
}

const TOKEN_SPLIT_RE = /[,;\s|\t\n\r]+/;
const PHONE_CONTEXT_RE = /(?:tel\.?|telefon|kom\.?|mob\.?|phone|\+48)/i;
const COLLI_EXPLICIT_RE = /(?:colli|szt\.?|pcs|pkg|paczek|packs?|op\.?)\s*[:=]?\s*(\d{1,4})(?!\d)/i;
const COLLI_SUFFIX_RE = /(?<!\d)(\d{1,3})\s*(?:colli|szt\.?|pcs|pkg|paczek|packs?)\b/i;
const COLLI_FRACTION_RE = /(?:colli|szt|pcs|pkg|paczka)\s*[:=]?\s*\d{1,3}\s*\/\s*(\d{1,3})/i;
const WEIGHT_RE = /(\d+(?:[.,]\d{1,3})?)\s*(kg|kilo(?:gram(?:y|ów)?)?|lbs?)\b/i;

function checkDhlMod7(tenDigits: string): boolean {
  if (!/^\d{10}$/.test(tenDigits)) return false;
  const body = Number(tenDigits.slice(0, 9));
  const check = Number(tenDigits[9]);
  return body % 7 === check;
}

/**
 * FedEx Express 12-digit check digit (weights 3,1,7 repeating mod 11 -> 10 => 0).
 */
function checkFedex12(digits: string): boolean {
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
function checkFedex15(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const posFromRight = 13 - i;
    const weight = posFromRight % 2 === 0 ? 3 : 1;
    sum += Number(digits[i]) * weight;
  }
  const expected = (10 - (sum % 10)) % 10;
  return expected === Number(digits[14]);
}

export function extractWeightKg(text: string): number | null {
  const match = text.match(WEIGHT_RE);
  if (!match) return null;
  const value = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = match[2].toLowerCase();
  const kg = unit.startsWith('lb') ? value * 0.45359237 : value;
  return Math.round(kg * 100) / 100;
}

/**
 * Wymaga jawnego słowa kluczowego — sama data „06/11” nigdy nie da colli = 11.
 */
export function extractColliCount(text: string): number | null {
  const frac = text.match(COLLI_FRACTION_RE);
  if (frac) {
    const n = Number(frac[1]);
    return n >= 1 && n <= 999 ? n : null;
  }
  const explicit = text.match(COLLI_EXPLICIT_RE);
  if (explicit) {
    const n = Number(explicit[1]);
    return n >= 1 && n <= 999 ? n : null;
  }
  const suffix = text.match(COLLI_SUFFIX_RE);
  if (suffix) {
    const n = Number(suffix[1]);
    return n >= 1 && n <= 999 ? n : null;
  }
  return null;
}

function finalizeResult(
  base: Omit<ParsedAwbResult, 'confidence' | 'ocrScore' | 'isBarcode'>,
  context: string,
  isBarcode: boolean,
): ParsedAwbResult {
  const carrierScore = scoreCarrierForToken(base.awb, context);
  const candidate = scoreOcrCandidate(base.awb, {
    isBarcode,
    isValid: base.valid,
    carrier: base.carrier,
    carrierConfidence: carrierScore.confidence,
  });
  return {
    ...base,
    confidence: candidate.confidence,
    ocrScore: candidate.score,
    isBarcode,
  };
}

export function classifySingleToken(
  token: string,
  fullContext = '',
  opts?: { isBarcode?: boolean },
): ParsedAwbResult {
  const isBarcode = Boolean(opts?.isBarcode);
  const rawCleaned = cleanAwbToken(token);
  const cleaned = repairOcrAwbToken(rawCleaned);
  const colliTotal = extractColliCount(fullContext || token);
  const weightKg = extractWeightKg(fullContext || token);

  if (!cleaned || cleaned.length < 6) {
    return finalizeResult(
      {
        raw: token,
        awb: cleaned,
        carrier: PackageCarrier.INNE,
        valid: false,
        colliTotal,
        weightKg,
        error: 'Kod AWB jest za krótki (min. 6 znaków).',
      },
      fullContext,
      isBarcode,
    );
  }

  // DHL JJD + 8..22 cyfr (pełny kod — ZERO ucinania!)
  if (/^JJD\d{8,22}$/.test(cleaned)) {
    return finalizeResult(
      {
        raw: token,
        awb: cleaned,
        carrier: PackageCarrier.DHL,
        valid: true,
        colliTotal,
        weightKg,
      },
      fullContext,
      isBarcode,
    );
  }

  // Tylko cyfry
  if (/^\d+$/.test(cleaned)) {
    // 1. GS1-18 / SSCC (00, 01, 0034...) — zawsze DHL, nigdy FedEx i bez przycinania do 12 znaków!
    if (isGs1DhlNumber(cleaned)) {
      return finalizeResult(
        {
          raw: token,
          awb: cleaned,
          carrier: PackageCarrier.DHL,
          valid: true,
          colliTotal,
          weightKg,
        },
        fullContext,
        isBarcode,
      );
    }

    // 2. DHL 10 cyfr -> Mod 7 + odrzucenie kontekstu telefonu / +48
    if (cleaned.length === 10) {
      const idx = fullContext.indexOf(token);
      const nearby = idx >= 0
        ? fullContext.slice(Math.max(0, idx - 18), idx + token.length + 6)
        : fullContext;
      if (PHONE_CONTEXT_RE.test(nearby)) {
        return finalizeResult(
          {
            raw: token,
            awb: cleaned,
            carrier: PackageCarrier.INNE,
            valid: false,
            colliTotal,
            weightKg,
            error: 'Odrzucono numer w kontekście telefonicznym (tel/kom/+48).',
          },
          fullContext,
          isBarcode,
        );
      }
      if (checkDhlMod7(cleaned)) {
        return finalizeResult(
          {
            raw: token,
            awb: cleaned,
            carrier: PackageCarrier.DHL,
            valid: true,
            colliTotal,
            weightKg,
          },
          fullContext,
          isBarcode,
        );
      }
      return finalizeResult(
        {
          raw: token,
          awb: cleaned,
          carrier: PackageCarrier.DHL,
          valid: true,
          colliTotal,
          weightKg,
          warning: 'Suma kontrolna DHL (Mod 7) nie zgadza się — sprawdź etykietę.',
        },
        fullContext,
        isBarcode,
      );
    }

    // 3. FedEx 12, 15, 20, 22 cyfry (wyklucz 0034/00/01 GS1 DHL!)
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
      return finalizeResult(
        {
          raw: token,
          awb: cleaned,
          carrier: PackageCarrier.FEDEX,
          valid: true,
          colliTotal,
          weightKg,
          warning,
        },
        fullContext,
        isBarcode,
      );
    }

    // 4. FedEx 14 cyfr (bez mylenia z GS1 0034/00/01) — ostrzeżenie do ręcznej weryfikacji
    if (cleaned.length === 14 && !isGs1Prefix) {
      return finalizeResult(
        {
          raw: token,
          awb: cleaned,
          carrier: PackageCarrier.FEDEX,
          valid: true,
          colliTotal,
          weightKg,
          warning: 'Nietypowy numer FedEx (14 cyfr) — wymaga ręcznej weryfikacji.',
        },
        fullContext,
        isBarcode,
      );
    }

    // GS1 krótszy prefix bez pełnych 18 cyfr
    if (isGs1Prefix && cleaned.length >= 14) {
      return finalizeResult(
        {
          raw: token,
          awb: cleaned,
          carrier: PackageCarrier.DHL,
          valid: true,
          colliTotal,
          weightKg,
          warning: 'Nietypowa długość kodu GS1 — rozpoznano jako DHL.',
        },
        fullContext,
        isBarcode,
      );
    }
  }

  // Ogólny poprawny kod alfanumeryczny (scoring przewoźnika z kontekstu, jeśli brak -> INNE)
  if (/^[A-Z0-9-]{8,35}$/.test(cleaned) && /\d{4,}/.test(cleaned)) {
    const scored = scoreCarrierForToken(cleaned, fullContext);
    return finalizeResult(
      {
        raw: token,
        awb: cleaned,
        carrier: scored.carrier,
        valid: true,
        colliTotal,
        weightKg,
      },
      fullContext,
      isBarcode,
    );
  }

  return finalizeResult(
    {
      raw: token,
      awb: cleaned,
      carrier: PackageCarrier.INNE,
      valid: false,
      colliTotal,
      weightKg,
      error: 'Nierozpoznany format numeru AWB.',
    },
    fullContext,
    isBarcode,
  );
}

export function parseAwbInput(input: string): ParsedAwbResult[] {
  const trimmed = input.trim();
  if (!trimmed) return [];

  const tokens = trimmed.split(TOKEN_SPLIT_RE).filter(Boolean);
  const results: ParsedAwbResult[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    // Pomijaj słowa kluczowe i jednostki typu "5kg", "2szt", "06/11"
    if (/^\d{1,2}\/\d{1,2}$/.test(token)) continue;
    if (/^(?:colli|szt\.?|pcs|pkg|paczek|packs?|kg|kilo|lbs?|tel\.?|kom\.?)$/i.test(token)) continue;
    if (/^\d+(?:[.,]\d+)?(?:kg|lbs?|szt|pcs)$/i.test(token)) continue;

    const parsed = classifySingleToken(token, trimmed);
    if (!parsed.valid && !/\d{6,}/.test(parsed.awb)) continue;
    if (seen.has(parsed.awb)) continue;
    seen.add(parsed.awb);
    results.push(parsed);
  }

  return results;
}

/**
 * Zwraca najlepszy AWB spośród wielu wykrytych kodów w jednym kadrze kamery (scoring >= 0.45).
 */
export function selectBestAwbCandidate(
  rawValues: string[],
  opts?: { isBarcode?: boolean },
): ParsedAwbResult | null {
  const isBarcode = Boolean(opts?.isBarcode);
  const candidates = rawValues
    .map((v) => classifySingleToken(v, v, { isBarcode }))
    .filter((p) => p.valid && (p.confidence ?? 0) >= 0.45)
    .sort((a, b) => {
      const gs1A = isGs1DhlNumber(a.awb) ? 1 : 0;
      const gs1B = isGs1DhlNumber(b.awb) ? 1 : 0;
      if (gs1A !== gs1B) return gs1B - gs1A;
      const strictA = !a.warning && a.carrier !== PackageCarrier.INNE ? 1 : 0;
      const strictB = !b.warning && b.carrier !== PackageCarrier.INNE ? 1 : 0;
      if (strictA !== strictB) return strictB - strictA;
      const confDiff = (b.confidence ?? 0) - (a.confidence ?? 0);
      if (Math.abs(confDiff) > 0.001) return confDiff;
      return (b.ocrScore ?? 0) - (a.ocrScore ?? 0);
    });

  return candidates[0] ?? null;
}

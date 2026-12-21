import { PackageCarrier } from '../types/packages';
import { type BaseParsedAwb, classifyNumericAwb } from './awbCarrierRules';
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
const COLLI_EXPLICIT_RE = /(?:colli|szt\.?|pcs|pkg|paczek|packs?|op\.?)\s*[:=]?\s*(\d{1,4})(?!\d)/i;
const COLLI_SUFFIX_RE = /(?<!\d)(\d{1,3})\s*(?:colli|szt\.?|pcs|pkg|paczek|packs?)\b/i;
const COLLI_FRACTION_RE = /(?:colli|szt|pcs|pkg|paczka)\s*[:=]?\s*\d{1,3}\s*\/\s*(\d{1,3})/i;
const WEIGHT_RE = /(\d+(?:[.,]\d{1,3})?)\s*(kg|kilo(?:gram(?:y|ów)?)?|lbs?)\b/i;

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
  base: BaseParsedAwb,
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
    const numeric = classifyNumericAwb(cleaned, token, fullContext, colliTotal, weightKg);
    if (numeric) return finalizeResult(numeric, fullContext, isBarcode);
  }

  // DPD 14-znakowy kod alfanumeryczny (np. 0522123456789U lub 1234567890123A)
  if (/^(?:\d{13}[A-Z]|\d{12}[A-Z][A-Z0-9])$/.test(cleaned)) {
    return finalizeResult(
      {
        raw: token,
        awb: cleaned,
        carrier: PackageCarrier.DPD,
        valid: true,
        colliTotal,
        weightKg,
      },
      fullContext,
      isBarcode,
    );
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

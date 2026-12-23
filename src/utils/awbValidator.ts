import {
  PackageCarrier,
  type CarrierScanMode,
  type ScanValidationStatus,
} from '../types/packages';
import { UniversalAwbValidator } from './carrierValidators';
import {
  isGs1DhlNumber,
  scoreCarrierForToken,
  scoreOcrCandidate,
} from './ocrFuzzy';
import { normalizeTrackingNumber, type ExtractionMethod } from './trackingNormalizer';

export interface ParsedAwbResult {
  raw: string;
  awb: string;
  carrier: PackageCarrier;
  serviceLabel?: string;
  valid: boolean;
  validationStatus: ScanValidationStatus;
  colliIndex?: number | null;
  colliTotal: number | null;
  weightKg: number | null;
  confidence?: number;
  ocrScore?: number;
  isBarcode?: boolean;
  barcodeFormat?: string;
  extractionMethod?: ExtractionMethod;
  carrierSystemVerified?: boolean;
  isAmbiguous?: boolean;
  ambiguousCandidates?: string[];
  warning?: string;
  error?: string;
}

const TOKEN_SPLIT_RE = /[,;\s|\t\n\r]+/;
const COLLI_EXPLICIT_RE = /(?:colli|szt\.?|pcs|pkg|paczek|packs?|op\.?)\s*[:=]?\s*(\d{1,3})(?![\d.,]|\s*(?:kg|kilo|lbs?|\/|z\b|of\b))/i;
const COLLI_SUFFIX_RE = /(?<!\d)(\d{1,3})\s*(?:colli|szt\.?|pcs|pkg|paczek|packs?)\b/i;
const COLLI_KEYWORD_FRACTION_RE = /(?:colli|szt\.?|pcs|pkg|paczka|paczki|piece|parcel|karton|box|opak\.?)\s*[:=#-]?\s*(\d{1,2})\s*(?:\/|\bz\b|\bof\b)\s*(\d{1,2})\b/i;
const COLLI_BRACKET_FRACTION_RE = /(?:\(|\[|#)(\d{1,2})\s*\/\s*(\d{1,2})(?:\)|\])/;
const COLLI_WORD_FRACTION_RE = /\b([1-9]\d?)\s+(?:z|of)\s+([1-9]\d?)\b/i;
const COLLI_BARE_FRACTION_RE = /(?:^|[\s|,;])([1-9]\d?)\s*\/\s*([1-9]\d?)(?!\/\d)(?=$|[\s|,;])/g;
const DATE_PREFIX_RE = /(?:data(?:\s+nadania)?|date|dnia|dn\.?|termin|od|do|godz\.?)\s*:?\s*$/i;
const WEIGHT_RE = /(\d+(?:[.,]\d{1,3})?)\s*(kg|kilo(?:gram(?:y|ów)?)?|lbs?)\b/i;

export interface ColliFractionMatch {
  colliIndex: number;
  colliTotal: number;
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

function toValidFraction(rawIdx: string, rawTot: string): ColliFractionMatch | null {
  const colliIndex = Number(rawIdx);
  const colliTotal = Number(rawTot);
  if (!Number.isInteger(colliIndex) || !Number.isInteger(colliTotal)) return null;
  if (colliIndex < 1 || colliTotal < 2 || colliTotal > 99 || colliIndex > colliTotal) return null;
  return { colliIndex, colliTotal };
}

/**
 * Wykrywa licznik wielopaczki (np. "paczka 2/5", "(2/5)", "2 z 5", "2 of 5", lub gołe "2/5").
 * Chroni daty w formacie DD/MM (np. "06/11", "06/11/2026" lub po "Data nadania").
 */
export function extractColliFraction(text: string): ColliFractionMatch | null {
  const kw = text.match(COLLI_KEYWORD_FRACTION_RE);
  if (kw) {
    const valid = toValidFraction(kw[1], kw[2]);
    if (valid) return valid;
  }
  const bracket = text.match(COLLI_BRACKET_FRACTION_RE);
  if (bracket) {
    const valid = toValidFraction(bracket[1], bracket[2]);
    if (valid) return valid;
  }
  const word = text.match(COLLI_WORD_FRACTION_RE);
  if (word) {
    const before = text.slice(0, word.index ?? 0);
    if (!DATE_PREFIX_RE.test(before)) {
      const valid = toValidFraction(word[1], word[2]);
      if (valid) return valid;
    }
  }
  for (const m of text.matchAll(COLLI_BARE_FRACTION_RE)) {
    const start = m.index ?? 0;
    const before = text.slice(0, start);
    if (DATE_PREFIX_RE.test(before)) continue;
    const valid = toValidFraction(m[1], m[2]);
    if (valid) return valid;
  }
  return null;
}

/**
 * Zwraca całkowitą liczbę sztuk (colliTotal) z licznika 1/N lub jawnego opisu colli/szt.
 */
export function extractColliCount(text: string): number | null {
  const frac = extractColliFraction(text);
  if (frac) return frac.colliTotal;
  const suffix = text.match(COLLI_SUFFIX_RE);
  if (suffix) {
    const n = Number(suffix[1]);
    return n >= 1 && n <= 999 ? n : null;
  }
  const explicit = text.match(COLLI_EXPLICIT_RE);
  if (explicit) {
    const n = Number(explicit[1]);
    return n >= 1 && n <= 999 ? n : null;
  }
  return null;
}

export function classifySingleToken(
  token: string,
  fullContext = '',
  opts?: { isBarcode?: boolean; barcodeFormat?: string; carrierMode?: CarrierScanMode },
): ParsedAwbResult {
  const isBarcode = Boolean(opts?.isBarcode);
  const barcodeFormat = opts?.barcodeFormat;
  const mode = opts?.carrierMode ?? 'ALL';
  const ctxText = fullContext || token;
  const colliFrac = extractColliFraction(ctxText);
  const colliTotal = colliFrac?.colliTotal ?? extractColliCount(ctxText);
  const colliIndex = colliFrac?.colliIndex ?? null;
  const weightKg = extractWeightKg(ctxText);

  const verdict = UniversalAwbValidator.validate(token, {
    mode,
    context: fullContext,
  });

  if (verdict.validationResult === 'AMBIGUOUS') {
    return {
      raw: token,
      awb: verdict.extractedTrackingNumber || verdict.normalizedValue,
      carrier: PackageCarrier.INNE,
      serviceLabel: 'NIEJEDNOZNACZNY',
      valid: false,
      validationStatus: 'AMBIGUOUS',
      colliIndex,
      colliTotal,
      weightKg,
      confidence: 0,
      ocrScore: 0,
      isBarcode,
      ...(barcodeFormat ? { barcodeFormat } : {}),
      extractionMethod: verdict.extractionMethod,
      carrierSystemVerified: false,
      isAmbiguous: true,
      ambiguousCandidates: verdict.ambiguousCandidates,
      error: verdict.rejectionReason,
    };
  }

  if (verdict.validationResult === 'INVALID') {
    return {
      raw: token,
      awb: verdict.extractedTrackingNumber,
      carrier: verdict.carrier,
      serviceLabel: verdict.serviceLabel,
      valid: false,
      validationStatus: 'INVALID',
      colliIndex,
      colliTotal,
      weightKg,
      confidence: 0,
      ocrScore: 0,
      isBarcode,
      ...(barcodeFormat ? { barcodeFormat } : {}),
      extractionMethod: verdict.extractionMethod,
      carrierSystemVerified: false,
      error: verdict.rejectionReason ?? 'Nierozpoznany format numeru AWB.',
    };
  }

  const carrierScore = scoreCarrierForToken(verdict.extractedTrackingNumber, fullContext);
  const candidate = scoreOcrCandidate(verdict.extractedTrackingNumber, {
    isBarcode,
    isValid: true,
    carrier: verdict.carrier,
    carrierConfidence: Math.max(verdict.confidence, carrierScore.confidence),
  });

  return {
    raw: token,
    awb: verdict.extractedTrackingNumber,
    carrier: verdict.carrier,
    serviceLabel: verdict.serviceLabel,
    valid: true,
    validationStatus: verdict.validationResult,
    colliIndex,
    colliTotal,
    weightKg,
    confidence: candidate.confidence,
    ocrScore: candidate.score,
    isBarcode,
    ...(barcodeFormat ? { barcodeFormat } : {}),
    extractionMethod: verdict.extractionMethod,
    carrierSystemVerified: false,
    warning: verdict.warning,
  };
}

export function parseAwbInput(
  input: string,
  opts?: { carrierMode?: CarrierScanMode; singleScan?: boolean },
): ParsedAwbResult[] {
  const trimmed = input.trim();
  if (!trimmed) return [];

  const norm = normalizeTrackingNumber(trimmed);
  const isSingleLine = !/[\r\n]/.test(trimmed);
  if (
    opts?.singleScan ||
    (isSingleLine &&
      (norm.extractionMethod === 'GS1_AI' ||
        /^JJD[\s_-]*\d{8,22}$/i.test(norm.normalizedValue)))
  ) {
    const single = classifySingleToken(trimmed, trimmed, { carrierMode: opts?.carrierMode });
    if (single.valid || single.isAmbiguous || opts?.singleScan) {
      return [single];
    }
  }

  const cleanedInput = norm.normalizedValue;
  const tokens = cleanedInput.split(TOKEN_SPLIT_RE).filter(Boolean);
  const results: ParsedAwbResult[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    if (/^[(\[]?\d{1,2}\/\d{1,2}[)\]]?$/.test(token)) continue;
    if (/^(?:colli|szt\.?|pcs|pkg|paczka|paczki|paczek|packs?|piece|parcel|kg|kilo|lbs?|tel\.?|kom\.?|trk#?|awb|hawb|of|z)$/i.test(token)) {
      continue;
    }
    if (/^\d+(?:[.,]\d+)?(?:kg|lbs?|szt|pcs)$/i.test(token)) continue;

    const parsed = classifySingleToken(token, trimmed, { carrierMode: opts?.carrierMode });
    if (
      !parsed.valid &&
      (parsed.error?.startsWith('Odrzucono') ||
        (opts?.carrierMode && opts.carrierMode !== 'ALL') ||
        !/\d{6,}/.test(parsed.awb))
    ) {
      continue;
    }
    if (seen.has(parsed.awb)) continue;
    seen.add(parsed.awb);
    results.push(parsed);
  }

  return results;
}

export interface RawBarcodeCandidateInput {
  rawValue: string;
  format?: string;
}

/**
 * Zwraca najlepszy AWB spośród wielu wykrytych kodów w jednym kadrze kamery (scoring >= 0.45).
 */
export function selectBestAwbCandidate(
  rawValues: Array<string | RawBarcodeCandidateInput>,
  opts?: { isBarcode?: boolean; carrierMode?: CarrierScanMode },
): ParsedAwbResult | null {
  const isBarcode = Boolean(opts?.isBarcode);
  const candidates = rawValues
    .map((entry) => {
      const rawValue = typeof entry === 'string' ? entry : entry.rawValue;
      const format = typeof entry === 'string' ? undefined : entry.format;
      return classifySingleToken(rawValue, rawValue, {
        isBarcode,
        barcodeFormat: format,
        carrierMode: opts?.carrierMode,
      });
    })
    .filter((p) => p.valid && (p.confidence ?? 0) >= 0.45)
    .sort((a, b) => {
      const gs1A = isGs1DhlNumber(a.awb) ? 1 : 0;
      const gs1B = isGs1DhlNumber(b.awb) ? 1 : 0;
      if (gs1A !== gs1B) return gs1B - gs1A;
      const strictA = a.validationStatus === 'VALID' && a.carrier !== PackageCarrier.INNE ? 1 : 0;
      const strictB = b.validationStatus === 'VALID' && b.carrier !== PackageCarrier.INNE ? 1 : 0;
      if (strictA !== strictB) return strictB - strictA;
      const confDiff = (b.confidence ?? 0) - (a.confidence ?? 0);
      if (Math.abs(confDiff) > 0.001) return confDiff;
      return (b.ocrScore ?? 0) - (a.ocrScore ?? 0);
    });

  return candidates[0] ?? null;
}

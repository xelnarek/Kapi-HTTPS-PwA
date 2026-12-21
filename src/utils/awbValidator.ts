import { PackageCarrier, type ScanValidationStatus } from '../types/packages';
import { type BaseParsedAwb, classifyNumericAwb } from './awbCarrierRules';
import { parseGs1Barcode } from './gs1Parser';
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
  validationStatus: ScanValidationStatus;
  colliTotal: number | null;
  weightKg: number | null;
  confidence?: number;
  ocrScore?: number;
  isBarcode?: boolean;
  barcodeFormat?: string;
  warning?: string;
  error?: string;
}

const TOKEN_SPLIT_RE = /[,;\s|\t\n\r]+/;
const COLLI_EXPLICIT_RE = /(?:colli|szt\.?|pcs|pkg|paczek|packs?|op\.?)\s*[:=]?\s*(\d{1,3})(?![\d.,]|\s*(?:kg|kilo|lbs?))/i;
const COLLI_SUFFIX_RE = /(?<!\d)(\d{1,3})\s*(?:colli|szt\.?|pcs|pkg|paczek|packs?)\b/i;
const COLLI_FRACTION_RE = /(?:colli|szt|pcs|pkg|paczka)\s*[:=]?\s*\d{1,3}\s*\/\s*(\d{1,3})/i;
const WEIGHT_RE = /(\d+(?:[.,]\d{1,3})?)\s*(kg|kilo(?:gram(?:y|ów)?)?|lbs?)\b/i;
const ISO_DATE_RE = /^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/;
const PL_DATE_RE = /^(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])(?:19|20)\d{2}$/;
const PHONE_NEARBY_RE = /(?:tel\.?|telefon|kom\.?|mob\.?|phone|fax|\+48|0048)/i;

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

function finalizeResult(
  base: BaseParsedAwb,
  context: string,
  isBarcode: boolean,
  barcodeFormat?: string,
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
    ...(barcodeFormat ? { barcodeFormat } : {}),
  };
}

export function classifySingleToken(
  token: string,
  fullContext = '',
  opts?: { isBarcode?: boolean; barcodeFormat?: string },
): ParsedAwbResult {
  const isBarcode = Boolean(opts?.isBarcode);
  const barcodeFormat = opts?.barcodeFormat;
  const colliTotal = extractColliCount(fullContext || token);
  const weightKg = extractWeightKg(fullContext || token);

  // Obsługa surowych kodów GS1 z FNC1 (\u001D), AIM (]C1/]d2) lub nawiasów AI (00)/(420)
  if (token.includes('\u001D') || /^\](C1|d2|Q3)/i.test(token.trim()) || /^\((00|01|420)\)/.test(token.trim())) {
    const gs1 = parseGs1Barcode(token);
    if (gs1.isGs1 && gs1.trackingTail) {
      if (gs1.postalCode && /^\d{12,22}$/.test(gs1.trackingTail)) {
        const tailParsed = classifyNumericAwb(gs1.trackingTail, token, fullContext, colliTotal, weightKg);
        if (tailParsed) return finalizeResult(tailParsed, fullContext, isBarcode, barcodeFormat);
      }
      if (gs1.sscc || isGs1DhlNumber(gs1.trackingTail)) {
        return finalizeResult(
          {
            raw: token,
            awb: gs1.trackingTail,
            carrier: PackageCarrier.DHL,
            valid: true,
            validationStatus: gs1.warning ? 'VALID_WARNING' : 'VALID',
            colliTotal,
            weightKg,
            warning: gs1.warning,
          },
          fullContext,
          isBarcode,
          barcodeFormat,
        );
      }
    }
  }

  const rawCleaned = cleanAwbToken(token);
  const cleaned = repairOcrAwbToken(rawCleaned);

  if (!cleaned || cleaned.length < 6) {
    return finalizeResult(
      {
        raw: token,
        awb: cleaned,
        carrier: PackageCarrier.INNE,
        valid: false,
        validationStatus: 'INVALID',
        colliTotal,
        weightKg,
        error: 'Kod AWB jest za krótki (min. 6 znaków).',
      },
      fullContext,
      isBarcode,
      barcodeFormat,
    );
  }

  if (ISO_DATE_RE.test(cleaned) || PL_DATE_RE.test(cleaned)) {
    return finalizeResult(
      {
        raw: token,
        awb: cleaned,
        carrier: PackageCarrier.INNE,
        valid: false,
        validationStatus: 'INVALID',
        colliTotal,
        weightKg,
        error: 'Odrzucono ciąg wyglądający na datę (DDMMRRRR / RRRRMMDD).',
      },
      fullContext,
      isBarcode,
      barcodeFormat,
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
        validationStatus: 'VALID',
        colliTotal,
        weightKg,
      },
      fullContext,
      isBarcode,
      barcodeFormat,
    );
  }

  // Tylko cyfry (w tym blokada 8-12 cyfr w sąsiedztwie kontekstu telefonicznego)
  if (/^\d+$/.test(cleaned)) {
    if (cleaned.length >= 8 && cleaned.length <= 12) {
      const idx = fullContext.indexOf(token);
      const nearby =
        idx >= 0
          ? fullContext.slice(Math.max(0, idx - 22), idx + token.length + 6)
          : fullContext;
      if (PHONE_NEARBY_RE.test(nearby)) {
        return finalizeResult(
          {
            raw: token,
            awb: cleaned,
            carrier: PackageCarrier.INNE,
            valid: false,
            validationStatus: 'INVALID',
            colliTotal,
            weightKg,
            error: 'Odrzucono numer w kontekście telefonicznym (tel/kom/+48).',
          },
          fullContext,
          isBarcode,
          barcodeFormat,
        );
      }
    }
    const numeric = classifyNumericAwb(cleaned, token, fullContext, colliTotal, weightKg);
    if (numeric) return finalizeResult(numeric, fullContext, isBarcode, barcodeFormat);
  }

  // DPD alfanumeryczny (12-14 znaków z kontrolną literą końcową, np. 0522123456789U)
  if (/^\d{12,14}[A-Z]$/.test(cleaned)) {
    const scored = scoreCarrierForToken(cleaned, fullContext);
    const isDpd = scored.carrier === PackageCarrier.DPD || cleaned.length === 14;
    return finalizeResult(
      {
        raw: token,
        awb: cleaned,
        carrier: isDpd ? PackageCarrier.DPD : scored.carrier,
        valid: true,
        validationStatus: 'NEEDS_CONFIRMATION',
        colliTotal,
        weightKg,
        warning: 'Alfanumeryczny format DPD — sprawdź numer paczki na etykiecie.',
      },
      fullContext,
      isBarcode,
      barcodeFormat,
    );
  }

  // Ogólny poprawny kod alfanumeryczny (scoring przewoźnika z kontekstu, jeśli brak -> UNRECOGNIZED_CARRIER)
  if (/^[A-Z0-9-]{8,35}$/.test(cleaned) && /\d{4,}/.test(cleaned)) {
    const scored = scoreCarrierForToken(cleaned, fullContext);
    const recognized = scored.carrier !== PackageCarrier.INNE;
    return finalizeResult(
      {
        raw: token,
        awb: cleaned,
        carrier: scored.carrier,
        valid: true,
        validationStatus: recognized ? 'VALID_WARNING' : 'UNRECOGNIZED_CARRIER',
        colliTotal,
        weightKg,
        warning: recognized
          ? undefined
          : 'Nie rozpoznano automatycznie przewoźnika — zapis jako INNE po weryfikacji.',
      },
      fullContext,
      isBarcode,
      barcodeFormat,
    );
  }

  return finalizeResult(
    {
      raw: token,
      awb: cleaned,
      carrier: PackageCarrier.INNE,
      valid: false,
      validationStatus: 'INVALID',
      colliTotal,
      weightKg,
      error: 'Nierozpoznany format numeru AWB.',
    },
    fullContext,
    isBarcode,
    barcodeFormat,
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
    if (!parsed.valid && (parsed.error?.startsWith('Odrzucono') || !/\d{6,}/.test(parsed.awb))) {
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
  opts?: { isBarcode?: boolean },
): ParsedAwbResult | null {
  const isBarcode = Boolean(opts?.isBarcode);
  const candidates = rawValues
    .map((entry) => {
      const rawValue = typeof entry === 'string' ? entry : entry.rawValue;
      const format = typeof entry === 'string' ? undefined : entry.format;
      return classifySingleToken(rawValue, rawValue, { isBarcode, barcodeFormat: format });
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

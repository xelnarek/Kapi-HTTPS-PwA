import {
  DEFAULT_HID_CONFIG,
  loadHidConfig,
  parseHidRawScan,
  type HidScannerConfig,
} from '../services/hidConfig';
import { parseGs1Barcode, type Gs1ParseResult } from './gs1Parser';

export type ExtractionMethod =
  | 'EXACT'
  | 'AIM_STRIP'
  | 'HID_PREFIX_SUFFIX'
  | 'TRK_PREFIX'
  | 'SEPARATOR_COLLAPSE'
  | 'GS1_AI'
  | 'FEDEX_LONG_TAIL'
  | 'INLINE_TEXT'
  | 'AMBIGUOUS'
  | 'REJECTED';

export interface NormalizeTrackingOptions {
  hidConfig?: HidScannerConfig;
  context?: string;
}

export interface NormalizedTrackingResult {
  rawValue: string;
  normalizedValue: string;
  compactCandidate: string;
  context: string;
  extractionMethod: ExtractionMethod;
  aimIdentifier: string | null;
  symbologyHint: string | null;
  hidPrefixRemoved: string | null;
  hidSuffixRemoved: string | null;
  labelPrefixRemoved: string | null;
  hasGs1Structure: boolean;
  gs1Info: Gs1ParseResult | null;
}

// ASCII control chars except TAB (\u0009), LF (\u000A), CR (\u000D) and FNC1 (\u001D)
const NON_FNC1_CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001C\u001E\u001F\u007F]/g;
const LABEL_PREFIX_RE = /^(?:TRK\s*#|TRACKING(?:\s+NO\.?|\s+NUMBER)?|HAWB|AWB|WAYBILL|NO\.?|NR\.?)\s*[:#-]?\s*/i;
const SINGLE_JJD_WITH_SEPS_RE = /^JJD[\s_-]*(\d[\d\s_-]{7,28})$/i;
const GROUPED_DIGITS_RE = /^[\d\s-]{8,36}$/;

/**
 * Etap 2-3: Centralna normalizacja surowych skanów i wpisów AWB dla kamery, HID, pola ręcznego i wklejania.
 * Nigdy nie ucina losowo znaków ani nie skleja niezależnych kodów w jednym ciągu.
 */
export function normalizeTrackingNumber(
  rawValue: string,
  opts?: NormalizeTrackingOptions,
): NormalizedTrackingResult {
  const safeRaw = typeof rawValue === 'string' ? rawValue : '';
  const cfg = opts?.hidConfig ?? (typeof window !== 'undefined' ? loadHidConfig() : DEFAULT_HID_CONFIG);

  // Usuń znaki sterujące STX/ETX/CR/LF z zachowaniem ewentualnego FNC1 (\u001D)
  const ctrlClean = safeRaw.replace(NON_FNC1_CTRL_RE, '').trim();
  const hidParsed = parseHidRawScan(ctrlClean, cfg);
  let work = hidParsed.normalized.trim();

  let extractionMethod: ExtractionMethod =
    hidParsed.trimmedPrefix || hidParsed.trimmedSuffix
      ? 'HID_PREFIX_SUFFIX'
      : hidParsed.aimIdentifier
        ? 'AIM_STRIP'
        : 'EXACT';

  // Jeśli AIM został pozostawiony przez konfigurację HID, ale jest przed GS1/TRK#, zapisz tylko metadane
  let labelPrefixRemoved: string | null = null;
  const trkMatch = LABEL_PREFIX_RE.exec(work);
  if (trkMatch) {
    labelPrefixRemoved = trkMatch[0].trim();
    work = work.slice(trkMatch[0].length).trim();
    if (extractionMethod === 'EXACT') {
      extractionMethod = 'TRK_PREFIX';
    }
  }

  // Sprawdź czy to surowy kod GS1 (FNC1, AIM lub nawiasy AI (00)/(01)/(420))
  const trimmedWork = work.trim();
  const hasGs1Markers =
    trimmedWork.includes('\u001D') ||
    /^\](C1|d2|Q3)/i.test(trimmedWork) ||
    /^\((00|01|420|400)\)/.test(trimmedWork) ||
    (Boolean(hidParsed.aimIdentifier) && /^(\](C1|d2|Q3))?00\d{18}$/.test(trimmedWork));

  const gs1Info = hasGs1Markers ? parseGs1Barcode(ctrlClean.replace(/^\u0002+|\u0003+$/g, '')) : null;
  if (gs1Info?.isGs1 && gs1Info.trackingTail) {
    return {
      rawValue: safeRaw,
      normalizedValue: trimmedWork,
      compactCandidate: gs1Info.trackingTail,
      context: opts?.context ? `${opts.context} ${safeRaw}` : safeRaw,
      extractionMethod: 'GS1_AI',
      aimIdentifier: hidParsed.aimIdentifier,
      symbologyHint: hidParsed.symbologyHint,
      hidPrefixRemoved: hidParsed.trimmedPrefix,
      hidSuffixRemoved: hidParsed.trimmedSuffix,
      labelPrefixRemoved,
      hasGs1Structure: true,
      gs1Info,
    };
  }

  // Normalizacja separatorów wyłącznie wewnątrz jednego spójnego numeru JJD lub pogrupowanych cyfr
  let compactCandidate = trimmedWork.replace(/^[^A-Za-z0-9|]+|[^A-Za-z0-9|]+$/g, '');
  const jjdSeps = SINGLE_JJD_WITH_SEPS_RE.exec(compactCandidate);
  if (jjdSeps) {
    const collapsed = `JJD${jjdSeps[1].replace(/[\s_-]+/g, '')}`;
    if (collapsed !== compactCandidate.toUpperCase()) {
      extractionMethod = extractionMethod === 'EXACT' ? 'SEPARATOR_COLLAPSE' : extractionMethod;
    }
    compactCandidate = collapsed;
  } else if (GROUPED_DIGITS_RE.test(compactCandidate) && /[\s-]/.test(compactCandidate)) {
    // Nie sklejaj dwóch rozdzielonych numerów AWB (np. dwa ciągi >= 10 cyfr przedzielone spacją)
    const parts = compactCandidate.trim().split(/[\s-]+/).filter(Boolean);
    const hasTwoFullNumbers = parts.length >= 2 && parts.filter((p) => p.length >= 8).length >= 2;
    if (!hasTwoFullNumbers) {
      compactCandidate = parts.join('');
      if (extractionMethod === 'EXACT') {
        extractionMethod = 'SEPARATOR_COLLAPSE';
      }
    }
  } else {
    compactCandidate = compactCandidate.toUpperCase();
  }

  return {
    rawValue: safeRaw,
    normalizedValue: trimmedWork,
    compactCandidate,
    context: opts?.context ? `${opts.context} ${safeRaw}` : safeRaw,
    extractionMethod,
    aimIdentifier: hidParsed.aimIdentifier,
    symbologyHint: hidParsed.symbologyHint,
    hidPrefixRemoved: hidParsed.trimmedPrefix,
    hidSuffixRemoved: hidParsed.trimmedSuffix,
    labelPrefixRemoved,
    hasGs1Structure: false,
    gs1Info: null,
  };
}

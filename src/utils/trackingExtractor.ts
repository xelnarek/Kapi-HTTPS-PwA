import { checkFedex12, checkFedex15 } from './awbCarrierRules';
import { isGs1DhlNumber, repairOcrAwbToken } from './ocrFuzzy';
import type { ExtractionMethod, NormalizedTrackingResult } from './trackingNormalizer';

export interface TrackingExtractionOutcome {
  extractedTrackingNumber: string;
  extractionMethod: ExtractionMethod;
  isAmbiguous: boolean;
  ambiguousCandidates: string[];
  postalCode?: string | null;
  gs1Warning?: string;
}

const MULTI_CANDIDATE_TOKEN_RE = /(?:JJD[\s_-]*\d{8,22}|\b\d{10,24}\b)/gi;

/**
 * Etap 5: Deterministyczne wydobywanie właściwego numeru AWB ze znormalizowanego wejścia.
 * Zwraca status AMBIGUOUS zamiast wymyślania losowych wycinków, jeśli numeru nie da się jednoznacznie wskazać.
 */
export function extractTrackingCode(norm: NormalizedTrackingResult): TrackingExtractionOutcome {
  // 1. Rozpoznany ciąg GS1 z AI (00), (01), (420)
  if (norm.gs1Info?.isGs1 && norm.gs1Info.trackingTail) {
    const tail = norm.gs1Info.trackingTail;
    if (/^\d{26,40}$/.test(tail) && !tail.startsWith('00') && !tail.startsWith('01')) {
      const tail12 = tail.slice(tail.length - 12);
      const tail15 = tail.slice(tail.length - 15);
      if (tail.startsWith('96') || checkFedex12(tail12) || checkFedex15(tail15)) {
        const picked = checkFedex15(tail15) && !checkFedex12(tail12) ? tail15 : tail12;
        return {
          extractedTrackingNumber: picked,
          extractionMethod: 'FEDEX_LONG_TAIL',
          isAmbiguous: false,
          ambiguousCandidates: [],
          postalCode: norm.gs1Info.postalCode,
          gs1Warning: norm.gs1Info.warning,
        };
      }
    }
    return {
      extractedTrackingNumber: tail,
      extractionMethod: 'GS1_AI',
      isAmbiguous: false,
      ambiguousCandidates: [],
      postalCode: norm.gs1Info.postalCode,
      gs1Warning: norm.gs1Info.warning,
    };
  }

  // 2. Jeśli wejście zawiera wiele oddzielnych numerów śledzenia naraz -> oznacz AMBIGUOUS
  const rawMatches: string[] = [];
  const seenMatches = new Set<string>();
  for (const m of norm.normalizedValue.matchAll(MULTI_CANDIDATE_TOKEN_RE)) {
    const cleaned = m[0].replace(/[\s_-]+/g, '').toUpperCase();
    if (!seenMatches.has(cleaned)) {
      seenMatches.add(cleaned);
      rawMatches.push(cleaned);
    }
  }
  if (rawMatches.length > 1) {
    return {
      extractedTrackingNumber: '',
      extractionMethod: 'AMBIGUOUS',
      isAmbiguous: true,
      ambiguousCandidates: rawMatches.slice(0, 4),
    };
  }

  const candidate = repairOcrAwbToken(norm.compactCandidate);

  // 3. GS1 numeryczne 00 / 01 / 0034 (bez FNC1) — zachowaj pełne 18..22 cyfr
  if (isGs1DhlNumber(candidate)) {
    return {
      extractedTrackingNumber: candidate,
      extractionMethod: norm.extractionMethod === 'EXACT' ? 'GS1_AI' : norm.extractionMethod,
      isAmbiguous: false,
      ambiguousCandidates: [],
    };
  }

  // 4. Długi kod nie-GS1 (>= 26 cyfr): obsługuj wyłącznie ustrukturyzowane etykiety FedEx (96... lub suma 12/15)
  if (/^\d{26,40}$/.test(candidate) && !candidate.startsWith('00') && !candidate.startsWith('01')) {
    const tail12 = candidate.slice(candidate.length - 12);
    const tail15 = candidate.slice(candidate.length - 15);
    const isFedexStructured =
      candidate.startsWith('96') ||
      checkFedex12(tail12) ||
      checkFedex15(tail15) ||
      /\b(FEDEX|FDX)\b|TRK#/i.test(norm.context);

    if (isFedexStructured) {
      const picked = checkFedex15(tail15) && !checkFedex12(tail12) ? tail15 : tail12;
      return {
        extractedTrackingNumber: picked,
        extractionMethod: 'FEDEX_LONG_TAIL',
        isAmbiguous: false,
        ambiguousCandidates: [],
      };
    }

    // Długi nieustrukturyzowany ciąg bez kontekstu przewoźnika -> nie zgaduj!
    return {
      extractedTrackingNumber: candidate,
      extractionMethod: 'AMBIGUOUS',
      isAmbiguous: true,
      ambiguousCandidates: [tail12, tail15].filter((v, i, arr) => arr.indexOf(v) === i),
    };
  }

  // 5. Etykieta tekstowa / pojedynczy token osadzony w krótkim zdaniu (np. "TRK# 794644790131 OK" lub "JJD... 2/5")
  if (
    rawMatches.length === 1 &&
    rawMatches[0] !== candidate &&
    (!/^JJD/i.test(candidate) || rawMatches[0].startsWith('JJD'))
  ) {
    return {
      extractedTrackingNumber: rawMatches[0],
      extractionMethod: 'INLINE_TEXT',
      isAmbiguous: false,
      ambiguousCandidates: [],
    };
  }

  return {
    extractedTrackingNumber: candidate,
    extractionMethod: norm.extractionMethod,
    isAmbiguous: false,
    ambiguousCandidates: [],
  };
}

import { PackageCarrier, PackageSector, PackageStatus } from '../types/packages';

export interface CarrierScoreResult {
  carrier: PackageCarrier;
  confidence: number;
  pointsDhl: number;
  pointsFedex: number;
  isGs1Dhl: boolean;
}

export interface OcrCandidateScore {
  raw: string;
  cleaned: string;
  score: number;
  confidence: number;
  carrier: PackageCarrier;
  autoAccept: boolean;
  isValid: boolean;
}

const DHL_SIGNAL_RE = /\b(DHL|JJD|EXPRESS)\b/i;
const FEDEX_SIGNAL_RE = /\b(FEDEX|FDX)\b|TRK#/i;
const DPD_SIGNAL_RE = /\b(DPD|DPD\.PL|DPDGROUP)\b/i;
const GLS_SIGNAL_RE = /\b(GLS|PARCELSHOP)\b/i;
const INPOST_SIGNAL_RE = /\b(INPOST|PACZKOMAT|APM)\b/i;
const DEMO_TEST_RE = /(?:^|[\s_\-[\(])(DEMO|TEST|MOCK)(?:$|[\s_\-\]\)])/i;
const DIGIT_LIKE_CHAR_RE = /[0-9OQDIl|ZSGB]/;

const SECTOR_STOPWORDS = new Set([
  'ZOSTAJE',
  'MAGAZYN',
  'BUFOR',
  'WYDANE',
  'WYDANO',
  'DHL',
  'FEDEX',
  'DPD',
  'GLS',
  'INPOST',
  'INNE',
  'BRAK',
  'NONE',
  'NULL',
  'COLLI',
  'SZT',
  'PCS',
  'PACZKI',
  'PACZEK',
  'PACKS',
  'WAGA',
  'MASA',
  'WEIGHT',
  'KG',
  'G',
  'BRUTTO',
  'NETTO',
  'WT',
  'HAWB',
  'AWB',
  'TRK',
  'LP',
  'NO',
  'NR',
  'FDX',
  'EXPRESS',
  'UNKNOWN',
  'TRACKING',
  'NUMBER',
  'NUMER',
  'LICZBA',
]);

export function cleanAwbToken(raw: string): string {
  return raw.trim().replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '').toUpperCase();
}

export function isDemoOrTestText(text: string): boolean {
  if (!text) return false;
  return DEMO_TEST_RE.test(text);
}

/**
 * Wyodrębnia wyłącznie numery DHL (JJD... lub dokładnie 10 cyfr).
 */
export function cleanDhlOnly(raw: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toUpperCase();
  const jjdMatch = trimmed.match(/\b(JJD[0-9]{8,22})\b/);
  if (jjdMatch) return jjdMatch[1];
  const digitsMatch = trimmed.match(/(?:^|\D)([0-9]{10})(?:\D|$)/);
  if (digitsMatch) return digitsMatch[1];
  return null;
}

export function isGs1DhlNumber(cleanDigits: string): boolean {
  if (!/^\d{18,22}$/.test(cleanDigits)) return false;
  return cleanDigits.startsWith('0034') || cleanDigits.startsWith('00') || cleanDigits.startsWith('01');
}

/**
 * Naprawa typowych pomyłek OCR wyłącznie dla kandydatów AWB (nigdy na nazwach sektorów).
 * Próg >=60% znaków cyfrowopodobnych; O/Q/D->0, I/l/|->1, Z->2, S->5, G->6, B->8.
 */
export function repairOcrAwbToken(rawToken: string): string {
  const rawTrimmed = rawToken.trim().replace(/^[^A-Za-z0-9|]+|[^A-Za-z0-9|]+$/g, '');
  if (!rawTrimmed) return '';
  const hasJjd = rawTrimmed.toUpperCase().startsWith('JJD');
  const body = hasJjd ? rawTrimmed.slice(3) : rawTrimmed;
  if (!body) return rawTrimmed.toUpperCase();

  let digitLikeCount = 0;
  for (let i = 0; i < body.length; i++) {
    if (DIGIT_LIKE_CHAR_RE.test(body[i])) digitLikeCount += 1;
  }
  const ratio = digitLikeCount / body.length;
  if (ratio < 0.6) {
    return cleanAwbToken(rawToken);
  }

  let repaired = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    const up = ch.toUpperCase();
    if (up === 'O' || up === 'Q' || (up === 'D' && (i >= 3 || ratio >= 0.75))) {
      repaired += '0';
    } else if (up === 'I' || ch === 'l' || ch === '|') {
      repaired += '1';
    } else if (up === 'Z') {
      repaired += '2';
    } else if (up === 'S') {
      repaired += '5';
    } else if (up === 'G') {
      repaired += '6';
    } else if (up === 'B') {
      repaired += '8';
    } else {
      repaired += up;
    }
  }

  if (/^\d{8,24}$/.test(repaired)) {
    return hasJjd ? `JJD${repaired}` : repaired;
  }
  return cleanAwbToken(rawToken);
}

/**
 * Scoring przewoźnika dla DHL, FedEx, DPD, GLS, InPost i INNE:
 * - GS1 00/01/0034 (18-22 cyfr) zawsze jako DHL w pierwszej kolejności
 * - remis DHL/FedEx => DHL (0.60)
 */
export function scoreCarrierForToken(token: string, context = ''): CarrierScoreResult {
  const cleaned = repairOcrAwbToken(token);
  const full = `${token} ${context}`.toUpperCase();

  if (isGs1DhlNumber(cleaned)) {
    return {
      carrier: PackageCarrier.DHL,
      confidence: 0.99,
      pointsDhl: 3,
      pointsFedex: 0,
      isGs1Dhl: true,
    };
  }

  let pointsDhl = 0;
  let pointsFedex = 0;

  if (DHL_SIGNAL_RE.test(full) || cleaned.startsWith('JJD')) pointsDhl += 2;
  if (/^\d{10}$/.test(cleaned)) pointsDhl += 1;

  if (FEDEX_SIGNAL_RE.test(full)) pointsFedex += 2;
  if (/^\d{12}$/.test(cleaned) || /^\d{15}$/.test(cleaned)) pointsFedex += 1;

  const hasDpd = DPD_SIGNAL_RE.test(full);
  const hasGls = GLS_SIGNAL_RE.test(full);
  const hasInpost = INPOST_SIGNAL_RE.test(full);

  if (pointsDhl > 0 && pointsDhl === pointsFedex) {
    return {
      carrier: PackageCarrier.DHL,
      confidence: 0.6,
      pointsDhl,
      pointsFedex,
      isGs1Dhl: false,
    };
  }

  if (pointsDhl === 0 && pointsFedex === 0) {
    if (hasInpost || /^\d{24}$/.test(cleaned)) {
      return {
        carrier: PackageCarrier.INPOST,
        confidence: hasInpost ? 0.85 : 0.65,
        pointsDhl: 0,
        pointsFedex: 0,
        isGs1Dhl: false,
      };
    }
    if (hasDpd || /^\d{12,14}[A-Z]$/.test(cleaned)) {
      return {
        carrier: PackageCarrier.DPD,
        confidence: hasDpd ? 0.82 : 0.62,
        pointsDhl: 0,
        pointsFedex: 0,
        isGs1Dhl: false,
      };
    }
    if (hasGls && (/^\d{11}$/.test(cleaned) || /^[A-Z0-9]{8,14}$/.test(cleaned))) {
      return {
        carrier: PackageCarrier.GLS,
        confidence: 0.78,
        pointsDhl: 0,
        pointsFedex: 0,
        isGs1Dhl: false,
      };
    }
    if (/^\d{14}$/.test(cleaned) || /^\d{20}$/.test(cleaned) || /^\d{22}$/.test(cleaned)) {
      return {
        carrier: PackageCarrier.FEDEX,
        confidence: 0.69,
        pointsDhl: 0,
        pointsFedex: 1,
        isGs1Dhl: false,
      };
    }
    return {
      carrier: PackageCarrier.INNE,
      confidence: 0.55,
      pointsDhl: 0,
      pointsFedex: 0,
      isGs1Dhl: false,
    };
  }

  const winner = pointsDhl > pointsFedex ? PackageCarrier.DHL : PackageCarrier.FEDEX;
  const maxPts = Math.max(pointsDhl, pointsFedex);
  return {
    carrier: winner,
    confidence: Math.min(0.99, 0.55 + maxPts * 0.14),
    pointsDhl,
    pointsFedex,
    isGs1Dhl: false,
  };
}

export function scoreOcrCandidate(
  raw: string,
  opts: { isBarcode?: boolean; isValid: boolean; carrier: PackageCarrier; carrierConfidence?: number },
): OcrCandidateScore {
  const cleaned = repairOcrAwbToken(raw);
  let score = 25;
  if (opts.isBarcode) {
    score = 96;
  } else if (opts.carrier === PackageCarrier.DHL) {
    score = 92;
  } else if (opts.carrier === PackageCarrier.FEDEX) {
    score = 88;
  } else if (cleaned.length >= 10) {
    score = 55;
  }

  const confidence = opts.carrierConfidence ?? (score >= 88 ? 0.9 : score >= 55 ? 0.65 : 0.35);
  return {
    raw,
    cleaned,
    score,
    confidence,
    carrier: opts.carrier,
    isValid: opts.isValid,
    autoAccept: opts.isValid && confidence >= 0.45,
  };
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

const KNOWN_SECTORS_FOR_FUZZY: ReadonlyArray<{ label: string; sector: PackageSector }> = [
  { label: 'PATON', sector: PackageSector.PATON },
  { label: 'B25', sector: PackageSector.B25 },
  { label: 'B10', sector: PackageSector.B10 },
  { label: 'WC', sector: PackageSector.WC },
];

/**
 * Normalizacja aliasów sektorów oraz statusów (bez mylenia ze słowami stop-listy).
 * Fuzzy Levenshtein max distance = 1 (B10 != B25, dystans wynosi 2).
 */
export function normalizeSectorAndStatusHint(raw: string): {
  sector: PackageSector | null;
  statusHint: PackageStatus | null;
} {
  const trimmed = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!trimmed) return { sector: null, statusHint: null };

  if (/\b(WYDAN|SHIPPED|RELEASED|ISSUED)\b/.test(trimmed)) {
    return { sector: null, statusHint: PackageStatus.WYDANE };
  }
  if (/\b(ZOSTAJE|HOLD|MAGAZYN|NA STANIE|BUFOR|STAY)\b/.test(trimmed)) {
    return { sector: null, statusHint: PackageStatus.ZOSTAJE };
  }
  if (/\b(OCZEK|DOSTARCZ|INBOUND|PENDING)\b/.test(trimmed)) {
    return { sector: null, statusHint: PackageStatus.OCZEKIWANIE };
  }

  const withoutPrefix = trimmed.replace(/^SEKTOR[\s:_-]*/i, '');
  const compact = withoutPrefix.replace(/[\s_-]+/g, '');

  if (compact === 'PATON') return { sector: PackageSector.PATON, statusHint: null };
  if (compact === 'B25') return { sector: PackageSector.B25, statusHint: null };
  if (compact === 'B10') return { sector: PackageSector.B10, statusHint: null };
  if (compact === 'WC') return { sector: PackageSector.WC, statusHint: null };
  if (
    compact === 'BRAK' ||
    compact === 'NONE' ||
    compact === 'NULL' ||
    compact === 'BEZ' ||
    withoutPrefix === '-' ||
    withoutPrefix === '---'
  ) {
    return { sector: PackageSector.BRAK, statusHint: null };
  }

  if (SECTOR_STOPWORDS.has(compact) || /^\d+$/.test(compact)) {
    return { sector: null, statusHint: null };
  }

  let best: PackageSector | null = null;
  let bestDist = 99;
  for (const cand of KNOWN_SECTORS_FOR_FUZZY) {
    if (cand.label === 'WC' && compact.length !== 2) continue;
    if (Math.abs(cand.label.length - compact.length) > 1) continue;
    const dist = levenshteinDistance(compact, cand.label);
    if (dist <= 1 && dist < bestDist) {
      bestDist = dist;
      best = cand.sector;
    }
  }

  return { sector: best, statusHint: null };
}

export function detectSectorAndStatusInText(
  line: string,
  fallbackSector: PackageSector = PackageSector.BRAK,
  fallbackStatus: PackageStatus = PackageStatus.OCZEKIWANIE,
): { sector: PackageSector; status: PackageStatus } {
  const up = line.toUpperCase();
  let status = fallbackStatus;
  if (/\b(WYDANE|WYDANO|SHIPPED|RELEASED|ISSUED)\b/.test(up)) {
    status = PackageStatus.WYDANE;
  } else if (/\b(ZOSTAJE|MAGAZYN|BUFOR|HOLD|STAY|NA STANIE)\b/.test(up)) {
    status = PackageStatus.ZOSTAJE;
  } else if (/\b(OCZEKIWANIE|DOSTARCZ|INBOUND|PENDING)\b/.test(up)) {
    status = PackageStatus.OCZEKIWANIE;
  }

  const aliasChecks: ReadonlyArray<[RegExp, PackageSector]> = [
    [/\b(?:SEKTOR\s+)?PAT[\s_-]*ON\b|\bPATON\b/, PackageSector.PATON],
    [/\b(?:SEKTOR\s+)?B[\s_-]*25\b/, PackageSector.B25],
    [/\b(?:SEKTOR\s+)?B[\s_-]*10\b/, PackageSector.B10],
    [/\b(?:SEKTOR\s+)?W[\s_-]*C\b/, PackageSector.WC],
  ];
  for (const [re, sec] of aliasChecks) {
    if (re.test(up)) {
      return { sector: sec, status };
    }
  }

  const words = up.split(/[,;\s|\t/]+/).filter(Boolean);
  for (const w of words) {
    const res = normalizeSectorAndStatusHint(w);
    if (res.sector && res.sector !== PackageSector.BRAK) {
      return { sector: res.sector, status };
    }
  }

  return { sector: fallbackSector, status };
}

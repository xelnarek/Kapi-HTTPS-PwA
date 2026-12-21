import { PackageCarrier, PackageSector, PackageStatus } from '../types/packages';

export interface CarrierScoreResult {
  carrier: PackageCarrier;
  confidence: number;
  pointsDhl: number;
  pointsFedex: number;
  pointsDpd: number;
  pointsGls: number;
  pointsInpost: number;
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
const DPD_SIGNAL_RE = /\b(DPD|CHRONOPOST)\b/i;
const GLS_SIGNAL_RE = /\b(GLS)\b/i;
const INPOST_SIGNAL_RE = /\b(INPOST|PACZKOMAT)\b/i;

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
]);

export function cleanAwbToken(raw: string): string {
  return raw.trim().replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '').toUpperCase();
}

export function isGs1DhlNumber(cleanDigits: string): boolean {
  if (!/^\d{18,22}$/.test(cleanDigits)) return false;
  return cleanDigits.startsWith('0034') || cleanDigits.startsWith('00') || cleanDigits.startsWith('01');
}

/**
 * Naprawa typowych pomylek OCR (O->0, I->1, B->8) WYLACZNIE dla kandydatow AWB
 * (z zachowaniem opcjonalnego prefiksu JJD). Nigdy nie wywolywana na nazwach sektorow.
 */
export function repairOcrAwbToken(rawToken: string): string {
  const cleaned = cleanAwbToken(rawToken);
  if (!cleaned) return '';
  const hasJjd = cleaned.startsWith('JJD');
  const body = hasJjd ? cleaned.slice(3) : cleaned;
  const repairedBody = body.replace(/O/g, '0').replace(/I/g, '1').replace(/B/g, '8');
  if (/^\d{8,24}$/.test(repairedBody)) {
    return hasJjd ? `JJD${repairedBody}` : repairedBody;
  }
  return cleaned;
}

/**
 * Scoring przewoznika:
 * - GS1 00/01/0034 (18-22 cyfr) ZAWSZE jako DHL w pierwszej kolejnosci
 * - DHL: sygnaly DHL/JJD/EXPRESS (+2), 10 cyfr (+1)
 * - FedEx: sygnaly FEDEX/FDX/TRK# (+2), 12 lub 15 cyfr (+1)
 * - DPD: sygnaly DPD/CHRONOPOST (+2), 14 znakow alfanumerycznych lub 14 cyfr (0[2-9]...) (+1)
 * - GLS: sygnal GLS (+2), 11 cyfr (+1)
 * - InPost: sygnaly INPOST/PACZKOMAT (+2), 24 cyfry (+1)
 * - confidence = min(0.99, 0.55 + pts * 0.14), remis DHL/FedEx => DHL (0.6)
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
      pointsDpd: 0,
      pointsGls: 0,
      pointsInpost: 0,
      isGs1Dhl: true,
    };
  }

  let pointsDhl = 0;
  let pointsFedex = 0;
  let pointsDpd = 0;
  let pointsGls = 0;
  let pointsInpost = 0;

  if (DHL_SIGNAL_RE.test(full) || cleaned.startsWith('JJD')) pointsDhl += 2;
  if (/^\d{10}$/.test(cleaned)) pointsDhl += 1;

  if (FEDEX_SIGNAL_RE.test(full)) pointsFedex += 2;
  if (/^\d{12}$/.test(cleaned) || /^\d{15}$/.test(cleaned)) pointsFedex += 1;

  if (DPD_SIGNAL_RE.test(full)) pointsDpd += 2;
  if (/^(?:\d{13}[A-Z]|\d{12}[A-Z][A-Z0-9]|0[2-9]\d{12})$/.test(cleaned)) pointsDpd += 1;

  if (GLS_SIGNAL_RE.test(full)) pointsGls += 2;
  if (/^\d{11}$/.test(cleaned)) pointsGls += 1;

  if (INPOST_SIGNAL_RE.test(full)) pointsInpost += 2;
  if (/^\d{24}$/.test(cleaned)) pointsInpost += 1;

  const total = pointsDhl + pointsFedex + pointsDpd + pointsGls + pointsInpost;
  if (total === 0) {
    if (/^\d{14}$/.test(cleaned) || /^\d{20}$/.test(cleaned) || /^\d{22}$/.test(cleaned)) {
      return {
        carrier: PackageCarrier.FEDEX,
        confidence: 0.69,
        pointsDhl: 0,
        pointsFedex: 1,
        pointsDpd: 0,
        pointsGls: 0,
        pointsInpost: 0,
        isGs1Dhl: false,
      };
    }
    return {
      carrier: PackageCarrier.INNE,
      confidence: 0.55,
      pointsDhl: 0,
      pointsFedex: 0,
      pointsDpd: 0,
      pointsGls: 0,
      pointsInpost: 0,
      isGs1Dhl: false,
    };
  }

  const maxPts = Math.max(pointsDhl, pointsFedex, pointsDpd, pointsGls, pointsInpost);
  const tiedCount = [pointsDhl, pointsFedex, pointsDpd, pointsGls, pointsInpost].filter((p) => p === maxPts).length;

  let winner = PackageCarrier.INNE;
  if (pointsDhl === maxPts && tiedCount > 1) {
    return {
      carrier: PackageCarrier.DHL,
      confidence: 0.6,
      pointsDhl,
      pointsFedex,
      pointsDpd,
      pointsGls,
      pointsInpost,
      isGs1Dhl: false,
    };
  } else if (pointsDhl === maxPts) winner = PackageCarrier.DHL;
  else if (pointsFedex === maxPts) winner = PackageCarrier.FEDEX;
  else if (pointsDpd === maxPts) winner = PackageCarrier.DPD;
  else if (pointsGls === maxPts) winner = PackageCarrier.GLS;
  else if (pointsInpost === maxPts) winner = PackageCarrier.INPOST;

  return {
    carrier: winner,
    confidence: Math.min(0.99, 0.55 + maxPts * 0.14),
    pointsDhl,
    pointsFedex,
    pointsDpd,
    pointsGls,
    pointsInpost,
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
  } else if (
    opts.carrier === PackageCarrier.FEDEX ||
    opts.carrier === PackageCarrier.DPD ||
    opts.carrier === PackageCarrier.GLS ||
    opts.carrier === PackageCarrier.INPOST
  ) {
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
 * Normalizacja aliasow sektorow oraz mapowanie ZOSTAJE/MAGAZYN/BUFOR jako STATUS (nie sektor).
 * Fuzzy Levenshtein max distance = 1 (B10 != B25, poniewaz dystans wynosi 2).
 */
export function normalizeSectorAndStatusHint(raw: string): {
  sector: PackageSector | null;
  statusHint: PackageStatus | null;
} {
  const trimmed = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!trimmed) return { sector: null, statusHint: null };

  if (trimmed === 'ZOSTAJE' || trimmed === 'MAGAZYN' || trimmed === 'BUFOR') {
    return { sector: null, statusHint: PackageStatus.ZOSTAJE };
  }
  if (trimmed === 'WYDANE' || trimmed === 'WYDANO' || trimmed === 'ISSUED') {
    return { sector: null, statusHint: PackageStatus.WYDANE };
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

  // Fuzzy match max distance = 1 wylacznie dla tokenow podobnej dlugosci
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
  if (/\b(WYDANE|WYDANO|ISSUED)\b/.test(up)) {
    status = PackageStatus.WYDANE;
  } else if (/\b(ZOSTAJE|MAGAZYN|BUFOR|HOLD|STAY)\b/.test(up)) {
    status = PackageStatus.ZOSTAJE;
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

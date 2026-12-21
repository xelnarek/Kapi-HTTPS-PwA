import { PackageSector, PackageStatus } from '../../../types/packages';
import { classifySingleToken } from '../../../utils/awbValidator';
import { normalizeSectorAndStatusHint } from '../../../utils/ocrFuzzy';

export interface ParsedNumericShorthand {
  awb: string;
  colliTotal: number | null;
  weightKg: number | null;
  sectorHint: PackageSector | null;
  statusHint: PackageStatus | null;
}

export interface SectorBatchEntry {
  awb: string;
  sector: PackageSector | null;
  statusHint: PackageStatus | null;
  rawLine: string;
}

const DELIM_SPLIT_RE = /[;,\t|]+/;

function parseFiniteNum(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,3})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Obsługuje skrócony format linii bez słów „kg” / „colli”:
 * - AWB;colli;waga   np. 0987654321;2;15.5
 * - AWB,colli,waga   np. 111111111111,1,30
 * - AWB|colli|waga   np. 111111111111|1|10
 * - AWB colli waga   np. 111111111111 1 20
 * - AWB;colli        np. 111111111111;2
 * - AWB;SEKTOR       np. 1122334455;PATON
 */
export function parseDelimitedShorthandLine(line: string): ParsedNumericShorthand | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const hasExplicitDelim = DELIM_SPLIT_RE.test(trimmed);
  const parts = hasExplicitDelim
    ? trimmed.split(DELIM_SPLIT_RE).map((p) => p.trim()).filter(Boolean)
    : trimmed.split(/\s+/).filter(Boolean);

  if (parts.length < 2 || parts.length > 4) return null;

  const awbCand = classifySingleToken(parts[0], trimmed);
  if (!awbCand.valid || !awbCand.awb) return null;

  // Jeżeli wszystkie pozostałe tokeny to kolejne AWB (>= 6 cyfr), to NIE jest shorthand
  const rest = parts.slice(1);
  if (rest.every((p) => /^\d{6,}$/.test(p) || /^JJD\d{8,}$/i.test(p))) {
    return null;
  }

  let colliTotal: number | null = null;
  let weightKg: number | null = null;
  let sectorHint: PackageSector | null = null;
  let statusHint: PackageStatus | null = null;

  for (const part of rest) {
    const hint = normalizeSectorAndStatusHint(part);
    if (hint.statusHint) {
      statusHint = hint.statusHint;
      continue;
    }
    if (hint.sector) {
      sectorHint = hint.sector;
      continue;
    }
    const num = parseFiniteNum(part);
    if (num !== null) {
      if (colliTotal === null && Number.isInteger(num) && num >= 1 && num <= 999) {
        colliTotal = num;
      } else if (weightKg === null && num > 0 && num <= 50_000) {
        weightKg = Math.round(num * 100) / 100;
      } else {
        return null;
      }
      continue;
    }
    // Nieznany tekst — pozwól standardowemu parserowi przeanalizować linię
    return null;
  }

  if (colliTotal === null && weightKg === null && sectorHint === null && statusHint === null) {
    return null;
  }

  return {
    awb: awbCand.awb,
    colliTotal,
    weightKg,
    sectorHint,
    statusHint,
  };
}

/**
 * Parser masowego przypisywania sektorów z sekcji „2. SEKTORY”:
 * obsługuje AWB WC | AWB,WC | AWB;PATON | AWB|B25 | AWB B10.
 * ZOSTAJE / MAGAZYN / BUFOR mapuje wyłącznie jako statusHint, nigdy jako sektor.
 */
export function parseSectorAssignments(text: string): {
  entries: SectorBatchEntry[];
  invalidLines: number;
} {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const entries: SectorBatchEntry[] = [];
  let invalidLines = 0;

  for (const line of lines) {
    const hasDelim = DELIM_SPLIT_RE.test(line);
    const parts = hasDelim
      ? line.split(DELIM_SPLIT_RE).map((p) => p.trim()).filter(Boolean)
      : line.split(/\s+/).filter(Boolean);

    if (parts.length < 2) {
      invalidLines += 1;
      continue;
    }

    const awbParsed = classifySingleToken(parts[0], line);
    if (!awbParsed.valid || !awbParsed.awb) {
      invalidLines += 1;
      continue;
    }

    const restText = parts.slice(1).join(' ');
    const hint = normalizeSectorAndStatusHint(restText);
    if (!hint.sector && !hint.statusHint) {
      invalidLines += 1;
      continue;
    }

    entries.push({
      awb: awbParsed.awb,
      sector: hint.sector,
      statusHint: hint.statusHint,
      rawLine: line,
    });
  }

  return { entries, invalidLines };
}

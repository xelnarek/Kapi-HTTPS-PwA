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

export function splitLineRespectingDecimalCommas(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed) return [];
  if (trimmed.includes(';')) {
    return trimmed.split(/;+/).map((p) => p.trim()).filter(Boolean);
  }
  if (trimmed.includes('|')) {
    return trimmed.split(/\|+/).map((p) => p.trim()).filter(Boolean);
  }
  if (trimmed.includes('\t')) {
    return trimmed.split(/\t+/).map((p) => p.trim()).filter(Boolean);
  }
  if (trimmed.includes(',')) {
    const decimalCommaWhitespaceOnly = /\s/.test(trimmed) && /^\S+(?:\s+\S+)*$/.test(trimmed) && !/,\s*\S+,/.test(trimmed) && /\d,\d{1,3}(?:\s|$)/.test(trimmed);
    if (!decimalCommaWhitespaceOnly) {
      return trimmed.split(/,+/).map((p) => p.trim()).filter(Boolean);
    }
  }
  return trimmed.split(/\s+/).filter(Boolean);
}

/**
 * Parsuje ułamek paczki typu „1/2”, „2/5” (bez wiodącego zera jak w datach „06/11”).
 */
export function parsePackageFractionToken(raw: string): number | null {
  const m = raw.trim().match(/^([1-9]\d{0,2})\s*\/\s*([1-9]\d{0,2})$/);
  if (!m) return null;
  const num = Number(m[1]);
  const den = Number(m[2]);
  if (!Number.isFinite(num) || !Number.isFinite(den)) return null;
  if (den < 1 || den > 999 || num > den) return null;
  return den;
}

function parseColliUnitToken(raw: string): number | null {
  const frac = parsePackageFractionToken(raw);
  if (frac !== null) return frac;
  const unit = raw.trim().match(/^(\d{1,3})\s*(?:colli|szt\.?|pcs|pkg|paczek|packs?)$/i);
  if (!unit) return null;
  const n = Number(unit[1]);
  return n >= 1 && n <= 999 ? n : null;
}

function parseWeightUnitToken(raw: string): number | null {
  const m = raw.trim().match(/^(\d+(?:[.,]\d{1,3})?)\s*(kg|kilo(?:gram(?:y|ów)?)?|lbs?)$/i);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  const kg = m[2].toLowerCase().startsWith('lb') ? n * 0.45359237 : n;
  return Math.round(kg * 100) / 100;
}

function parseFiniteNum(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,3})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Obsługuje skrócony format linii:
 * - AWB;colli;waga   np. 0987654321;2;15.5 lub 0987654321;2;15,5
 * - AWB,colli,waga   np. 111111111111,1,30
 * - AWB|colli|waga   np. 111111111111|1|10
 * - AWB colli waga   np. 111111111111 1 20 lub 111111111111 1/2 20
 * - AWB;colli        np. 111111111111;2 lub 111111111111;1/3
 * - AWB;SEKTOR       np. 1122334455;PATON
 */
export function parseDelimitedShorthandLine(line: string): ParsedNumericShorthand | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const parts = splitLineRespectingDecimalCommas(trimmed);
  if (parts.length < 2 || parts.length > 5) return null;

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
    const colliWithUnit = parseColliUnitToken(part);
    if (colliWithUnit !== null) {
      if (colliTotal !== null) return null;
      colliTotal = colliWithUnit;
      continue;
    }

    const weightWithUnit = parseWeightUnitToken(part);
    if (weightWithUnit !== null) {
      if (weightKg !== null) return null;
      weightKg = weightWithUnit;
      continue;
    }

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
 * obsługuje AWB WC | AWB,WC | AWB;PATON | AWB|B25 | AWB B10 | AWB;PATON;ZOSTAJE.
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
    const parts = splitLineRespectingDecimalCommas(line);
    if (parts.length < 2) {
      invalidLines += 1;
      continue;
    }

    const awbParsed = classifySingleToken(parts[0], line);
    if (!awbParsed.valid || !awbParsed.awb) {
      invalidLines += 1;
      continue;
    }

    let sector: PackageSector | null = null;
    let statusHint: PackageStatus | null = null;

    for (const part of parts.slice(1)) {
      const hint = normalizeSectorAndStatusHint(part);
      if (hint.sector) sector = hint.sector;
      if (hint.statusHint) statusHint = hint.statusHint;
    }

    if (!sector && !statusHint) {
      const combinedHint = normalizeSectorAndStatusHint(parts.slice(1).join(' '));
      sector = combinedHint.sector;
      statusHint = combinedHint.statusHint;
    }

    if (!sector && !statusHint) {
      invalidLines += 1;
      continue;
    }

    entries.push({
      awb: awbParsed.awb,
      sector,
      statusHint,
      rawLine: line,
    });
  }

  return { entries, invalidLines };
}

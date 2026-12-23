import { classifySingleToken } from '../../../utils/awbValidator';
import { normalizeSectorAndStatusHint } from '../../../utils/ocrFuzzy';

export type FileImportMode = 'AUTO' | 'FORCE_PACKAGES' | 'FORCE_SECTORS';

export const FILE_IMPORT_MODE_OPTIONS: ReadonlyArray<{
  id: FileImportMode;
  label: string;
}> = [
  { id: 'AUTO', label: 'AUTO-DETEKCJA' },
  { id: 'FORCE_PACKAGES', label: 'WYMUSZAJ BAZĘ (PACZKI)' },
  { id: 'FORCE_SECTORS', label: 'WYMUSZAJ SEKTORY' },
];

function findColumnIndex(headers: string[], patterns: RegExp[]): number {
  return headers.findIndex((h) => patterns.some((re) => re.test(h)));
}

/**
 * Rozpoznaje czy wczytana tabela CSV/XLSX/TXT jest listą paczek, czy arkuszem przypisań AWB -> Sektor/Status.
 */
export function detectStructuredImportKind(
  rows: string[][],
  mode: FileImportMode,
): 'PACKAGES' | 'SECTORS' {
  if (mode === 'FORCE_PACKAGES') return 'PACKAGES';
  if (mode === 'FORCE_SECTORS') return 'SECTORS';
  if (rows.length === 0) return 'PACKAGES';

  const firstNormalized = rows[0].map((c) => c.trim().toLowerCase());
  const hasAwbHeader = findColumnIndex(firstNormalized, [
    /\bawb\b/,
    /tracking/,
    /list\s*przewoz/,
    /numer/,
    /\bnr\b/,
    /sscc/,
    /kod/,
  ]) >= 0;
  const hasSectorHeader = findColumnIndex(firstNormalized, [/sector/, /sektor/, /strefa/]) >= 0;
  const hasPackageMetricsHeader = findColumnIndex(firstNormalized, [
    /colli/,
    /opakow/,
    /paczek/,
    /paczki/,
    /\bszt/,
    /\bpcs/,
    /weight/,
    /waga/,
    /\bkg\b/,
    /masa/,
    /carrier/,
    /przewo/,
    /kurier/,
  ]) >= 0;

  if (hasAwbHeader && hasSectorHeader && !hasPackageMetricsHeader) {
    return 'SECTORS';
  }
  if (hasPackageMetricsHeader) {
    return 'PACKAGES';
  }

  const startIdx = hasAwbHeader || hasSectorHeader ? 1 : 0;
  const sampleRows = rows.slice(startIdx, startIdx + 25).filter((r) => r.some((c) => c.trim()));
  if (sampleRows.length === 0) return 'PACKAGES';

  let sectorLikeCount = 0;
  let validAwbRowCount = 0;

  for (const row of sampleRows) {
    const nonEmpty = row.map((c) => c.trim()).filter(Boolean);
    if (nonEmpty.length === 0) continue;
    const tok = classifySingleToken(nonEmpty[0], row.join(' '));
    if (!tok.valid) continue;
    validAwbRowCount += 1;

    if (nonEmpty.length >= 2 && nonEmpty.length <= 3) {
      const rest = nonEmpty.slice(1);
      const allHints = rest.every((cell) => {
        const hint = normalizeSectorAndStatusHint(cell);
        return Boolean(hint.sector || hint.statusHint);
      });
      if (allHints) sectorLikeCount += 1;
    }
  }

  if (validAwbRowCount > 0 && sectorLikeCount / validAwbRowCount >= 0.6) {
    return 'SECTORS';
  }

  return 'PACKAGES';
}

/**
 * Konwertuje wiersze CSV/XLSX/TXT na tekst liniowy dla `parseSectorAssignments`.
 */
export function rowsToSectorAssignmentsText(rows: string[][]): string {
  if (rows.length === 0) return '';

  const firstNormalized = rows[0].map((c) => c.trim().toLowerCase());
  const awbCol = findColumnIndex(firstNormalized, [
    /\bawb\b/,
    /tracking/,
    /list\s*przewoz/,
    /numer/,
    /\bnr\b/,
    /sscc/,
    /kod/,
  ]);
  const sectorCol = findColumnIndex(firstNormalized, [/sector/, /sektor/, /strefa/]);
  const statusCol = findColumnIndex(firstNormalized, [/status/, /stan/]);
  const hasHeader = awbCol >= 0 || sectorCol >= 0 || statusCol >= 0;

  const startIdx = hasHeader ? 1 : 0;
  const resolvedAwb = awbCol >= 0 ? awbCol : 0;
  const lines: string[] = [];

  for (let i = startIdx; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => !c.trim())) continue;
    const awb = (row[resolvedAwb] ?? '').trim();
    if (!awb) continue;

    if (sectorCol >= 0 || statusCol >= 0) {
      const sec = sectorCol >= 0 ? (row[sectorCol] ?? '').trim() : '';
      const st = statusCol >= 0 ? (row[statusCol] ?? '').trim() : '';
      const parts = [awb, sec, st].filter(Boolean);
      if (parts.length >= 2) lines.push(parts.join(';'));
    } else {
      const nonEmpty = row.map((c) => c.trim()).filter(Boolean);
      if (nonEmpty.length >= 2) lines.push(nonEmpty.join(';'));
    }
  }

  return lines.join('\n');
}

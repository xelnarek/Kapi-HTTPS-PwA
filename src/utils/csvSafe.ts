import { XLSX_IMPORT_CONTRACT } from '../config/constants';
import type { XlsxImportContract } from '../types/gate';

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Chroni komórki arkusza przed Formula Injection (prefix ') i eskapuje wg RFC 4180.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const guarded = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  const escaped = guarded.replace(/"/g, '""');
  return `"${escaped}"`;
}

/**
 * Buduje plik CSV w UTF-8 z BOM oraz separatorami RFC 4180.
 */
export function buildSafeCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<unknown>>,
  delimiter: string = ',',
): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(delimiter);
  const dataLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(delimiter));
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Kontrakt importu XLSX na Krok 2 z twardymi limitami ZIP (10 MB/wpis, 32 MB całość).
 */
export const xlsxImportContract: XlsxImportContract = {
  maxEntryBytes: XLSX_IMPORT_CONTRACT.MAX_ENTRY_BYTES,
  maxTotalBytes: XLSX_IMPORT_CONTRACT.MAX_TOTAL_BYTES,
  allowedExtensions: XLSX_IMPORT_CONTRACT.ALLOWED_EXTENSIONS,
  validateZipEntrySizes(entries) {
    let total = 0;
    for (const entry of entries) {
      if (entry.uncompressedSize > XLSX_IMPORT_CONTRACT.MAX_ENTRY_BYTES) {
        return {
          ok: false,
          error: `Wpis „${entry.name}” przekracza limit 10 MB.`,
        };
      }
      total += entry.uncompressedSize;
      if (total > XLSX_IMPORT_CONTRACT.MAX_TOTAL_BYTES) {
        return {
          ok: false,
          error: 'Rozpakowany plik XLSX przekracza limit 32 MB.',
        };
      }
    }
    return { ok: true };
  },
};

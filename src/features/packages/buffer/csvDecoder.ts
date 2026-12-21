import { IMPORT_LIMITS } from '../../../config/constants';

export interface DecodedTextResult {
  text: string;
  encoding: 'utf-8' | 'windows-1250';
}

export function decodeBytesUtf8OrWin1250(bytes: Uint8Array): DecodedTextResult {
  let encoding: 'utf-8' | 'windows-1250' = 'utf-8';
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    encoding = 'windows-1250';
    text = new TextDecoder('windows-1250').decode(bytes);
  }
  // Strip UTF-8 BOM if present.
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  return { text, encoding };
}

export function detectCsvDelimiter(text: string): ',' | ';' | '\t' {
  const sample = text.split(/\r?\n/, 5).join('\n');
  let commas = 0;
  let semis = 0;
  let tabs = 0;
  let inQuotes = false;

  for (let i = 0; i < sample.length; i++) {
    const ch = sample[i];
    if (ch === '"') {
      if (inQuotes && sample[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semis++;
      else if (ch === '\t') tabs++;
    }
  }
  if (tabs >= semis && tabs >= commas && tabs > 0) return '\t';
  if (semis >= commas && semis > 0) return ';';
  return ',';
}

/**
 * Full RFC 4180 parser supporting quoted fields, escaped quotes, and embedded newlines/separators.
 */
export function parseRfc4180Csv(text: string, delimiter?: ',' | ';' | '\t'): string[][] {
  const sep = delimiter ?? detectCsvDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

export async function decodeCsvFile(file: File): Promise<{
  ok: true;
  rows: string[][];
  encoding: 'utf-8' | 'windows-1250';
  delimiter: ',' | ';' | '\t';
} | { ok: false; error: string }> {
  if (file.size > IMPORT_LIMITS.CSV_MAX_BYTES) {
    return { ok: false, error: 'Plik CSV/TXT przekracza limit 10 MB.' };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { text, encoding } = decodeBytesUtf8OrWin1250(bytes);
  const delimiter = detectCsvDelimiter(text);
  const rows = parseRfc4180Csv(text, delimiter);
  return { ok: true, rows, encoding, delimiter };
}

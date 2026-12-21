import { Unzip, UnzipInflate } from 'fflate';
import { XLSX_IMPORT_CONTRACT } from '../../../config/constants';

export interface XlsxParseSuccess {
  ok: true;
  rows: string[][];
  sheetName: string;
  truncated: boolean;
  warning?: string;
}

export interface XlsxParseError {
  ok: false;
  error: string;
}

export type XlsxParseResult = XlsxParseSuccess | XlsxParseError;

const FORBIDDEN_XML_RE = /<!\s*(?:DOCTYPE|ENTITY)\b/i;

function isUnsafeZipPath(name: string): boolean {
  const normalized = name.replace(/\\/g, '/');
  if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) return true;
  if (normalized.includes('\0')) return true;
  return normalized.split('/').some((seg) => seg === '..');
}

function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function columnLettersToIndex(ref: string): number {
  const letters = ref.match(/^[A-Za-z]+/)?.[0].toUpperCase() ?? 'A';
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function assertSafeXml(xml: string, filename: string): void {
  if (FORBIDDEN_XML_RE.test(xml)) {
    throw new Error(`Odrzucono niebezpieczną deklarację XML (DOCTYPE/ENTITY) w „${filename}”.`);
  }
}

function parseSharedStringsXml(xml: string): string[] {
  assertSafeXml(xml, 'sharedStrings.xml');
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    const siNodes = Array.from(doc.getElementsByTagName('si'));
    return siNodes.map((si) => {
      const tNodes = Array.from(si.getElementsByTagName('t'));
      return tNodes.map((t) => t.textContent ?? '').join('');
    });
  }
  // Fallback for Node unit tests without DOMParser
  const result: string[] = [];
  const siMatches = xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi);
  for (const m of siMatches) {
    const parts = Array.from(m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)).map((t) =>
      decodeXmlEntities(t[1]),
    );
    result.push(parts.join(''));
  }
  return result;
}

function parseFirstSheetName(workbookXml: string | undefined): string {
  if (!workbookXml) return 'Arkusz 1';
  try {
    assertSafeXml(workbookXml, 'workbook.xml');
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(workbookXml, 'text/xml');
      const sheet = doc.getElementsByTagName('sheet')[0];
      return sheet?.getAttribute('name') || 'Arkusz 1';
    }
    const m = workbookXml.match(/<sheet\b[^>]*name="([^"]+)"/i);
    return m ? decodeXmlEntities(m[1]) : 'Arkusz 1';
  } catch {
    return 'Arkusz 1';
  }
}

function parseWorksheetXml(
  xml: string,
  sharedStrings: string[],
  maxRows: number,
): { rows: string[][]; truncated: boolean } {
  assertSafeXml(xml, 'worksheet.xml');
  const rows: string[][] = [];
  let truncated = false;

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    const rowNodes = doc.getElementsByTagName('row');
    for (let i = 0; i < rowNodes.length; i++) {
      if (rows.length >= maxRows) {
        truncated = true;
        break;
      }
      const rowNode = rowNodes[i];
      const cellNodes = rowNode.getElementsByTagName('c');
      const outRow: string[] = [];
      for (let j = 0; j < cellNodes.length; j++) {
        const cell = cellNodes[j];
        const ref = cell.getAttribute('r') ?? '';
        const colIdx = ref ? columnLettersToIndex(ref) : j;
        const type = cell.getAttribute('t') ?? '';
        let val = '';
        if (type === 's') {
          const v = cell.getElementsByTagName('v')[0]?.textContent ?? '';
          val = sharedStrings[Number(v)] ?? '';
        } else if (type === 'inlineStr') {
          const tNodes = Array.from(cell.getElementsByTagName('t'));
          val = tNodes.map((t) => t.textContent ?? '').join('');
        } else {
          val = cell.getElementsByTagName('v')[0]?.textContent ?? '';
        }
        outRow[colIdx] = val;
      }
      const normalized = outRow.map((v) => v ?? '');
      if (normalized.some((v) => v.trim().length > 0)) rows.push(normalized);
    }
    return { rows, truncated };
  }

  // Fallback for Node unit tests without DOMParser
  for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)) {
    if (rows.length >= maxRows) {
      truncated = true;
      break;
    }
    const outRow: string[] = [];
    for (const cMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)) {
      const attrs = cMatch[1];
      const body = cMatch[2];
      const refMatch = attrs.match(/\br="([^"]+)"/i);
      const tMatch = attrs.match(/\bt="([^"]+)"/i);
      const colIdx = refMatch ? columnLettersToIndex(refMatch[1]) : outRow.length;
      const cellType = tMatch?.[1] ?? '';
      let val = '';
      if (cellType === 's') {
        const vMatch = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        val = sharedStrings[Number(vMatch?.[1] ?? -1)] ?? '';
      } else if (cellType === 'inlineStr') {
        val = Array.from(body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi))
          .map((t) => decodeXmlEntities(t[1]))
          .join('');
      } else {
        const vMatch = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        val = vMatch ? decodeXmlEntities(vMatch[1]) : '';
      }
      outRow[colIdx] = val;
    }
    const normalized = outRow.map((v) => v ?? '');
    if (normalized.some((v) => v.trim().length > 0)) rows.push(normalized);
  }
  return { rows, truncated };
}

/**
 * Streaming XLSX parser built on fflate Unzip + UnzipInflate.
 * Enforces strict Zip Bomb and XXE guards per chunk.
 */
export function parseXlsxBytesStreaming(bytes: Uint8Array): XlsxParseResult {
  if (bytes.byteLength > XLSX_IMPORT_CONTRACT.MAX_INPUT_BYTES) {
    return { ok: false, error: 'Plik XLSX przekracza limit wejściowy 15 MB.' };
  }
  if (
    bytes.byteLength < 4 ||
    bytes[0] !== 0x50 ||
    bytes[1] !== 0x4b ||
    bytes[2] !== 0x03 ||
    bytes[3] !== 0x04
  ) {
    return {
      ok: false,
      error: 'Nieprawidłowy nagłówek pliku XLSX (oczekiwano sygnatury ZIP PK\\x03\\x04).',
    };
  }

  let abortError: string | null = null;
  let entryCount = 0;
  let totalDecompressed = 0;
  const filesLower = new Map<string, Uint8Array>();

  const unzip = new Unzip((file) => {
    if (abortError) {
      file.terminate();
      return;
    }

    entryCount += 1;
    if (entryCount > XLSX_IMPORT_CONTRACT.MAX_ENTRIES) {
      abortError = `Archiwum XLSX zawiera zbyt wiele wpisów (>${XLSX_IMPORT_CONTRACT.MAX_ENTRIES}).`;
      file.terminate();
      return;
    }

    if (isUnsafeZipPath(file.name)) {
      abortError = `Odrzucono niebezpieczną ścieżkę w archiwum: „${file.name}”.`;
      file.terminate();
      return;
    }

    const declaredCompSize = Math.max(0, file.size ?? 0);
    const declaredOrigSize = Math.max(0, file.originalSize ?? 0);
    if (declaredOrigSize > XLSX_IMPORT_CONTRACT.MAX_ENTRY_BYTES) {
      abortError = `Wpis „${file.name}” przekracza limit 10 MB po rozpakowaniu.`;
      file.terminate();
      return;
    }
    if (
      declaredCompSize > 0 &&
      declaredOrigSize / declaredCompSize > XLSX_IMPORT_CONTRACT.MAX_COMPRESSION_RATIO
    ) {
      abortError = `Odrzucono plik XLSX (podejrzany współczynnik kompresji >${XLSX_IMPORT_CONTRACT.MAX_COMPRESSION_RATIO}:1).`;
      file.terminate();
      return;
    }

    const lowerName = file.name.replace(/\\/g, '/').toLowerCase();
    const isRelevant =
      lowerName === 'xl/sharedstrings.xml' ||
      lowerName === 'xl/workbook.xml' ||
      (lowerName.startsWith('xl/worksheets/') && lowerName.endsWith('.xml'));

    const chunks: Uint8Array[] = [];
    let entryBytes = 0;

    file.ondata = (err, data, final) => {
      if (abortError) {
        file.terminate();
        return;
      }
      if (err) {
        const msg = String(err.message ?? '').toLowerCase();
        abortError = msg.includes('encrypt') || msg.includes('password')
          ? 'Szyfrowane pliki XLSX nie są obsługiwane.'
          : `Błąd rozpakowywania wpisu „${file.name}” (plik uszkodzony lub szyfrowany).`;
        file.terminate();
        return;
      }

      if (data && data.byteLength > 0) {
        entryBytes += data.byteLength;
        totalDecompressed += data.byteLength;

        if (entryBytes > XLSX_IMPORT_CONTRACT.MAX_ENTRY_BYTES) {
          abortError = `Wpis „${file.name}” przekroczył limit 10 MB w trakcie rozpakowywania.`;
          file.terminate();
          return;
        }
        if (totalDecompressed > XLSX_IMPORT_CONTRACT.MAX_TOTAL_BYTES) {
          abortError = 'Rozpakowany plik XLSX przekroczył limit łączny 32 MB.';
          file.terminate();
          return;
        }
        const effectiveComp = declaredCompSize > 0 ? declaredCompSize : bytes.byteLength;
        if (
          effectiveComp > 0 &&
          entryBytes > 64 * 1024 &&
          entryBytes / effectiveComp > XLSX_IMPORT_CONTRACT.MAX_COMPRESSION_RATIO
        ) {
          abortError = `Wykryto zbyt wysoki współczynnik kompresji (>${XLSX_IMPORT_CONTRACT.MAX_COMPRESSION_RATIO}:1) — przerwano import.`;
          file.terminate();
          return;
        }
        if (isRelevant) {
          chunks.push(data.slice());
        }
      }

      if (final && isRelevant && !abortError) {
        filesLower.set(lowerName, concatChunks(chunks, entryBytes));
      }
    };

    try {
      file.start();
    } catch {
      abortError = `Nie można odczytać wpisu „${file.name}” (plik szyfrowany lub nieprawidłowy).`;
      file.terminate();
    }
  });

  unzip.register(UnzipInflate);

  try {
    // Push in chunks to guarantee streaming behavior and avoid peak allocations.
    const chunkSize = 64 * 1024;
    for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
      if (abortError) break;
      const end = Math.min(offset + chunkSize, bytes.byteLength);
      const isLast = end >= bytes.byteLength;
      unzip.push(bytes.subarray(offset, end), isLast);
    }
  } catch {
    if (!abortError) {
      return { ok: false, error: 'Nie udało się odczytać archiwum XLSX (nieprawidłowy format lub szyfrowanie).' };
    }
  }

  if (abortError) {
    return { ok: false, error: abortError };
  }

  const worksheetEntries = Array.from(filesLower.keys())
    .filter((k) => k.startsWith('xl/worksheets/') && k.endsWith('.xml'))
    .sort();
  if (worksheetEntries.length === 0) {
    return { ok: false, error: 'Brak arkusza roboczego w pliku XLSX (xl/worksheets/*.xml).' };
  }

  const decoder = new TextDecoder('utf-8');
  try {
    const sharedBytes = filesLower.get('xl/sharedstrings.xml');
    const sharedStrings = sharedBytes ? parseSharedStringsXml(decoder.decode(sharedBytes)) : [];
    const wbBytes = filesLower.get('xl/workbook.xml');
    const sheetName = parseFirstSheetName(wbBytes ? decoder.decode(wbBytes) : undefined);
    const sheetXml = decoder.decode(filesLower.get(worksheetEntries[0])!);
    const { rows, truncated } = parseWorksheetXml(sheetXml, sharedStrings, XLSX_IMPORT_CONTRACT.MAX_ROWS);
    return {
      ok: true,
      rows,
      sheetName,
      truncated,
      warning: truncated
        ? `Plik zawiera ponad ${XLSX_IMPORT_CONTRACT.MAX_ROWS} wierszy — wczytano pierwsze ${XLSX_IMPORT_CONTRACT.MAX_ROWS}.`
        : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Błąd parsowania XML w pliku XLSX.',
    };
  }
}

export async function parseXlsxFileStreaming(file: File): Promise<XlsxParseResult> {
  if (file.size > XLSX_IMPORT_CONTRACT.MAX_INPUT_BYTES) {
    return { ok: false, error: 'Plik XLSX przekracza limit wejściowy 15 MB.' };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return parseXlsxBytesStreaming(bytes);
}

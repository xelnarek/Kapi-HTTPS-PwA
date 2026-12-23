import { IMPORT_LIMITS } from '../../config/constants';
import {
  PackageCarrier,
  PackageSector,
  PackageStatus,
} from '../../types/packages';
import type { BufferItem, BufferItemKind } from '../../types/t1AndBuffer';
import {
  classifySingleToken,
  extractColliCount,
  extractWeightKg,
  parseAwbInput,
} from '../../utils/awbValidator';

import {
  detectSectorAndStatusInText,
  normalizeSectorAndStatusHint,
} from '../../utils/ocrFuzzy';
import { parseDelimitedShorthandLine, parsePackageFractionToken } from './buffer/sectorBatchParser';

function makeBufferId(index: number): string {
  return `buf-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
}

function detectCarrier(value: string, fallback: PackageCarrier): PackageCarrier {
  const up = value.trim().toUpperCase();
  if (up.includes('DHL') || up.includes('JJD') || up.includes('SSCC')) return PackageCarrier.DHL;
  if (up.includes('FEDEX') || up.includes('FDX') || up.includes('FX')) return PackageCarrier.FEDEX;
  if (up.includes('DPD') || up.includes('CHRONO')) return PackageCarrier.DPD;
  if (up.includes('GLS')) return PackageCarrier.GLS;
  if (up.includes('INPOST') || up.includes('PACZKOMAT')) return PackageCarrier.INPOST;
  if (up.includes('INN') || up.includes('OTHER')) return PackageCarrier.INNE;
  return fallback;
}

function detectSector(value: string, fallback: PackageSector): PackageSector {
  const normalized = normalizeSectorAndStatusHint(value);
  return normalized.sector ?? fallback;
}

function detectStatus(value: string): PackageStatus {
  const normalized = normalizeSectorAndStatusHint(value);
  if (normalized.statusHint) return normalized.statusHint;
  const up = value.trim().toUpperCase();
  if (up.includes('WYDAN') || up === 'ISSUED') return PackageStatus.WYDANE;
  if (up.includes('ZOST') || up.includes('MAGAZYN') || up.includes('BUFOR') || up === 'HOLD' || up === 'STAY') {
    return PackageStatus.ZOSTAJE;
  }
  return PackageStatus.OCZEKIWANIE;
}

function parsePositiveNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/[^\d.,-]/g, '').replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseColliCell(raw: string): number | null {
  const frac = parsePackageFractionToken(raw);
  if (frac !== null) return frac;
  const num = parsePositiveNumber(raw);
  return num !== null ? Math.round(num) : null;
}

function extractFractionColliFromRichLine(line: string): number | null {
  const explicit = extractColliCount(line);
  if (explicit !== null) return explicit;
  const tokens = line.split(/[;,\s|\t]+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const prev = i > 0 ? tokens[i - 1].toLowerCase() : '';
    if (/^(?:data|date|dnia|dn\.?|termin|od|do):?$/.test(prev)) continue;
    const frac = parsePackageFractionToken(tokens[i]);
    if (frac !== null && frac >= 2) return frac;
  }
  return null;
}

function detectSectorInText(line: string, fallback: PackageSector): PackageSector {
  return detectSectorAndStatusInText(line, fallback).sector;
}

function detectStatusInText(line: string, fallback: PackageStatus = PackageStatus.OCZEKIWANIE): PackageStatus {
  return detectSectorAndStatusInText(line, PackageSector.BRAK, fallback).status;
}

export function evaluateBufferItem(
  base: Omit<BufferItem, 'kind' | 'issues' | 'anomalyRequiresConfirm' | 'duplicateSource'>,
  existingDbAwbs: Set<string>,
  seenBufferAwbs: Set<string>,
): BufferItem {
  const issues: string[] = [];
  let hasError = false;
  let hasWarning = false;
  let anomalyRequiresConfirm = false;
  let duplicateSource: 'NONE' | 'DB' | 'BUFFER' = 'NONE';

  const normalizedAwb = base.awb.trim().toUpperCase();
  const parsed = classifySingleToken(normalizedAwb, base.rawLine || normalizedAwb);

  if (!parsed.valid) {
    hasError = true;
    issues.push(parsed.error ?? 'Nieprawidłowy format AWB.');
  } else if (parsed.warning) {
    hasWarning = true;
    anomalyRequiresConfirm = true;
    issues.push(parsed.warning);
  }

  if (base.colliTotal > IMPORT_LIMITS.MAX_ANOMALY_COLLI) {
    hasWarning = true;
    anomalyRequiresConfirm = true;
    issues.push(`Wysoka liczba opakowań (${base.colliTotal} > ${IMPORT_LIMITS.MAX_ANOMALY_COLLI}) — potwierdź ręcznie.`);
  } else if (base.colliTotal < 1 || !Number.isFinite(base.colliTotal)) {
    hasError = true;
    issues.push('Liczba opakowań musi wynosić co najmniej 1.');
  }

  if (base.weightKg > IMPORT_LIMITS.MAX_ANOMALY_WEIGHT_KG) {
    hasWarning = true;
    anomalyRequiresConfirm = true;
    issues.push(`Wysoka waga (${base.weightKg} kg > ${IMPORT_LIMITS.MAX_ANOMALY_WEIGHT_KG} kg) — potwierdź ręcznie.`);
  } else if (base.weightKg < 0 || !Number.isFinite(base.weightKg)) {
    hasError = true;
    issues.push('Waga nie może być ujemna.');
  }

  if (normalizedAwb && !hasError) {
    if (seenBufferAwbs.has(normalizedAwb)) {
      duplicateSource = 'BUFFER';
      issues.push('Duplikat AWB w bieżącym buforze.');
    } else if (existingDbAwbs.has(normalizedAwb)) {
      duplicateSource = 'DB';
      issues.push('Numer AWB już istnieje w bazie paczek.');
    }
    seenBufferAwbs.add(normalizedAwb);
  }

  let kind: BufferItemKind = 'OK';
  if (hasError) kind = 'ERROR';
  else if (duplicateSource !== 'NONE') kind = 'DUPLICATE';
  else if (hasWarning) kind = 'WARNING';

  return {
    ...base,
    awb: normalizedAwb,
    kind,
    issues,
    anomalyRequiresConfirm,
    anomalyConfirmed: anomalyRequiresConfirm ? base.anomalyConfirmed : false,
    duplicateSource,
  };
}

export function reconcileBufferItems(items: BufferItem[], existingDbAwbs: Set<string>): BufferItem[] {
  const seen = new Set<string>();
  return items.map((item) => evaluateBufferItem(item, existingDbAwbs, seen));
}

export function parseBatchLines(
  input: string,
  existingDbAwbs: Set<string>,
  defaultSector: PackageSector = PackageSector.BRAK,
  defaultStatus: PackageStatus = PackageStatus.OCZEKIWANIE,
): BufferItem[] {
  const lines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: BufferItem[] = [];
  const seen = new Set<string>();
  let idx = 0;

  for (const line of lines) {
    // 1. Skrócony format bez słów „kg”/„colli”: AWB;colli;waga | AWB,colli,waga | AWB colli waga | AWB;SEKTOR
    const shorthand = parseDelimitedShorthandLine(line);
    if (shorthand) {
      const tok = classifySingleToken(shorthand.awb, line);
      items.push(
        evaluateBufferItem(
          {
            id: makeBufferId(idx++),
            rawLine: line,
            awb: tok.awb,
            carrier: tok.carrier,
            sector: shorthand.sectorHint ?? defaultSector,
            status: shorthand.statusHint ?? defaultStatus,
            colliTotal: shorthand.colliTotal ?? tok.colliTotal ?? 1,
            weightKg: shorthand.weightKg ?? tok.weightKg ?? 0,
            notes: '',
            anomalyConfirmed: false,
            duplicateAction: 'SKIP',
            createdAt: Date.now(),
          },
          existingDbAwbs,
          seen,
        ),
      );
      continue;
    }

    // Handle multi-AWB line without metadata vs rich line with metadata
    const hasRichMeta = /(?:kg|colli|szt|pcs|sektor|pat[\s_-]?on|b[\s_-]?25|b[\s_-]?10|\bw[\s_-]?c\b|zostaje|magazyn|bufor|wydane|wydano|tel\.?|kom\.?|\+48)/i.test(line);
    if (!hasRichMeta) {
      const tokens = parseAwbInput(line);
      if (tokens.length === 0) {
        const fallbackToken = line.split(/[,;\s|\t]+/)[0] ?? line;
        if (/\d{5,}/.test(fallbackToken)) {
          items.push(
            evaluateBufferItem(
              {
                id: makeBufferId(idx++),
                rawLine: line,
                awb: fallbackToken,
                carrier: PackageCarrier.INNE,
                sector: defaultSector,
                status: defaultStatus,
                colliTotal: 1,
                weightKg: 0,
                notes: '',
                anomalyConfirmed: false,
                duplicateAction: 'SKIP',
                createdAt: Date.now(),
              },
              existingDbAwbs,
              seen,
            ),
          );
        }
        continue;
      }
      for (const tok of tokens) {
        items.push(
          evaluateBufferItem(
            {
              id: makeBufferId(idx++),
              rawLine: line,
              awb: tok.awb,
              carrier: tok.carrier,
              sector: defaultSector,
              status: defaultStatus,
              colliTotal: tok.colliTotal ?? 1,
              weightKg: tok.weightKg ?? 0,
              notes: '',
              anomalyConfirmed: false,
              duplicateAction: 'SKIP',
              createdAt: Date.now(),
            },
            existingDbAwbs,
            seen,
          ),
        );
      }
      continue;
    }

    const tokens = parseAwbInput(line);
    const colli = extractFractionColliFromRichLine(line) ?? 1;
    const weight = extractWeightKg(line) ?? 0;
    const sector = detectSectorInText(line, defaultSector);
    const status = detectStatusInText(line, defaultStatus);

    if (tokens.length === 0) {
      const phoneRejected = /(?:tel\.?|telefon|kom\.?|mob\.?|phone|\+48)/i.test(line);
      const rawCandidate = line.split(/[,;\s|\t]+/).find((t) => /\d{6,}/.test(t)) ?? line.slice(0, 24);
      items.push(
        evaluateBufferItem(
          {
            id: makeBufferId(idx++),
            rawLine: line,
            awb: phoneRejected ? rawCandidate : rawCandidate.replace(/[^\w-]/g, ''),
            carrier: PackageCarrier.INNE,
            sector,
            status,
            colliTotal: colli,
            weightKg: weight,
            notes: phoneRejected ? 'Sprawdź: wykryto numer w kontekście telefonu.' : '',
            anomalyConfirmed: false,
            duplicateAction: 'SKIP',
            createdAt: Date.now(),
          },
          existingDbAwbs,
          seen,
        ),
      );
      continue;
    }

    for (const tok of tokens) {
      items.push(
        evaluateBufferItem(
          {
            id: makeBufferId(idx++),
            rawLine: line,
            awb: tok.awb,
            carrier: tok.carrier,
            sector,
            status,
            colliTotal: tok.colliTotal ?? colli,
            weightKg: tok.weightKg ?? weight,
            notes: '',
            anomalyConfirmed: false,
            duplicateAction: 'SKIP',
            createdAt: Date.now(),
          },
          existingDbAwbs,
          seen,
        ),
      );
    }
  }

  return items;
}

function findColumnIndex(headers: string[], patterns: RegExp[]): number {
  return headers.findIndex((h) => patterns.some((re) => re.test(h)));
}

export function parseStructuredRows(
  rows: string[][],
  existingDbAwbs: Set<string>,
  defaultSector: PackageSector = PackageSector.BRAK,
  defaultStatus: PackageStatus = PackageStatus.OCZEKIWANIE,
): BufferItem[] {
  if (rows.length === 0) return [];

  const firstNormalized = rows[0].map((c) => c.trim().toLowerCase());
  const awbCol = findColumnIndex(firstNormalized, [/\bawb\b/, /tracking/, /list\s*przewoz/, /numer/, /\bnr\b/, /sscc/, /kod/]);
  const hasHeader = awbCol >= 0 || firstNormalized.some((h) => /carrier|przewo|sektor|sector|waga|weight|colli|status|opakow/.test(h));

  const startIdx = hasHeader ? 1 : 0;
  const resolvedAwbCol = awbCol >= 0 ? awbCol : 0;
  const carrierCol = hasHeader ? findColumnIndex(firstNormalized, [/carrier/, /przewo/, /kurier/]) : -1;
  const sectorCol = hasHeader ? findColumnIndex(firstNormalized, [/sector/, /sektor/, /strefa/]) : -1;
  const colliCol = hasHeader ? findColumnIndex(firstNormalized, [/colli/, /opakow/, /paczek/, /paczki/, /\bszt/, /\bpcs/]) : -1;
  const weightCol = hasHeader ? findColumnIndex(firstNormalized, [/weight/, /waga/, /\bkg\b/, /masa/]) : -1;
  const statusCol = hasHeader ? findColumnIndex(firstNormalized, [/status/, /stan/]) : -1;
  const notesCol = hasHeader ? findColumnIndex(firstNormalized, [/note/, /uwag/, /komentarz/, /opis/]) : -1;

  const items: BufferItem[] = [];
  const seen = new Set<string>();

  for (let i = startIdx; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => !c.trim())) continue;

    const rawAwb = (row[resolvedAwbCol] ?? '').trim();
    if (!rawAwb) continue;

    const rawLine = row.join(' ; ');
    const parsed = classifySingleToken(rawAwb, rawLine);
    const carrier = carrierCol >= 0 && row[carrierCol] ? detectCarrier(row[carrierCol], parsed.carrier) : parsed.carrier;
    const sector = sectorCol >= 0 && row[sectorCol] ? detectSector(row[sectorCol], defaultSector) : detectSectorInText(rawLine, defaultSector);
    const status = statusCol >= 0 && row[statusCol] ? detectStatus(row[statusCol]) : detectStatusInText(rawLine, defaultStatus);

    const parsedColli = colliCol >= 0 ? parseColliCell(row[colliCol] ?? '') : null;
    const colliTotal = parsedColli ?? parsed.colliTotal ?? 1;

    const parsedWeight = weightCol >= 0 ? parsePositiveNumber(row[weightCol] ?? '') : null;
    const weightKg = Math.round((parsedWeight ?? parsed.weightKg ?? 0) * 100) / 100;

    const notes = notesCol >= 0 ? (row[notesCol] ?? '').trim() : '';

    items.push(
      evaluateBufferItem(
        {
          id: makeBufferId(i),
          rawLine,
          awb: parsed.awb || rawAwb,
          carrier,
          sector,
          status,
          colliTotal,
          weightKg,
          notes,
          anomalyConfirmed: false,
          duplicateAction: 'SKIP',
          createdAt: Date.now(),
        },
        existingDbAwbs,
        seen,
      ),
    );
  }

  return items;
}

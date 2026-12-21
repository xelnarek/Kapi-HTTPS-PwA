import {
  PackageCarrier,
  PackageSector,
  PackageStatus,
  type PackageRecord,
} from '../../types/packages';
import { classifySingleToken } from '../../utils/awbValidator';
import { normalizeSectorAndStatusHint } from '../../utils/ocrFuzzy';
import { deduplicateBatchEntries, type BatchEntryKind } from './batchDedup';

export const V10_JSON_MAX_BYTES = 10 * 1024 * 1024;
export const V10_JSON_MAX_RECORDS_PER_BUCKET = 5000;

export interface V10InboundItem {
  awb: string;
  colli: number;
  weight: number | null;
  scanned: number;
  status: PackageStatus;
  dest: PackageSector;
  dateIn: number;
}

export interface V10HistoryItem {
  awb: string;
  colli: number;
  weight: number | null;
  dest: PackageSector;
  historyTime: number;
}

export interface V10BackupPayload {
  inbound: V10InboundItem[];
  history: V10HistoryItem[];
}

export interface V10ImportCandidate {
  awb: string;
  carrier: PackageCarrier;
  sector: PackageSector;
  status: PackageStatus;
  colliTotal: number;
  colliScanned: number;
  weightKg: number;
  createdAt: number;
  bucket: 'inbound' | 'history';
  warning?: string;
}

export type V10ImportPreviewResult =
  | { ok: false; error: string }
  | {
      ok: true;
      readyToImport: V10ImportCandidate[];
      okCount: number;
      duplicateCount: number;
      errorCount: number;
      warningCount: number;
      warningsPreview: string[];
      duplicatePreview: string[];
      errorsPreview: string[];
      inboundTotal: number;
      historyTotal: number;
    };

const DANGEROUS_KEYS = ['__proto__', 'constructor', 'prototype'];

function hasDangerousKeysDeep(val: unknown, depth = 0): boolean {
  if (depth > 8 || val === null || typeof val !== 'object') return false;
  if (Array.isArray(val)) {
    return val.some((el) => hasDangerousKeysDeep(el, depth + 1));
  }
  for (const key of Object.keys(val as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.includes(key)) return true;
    if (hasDangerousKeysDeep((val as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

function sanitizeTimestamp(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Math.round(raw);
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

function sanitizeWeight(raw: unknown): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.round(raw * 100) / 100;
  }
  if (typeof raw === 'string') {
    const n = Number(raw.replace(',', '.').trim());
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.round(n * 100) / 100;
  }
  return 0;
}

function sanitizeColli(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(999, Math.round(n));
}

function sanitizeStatus(rawStatus: unknown, destHint: PackageStatus | null): PackageStatus {
  if (rawStatus === PackageStatus.WYDANE) return PackageStatus.WYDANE;
  if (rawStatus === PackageStatus.ZOSTAJE) return PackageStatus.ZOSTAJE;
  if (rawStatus === PackageStatus.OCZEKIWANIE) {
    return destHint === PackageStatus.ZOSTAJE ? PackageStatus.ZOSTAJE : PackageStatus.OCZEKIWANIE;
  }
  if (typeof rawStatus === 'string') {
    const hint = normalizeSectorAndStatusHint(rawStatus).statusHint;
    if (hint) return hint;
  }
  return destHint ?? PackageStatus.OCZEKIWANIE;
}

export function buildV10JsonBackup(
  packages: readonly PackageRecord[],
  opts: { includeDemoOrTest?: boolean } = {},
): V10BackupPayload {
  const includeTest = Boolean(opts.includeDemoOrTest);
  const filtered = packages.filter((p) => includeTest || !p.isDemoOrTest);

  const inbound: V10InboundItem[] = [];
  const history: V10HistoryItem[] = [];

  for (const pkg of filtered) {
    if (pkg.status === PackageStatus.WYDANE) {
      if (history.length >= V10_JSON_MAX_RECORDS_PER_BUCKET) continue;
      history.push({
        awb: pkg.awb,
        colli: Math.max(1, pkg.colliTotal),
        weight: pkg.weightKg > 0 ? pkg.weightKg : null,
        dest: pkg.sector,
        historyTime: pkg.updatedAt || pkg.createdAt,
      });
    } else {
      if (inbound.length >= V10_JSON_MAX_RECORDS_PER_BUCKET) continue;
      inbound.push({
        awb: pkg.awb,
        colli: Math.max(1, pkg.colliTotal),
        weight: pkg.weightKg > 0 ? pkg.weightKg : null,
        scanned: Math.max(0, pkg.colliScanned),
        status: pkg.status,
        dest: pkg.sector,
        dateIn: pkg.createdAt || pkg.updatedAt,
      });
    }
  }

  return { inbound, history };
}

export function stringifyV10JsonBackup(
  packages: readonly PackageRecord[],
  opts: { includeDemoOrTest?: boolean } = {},
): string {
  return JSON.stringify(buildV10JsonBackup(packages, opts), null, 2);
}

export function parseAndPreviewV10Json(
  rawText: string,
  fileSizeBytes: number,
  existingPackages: readonly PackageRecord[],
  now: number = Date.now(),
): V10ImportPreviewResult {
  if (fileSizeBytes > V10_JSON_MAX_BYTES) {
    return { ok: false, error: 'Plik JSON przekracza maksymalny limit 10 MB.' };
  }
  if (!rawText.trim()) {
    return { ok: false, error: 'Wybrany plik JSON jest pusty.' };
  }
  if (/["'](?:__proto__|constructor|prototype)["']\s*:/.test(rawText)) {
    return { ok: false, error: 'Wykryto niedozwoloną strukturę obiektu (__proto__/constructor).' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Niepoprawna składnia pliku JSON.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || hasDangerousKeysDeep(parsed)) {
    return { ok: false, error: 'Nieprawidłowy format główny pliku v10 (wymagany obiekt { inbound, history }).' };
  }

  const root = parsed as Record<string, unknown>;
  if (!Array.isArray(root.inbound) && !Array.isArray(root.history)) {
    return { ok: false, error: 'Brak tablic inbound lub history w pliku migracji v10.' };
  }

  const rawInbound = Array.isArray(root.inbound) ? root.inbound : [];
  const rawHistory = Array.isArray(root.history) ? root.history : [];

  if (rawInbound.length > V10_JSON_MAX_RECORDS_PER_BUCKET || rawHistory.length > V10_JSON_MAX_RECORDS_PER_BUCKET) {
    return {
      ok: false,
      error: `Przekroczono limit ${V10_JSON_MAX_RECORDS_PER_BUCKET} rekordów na sekcję (inbound/history).`,
    };
  }

  let errorCount = 0;
  let warningCount = 0;
  const warningsPreview: string[] = [];
  const errorsPreview: string[] = [];
  const candidates: Array<{ cleanAwb: string; type: BatchEntryKind; payload: V10ImportCandidate }> = [];

  const processEntry = (item: unknown, bucket: 'inbound' | 'history') => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errorCount += 1;
      if (errorsPreview.length < 10) errorsPreview.push('Nieprawidłowy wpis obiektu.');
      return;
    }
    const rec = item as Record<string, unknown>;
    const rawAwb = typeof rec.awb === 'string' ? rec.awb.trim() : '';
    const classified = classifySingleToken(rawAwb, rawAwb);
    if (!classified.valid || !classified.awb) {
      errorCount += 1;
      if (errorsPreview.length < 10) errorsPreview.push(rawAwb || '(pusty AWB)');
      return;
    }

    const rawDest = typeof rec.dest === 'string' ? rec.dest : '';
    const destNorm = normalizeSectorAndStatusHint(rawDest);
    const sector = destNorm.sector ?? PackageSector.BRAK;
    const status =
      bucket === 'history'
        ? PackageStatus.WYDANE
        : sanitizeStatus(rec.status, destNorm.statusHint);

    const colliTotal = sanitizeColli(rec.colli);
    const scannedRaw = typeof rec.scanned === 'number' ? rec.scanned : Number(rec.scanned ?? colliTotal);
    const colliScanned =
      bucket === 'history'
        ? colliTotal
        : Math.max(0, Math.min(colliTotal, Number.isFinite(scannedRaw) ? Math.round(scannedRaw) : 1));

    const weightKg = sanitizeWeight(rec.weight);
    const createdAt = sanitizeTimestamp(bucket === 'history' ? rec.historyTime : rec.dateIn, now);

    if (classified.warning) {
      warningCount += 1;
      if (warningsPreview.length < 10) warningsPreview.push(`${classified.awb}: ${classified.warning}`);
    }

    candidates.push({
      cleanAwb: classified.awb,
      type: bucket === 'inbound' ? 'inbound' : 'sector',
      payload: {
        awb: classified.awb,
        carrier: classified.carrier,
        sector,
        status,
        colliTotal,
        colliScanned,
        weightKg,
        createdAt,
        bucket,
        warning: classified.warning,
      },
    });
  };

  for (const item of rawInbound) processEntry(item, 'inbound');
  for (const item of rawHistory) processEntry(item, 'history');

  const deduped = deduplicateBatchEntries(candidates, { existingPackages });

  return {
    ok: true,
    readyToImport: deduped.accepted.map((a) => a.payload),
    okCount: deduped.accepted.length,
    duplicateCount: deduped.rejectedCount,
    errorCount,
    warningCount,
    warningsPreview,
    duplicatePreview: deduped.skippedAwbsPreview,
    errorsPreview,
    inboundTotal: rawInbound.length,
    historyTotal: rawHistory.length,
  };
}

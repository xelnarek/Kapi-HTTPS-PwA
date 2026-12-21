import { IMPORT_LIMITS, SCHEMA_VERSION } from '../../../config/constants';
import {
  ATYPICAL_STATUSES,
  AtypicalStatus,
  PACKAGE_CARRIERS,
  PACKAGE_SECTORS_LIST_FALLBACK,
  PACKAGE_STATUSES,
  PackageCarrier,
  PackageSector,
  PackageStatus,
  type AtypicalRecord,
  type PackageRecord,
} from './reportEnums';

export type ReportDateRange = 'TODAY' | '7D' | '30D' | 'ALL';

export interface ReportFilters {
  dateRange: ReportDateRange;
  carrier: 'ALL' | PackageCarrier;
  sector: 'ALL' | PackageSector;
  hideTest: boolean;
}

export interface ReportSummary {
  totalEntries: number;
  totalColli: number;
  totalWeightKg: number;
  byStatus: Record<PackageStatus, number>;
  byCarrier: Record<PackageCarrier, number>;
  bySector: Record<PackageSector, number>;
}

export function filterReportPackages(
  packages: PackageRecord[],
  filters: ReportFilters,
  now: number = Date.now(),
): PackageRecord[] {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const cutoff =
    filters.dateRange === 'TODAY'
      ? startOfToday.getTime()
      : filters.dateRange === '7D'
        ? now - 7 * 24 * 60 * 60 * 1000
        : filters.dateRange === '30D'
          ? now - 30 * 24 * 60 * 60 * 1000
          : null;

  return packages.filter((p) => {
    if (filters.hideTest && p.isDemoOrTest) return false;
    if (filters.carrier !== 'ALL' && p.carrier !== filters.carrier) return false;
    if (filters.sector !== 'ALL' && p.sector !== filters.sector) return false;
    if (cutoff !== null && p.updatedAt < cutoff) return false;
    return true;
  });
}

export function computeReportSummary(packages: PackageRecord[]): ReportSummary {
  const byStatus: Record<PackageStatus, number> = {
    [PackageStatus.OCZEKIWANIE]: 0,
    [PackageStatus.ZOSTAJE]: 0,
    [PackageStatus.WYDANE]: 0,
  };
  const byCarrier: Record<PackageCarrier, number> = {
    [PackageCarrier.DHL]: 0,
    [PackageCarrier.FEDEX]: 0,
    [PackageCarrier.DPD]: 0,
    [PackageCarrier.GLS]: 0,
    [PackageCarrier.INPOST]: 0,
    [PackageCarrier.INNE]: 0,
  };
  const bySector: Record<PackageSector, number> = {
    [PackageSector.PATON]: 0,
    [PackageSector.B25]: 0,
    [PackageSector.B10]: 0,
    [PackageSector.WC]: 0,
    [PackageSector.BRAK]: 0,
  };

  let totalColli = 0;
  let totalWeightKg = 0;

  for (const p of packages) {
    byStatus[p.status] += 1;
    byCarrier[p.carrier] += 1;
    bySector[p.sector] += 1;
    totalColli += Math.max(0, Math.round(p.colliTotal || 0));
    totalWeightKg += Math.max(0, p.weightKg || 0);
  }

  return {
    totalEntries: packages.length,
    totalColli,
    totalWeightKg: Math.round(totalWeightKg * 100) / 100,
    byStatus,
    byCarrier,
    bySector,
  };
}

export interface BackupPayload {
  schemaVersion: number;
  exportedAt: number;
  packages: PackageRecord[];
  atypicalRecords: AtypicalRecord[];
}

export function buildSafeJsonBackup(
  packages: PackageRecord[],
  atypicalRecords: AtypicalRecord[],
): string {
  // Strictly export only operational packages & atypical_records — zero PIN, auth, tokens, or syncOutbox.
  const payload: BackupPayload = {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: Date.now(),
    packages: packages.map((p) => ({
      id: p.id,
      awb: p.awb,
      carrier: p.carrier,
      sector: p.sector,
      status: p.status,
      colliTotal: p.colliTotal,
      colliScanned: p.colliScanned,
      weightKg: p.weightKg,
      isMulti: p.isMulti,
      notes: p.notes,
      isDemoOrTest: p.isDemoOrTest,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      serverUpdatedAt: p.serverUpdatedAt,
      createdByUid: p.createdByUid,
      updatedByUid: p.updatedByUid,
      schemaVersion: p.schemaVersion,
    })),
    atypicalRecords: atypicalRecords.map((r) => ({
      id: r.id,
      mrn: r.mrn,
      awb: r.awb,
      sender: r.sender,
      consignee: r.consignee,
      status: r.status,
      deadlineAt: r.deadlineAt,
      colliTotal: r.colliTotal,
      weightKg: r.weightKg,
      notes: r.notes,
      hasLocalPhoto: false,
      localPhotoId: null,
      isDemoOrTest: r.isDemoOrTest,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      serverUpdatedAt: r.serverUpdatedAt,
      updatedByUid: r.updatedByUid,
      schemaVersion: r.schemaVersion,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function containsForbiddenKey(rawJson: string): boolean {
  return /"(?:__proto__|constructor|prototype)"\s*:/.test(rawJson);
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function validatePackageEntry(val: unknown, fallbackUid: string): PackageRecord | null {
  if (!isPlainRecord(val)) return null;
  for (const key of Object.keys(val)) {
    if (FORBIDDEN_KEYS.has(key)) return null;
  }
  const awb = typeof val.awb === 'string' ? val.awb.trim().toUpperCase() : '';
  if (awb.length < 6 || awb.length > 40) return null;
  if (!PACKAGE_CARRIERS.includes(val.carrier as PackageCarrier)) return null;
  if (!PACKAGE_SECTORS_LIST_FALLBACK.includes(val.sector as PackageSector)) return null;
  if (!PACKAGE_STATUSES.includes(val.status as PackageStatus)) return null;
  const colliTotal = Number(val.colliTotal);
  const colliScanned = Number(val.colliScanned ?? colliTotal);
  const weightKg = Number(val.weightKg ?? 0);
  if (!Number.isFinite(colliTotal) || colliTotal < 1 || colliTotal > 999) return null;
  if (!Number.isFinite(colliScanned) || colliScanned < 0 || colliScanned > 999) return null;
  if (!Number.isFinite(weightKg) || weightKg < 0 || weightKg > 50_000) return null;
  const notes = typeof val.notes === 'string' ? val.notes.slice(0, 1000) : '';
  const now = Date.now();
  const id = typeof val.id === 'string' && val.id.length > 0 && val.id.length <= 80
    ? val.id
    : `pkg-imp-${now}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    awb,
    carrier: val.carrier as PackageCarrier,
    sector: val.sector as PackageSector,
    status: val.status as PackageStatus,
    colliTotal: Math.round(colliTotal),
    colliScanned: Math.round(colliScanned),
    weightKg: Math.round(weightKg * 100) / 100,
    isMulti: Boolean(val.isMulti) || colliTotal > 1,
    notes,
    isDemoOrTest: Boolean(val.isDemoOrTest),
    createdAt: typeof val.createdAt === 'number' && Number.isFinite(val.createdAt) ? val.createdAt : now,
    updatedAt: typeof val.updatedAt === 'number' && Number.isFinite(val.updatedAt) ? val.updatedAt : now,
    serverUpdatedAt: null,
    createdByUid: typeof val.createdByUid === 'string' ? val.createdByUid.slice(0, 80) : fallbackUid,
    updatedByUid: fallbackUid,
    schemaVersion: SCHEMA_VERSION,
  };
}

function validateAtypicalEntry(val: unknown, fallbackUid: string): AtypicalRecord | null {
  if (!isPlainRecord(val)) return null;
  for (const key of Object.keys(val)) {
    if (FORBIDDEN_KEYS.has(key)) return null;
  }
  const mrn = typeof val.mrn === 'string' ? val.mrn.trim().toUpperCase() : '';
  if (mrn.length < 6 || mrn.length > 32) return null;
  if (!ATYPICAL_STATUSES.includes(val.status as AtypicalStatus)) return null;
  const sender = typeof val.sender === 'string' ? val.sender.slice(0, 160) : '';
  const consignee = typeof val.consignee === 'string' ? val.consignee.slice(0, 160) : '';
  const colliTotal = Number(val.colliTotal ?? 1);
  const weightKg = Number(val.weightKg ?? 0);
  if (!Number.isFinite(colliTotal) || colliTotal < 1 || colliTotal > 999) return null;
  if (!Number.isFinite(weightKg) || weightKg < 0 || weightKg > 50_000) return null;
  const awb = typeof val.awb === 'string' && val.awb.trim().length > 0 ? val.awb.trim().toUpperCase().slice(0, 40) : undefined;
  const notes = typeof val.notes === 'string' ? val.notes.slice(0, 1000) : '';
  const now = Date.now();
  const id = typeof val.id === 'string' && val.id.length > 0 && val.id.length <= 80
    ? val.id
    : `t1-imp-${now}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    mrn,
    awb,
    sender,
    consignee,
    status: val.status as AtypicalStatus,
    deadlineAt: typeof val.deadlineAt === 'number' && Number.isFinite(val.deadlineAt) ? val.deadlineAt : null,
    colliTotal: Math.round(colliTotal),
    weightKg: Math.round(weightKg * 100) / 100,
    notes,
    hasLocalPhoto: false,
    localPhotoId: null,
    isDemoOrTest: Boolean(val.isDemoOrTest),
    createdAt: typeof val.createdAt === 'number' && Number.isFinite(val.createdAt) ? val.createdAt : now,
    updatedAt: typeof val.updatedAt === 'number' && Number.isFinite(val.updatedAt) ? val.updatedAt : now,
    serverUpdatedAt: null,
    updatedByUid: fallbackUid,
    schemaVersion: SCHEMA_VERSION,
  };
}

export interface BackupPreviewResult {
  ok: true;
  newPackages: PackageRecord[];
  dupPackages: PackageRecord[];
  newAtypical: AtypicalRecord[];
  dupAtypical: AtypicalRecord[];
  rejectedCount: number;
}

export function validateAndPreviewJsonBackup(
  rawJson: string,
  byteSize: number,
  existingPackages: PackageRecord[],
  existingAtypical: AtypicalRecord[],
  fallbackUid: string,
): BackupPreviewResult | { ok: false; error: string } {
  if (byteSize > IMPORT_LIMITS.JSON_BACKUP_MAX_BYTES) {
    return { ok: false, error: 'Plik kopii JSON przekracza limit 5 MB.' };
  }
  if (containsForbiddenKey(rawJson)) {
    return { ok: false, error: 'Odrzucono plik JSON zawierający niedozwolone klucze (__proto__/constructor/prototype).' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Nieprawidłowy format pliku JSON.' };
  }

  if (!isPlainRecord(parsed)) {
    return { ok: false, error: 'Nieprawidłowa struktura główna kopii JSON.' };
  }
  if (parsed.schemaVersion !== SCHEMA_VERSION) {
    return { ok: false, error: `Nieobsługiwana wersja schematu (wymagana: ${SCHEMA_VERSION}).` };
  }

  const rawPackages = Array.isArray(parsed.packages) ? parsed.packages : [];
  const rawAtypical = Array.isArray(parsed.atypicalRecords) ? parsed.atypicalRecords : [];
  if (!Array.isArray(parsed.packages) && !Array.isArray(parsed.atypicalRecords)) {
    return { ok: false, error: 'Plik JSON nie zawiera tablic packages ani atypicalRecords.' };
  }

  const existingAwbs = new Set(existingPackages.map((p) => p.awb.toUpperCase()));
  const existingMrns = new Set(existingAtypical.map((r) => r.mrn.toUpperCase()));

  const newPackages: PackageRecord[] = [];
  const dupPackages: PackageRecord[] = [];
  const newAtypical: AtypicalRecord[] = [];
  const dupAtypical: AtypicalRecord[] = [];
  let rejectedCount = 0;

  for (const item of rawPackages) {
    const valid = validatePackageEntry(item, fallbackUid);
    if (!valid) {
      rejectedCount += 1;
      continue;
    }
    if (existingAwbs.has(valid.awb)) dupPackages.push(valid);
    else newPackages.push(valid);
  }

  for (const item of rawAtypical) {
    const valid = validateAtypicalEntry(item, fallbackUid);
    if (!valid) {
      rejectedCount += 1;
      continue;
    }
    if (existingMrns.has(valid.mrn)) dupAtypical.push(valid);
    else newAtypical.push(valid);
  }

  return { ok: true, newPackages, dupPackages, newAtypical, dupAtypical, rejectedCount };
}

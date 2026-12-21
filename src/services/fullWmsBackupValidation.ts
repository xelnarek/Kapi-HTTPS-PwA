import { SCHEMA_VERSION } from '../config/constants';
import type {
  GateDelivery,
  GateDispatch,
  GateDispatchUnit,
  GateDriver,
  GatePhoto,
  GateUnit,
} from '../types/gate';
import type { AtypicalRecord, AuditLogEntry, PackageRecord } from '../types/packages';

export const FULL_WMS_BACKUP_SCHEMA_VERSION = 2;
export const FULL_WMS_BACKUP_MAX_BYTES = 15 * 1024 * 1024;

export type BackupDomainKey =
  | 'packages'
  | 'atypicalRecords'
  | 'gateDeliveries'
  | 'gateUnits'
  | 'gateDispatches'
  | 'gateDispatchUnits'
  | 'gateDrivers'
  | 'gatePhotos'
  | 'auditLogs';

export const BACKUP_DOMAIN_LABELS: Record<BackupDomainKey, string> = {
  packages: 'Paczki (AWB)',
  atypicalRecords: 'T1 / MRN',
  gateDeliveries: 'Dostawy (Gate)',
  gateUnits: 'Jednostki / Palety',
  gateDispatches: 'Wydania (Gate)',
  gateDispatchUnits: 'Powiązania załadunku',
  gateDrivers: 'Kierowcy (Gate)',
  gatePhotos: 'Zdjęcia (metadane)',
  auditLogs: 'Dziennik audytu',
};

export interface FullWmsDomainsPayload {
  packages: PackageRecord[];
  atypicalRecords: AtypicalRecord[];
  gateDeliveries: GateDelivery[];
  gateUnits: GateUnit[];
  gateDispatches: GateDispatch[];
  gateDispatchUnits: GateDispatchUnit[];
  gateDrivers: GateDriver[];
  gatePhotos: GatePhoto[];
  auditLogs: AuditLogEntry[];
}

export interface BackupDeviceSettings {
  devicePrefs?: Record<string, unknown>;
  hidConfig?: Record<string, unknown>;
  audioTuning?: Record<string, unknown>;
}

export interface FullWmsBackupDocument {
  app: 'KapiKluskaWMS';
  schemaVersion: 2;
  exportedAt: number;
  domains: FullWmsDomainsPayload;
  deviceSettings?: BackupDeviceSettings;
}

export interface DomainPreviewStats {
  newItems: unknown[];
  dupItems: unknown[];
  rejected: number;
}

export interface FullBackupPreviewResult {
  ok: true;
  exportedAt: number;
  stats: Record<BackupDomainKey, DomainPreviewStats>;
  deviceSettings?: BackupDeviceSettings;
  totalNew: number;
  totalDup: number;
  totalRejected: number;
}

export type FullBackupApplySummary = Record<
  BackupDomainKey,
  { added: number; updated: number; skipped: number; rejected: number }
>;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function hasForbiddenBackupKeys(rawJson: string): boolean {
  return /"(?:__proto__|constructor|prototype|pinHash|authToken|refreshToken|accessToken|apiKey|password)"\s*:/.test(
    rawJson,
  );
}

export function isPlainBackupRecord(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  for (const k of Object.keys(v)) {
    if (FORBIDDEN_KEYS.has(k)) return false;
  }
  return true;
}

function str(v: unknown, maxLen: number, fallback = ''): string {
  return typeof v === 'string' ? v.trim().slice(0, maxLen) : fallback;
}

export function numOr(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function sanitizeDomainsForExport(input: FullWmsDomainsPayload): FullWmsDomainsPayload {
  return {
    packages: input.packages.map((p) => ({ ...p, serverUpdatedAt: p.serverUpdatedAt ?? null })),
    atypicalRecords: input.atypicalRecords.map((r) => ({
      ...r,
      hasLocalPhoto: false,
      localPhotoId: null,
      serverUpdatedAt: r.serverUpdatedAt ?? null,
    })),
    gateDeliveries: input.gateDeliveries.map((d) => ({ ...d, serverUpdatedAt: d.serverUpdatedAt ?? null })),
    gateUnits: input.gateUnits.map((u) => ({ ...u, serverUpdatedAt: u.serverUpdatedAt ?? null })),
    gateDispatches: input.gateDispatches.map((d) => ({ ...d, serverUpdatedAt: d.serverUpdatedAt ?? null })),
    gateDispatchUnits: input.gateDispatchUnits.map((du) => ({ ...du })),
    gateDrivers: input.gateDrivers.map((dr) => ({ ...dr, serverUpdatedAt: dr.serverUpdatedAt ?? null })),
    gatePhotos: input.gatePhotos.map((ph) => ({
      id: ph.id,
      deliveryId: ph.deliveryId,
      ownerType: ph.ownerType,
      ownerId: ph.ownerId,
      category: ph.category,
      notes: ph.notes,
      storagePath: ph.storagePath,
      storageUploaded: ph.storageUploaded,
      mimeType: ph.mimeType,
      sizeBytes: ph.sizeBytes,
      syncState: ph.syncState,
      retentionExpiresAt: ph.retentionExpiresAt,
      isDemoOrTest: ph.isDemoOrTest,
      createdAt: ph.createdAt,
      updatedAt: ph.updatedAt,
      serverUpdatedAt: ph.serverUpdatedAt ?? null,
      updatedByUid: ph.updatedByUid,
      schemaVersion: ph.schemaVersion,
    })),
    auditLogs: input.auditLogs.map((l) => ({ ...l })),
  };
}

export function validateBackupDomainRecord(
  domain: BackupDomainKey,
  item: unknown,
): Record<string, unknown> | null {
  if (!isPlainBackupRecord(item)) return null;
  const id = str(item.id, 120);
  if (!id) return null;

  switch (domain) {
    case 'packages': {
      const awb = str(item.awb, 48).toUpperCase();
      if (awb.length < 6) return null;
      return {
        ...item,
        id,
        awb,
        colliTotal: Math.max(1, Math.min(999, Math.round(numOr(item.colliTotal, 1)))),
        colliScanned: Math.max(0, Math.min(999, Math.round(numOr(item.colliScanned, 1)))),
        weightKg: Math.max(0, Math.round(numOr(item.weightKg, 0) * 100) / 100),
        notes: str(item.notes, 1000),
        serverUpdatedAt: null,
        schemaVersion: SCHEMA_VERSION,
      };
    }
    case 'atypicalRecords': {
      const mrn = str(item.mrn, 40).toUpperCase();
      if (mrn.length < 6) return null;
      return {
        ...item,
        id,
        mrn,
        hasLocalPhoto: false,
        localPhotoId: null,
        serverUpdatedAt: null,
        schemaVersion: SCHEMA_VERSION,
      };
    }
    case 'gateDeliveries': {
      const ref = str(item.reference, 80);
      if (!ref) return null;
      return { ...item, id, reference: ref, serverUpdatedAt: null, schemaVersion: SCHEMA_VERSION };
    }
    case 'gateUnits': {
      const unitCode = str(item.unitCode, 80);
      const deliveryId = str(item.deliveryId, 120);
      if (!unitCode || !deliveryId) return null;
      return { ...item, id, unitCode, deliveryId, serverUpdatedAt: null, schemaVersion: SCHEMA_VERSION };
    }
    case 'gateDispatches': {
      const plate = str(item.truckPlate, 32);
      if (!plate) return null;
      return { ...item, id, truckPlate: plate, serverUpdatedAt: null, schemaVersion: SCHEMA_VERSION };
    }
    case 'gateDispatchUnits': {
      if (!str(item.dispatchId, 120) || !str(item.unitId, 120)) return null;
      return { ...item, id };
    }
    case 'gateDrivers': {
      const tractorPlate = str(item.tractorPlate, 32);
      if (!tractorPlate) return null;
      return { ...item, id, tractorPlate, serverUpdatedAt: null, schemaVersion: SCHEMA_VERSION };
    }
    case 'gatePhotos': {
      const storagePath = str(item.storagePath, 256);
      if (!str(item.deliveryId, 120) || storagePath.includes('..')) return null;
      return { ...item, id, storagePath, schemaVersion: SCHEMA_VERSION };
    }
    case 'auditLogs': {
      if (!str(item.action, 64)) return null;
      return { ...item, id };
    }
  }
}

import { kapiDb } from '../db/kapiDb';
import type {
  GateDelivery,
  GateDispatch,
  GateDispatchUnit,
  GateDriver,
  GatePhoto,
  GateUnit,
} from '../types/gate';
import type { AtypicalRecord, AuditLogEntry, PackageRecord } from '../types/packages';
import { loadDevicePrefs, saveDevicePrefs } from '../config/devicePrefs';
import { loadHidConfig, saveHidConfig } from './hidConfig';
import { loadAudioTuningPrefs, saveAudioTuningPrefs } from '../utils/feedbackPrefs';
import {
  BACKUP_DOMAIN_LABELS,
  type BackupDeviceSettings,
  type BackupDomainKey,
  type DomainPreviewStats,
  FULL_WMS_BACKUP_MAX_BYTES,
  FULL_WMS_BACKUP_SCHEMA_VERSION,
  type FullBackupApplySummary,
  type FullBackupPreviewResult,
  type FullWmsBackupDocument,
  type FullWmsDomainsPayload,
  hasForbiddenBackupKeys,
  isPlainBackupRecord,
  numOr,
  sanitizeDomainsForExport,
  validateBackupDomainRecord,
} from './fullWmsBackupValidation';

export {
  BACKUP_DOMAIN_LABELS,
  FULL_WMS_BACKUP_MAX_BYTES,
  FULL_WMS_BACKUP_SCHEMA_VERSION,
  type BackupDeviceSettings,
  type BackupDomainKey,
  type DomainPreviewStats,
  type FullBackupApplySummary,
  type FullBackupPreviewResult,
  type FullWmsBackupDocument,
  type FullWmsDomainsPayload,
};

export function buildFullWmsBackupJson(
  domains: FullWmsDomainsPayload,
  deviceSettings?: BackupDeviceSettings,
): string {
  const doc: FullWmsBackupDocument = {
    app: 'KapiKluskaWMS',
    schemaVersion: FULL_WMS_BACKUP_SCHEMA_VERSION,
    exportedAt: Date.now(),
    domains: sanitizeDomainsForExport(domains),
    ...(deviceSettings ? { deviceSettings } : {}),
  };
  return JSON.stringify(doc, null, 2);
}

async function loadAllDomainsFromDb(): Promise<FullWmsDomainsPayload> {
  const [
    packages,
    atypicalRecords,
    gateDeliveries,
    gateUnits,
    gateDispatches,
    gateDispatchUnits,
    gateDrivers,
    gatePhotos,
    auditLogs,
  ] = await Promise.all([
    kapiDb.packages.toArray(),
    kapiDb.atypicalRecords.toArray(),
    kapiDb.gateDeliveries.toArray(),
    kapiDb.gateUnits.toArray(),
    kapiDb.gateDispatches.toArray(),
    kapiDb.gateDispatchUnits.toArray(),
    kapiDb.gateDrivers.toArray(),
    kapiDb.gatePhotos.toArray(),
    kapiDb.auditLogs.toArray(),
  ]);

  return {
    packages,
    atypicalRecords,
    gateDeliveries,
    gateUnits,
    gateDispatches,
    gateDispatchUnits,
    gateDrivers,
    gatePhotos,
    auditLogs,
  };
}

export async function exportFullWmsBackupFromDb(): Promise<string> {
  const domains = await loadAllDomainsFromDb();
  const deviceSettings: BackupDeviceSettings = {
    devicePrefs: loadDevicePrefs() as unknown as Record<string, unknown>,
    hidConfig: loadHidConfig() as unknown as Record<string, unknown>,
    audioTuning: loadAudioTuningPrefs() as unknown as Record<string, unknown>,
  };
  return buildFullWmsBackupJson(domains, deviceSettings);
}

export function previewFullWmsBackup(
  rawJson: string,
  byteSize: number,
  existing: FullWmsDomainsPayload,
): FullBackupPreviewResult | { ok: false; error: string } {
  if (byteSize > FULL_WMS_BACKUP_MAX_BYTES) {
    return { ok: false, error: 'Plik pełnej kopii WMS przekracza limit 15 MB.' };
  }
  if (hasForbiddenBackupKeys(rawJson)) {
    return { ok: false, error: 'Odrzucono plik JSON: niedozwolone pola systemowe lub poświadczenia.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Nieprawidłowy format pliku JSON.' };
  }
  if (!isPlainBackupRecord(parsed) || parsed.schemaVersion !== FULL_WMS_BACKUP_SCHEMA_VERSION || !isPlainBackupRecord(parsed.domains)) {
    return {
      ok: false,
      error: `Wymagana pełna kopia WMS v${FULL_WMS_BACKUP_SCHEMA_VERSION} z sekcją domains.`,
    };
  }

  const domainsObj = parsed.domains;
  const domainKeys: BackupDomainKey[] = [
    'packages',
    'atypicalRecords',
    'gateDeliveries',
    'gateUnits',
    'gateDispatches',
    'gateDispatchUnits',
    'gateDrivers',
    'gatePhotos',
    'auditLogs',
  ];

  const existingIdsByDomain: Record<BackupDomainKey, Set<string>> = {
    packages: new Set(existing.packages.map((x) => x.id)),
    atypicalRecords: new Set(existing.atypicalRecords.map((x) => x.id)),
    gateDeliveries: new Set(existing.gateDeliveries.map((x) => x.id)),
    gateUnits: new Set(existing.gateUnits.map((x) => x.id)),
    gateDispatches: new Set(existing.gateDispatches.map((x) => x.id)),
    gateDispatchUnits: new Set(existing.gateDispatchUnits.map((x) => x.id)),
    gateDrivers: new Set(existing.gateDrivers.map((x) => x.id)),
    gatePhotos: new Set(existing.gatePhotos.map((x) => x.id)),
    auditLogs: new Set(existing.auditLogs.map((x) => x.id)),
  };

  const stats = {} as Record<BackupDomainKey, DomainPreviewStats>;
  let totalNew = 0;
  let totalDup = 0;
  let totalRejected = 0;

  for (const key of domainKeys) {
    const rawList = domainsObj[key];
    const list = Array.isArray(rawList) ? rawList : [];
    const newItems: unknown[] = [];
    const dupItems: unknown[] = [];
    let rejected = Array.isArray(rawList) || rawList === undefined ? 0 : 1;

    for (const item of list) {
      const valid = validateBackupDomainRecord(key, item);
      if (!valid) {
        rejected += 1;
        continue;
      }
      if (existingIdsByDomain[key].has(String(valid.id))) dupItems.push(valid);
      else newItems.push(valid);
    }

    stats[key] = { newItems, dupItems, rejected };
    totalNew += newItems.length;
    totalDup += dupItems.length;
    totalRejected += rejected;
  }

  let deviceSettings: BackupDeviceSettings | undefined;
  if (isPlainBackupRecord(parsed.deviceSettings)) {
    deviceSettings = {
      ...(isPlainBackupRecord(parsed.deviceSettings.devicePrefs)
        ? { devicePrefs: parsed.deviceSettings.devicePrefs }
        : {}),
      ...(isPlainBackupRecord(parsed.deviceSettings.hidConfig)
        ? { hidConfig: parsed.deviceSettings.hidConfig }
        : {}),
      ...(isPlainBackupRecord(parsed.deviceSettings.audioTuning)
        ? { audioTuning: parsed.deviceSettings.audioTuning }
        : {}),
    };
  }

  return {
    ok: true,
    exportedAt: numOr(parsed.exportedAt, Date.now()),
    stats,
    ...(deviceSettings ? { deviceSettings } : {}),
    totalNew,
    totalDup,
    totalRejected,
  };
}

export async function previewFullWmsBackupFromDb(
  rawJson: string,
  byteSize: number,
): Promise<FullBackupPreviewResult | { ok: false; error: string }> {
  return previewFullWmsBackup(rawJson, byteSize, await loadAllDomainsFromDb());
}

export async function applyFullWmsBackupToDb(
  preview: FullBackupPreviewResult,
  mode: 'MERGE' | 'UPDATE',
): Promise<FullBackupApplySummary> {
  const summary = {} as FullBackupApplySummary;
  const writeDomain = async <T>(
    key: BackupDomainKey,
    putFn: (items: T[]) => Promise<unknown>,
  ) => {
    const s = preview.stats[key];
    const added = s.newItems.length;
    const updated = mode === 'UPDATE' ? s.dupItems.length : 0;
    const skipped = mode === 'MERGE' ? s.dupItems.length : 0;
    const batch = (mode === 'UPDATE' ? [...s.newItems, ...s.dupItems] : s.newItems) as T[];
    if (batch.length > 0) {
      await putFn(batch);
    }
    summary[key] = { added, updated, skipped, rejected: s.rejected };
  };

  await kapiDb.transaction(
    'rw',
    [
      kapiDb.packages,
      kapiDb.atypicalRecords,
      kapiDb.gateDeliveries,
      kapiDb.gateUnits,
      kapiDb.gateDispatches,
      kapiDb.gateDispatchUnits,
      kapiDb.gateDrivers,
      kapiDb.gatePhotos,
      kapiDb.auditLogs,
    ],
    async () => {
      await writeDomain<PackageRecord>('packages', (rows) => kapiDb.packages.bulkPut(rows));
      await writeDomain<AtypicalRecord>('atypicalRecords', (rows) => kapiDb.atypicalRecords.bulkPut(rows));
      await writeDomain<GateDelivery>('gateDeliveries', (rows) => kapiDb.gateDeliveries.bulkPut(rows));
      await writeDomain<GateUnit>('gateUnits', (rows) => kapiDb.gateUnits.bulkPut(rows));
      await writeDomain<GateDispatch>('gateDispatches', (rows) => kapiDb.gateDispatches.bulkPut(rows));
      await writeDomain<GateDispatchUnit>('gateDispatchUnits', (rows) => kapiDb.gateDispatchUnits.bulkPut(rows));
      await writeDomain<GateDriver>('gateDrivers', (rows) => kapiDb.gateDrivers.bulkPut(rows));
      await writeDomain<GatePhoto>('gatePhotos', (rows) => kapiDb.gatePhotos.bulkPut(rows));
      await writeDomain<AuditLogEntry>('auditLogs', (rows) => kapiDb.auditLogs.bulkPut(rows));
    },
  );

  if (preview.deviceSettings?.devicePrefs) {
    saveDevicePrefs(preview.deviceSettings.devicePrefs);
  }
  if (preview.deviceSettings?.hidConfig) {
    saveHidConfig(preview.deviceSettings.hidConfig);
  }
  if (preview.deviceSettings?.audioTuning) {
    saveAudioTuningPrefs(preview.deviceSettings.audioTuning);
  }

  return summary;
}

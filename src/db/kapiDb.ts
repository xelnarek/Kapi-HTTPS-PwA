import Dexie, { type Table } from 'dexie';
import type { AtypicalRecord, AuditLogEntry, PackageRecord } from '../types/packages';
import type {
  GateAuditEntry,
  GateDelivery,
  GateDispatch,
  GateDispatchReopenEntry,
  GateDispatchUnit,
  GateDriver,
  GatePhoto,
  GateUnit,
  PrintQueueItem,
  ZebraConfigRecord,
  ZebraLabelTemplate,
  ZebraPrinterProfile,
} from '../types/gate';
import type { SyncOutboxItem } from '../types/sync';
import type { BufferItem, LocalPhotoRecord } from '../types/t1AndBuffer';

export interface DraftRecord {
  key: string;
  value: string;
  updatedAt: number;
}

export class KapiKluskaDb extends Dexie {
  packages!: Table<PackageRecord, string>;
  auditLogs!: Table<AuditLogEntry, string>;
  gateDeliveries!: Table<GateDelivery, string>;
  gateUnits!: Table<GateUnit, string>;
  gateDispatches!: Table<GateDispatch, string>;
  gatePhotos!: Table<GatePhoto, string>;
  syncOutbox!: Table<SyncOutboxItem, number>;
  drafts!: Table<DraftRecord, string>;
  bufferDrafts!: Table<BufferItem, string>;
  atypicalRecords!: Table<AtypicalRecord, string>;
  localPhotos!: Table<LocalPhotoRecord, string>;
  gateDispatchUnits!: Table<GateDispatchUnit, string>;
  gateDispatchReopenHistory!: Table<GateDispatchReopenEntry, string>;
  gateAudit!: Table<GateAuditEntry, string>;
  printQueue!: Table<PrintQueueItem, string>;
  zebraConfig!: Table<ZebraConfigRecord, string>;
  zebraTemplates!: Table<ZebraLabelTemplate, string>;
  zebraProfiles!: Table<ZebraPrinterProfile, string>;
  gateDrivers!: Table<GateDriver, string>;

  constructor() {
    super('KapiKluskaWmsDb');
    this.version(1).stores({
      packages: 'id, awb, carrier, sector, status, isDemoOrTest, updatedAt',
      auditLogs: 'id, entityType, entityKey, createdAt',
      gateDeliveries: 'id, reference, stage, isDemoOrTest, updatedAt',
      gateUnits: 'id, deliveryId, unitCode, status, isDemoOrTest, updatedAt',
      gateDispatches: 'id, truckPlate, status, isDemoOrTest, updatedAt',
      gatePhotos: 'id, deliveryId, syncState, isDemoOrTest, createdAt',
      syncOutbox: '++id, clientOpId, entityType, entityKey, opType, status, nextRetryAt, createdAt',
      drafts: 'key, updatedAt',
    });
    // Non-destructive Krok 2A migration: keep version(1) intact and only add new stores.
    this.version(2).stores({
      bufferDrafts: 'id, awb, kind, createdAt',
      atypicalRecords: 'id, mrn, awb, status, deadlineAt, isDemoOrTest, updatedAt',
      localPhotos: 'id, ownerType, ownerId, syncStatus, createdAt, retentionExpiresAt',
    });
    // Non-destructive Krok 2B migration: add Zebra print queue, config, and Gate dispatch links/audit.
    this.version(3).stores({
      gateDispatchUnits: 'id, dispatchId, unitId, deliveryId, unitCode, loaded, updatedAt',
      gateDispatchReopenHistory: 'id, dispatchId, actorUid, createdAt',
      gateAudit: 'id, deliveryId, entityId, action, createdAt',
      printQueue: 'id, templateType, targetId, status, createdAt, updatedAt',
      zebraConfig: 'id, updatedAt',
    });
    // Non-destructive Krok 3A migration: add gateDrivers and index new localPhotos metadata fields.
    this.version(4).stores({
      gateDrivers: 'id, tractorPlate, status, retentionExpiresAt, anonymizedAt, isDemoOrTest, updatedAt',
      localPhotos: 'id, ownerType, ownerId, syncStatus, category, storagePath, isDemoOrTest, createdAt, retentionExpiresAt',
    });
    // Non-destructive Krok 5A migration: index CFS direction, bookingRef, location, origin, and driver block state.
    this.version(5).stores({
      gateDeliveries: 'id, reference, stage, direction, bookingRef, isDemoOrTest, updatedAt',
      gateUnits: 'id, deliveryId, unitCode, location, origin, status, isDemoOrTest, updatedAt',
      gateDrivers: 'id, tractorPlate, status, isBlocked, retentionExpiresAt, anonymizedAt, isDemoOrTest, updatedAt',
    });
    // Non-destructive Krok 5B migration: add Zebra Pro label templates and printer profiles.
    this.version(6).stores({
      zebraTemplates: 'id, name, preset, updatedAt',
      zebraProfiles: 'id, name, isDefault, updatedAt',
    });
  }
}

export const kapiDb = new KapiKluskaDb();

export const QUOTA_EXCEEDED_MESSAGE_PL =
  'Brak miejsca w pamięci przeglądarki. Usuń stare zdjęcia lub wyeksportuj dane.';

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; inner?: { name?: string } };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.inner?.name === 'QuotaExceededError'
  );
}

export async function saveDraft(key: string, value: string): Promise<void> {
  try {
    await kapiDb.drafts.put({ key, value, updatedAt: Date.now() });
  } catch {
    try {
      localStorage.setItem(`kapi_draft_${key}`, value);
    } catch {
      // ignore quota error on drafts
    }
  }
}

export async function loadDraft(key: string): Promise<string> {
  try {
    const rec = await kapiDb.drafts.get(key);
    if (rec) return rec.value;
  } catch {
    // fallback to localStorage
  }
  try {
    return localStorage.getItem(`kapi_draft_${key}`) ?? '';
  } catch {
    return '';
  }
}

export async function clearDraft(key: string): Promise<void> {
  try {
    await kapiDb.drafts.delete(key);
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem(`kapi_draft_${key}`);
  } catch {
    // ignore
  }
}

export async function saveLocalPhoto(record: LocalPhotoRecord): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await kapiDb.localPhotos.put({ ...record, syncStatus: 'LOCAL_ONLY' });
    return { ok: true };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      return { ok: false, error: QUOTA_EXCEEDED_MESSAGE_PL };
    }
    return { ok: false, error: 'Nie udało się zapisać zdjęcia lokalnie w pamięci urządzenia.' };
  }
}

export async function getLocalPhoto(photoId: string): Promise<LocalPhotoRecord | undefined> {
  return kapiDb.localPhotos.get(photoId);
}

export async function deleteLocalPhotoById(photoId: string | null | undefined): Promise<void> {
  if (!photoId) return;
  try {
    await kapiDb.localPhotos.delete(photoId);
  } catch {
    // ignore missing photo
  }
}

export async function replaceBufferDrafts(items: BufferItem[]): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await kapiDb.transaction('rw', kapiDb.bufferDrafts, async () => {
      await kapiDb.bufferDrafts.clear();
      if (items.length > 0) await kapiDb.bufferDrafts.bulkPut(items);
    });
    return { ok: true };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      return { ok: false, error: QUOTA_EXCEEDED_MESSAGE_PL };
    }
    return { ok: false, error: 'Nie udało się zapisać szkicu bufora w pamięci lokalnej.' };
  }
}

export async function listZebraTemplates(): Promise<ZebraLabelTemplate[]> {
  return kapiDb.zebraTemplates.orderBy('updatedAt').reverse().toArray();
}

export async function saveZebraTemplate(
  tpl: ZebraLabelTemplate,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await kapiDb.zebraTemplates.put(tpl);
    return { ok: true };
  } catch (err) {
    if (isQuotaExceededError(err)) return { ok: false, error: QUOTA_EXCEEDED_MESSAGE_PL };
    return { ok: false, error: 'Nie udało się zapisać szablonu etykiety.' };
  }
}

export async function deleteZebraTemplate(id: string): Promise<void> {
  await kapiDb.zebraTemplates.delete(id);
}

export async function listZebraProfiles(): Promise<ZebraPrinterProfile[]> {
  return kapiDb.zebraProfiles.orderBy('updatedAt').reverse().toArray();
}

export async function saveZebraProfile(
  profile: ZebraPrinterProfile,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await kapiDb.transaction('rw', kapiDb.zebraProfiles, async () => {
      if (profile.isDefault) {
        const all = await kapiDb.zebraProfiles.toArray();
        for (const p of all) {
          if (p.id !== profile.id && p.isDefault) {
            await kapiDb.zebraProfiles.put({ ...p, isDefault: false });
          }
        }
      }
      await kapiDb.zebraProfiles.put(profile);
    });
    return { ok: true };
  } catch (err) {
    if (isQuotaExceededError(err)) return { ok: false, error: QUOTA_EXCEEDED_MESSAGE_PL };
    return { ok: false, error: 'Nie udało się zapisać profilu drukarki Zebra.' };
  }
}

export async function deleteZebraProfile(id: string): Promise<void> {
  await kapiDb.zebraProfiles.delete(id);
}

import { COLLECTIONS, SCHEMA_VERSION } from '../config/constants';
import { deleteLocalPhotoById, isQuotaExceededError, kapiDb, QUOTA_EXCEEDED_MESSAGE_PL } from '../db/kapiDb';
import { buildSeedT1Records } from '../db/seedT1';
import { syncEngine } from '../sync/syncEngine';
import type { AtypicalRecord, AuditLogEntry } from '../types/packages';
import { SyncOpType } from '../types/sync';
import type { AtypicalUpsertInput } from './repository';

export async function ensureT1Seeded(): Promise<void> {
  const existingCount = await kapiDb.atypicalRecords.count();
  if (existingCount === 0) {
    await kapiDb.atypicalRecords.bulkPut(buildSeedT1Records());
  }
}

export async function buildAndSaveAtypicalRecord(
  input: AtypicalUpsertInput,
  mode: 'MOCK' | 'FIREBASE',
): Promise<AtypicalRecord> {
  const now = Date.now();
  const existing = input.id ? await kapiDb.atypicalRecords.get(input.id) : undefined;
  const record: AtypicalRecord = {
    id: input.id ?? existing?.id ?? `t1-${now}-${Math.random().toString(36).slice(2, 7)}`,
    mrn: input.mrn.trim().toUpperCase(),
    awb: input.awb?.trim().toUpperCase() || undefined,
    groupId: input.groupId?.trim().toUpperCase() || undefined,
    carrierSide: input.carrierSide ?? existing?.carrierSide,
    sender: input.sender.trim(),
    consignee: input.consignee.trim(),
    status: input.status,
    deadlineAt: input.deadlineAt,
    colliTotal: Math.max(1, Math.round(input.colliTotal || 1)),
    weightKg: Math.max(0, Math.round((input.weightKg || 0) * 100) / 100),
    notes: input.notes ?? '',
    hasLocalPhoto: input.hasLocalPhoto,
    localPhotoId: input.localPhotoId,
    isDemoOrTest: input.isDemoOrTest ?? existing?.isDemoOrTest ?? false,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : existing?.serverUpdatedAt ?? null,
    updatedByUid: input.updatedByUid,
    schemaVersion: SCHEMA_VERSION,
  };

  try {
    await kapiDb.atypicalRecords.put(record);
  } catch (err) {
    if (isQuotaExceededError(err)) {
      throw new Error(QUOTA_EXCEEDED_MESSAGE_PL);
    }
    throw err;
  }
  await syncEngine.enqueue(COLLECTIONS.ATYPICAL_RECORDS, record.id, SyncOpType.UPSERT, {
    ...record,
    // Ensure Firestore never receives Base64 or photo blob references beyond metadata.
    localPhotoId: null,
  });
  return record;
}

export async function removeAtypicalRecordAndPhoto(id: string): Promise<AtypicalRecord | undefined> {
  const existing = await kapiDb.atypicalRecords.get(id);
  await kapiDb.atypicalRecords.delete(id);
  if (existing?.localPhotoId) {
    await deleteLocalPhotoById(existing.localPhotoId);
  }
  await syncEngine.enqueue(COLLECTIONS.ATYPICAL_RECORDS, id, SyncOpType.DELETE, { id });
  return existing;
}

export async function appendAuditEntry(
  entityType: string,
  action: string,
  entityKey: string,
  summary: string,
  operatorName: string,
  updatedByUid: string,
): Promise<void> {
  const now = Date.now();
  const entry: AuditLogEntry & { actorUid: string } = {
    id: `aud-${now}-${Math.random().toString(36).slice(2, 6)}`,
    action,
    entityType,
    entityKey,
    summary,
    operatorName,
    updatedByUid,
    actorUid: updatedByUid,
    createdAt: now,
    serverUpdatedAt: now,
  };
  await kapiDb.auditLogs.put(entry);
}

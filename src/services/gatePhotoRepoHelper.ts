import { deleteDoc, doc, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { deleteObject, ref, uploadBytes } from 'firebase/storage';
import { COLLECTIONS, PHOTO_LIMITS, SCHEMA_VERSION } from '../config/constants';
import { getFirebaseBundle } from '../config/firebase';
import type { UserRole } from '../config/roles';
import { isQuotaExceededError, kapiDb, QUOTA_EXCEEDED_MESSAGE_PL } from '../db/kapiDb';
import {
  buildSafePhotoStoragePath,
  canDeletePhotoRole,
  canUploadPhotoToCloud,
  computeAtypicalPhotoLink,
  shouldRunStorageUploadStep,
  validateCompressedPhotoBlob,
} from '../features/global/photos/photoStorageContract';
import { GatePhotoSyncState, type GatePhoto, type GatePhotoCategory } from '../types/gate';
import type { LocalPhotoOwnerType, LocalPhotoRecord } from '../types/t1AndBuffer';
import { appendGateAudit, type GateMutationResult } from './gateRepoHelper';

const RETENTION_MS = PHOTO_LIMITS.RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface AddPhotoInput {
  ownerType: LocalPhotoOwnerType;
  ownerId: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  category: GatePhotoCategory;
  notes?: string;
  isDemoOrTest?: boolean;
  actorUid: string;
}

async function syncAtypicalPhotoPointer(recordId: string, actorUid: string): Promise<void> {
  const rec = await kapiDb.atypicalRecords.get(recordId);
  if (!rec) return;
  const remaining = await kapiDb.localPhotos
    .where('ownerId')
    .equals(recordId)
    .filter((p) => p.ownerType === 'ATYPICAL_T1')
    .toArray();
  const link = computeAtypicalPhotoLink(remaining);
  await kapiDb.atypicalRecords.put({
    ...rec,
    hasLocalPhoto: link.hasLocalPhoto,
    localPhotoId: link.localPhotoId,
    updatedAt: Date.now(),
    updatedByUid: actorUid,
  });
}

export async function addLocalPhotoOp(
  input: AddPhotoInput,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult<LocalPhotoRecord>> {
  const check = validateCompressedPhotoBlob({ mimeType: input.mimeType, sizeBytes: input.sizeBytes });
  if (!check.ok) return { ok: false, error: check.error };

  const now = Date.now();
  const photoId = `ph-${now}-${Math.random().toString(36).slice(2, 6)}`;
  const pathRes = buildSafePhotoStoragePath(input.ownerType, input.ownerId, photoId);
  if (!pathRes.ok) return { ok: false, error: pathRes.error };

  const isDemo = Boolean(input.isDemoOrTest);
  const record: LocalPhotoRecord = {
    id: photoId,
    ownerType: input.ownerType,
    ownerId: input.ownerId,
    blob: input.blob,
    mimeType: 'image/jpeg',
    sizeBytes: input.sizeBytes,
    syncStatus: mode === 'MOCK' || isDemo ? 'LOCAL_ONLY' : 'PENDING',
    storagePath: pathRes.path,
    storageUploaded: false,
    category: input.category,
    notes: (input.notes ?? '').trim(),
    isDemoOrTest: isDemo,
    lastError: null,
    createdAt: now,
    updatedAt: now,
    retentionExpiresAt: now + RETENTION_MS,
  };

  try {
    await kapiDb.localPhotos.put(record);
  } catch (err) {
    return {
      ok: false,
      error: isQuotaExceededError(err) ? QUOTA_EXCEEDED_MESSAGE_PL : 'Nie udało się zapisać zdjęcia w pamięci urządzenia.',
    };
  }

  if (input.ownerType === 'ATYPICAL_T1') {
    await syncAtypicalPhotoPointer(input.ownerId, input.actorUid);
  }

  if (mode === 'FIREBASE' && canUploadPhotoToCloud(record)) {
    void uploadOrRetryPhotoLive(record.id, input.actorUid);
  }

  return { ok: true, data: record };
}

/**
 * Bezpieczny 2-krokowy upload:
 * 1) Storage upload -> po ACK zapisuje storageUploaded = true + storagePath
 * 2) Zapis metadanych Firestore -> SYNCED wyłącznie po ACK
 * Przy retry po błędzie kroku 2 NIE powtarza uploadu Storage (brak 403 przy allow update: if false).
 */
export async function uploadOrRetryPhotoLive(
  photoId: string,
  actorUid: string,
): Promise<GateMutationResult<LocalPhotoRecord>> {
  const local = await kapiDb.localPhotos.get(photoId);
  if (!local) return { ok: false, error: 'Nie znaleziono lokalnego zdjęcia.' };
  if (!canUploadPhotoToCloud(local)) {
    return { ok: false, error: 'Zdjęcia testowe nie są wysyłane do chmury.' };
  }
  const bundle = getFirebaseBundle();
  if (!bundle || !bundle.auth.currentUser) {
    await kapiDb.localPhotos.put({ ...local, syncStatus: 'PENDING', lastError: 'Brak aktywnej sesji Firebase.', updatedAt: Date.now() });
    return { ok: false, error: 'Brak aktywnej sesji — zdjęcie czeka w kolejce.' };
  }

  const pathRes = local.storagePath
    ? { ok: true as const, path: local.storagePath }
    : buildSafePhotoStoragePath(local.ownerType, local.ownerId, local.id);
  if (!pathRes.ok) return { ok: false, error: pathRes.error };

  let working: LocalPhotoRecord = { ...local, storagePath: pathRes.path };

  if (shouldRunStorageUploadStep(working)) {
    try {
      await uploadBytes(ref(bundle.storage, pathRes.path), working.blob, {
        contentType: 'image/jpeg',
      });
      working = { ...working, storageUploaded: true, lastError: null, updatedAt: Date.now() };
      await kapiDb.localPhotos.put(working);
    } catch {
      const errRec: LocalPhotoRecord = {
        ...working,
        syncStatus: 'ERROR',
        lastError: 'Błąd wysyłki pliku do Storage — sprawdź połączenie i spróbuj ponownie.',
        updatedAt: Date.now(),
      };
      await kapiDb.localPhotos.put(errRec);
      return { ok: false, error: errRec.lastError ?? 'Błąd wysyłki do Storage.' };
    }
  }

  try {
    const meta: GatePhoto = {
      id: working.id,
      deliveryId: working.ownerId,
      ownerType: working.ownerType,
      ownerId: working.ownerId,
      category: working.category,
      notes: working.notes ?? '',
      storagePath: pathRes.path,
      storageUploaded: true,
      mimeType: 'image/jpeg',
      sizeBytes: working.sizeBytes,
      syncState: GatePhotoSyncState.SYNCED,
      retentionExpiresAt: working.retentionExpiresAt,
      isDemoOrTest: false,
      createdAt: working.createdAt,
      updatedAt: Date.now(),
      serverUpdatedAt: null,
      updatedByUid: actorUid,
      schemaVersion: SCHEMA_VERSION,
    };
    await setDoc(doc(bundle.db, COLLECTIONS.GATE_PHOTOS, meta.id), {
      ...meta,
      retentionExpiresAt: Timestamp.fromMillis(working.retentionExpiresAt),
      updatedByUid: bundle.auth.currentUser.uid,
      serverUpdatedAt: serverTimestamp(),
    });
    await kapiDb.gatePhotos.put({ ...meta, serverUpdatedAt: Date.now() });
    const synced: LocalPhotoRecord = { ...working, syncStatus: 'SYNCED', lastError: null, updatedAt: Date.now() };
    await kapiDb.localPhotos.put(synced);
    return { ok: true, data: synced };
  } catch {
    const errRec: LocalPhotoRecord = {
      ...working,
      syncStatus: 'ERROR',
      lastError: 'Plik zapisany w Storage, ale zapis metadanych nie powiódł się — ponów (bez ponownego uploadu pliku).',
      updatedAt: Date.now(),
    };
    await kapiDb.localPhotos.put(errRec);
    return { ok: false, error: errRec.lastError ?? 'Błąd zapisu metadanych.' };
  }
}

export async function deletePhotoOp(
  photoId: string,
  actorUid: string,
  userRole: UserRole,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult> {
  if (!canDeletePhotoRole(userRole)) {
    return { ok: false, error: 'Usuwanie zdjęć wymaga uprawnień Kierownika lub Administratora.' };
  }
  const local = await kapiDb.localPhotos.get(photoId);
  const remote = await kapiDb.gatePhotos.get(photoId);
  const storagePath = local?.storagePath ?? remote?.storagePath;
  const ownerType = local?.ownerType ?? remote?.ownerType ?? 'GATE_DELIVERY';
  const ownerId = local?.ownerId ?? remote?.ownerId ?? remote?.deliveryId ?? '';

  if (mode === 'FIREBASE') {
    const bundle = getFirebaseBundle();
    if (bundle) {
      await deleteDoc(doc(bundle.db, COLLECTIONS.GATE_PHOTOS, photoId)).catch(() => undefined);
      if (storagePath) {
        await deleteObject(ref(bundle.storage, storagePath)).catch((err: { code?: string }) => {
          if (err?.code === 'storage/object-not-found') return;
        });
      }
    }
  }

  await kapiDb.gatePhotos.delete(photoId);
  await kapiDb.localPhotos.delete(photoId);

  if (ownerType === 'ATYPICAL_T1' && ownerId) {
    await syncAtypicalPhotoPointer(ownerId, actorUid);
  }
  await appendGateAudit(ownerId || photoId, 'DELETE_PHOTO', `Kartoteka [${photoId}] · usunięcie zdjęcia`, actorUid, photoId, mode);
  return { ok: true };
}

export async function purgeExpiredLocalPhotosOp(
  actorUid: string,
  userRole: UserRole,
  mode: 'MOCK' | 'FIREBASE',
): Promise<GateMutationResult<number>> {
  if (!canDeletePhotoRole(userRole)) {
    return { ok: false, error: 'Czyszczenie przeterminowanych zdjęć wymaga roli Kierownika lub Administratora.' };
  }
  const now = Date.now();
  const expired = await kapiDb.localPhotos.filter((p) => p.retentionExpiresAt <= now).toArray();
  for (const p of expired) {
    await deletePhotoOp(p.id, actorUid, userRole, mode);
  }
  return { ok: true, data: expired.length };
}

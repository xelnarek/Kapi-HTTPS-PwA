import { PHOTO_LIMITS, STORAGE_PATHS } from '../../../config/constants';
import { UserRole } from '../../../config/roles';
import type { GatePhotoCategory } from '../../../types/gate';
import type { LocalPhotoOwnerType, LocalPhotoRecord } from '../../../types/t1AndBuffer';

export const STORAGE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
export const MAX_PHOTO_INPUT_BYTES = 10 * 1024 * 1024;
export const MAX_PHOTO_COMPRESSED_BYTES = PHOTO_LIMITS.MAX_BYTES; // 5 MiB

export const PHOTO_CATEGORY_LABELS: Record<GatePhotoCategory, string> = {
  STAN_PRZYJECIA: 'Stan przyjęcia',
  USZKODZENIE: 'Uszkodzenie',
  PLOMBA: 'Plomba',
  DOKUMENT: 'Dokument',
  ZALADUNEK: 'Załadunek',
};

export const PHOTO_OWNER_LABELS: Record<LocalPhotoOwnerType, string> = {
  GATE_DELIVERY: 'Dostawa / paleta',
  GATE_DISPATCH: 'Wydanie',
  ATYPICAL_T1: 'T1 / MRN',
};

export function isValidStorageId(id: string): boolean {
  if (!id || id.includes('..') || id.includes('/') || id.includes('\\')) return false;
  return STORAGE_ID_RE.test(id);
}

/**
 * Buduje bezpieczną ścieżkę Storage dla 3 typów właścicieli zdjęć.
 * Odrzuca ".." oraz nieprawidłowe znaki spoza ^[A-Za-z0-9_-]{1,128}$.
 */
export function buildSafePhotoStoragePath(
  ownerType: LocalPhotoOwnerType,
  ownerId: string,
  photoId: string,
): { ok: true; path: string } | { ok: false; error: string } {
  if (!isValidStorageId(ownerId)) {
    return { ok: false, error: 'Nieprawidłowy identyfikator powiązanego rekordu (niedozwolone znaki w ścieżce).' };
  }
  if (!isValidStorageId(photoId)) {
    return { ok: false, error: 'Nieprawidłowy identyfikator zdjęcia (niedozwolone znaki w ścieżce).' };
  }
  if (ownerType === 'GATE_DELIVERY') {
    return { ok: true, path: STORAGE_PATHS.gatePhoto(ownerId, photoId) };
  }
  if (ownerType === 'GATE_DISPATCH') {
    return { ok: true, path: STORAGE_PATHS.gateDispatchPhoto(ownerId, photoId) };
  }
  return { ok: true, path: STORAGE_PATHS.atypicalPhoto(ownerId, photoId) };
}

export function validateIncomingPhotoFile(file: {
  type: string;
  size: number;
}): { ok: boolean; error?: string } {
  if (!file.type.startsWith('image/')) {
    return { ok: false, error: 'Dozwolone są wyłącznie pliki graficzne.' };
  }
  if (file.size <= 0) {
    return { ok: false, error: 'Wybrany plik obrazu jest pusty.' };
  }
  if (file.size > MAX_PHOTO_INPUT_BYTES) {
    return { ok: false, error: 'Plik przekracza limit 10 MB przed kompresją.' };
  }
  return { ok: true };
}

export function validateCompressedPhotoBlob(result: {
  mimeType: string;
  sizeBytes: number;
}): { ok: boolean; error?: string } {
  if (result.mimeType !== 'image/jpeg') {
    return { ok: false, error: 'Skompresowane zdjęcie musi mieć format image/jpeg.' };
  }
  if (result.sizeBytes <= 0 || result.sizeBytes > MAX_PHOTO_COMPRESSED_BYTES) {
    return { ok: false, error: 'Zdjęcie po kompresji przekracza limit 5 MiB.' };
  }
  return { ok: true };
}

export function canDeletePhotoRole(role: UserRole): boolean {
  return role === UserRole.ADMIN || role === UserRole.MANAGER;
}

/**
 * Zwraca true, jeśli zdjęcie powinno przejść przez krok 1 (upload do Storage).
 * Gdy storageUploaded === true (np. padł krok 2 Firestore), retry POMIJA upload Storage,
 * aby uniknąć błędu 403 przy regule allow update: if false.
 */
export function shouldRunStorageUploadStep(photo: Pick<LocalPhotoRecord, 'storageUploaded' | 'isDemoOrTest'>): boolean {
  if (photo.isDemoOrTest) return false;
  return !photo.storageUploaded;
}

export function canUploadPhotoToCloud(photo: Pick<LocalPhotoRecord, 'isDemoOrTest'>): boolean {
  return !photo.isDemoOrTest;
}

/**
 * Wylicza nowy stan powiązania zdjęcia na rekordzie T1/MRN po dodaniu/usunięciu.
 */
export function computeAtypicalPhotoLink(
  remainingPhotosForRecord: ReadonlyArray<{ id: string; createdAt: number }>,
): { hasLocalPhoto: boolean; localPhotoId: string | null } {
  if (remainingPhotosForRecord.length === 0) {
    return { hasLocalPhoto: false, localPhotoId: null };
  }
  const sorted = [...remainingPhotosForRecord].sort((a, b) => b.createdAt - a.createdAt);
  return { hasLocalPhoto: true, localPhotoId: sorted[0].id };
}

export function countDeduplicatedPhotos(
  remotePhotos: ReadonlyArray<{ id: string; isDemoOrTest?: boolean }>,
  localPhotos: ReadonlyArray<{ id: string; isDemoOrTest?: boolean }>,
  excludeDemo = true,
): number {
  const ids = new Set<string>();
  for (const p of remotePhotos) {
    if (excludeDemo && p.isDemoOrTest) continue;
    ids.add(p.id);
  }
  for (const lp of localPhotos) {
    if (excludeDemo && lp.isDemoOrTest) continue;
    ids.add(lp.id);
  }
  return ids.size;
}

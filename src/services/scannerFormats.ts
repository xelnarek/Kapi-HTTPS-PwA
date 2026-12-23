import type { BarcodeFormat, DecodeHintType } from '@zxing/library';

export const DESIRED_NATIVE_FORMATS = [
  'code_128',
  'code_39',
  'code_93',
  'codabar',
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'itf',
  'qr_code',
  'data_matrix',
  'pdf417',
  'aztec',
] as const;

// Wartości zgodne z @zxing/library BarcodeFormat (unikają błędów importu CJS w Node ESM)
export const ZXING_POSSIBLE_FORMATS: readonly BarcodeFormat[] = [
  4, // CODE_128
  2, // CODE_39
  3, // CODE_93
  1, // CODABAR
  7, // EAN_13
  6, // EAN_8
  14, // UPC_A
  15, // UPC_E
  8, // ITF
  11, // QR_CODE
  5, // DATA_MATRIX
  10, // PDF_417
  0, // AZTEC
] as BarcodeFormat[];

export function createZxingHints(): Map<DecodeHintType, unknown> {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(2 as DecodeHintType, [...ZXING_POSSIBLE_FORMATS]); // POSSIBLE_FORMATS
  hints.set(3 as DecodeHintType, true); // TRY_HARDER
  return hints;
}

export function clampCooldownMs(ms: number, mode: 'single' | 'continuous' = 'single'): number {
  if (!Number.isFinite(ms)) return mode === 'single' ? 2500 : 500;
  if (mode === 'continuous') {
    return Math.max(500, Math.min(5000, Math.round(ms)));
  }
  return Math.max(2500, Math.min(5000, Math.round(ms)));
}

export interface RoiCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Oblicza rzeczywisty prostokąt ROI (78% szerokości × 36% wysokości na środku kadru),
 * odpowiadający wizualnej ramce celownika w CameraModal.
 */
export function computeRoiCropRect(frameWidth: number, frameHeight: number): RoiCropRect {
  const safeW = Math.max(1, Math.round(frameWidth));
  const safeH = Math.max(1, Math.round(frameHeight));
  const sw = Math.max(1, Math.round(safeW * 0.78));
  const sh = Math.max(1, Math.round(safeH * 0.36));
  const sx = Math.max(0, Math.floor((safeW - sw) / 2));
  const sy = Math.max(0, Math.floor((safeH - sh) / 2));
  return { sx, sy, sw, sh };
}

/**
 * Per-code deduplikacja czasowa: nowy, inny kod NIE jest blokowany przez cooldown poprzedniego kodu.
 */
export function shouldAcceptPerCodeScan(
  lastScanByCode: Map<string, number>,
  code: string,
  nowMs: number,
  cooldownMs: number,
): boolean {
  const key = code.trim().toUpperCase();
  if (!key) return false;
  const prev = lastScanByCode.get(key);
  if (typeof prev === 'number' && nowMs - prev < cooldownMs) {
    return false;
  }
  for (const [k, ts] of lastScanByCode.entries()) {
    if (nowMs - ts > Math.max(10_000, cooldownMs * 2)) {
      lastScanByCode.delete(k);
    }
  }
  lastScanByCode.set(key, nowMs);
  return true;
}

export function classifyCameraError(err: unknown): string {
  const name = (err as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Brak zgody na dostęp do kamery. Odblokuj uprawnienia kamery w ustawieniach przeglądarki.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Nie wykryto sprawnego aparatu w tym urządzeniu.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Aparat jest zajęty przez inną aplikację lub zablokowany sprzętowo.';
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return 'Kamera nie obsługuje wybranej rozdzielczości — przełącz tryb na 720p.';
  }
  if (name === 'SecurityError') {
    return 'Dostęp do kamery wymaga bezpiecznego kontekstu HTTPS.';
  }
  return 'Nie udało się uruchomić kamery. Możesz wpisać lub wkleić AWB ręcznie.';
}


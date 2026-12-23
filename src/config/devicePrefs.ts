export type CameraResolution = '720p' | '1080p';
export type CameraScanMode = 'single' | 'continuous';
export type AudioMode = 'AUTO' | 'OFFLINE' | 'MUTED';

export interface DevicePrefs {
  scannerCooldownSec: number;
  cameraResolution: CameraResolution;
  cameraMode: CameraScanMode;
  hidEnabled: boolean;
  audioMode: AudioMode;
  selectedVoiceURI?: string;
  speakSector: boolean;
  speakCarrier: boolean;
  speakWarnings: boolean;
}

export const DEVICE_PREFS_STORAGE_KEY = 'kapi_device_prefs_v1';

export const DEFAULT_DEVICE_PREFS: DevicePrefs = {
  scannerCooldownSec: 2,
  cameraResolution: '720p',
  cameraMode: 'continuous',
  hidEnabled: false,
  audioMode: 'AUTO',
  selectedVoiceURI: '',
  speakSector: true,
  speakCarrier: true,
  speakWarnings: true,
};

type PrefsListener = (prefs: DevicePrefs) => void;
const listeners = new Set<PrefsListener>();

export function clampScannerCooldownSec(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_DEVICE_PREFS.scannerCooldownSec;
  return Math.min(5, Math.max(1, Math.round(num)));
}

export function sanitizeDevicePrefs(raw: unknown): DevicePrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_DEVICE_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  const cameraResolution: CameraResolution = obj.cameraResolution === '1080p' ? '1080p' : '720p';
  const cameraMode: CameraScanMode = obj.cameraMode === 'single' ? 'single' : 'continuous';
  const audioMode: AudioMode =
    obj.audioMode === 'OFFLINE' || obj.audioMode === 'MUTED' ? obj.audioMode : 'AUTO';
  const selectedVoiceURI = typeof obj.selectedVoiceURI === 'string' ? obj.selectedVoiceURI : '';
  const speakSector = typeof obj.speakSector === 'boolean' ? obj.speakSector : true;
  const speakCarrier = typeof obj.speakCarrier === 'boolean' ? obj.speakCarrier : true;
  const speakWarnings = typeof obj.speakWarnings === 'boolean' ? obj.speakWarnings : true;

  return {
    scannerCooldownSec: clampScannerCooldownSec(obj.scannerCooldownSec),
    cameraResolution,
    cameraMode,
    hidEnabled: typeof obj.hidEnabled === 'boolean' ? obj.hidEnabled : DEFAULT_DEVICE_PREFS.hidEnabled,
    audioMode,
    selectedVoiceURI,
    speakSector,
    speakCarrier,
    speakWarnings,
  };
}

export function loadDevicePrefs(): DevicePrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_DEVICE_PREFS };
  try {
    const raw = window.localStorage.getItem(DEVICE_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DEVICE_PREFS };
    const parsed: unknown = JSON.parse(raw);
    return sanitizeDevicePrefs(parsed);
  } catch {
    return { ...DEFAULT_DEVICE_PREFS };
  }
}

export function saveDevicePrefs(patch: Partial<DevicePrefs>): DevicePrefs {
  const current = loadDevicePrefs();
  const next = sanitizeDevicePrefs({ ...current, ...patch });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(DEVICE_PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota / private mode errors safely
    }
  }
  for (const listener of listeners) {
    listener(next);
  }
  return next;
}

export function subscribeDevicePrefs(listener: PrefsListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const CAMERA_ROI_KEY = 'kapi_camera_roi_v1';

export function loadCameraRoiEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = window.localStorage.getItem(CAMERA_ROI_KEY);
    return val === null ? true : val === '1';
  } catch {
    return true;
  }
}

export function saveCameraRoiEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CAMERA_ROI_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}


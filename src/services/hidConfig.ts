export type HidReaderProfileId =
  | 'GENERIC_USB'
  | 'ZEBRA_HID'
  | 'HONEYWELL_HID'
  | 'BLUETOOTH_HID';

export type HidSuffixMode = 'ENTER' | 'TAB' | 'CR' | 'LF' | 'CRLF' | 'CUSTOM';

export interface HidScannerConfig {
  profile: HidReaderProfileId;
  prefixEnabled: boolean;
  prefix: string;
  suffixEnabled: boolean;
  suffix: string;
  suffixMode: HidSuffixMode;
  stripAimIdentifier: boolean;
  interCharTimeoutMs: number;
  maxAvgMs: number;
  minLength: number;
  duplicateWindowMs: number;
}

export interface HidProfilePreset {
  id: HidReaderProfileId;
  label: string;
  description: string;
  defaults: Omit<HidScannerConfig, 'profile'>;
}

export const HID_CONFIG_STORAGE_KEY = 'kapi_hid_config_v1';

export const HID_READER_PROFILES: Record<HidReaderProfileId, HidProfilePreset> = {
  GENERIC_USB: {
    id: 'GENERIC_USB',
    label: 'Uniwersalny USB HID',
    description: 'Standardowy czytnik 1D/2D kończący skan klawiszem Enter.',
    defaults: {
      prefixEnabled: false,
      prefix: '',
      suffixEnabled: false,
      suffix: '',
      suffixMode: 'ENTER',
      stripAimIdentifier: true,
      interCharTimeoutMs: 65,
      maxAvgMs: 50,
      minLength: 6,
      duplicateWindowMs: 1200,
    },
  },
  ZEBRA_HID: {
    id: 'ZEBRA_HID',
    label: 'Zebra DS2208 / DS3678',
    description: 'Szybki tryb USB/Bluetooth Zebra z obsługą AIM ]C1/]d2 i CRLF.',
    defaults: {
      prefixEnabled: false,
      prefix: '',
      suffixEnabled: false,
      suffix: '',
      suffixMode: 'CRLF',
      stripAimIdentifier: true,
      interCharTimeoutMs: 45,
      maxAvgMs: 35,
      minLength: 6,
      duplicateWindowMs: 1500,
    },
  },
  HONEYWELL_HID: {
    id: 'HONEYWELL_HID',
    label: 'Honeywell Voyager / Granit',
    description: 'Obsługa prefiksów AIM i końcówki CR/Enter dla kolektorów przemysłowych.',
    defaults: {
      prefixEnabled: false,
      prefix: '',
      suffixEnabled: false,
      suffix: '',
      suffixMode: 'CR',
      stripAimIdentifier: true,
      interCharTimeoutMs: 55,
      maxAvgMs: 45,
      minLength: 6,
      duplicateWindowMs: 1200,
    },
  },
  BLUETOOTH_HID: {
    id: 'BLUETOOTH_HID',
    label: 'Czytnik Bluetooth SPP/HID',
    description: 'Wydłużony limit opóźnienia znaków (95 ms) dla stabilnego BT na telefonie.',
    defaults: {
      prefixEnabled: false,
      prefix: '',
      suffixEnabled: false,
      suffix: '',
      suffixMode: 'ENTER',
      stripAimIdentifier: true,
      interCharTimeoutMs: 95,
      maxAvgMs: 75,
      minLength: 6,
      duplicateWindowMs: 1800,
    },
  },
};

export const DEFAULT_HID_CONFIG: HidScannerConfig = {
  profile: 'GENERIC_USB',
  ...HID_READER_PROFILES.GENERIC_USB.defaults,
};

const AIM_SYMBOLOGY_MAP: Record<string, string> = {
  C: 'Code 128 / GS1-128',
  A: 'Code 39',
  E: 'EAN/UPC',
  F: 'Codabar',
  G: 'Code 93',
  I: 'ITF-14 / Interleaved 2 of 5',
  Q: 'QR Code',
  d: 'DataMatrix',
  L: 'PDF417',
  z: 'Aztec',
};

const AIM_PREFIX_RE = /^(\][A-Za-z][0-9A-Za-z])(.*)$/s;

export interface ParsedHidScan {
  raw: string;
  normalized: string;
  aimIdentifier: string | null;
  symbologyHint: string | null;
  trimmedPrefix: string | null;
  trimmedSuffix: string | null;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function sanitizeHidConfig(raw: unknown): HidScannerConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_HID_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const profile: HidReaderProfileId =
    obj.profile === 'ZEBRA_HID' ||
    obj.profile === 'HONEYWELL_HID' ||
    obj.profile === 'BLUETOOTH_HID'
      ? obj.profile
      : 'GENERIC_USB';
  const suffixMode: HidSuffixMode =
    obj.suffixMode === 'TAB' ||
    obj.suffixMode === 'CR' ||
    obj.suffixMode === 'LF' ||
    obj.suffixMode === 'CRLF' ||
    obj.suffixMode === 'CUSTOM'
      ? obj.suffixMode
      : 'ENTER';

  return {
    profile,
    prefixEnabled: Boolean(obj.prefixEnabled),
    prefix: typeof obj.prefix === 'string' ? obj.prefix.slice(0, 24) : '',
    suffixEnabled: Boolean(obj.suffixEnabled),
    suffix: typeof obj.suffix === 'string' ? obj.suffix.slice(0, 24) : '',
    suffixMode,
    stripAimIdentifier: typeof obj.stripAimIdentifier === 'boolean' ? obj.stripAimIdentifier : true,
    interCharTimeoutMs: clampInt(obj.interCharTimeoutMs, 20, 150, DEFAULT_HID_CONFIG.interCharTimeoutMs),
    maxAvgMs: clampInt(obj.maxAvgMs, 15, 120, DEFAULT_HID_CONFIG.maxAvgMs),
    minLength: clampInt(obj.minLength, 4, 16, DEFAULT_HID_CONFIG.minLength),
    duplicateWindowMs: clampInt(obj.duplicateWindowMs, 0, 10_000, DEFAULT_HID_CONFIG.duplicateWindowMs),
  };
}

/**
 * Normalizuje surowy odczyt HID z jawnym wydobyciem AIM, prefiksu i sufiksu — nigdy nie ucina cyfr właściwego AWB.
 */
export function parseHidRawScan(rawInput: string, config: HidScannerConfig = DEFAULT_HID_CONFIG): ParsedHidScan {
  const raw = rawInput.replace(/[\r\n]+$/, '');
  let work = raw.trim();
  let trimmedPrefix: string | null = null;
  let trimmedSuffix: string | null = null;
  let aimIdentifier: string | null = null;
  let symbologyHint: string | null = null;

  if (config.prefixEnabled && config.prefix && work.startsWith(config.prefix)) {
    trimmedPrefix = config.prefix;
    work = work.slice(config.prefix.length);
  }

  if (config.suffixEnabled && config.suffix && work.endsWith(config.suffix)) {
    trimmedSuffix = config.suffix;
    work = work.slice(0, work.length - config.suffix.length);
  }

  const aimMatch = AIM_PREFIX_RE.exec(work);
  if (aimMatch) {
    aimIdentifier = aimMatch[1];
    symbologyHint = AIM_SYMBOLOGY_MAP[aimIdentifier[1]] ?? null;
    if (config.stripAimIdentifier) {
      work = aimMatch[2];
    }
  }

  // Po zdjęciu ewentualnego AIM jeszcze raz sprawdź sufiks/prefiks, jeśli AIM był na samym początku przed prefiksem
  if (!trimmedPrefix && config.prefixEnabled && config.prefix && work.startsWith(config.prefix)) {
    trimmedPrefix = config.prefix;
    work = work.slice(config.prefix.length);
  }
  if (!trimmedSuffix && config.suffixEnabled && config.suffix && work.endsWith(config.suffix)) {
    trimmedSuffix = config.suffix;
    work = work.slice(0, work.length - config.suffix.length);
  }

  return {
    raw,
    normalized: work.trim(),
    aimIdentifier,
    symbologyHint,
    trimmedPrefix,
    trimmedSuffix,
  };
}

type HidListener = (cfg: HidScannerConfig) => void;
const hidListeners = new Set<HidListener>();

export function loadHidConfig(): HidScannerConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_HID_CONFIG };
  try {
    const raw = window.localStorage.getItem(HID_CONFIG_STORAGE_KEY);
    return raw ? sanitizeHidConfig(JSON.parse(raw)) : { ...DEFAULT_HID_CONFIG };
  } catch {
    return { ...DEFAULT_HID_CONFIG };
  }
}

export function saveHidConfig(patch: Partial<HidScannerConfig>): HidScannerConfig {
  const next = sanitizeHidConfig({ ...loadHidConfig(), ...patch });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(HID_CONFIG_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  for (const listener of hidListeners) listener(next);
  return next;
}

export function applyHidProfilePreset(profileId: HidReaderProfileId): HidScannerConfig {
  const preset = HID_READER_PROFILES[profileId] ?? HID_READER_PROFILES.GENERIC_USB;
  return saveHidConfig({ profile: preset.id, ...preset.defaults });
}

export function subscribeHidConfig(listener: HidListener): () => void {
  hidListeners.add(listener);
  return () => {
    hidListeners.delete(listener);
  };
}

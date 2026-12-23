export const COLLECTIONS = {
  PACKAGES: 'packages',
  ATYPICAL_RECORDS: 'atypical_records',
  AUDIT_LOGS: 'audit_logs',
  ACTIVE_USERS: 'active_users',
  GATE_USER_ROLES: 'gate_user_roles',
  AUTHORIZED_USERS: 'authorized_users',
  ACCESS_REQUESTS: 'access_requests',
  USER_ADMIN_LOGS: 'user_admin_logs',
  GATE_DELIVERIES: 'gate_deliveries',
  GATE_UNITS: 'gate_units',
  GATE_DISPATCHES: 'gate_dispatches',
  GATE_DISPATCH_UNITS: 'gate_dispatch_units',
  GATE_PHOTOS: 'gate_photos',
  GATE_AUDIT: 'gate_audit',
  GATE_DISPATCH_REOPEN_HISTORY: 'gate_dispatch_reopen_history',
  GATE_DRIVERS: 'gate_drivers',
} as const;

export const STORAGE_PATHS = {
  gatePhoto: (deliveryId: string, photoId: string): string =>
    `gate_photos/${deliveryId}/${photoId}.jpg`,
  gateDispatchPhoto: (dispatchId: string, photoId: string): string =>
    `gate_dispatch_photos/${dispatchId}/${photoId}.jpg`,
  atypicalPhoto: (recordId: string, photoId: string): string =>
    `atypical_photos/${recordId}/${photoId}.jpg`,
} as const;

export const SCHEMA_VERSION = 1;

export const SYNC_LIMITS = {
  INITIAL_BACKOFF_MS: 2_000,
  MAX_BACKOFF_MS: 120_000,
  MAX_RETRIES: 8,
  FIRESTORE_PAGE_LIMIT: 150,
} as const;

export const PHOTO_LIMITS = {
  MAX_DIMENSION_PX: 1280,
  JPEG_QUALITY: 0.82,
  MAX_BYTES: 5 * 1024 * 1024,
  RETENTION_DAYS: 90,
} as const;

export const XLSX_IMPORT_CONTRACT = {
  MAX_INPUT_BYTES: 15 * 1024 * 1024,
  MAX_ENTRY_BYTES: 10 * 1024 * 1024,
  MAX_TOTAL_BYTES: 32 * 1024 * 1024,
  MAX_ENTRIES: 100,
  MAX_COMPRESSION_RATIO: 100,
  MAX_ROWS: 5000,
  ALLOWED_EXTENSIONS: ['.xlsx'] as const,
} as const;

export const IMPORT_LIMITS = {
  CSV_MAX_BYTES: 10 * 1024 * 1024,
  EML_MAX_BYTES: 2 * 1024 * 1024,
  JSON_BACKUP_MAX_BYTES: 5 * 1024 * 1024,
  T1_PHOTO_MAX_INPUT_BYTES: 10 * 1024 * 1024,
  MAX_ANOMALY_WEIGHT_KG: 1000,
  MAX_ANOMALY_COLLI: 200,
} as const;

export const PIN_LIMITS = {
  LENGTH: 4,
  MAX_ATTEMPTS: 5,
  LOCKOUT_MS: 5 * 60 * 1000,
  SALT_BYTES: 16,
  PBKDF2_ITERATIONS: 100_000,
} as const;

export const DRAFT_KEYS = {
  SCAN_INPUT: 'draft_scan_input',
  GLOBAL_SCOPE: 'draft_global_scope',
  T1_FORM: 'draft_t1_form',
  BUFFER_PASTE: 'draft_buffer_paste',
  GATE_DELIVERY_FORM: 'draft_gate_delivery_form',
  GATE_DISPATCH_FORM: 'draft_gate_dispatch_form',
  GATE_DRIVER_FORM: 'draft_gate_driver_form',
} as const;

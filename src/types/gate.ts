export enum GateStage {
  PRZYJECIE = 'PRZYJECIE',
  PALETY = 'PALETY',
  ZDJECIA = 'ZDJECIA',
  ZAMKNIECIE = 'ZAMKNIECIE',
  RAPORT_100 = 'RAPORT_100',
  WYDANIE_TIR = 'WYDANIE_TIR',
  ARCHIWUM = 'ARCHIWUM',
}

export enum GatePhotoSyncState {
  LOCAL = 'LOCAL',
  UPLOADING = 'UPLOADING',
  SYNCED = 'SYNCED',
  ERROR = 'ERROR',
}

export type GateScopeFilter = 'WSZYSTKO' | 'BIURO' | 'MAGAZYN';
export type GateUnitType = 'EUR' | 'EPAL' | 'BOX' | 'INNE';
export type GateUnitStatus = 'NA_STANIE' | 'ZABLOKOWANA' | 'ZALADUNEK' | 'WYDANA';
export type GateDispatchStatus = 'PLANOWANY' | 'ZALADUNEK' | 'WYJECHAL';
export type GateDriverStatus = 'OCZEKUJE' | 'NA_PLACU' | 'NA_RAMPIE' | 'WYJECHAL';
export type GatePhotoCategory =
  | 'STAN_PRZYJECIA'
  | 'USZKODZENIE'
  | 'PLOMBA'
  | 'DOKUMENT'
  | 'ZALADUNEK';

export interface GateDelivery {
  id: string;
  reference: string;
  supplier: string;
  stage: GateStage;
  direction?: 'EXPORT' | 'IMPORT';
  principal?: string;
  customsBroker?: string;
  bookingRef?: string;
  fileHbl?: string;
  sender?: string;
  consignee?: string;
  etd?: number | null;
  plannedUnitsCount?: number;
  actualUnitsCount?: number;
  declaredWeightKg?: number;
  actualWeightKg?: number;
  seals?: string[];
  adrUn?: string;
  adrClass?: string;
  adrPackingGroup?: 'I' | 'II' | 'III' | null;
  adrNotes?: string;
  cirStatus?: 'OK' | 'DISCREPANCY' | null;
  cirNotes?: string;
  reportSentAt?: number | null;
  slotStart?: number | null;
  slotEnd?: number | null;
  expectedUnits: number;
  formingDone: boolean;
  hasExportReport: boolean;
  exportReportRef?: string;
  ramp?: string;
  notes?: string;
  isBlocked: boolean;
  blockReason?: string;
  closedAt?: number | null;
  isDemoOrTest: boolean;
  createdAt: number;
  updatedAt: number;
  serverUpdatedAt: number | null;
  updatedByUid: string;
  schemaVersion: number;
}

export interface GateUnit {
  id: string;
  deliveryId: string;
  unitCode: string;
  unitType?: GateUnitType;
  origin?: 'OBCE' | 'PIERWOTNE';
  location?: string;
  weightKg: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  status: GateUnitStatus;
  isDamaged?: boolean;
  damageNote?: string;
  blockReason?: string;
  activeDispatchId?: string | null;
  isDemoOrTest: boolean;
  updatedAt: number;
  serverUpdatedAt: number | null;
  updatedByUid: string;
  schemaVersion: number;
}

export interface GateDispatch {
  id: string;
  truckPlate: string;
  trailerPlate?: string;
  carrierName: string;
  ramp?: string;
  destination?: string;
  sealNumber?: string;
  status: GateDispatchStatus;
  unitCount: number;
  plannedUnitCount?: number;
  closedAt?: number | null;
  archived?: boolean;
  isDemoOrTest: boolean;
  createdAt: number;
  updatedAt: number;
  serverUpdatedAt: number | null;
  updatedByUid: string;
  schemaVersion: number;
}

export interface GateDispatchUnit {
  id: string;
  dispatchId: string;
  unitId: string;
  deliveryId: string;
  unitCode: string;
  loaded: boolean;
  loadedAt: number | null;
  updatedAt: number;
  serverUpdatedAt: number | null;
  updatedByUid: string;
  schemaVersion: number;
}

export interface GateDispatchReopenEntry {
  id: string;
  dispatchId: string;
  reason: string;
  actorUid: string;
  createdAt: number;
  serverUpdatedAt: number | null;
}

export interface GatePhoto {
  id: string;
  deliveryId: string;
  ownerType?: 'ATYPICAL_T1' | 'GATE_DELIVERY' | 'GATE_DISPATCH';
  ownerId?: string;
  category?: GatePhotoCategory;
  notes?: string;
  storagePath: string;
  storageUploaded?: boolean;
  mimeType: 'image/jpeg';
  sizeBytes: number;
  syncState: GatePhotoSyncState;
  retentionExpiresAt: number;
  isDemoOrTest: boolean;
  createdAt: number;
  updatedAt: number;
  serverUpdatedAt: number | null;
  updatedByUid: string;
  schemaVersion: number;
}

export interface GateDriver {
  id: string;
  tractorPlate: string;
  trailerPlate: string;
  carrier: string;
  driverName: string;
  bookingRef: string;
  linkedDeliveryId?: string | null;
  linkedDispatchId?: string | null;
  dock: string;
  status: GateDriverStatus;
  notes: string;
  createdAt: number;
  checkedOutAt: number | null;
  retentionExpiresAt: number | null;
  anonymizedAt: number | null;
  isBlocked?: boolean;
  blockReason?: string;
  isDemoOrTest: boolean;
  updatedAt: number;
  serverUpdatedAt: number | null;
  updatedByUid: string;
  schemaVersion: number;
}

export interface GlobalDashboardSummary {
  shipments: number;
  inStock: number;
  transports: number;
  alerts: number;
  blocked: number;
  loading: number;
  missingExportReports: number;
  photoCount: number;
  demoRecordsExcluded: number;
}

export interface GateAuditEntry {
  id: string;
  deliveryId: string;
  entityId?: string;
  action: string;
  summary: string;
  actorUid?: string;
  updatedByUid: string;
  createdAt: number;
  serverUpdatedAt: number | null;
}

export type PrintTemplateType = 'PACZKA' | 'PALETA' | 'T1_MRN' | 'SZKODA_BLOKADA' | 'TESTOWA';
export type PrintJobStatus = 'OCZEKUJE' | 'WYSŁANE' | 'BŁĄD' | 'WYMAGA_WERYFIKACJI';
export type ZebraDpi = 203 | 300 | 600;
export type ZebraLabelPreset = '100x150' | '100x100' | '50x30';
export type BarcodeSymbology =
  | 'code128'
  | 'code39'
  | 'ean13'
  | 'itf14'
  | 'qrcode'
  | 'datamatrix'
  | 'pdf417';
export type LabelBlockKind = 'header' | 'text' | 'keyValue' | 'divider' | 'barcode';

export interface LabelBlock {
  id: string;
  kind: LabelBlockKind;
  xMm: number;
  yMm: number;
  text?: string;
  label?: string;
  fontPt?: number;
  widthMm?: number;
  heightMm?: number;
  symbology?: BarcodeSymbology;
  moduleWidth?: number;
}

export interface ZebraLabelTemplate {
  id: string;
  name: string;
  preset: ZebraLabelPreset;
  dpi: ZebraDpi;
  blocks: LabelBlock[];
  updatedAt: number;
}

export interface ZebraPrinterProfile {
  id: string;
  name: string;
  bridgeUrl: string;
  dpi: ZebraDpi;
  labelPreset: ZebraLabelPreset;
  darkness: number;
  speed: number;
  isDefault: boolean;
  updatedAt: number;
}

export interface PrintQueueItem {
  id: string;
  templateType: PrintTemplateType;
  targetId: string;
  title: string;
  zplPayload: string;
  copies: number;
  isRawCustom: boolean;
  status: PrintJobStatus;
  attempts: number;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ZebraConfigRecord {
  id: 'default';
  bridgeUrl: string;
  /** Local bridge bearer token. Stored only in this browser's IndexedDB config. */
  bridgeToken?: string;
  dpi: ZebraDpi;
  labelPreset: ZebraLabelPreset;
  darkness?: number;
  speed?: number;
  activeProfileId?: string;
  updatedAt: number;
}

export interface XlsxImportContract {
  maxEntryBytes: number;
  maxTotalBytes: number;
  allowedExtensions: readonly string[];
  validateZipEntrySizes: (entries: Array<{ name: string; uncompressedSize: number }>) => {
    ok: boolean;
    error?: string;
  };
}

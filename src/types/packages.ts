export enum PackageStatus {
  OCZEKIWANIE = 'OCZEKIWANIE',
  ZOSTAJE = 'ZOSTAJE',
  WYDANE = 'WYDANE',
}

export enum PackageCarrier {
  DHL = 'DHL',
  FEDEX = 'FEDEX',
  DPD = 'DPD',
  GLS = 'GLS',
  INPOST = 'INPOST',
  INNE = 'INNE',
}

export enum PackageSector {
  PATON = 'PATON',
  B25 = 'B25',
  B10 = 'B10',
  WC = 'WC',
  BRAK = 'BRAK',
}

export type ScanValidationStatus =
  | 'VALID'
  | 'VALID_WARNING'
  | 'UNRECOGNIZED_CARRIER'
  | 'INVALID'
  | 'NEEDS_CONFIRMATION'
  | 'AMBIGUOUS';

export type CarrierScanMode = 'ALL' | 'DHL' | 'FEDEX';

export const PACKAGE_CARRIERS: readonly PackageCarrier[] = [
  PackageCarrier.DHL,
  PackageCarrier.FEDEX,
  PackageCarrier.DPD,
  PackageCarrier.GLS,
  PackageCarrier.INPOST,
  PackageCarrier.INNE,
];

export const ACTIVE_SECTORS: readonly PackageSector[] = [
  PackageSector.PATON,
  PackageSector.B25,
  PackageSector.B10,
  PackageSector.WC,
];

export const ALL_SECTORS: readonly PackageSector[] = [
  PackageSector.PATON,
  PackageSector.B25,
  PackageSector.B10,
  PackageSector.WC,
  PackageSector.BRAK,
];

export const PACKAGE_STATUSES: readonly PackageStatus[] = [
  PackageStatus.OCZEKIWANIE,
  PackageStatus.ZOSTAJE,
  PackageStatus.WYDANE,
];

export interface PackageRecord {
  id: string;
  awb: string;
  carrier: PackageCarrier;
  sector: PackageSector;
  status: PackageStatus;
  colliTotal: number;
  colliScanned: number;
  weightKg: number;
  isMulti: boolean;
  notes: string;
  isDemoOrTest: boolean;
  createdAt: number;
  updatedAt: number;
  serverUpdatedAt: number | null;
  createdByUid: string;
  updatedByUid: string;
  schemaVersion: number;
  conflictFlag?: boolean;
  conflictNote?: string;
}

export enum AtypicalStatus {
  NOWE = 'NOWE',
  W_ODPRAWIE = 'W_ODPRAWIE',
  ZWOLNIONE = 'ZWOLNIONE',
  WSTRZYMANE = 'WSTRZYMANE',
}

export const ATYPICAL_STATUSES: readonly AtypicalStatus[] = [
  AtypicalStatus.NOWE,
  AtypicalStatus.W_ODPRAWIE,
  AtypicalStatus.ZWOLNIONE,
  AtypicalStatus.WSTRZYMANE,
];

export const ATYPICAL_STATUS_LABELS: Record<AtypicalStatus, string> = {
  [AtypicalStatus.NOWE]: 'Nowe',
  [AtypicalStatus.W_ODPRAWIE]: 'W odprawie',
  [AtypicalStatus.ZWOLNIONE]: 'Zwolnione',
  [AtypicalStatus.WSTRZYMANE]: 'Wstrzymane',
};

export type T1CarrierSide = 'DHL' | 'FEDEX';

export interface AtypicalRecord {
  id: string;
  mrn: string;
  awb?: string;
  groupId?: string;
  carrierSide?: T1CarrierSide;
  sender: string;
  consignee: string;
  status: AtypicalStatus;
  deadlineAt: number | null;
  colliTotal: number;
  weightKg: number;
  notes: string;
  hasLocalPhoto: boolean;
  localPhotoId: string | null;
  isDemoOrTest: boolean;
  createdAt: number;
  updatedAt: number;
  serverUpdatedAt: number | null;
  updatedByUid: string;
  schemaVersion: number;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  entityType: string;
  entityKey: string;
  summary: string;
  operatorName: string;
  updatedByUid: string;
  createdAt: number;
  serverUpdatedAt: number | null;
}

export interface SectorProgress {
  sector: PackageSector;
  done: number;
  total: number;
  issued: number;
  waiting: number;
}

export const STATUS_LABELS: Record<PackageStatus, string> = {
  [PackageStatus.OCZEKIWANIE]: 'Oczekiwanie',
  [PackageStatus.ZOSTAJE]: 'Zostaje',
  [PackageStatus.WYDANE]: 'Wydane',
};

export const CARRIER_LABELS: Record<PackageCarrier, string> = {
  [PackageCarrier.DHL]: 'DHL',
  [PackageCarrier.FEDEX]: 'FedEx',
  [PackageCarrier.DPD]: 'DPD',
  [PackageCarrier.GLS]: 'GLS',
  [PackageCarrier.INPOST]: 'InPost',
  [PackageCarrier.INNE]: 'Inne',
};

export const SECTOR_LABELS: Record<PackageSector, string> = {
  [PackageSector.PATON]: 'PATON',
  [PackageSector.B25]: 'B25',
  [PackageSector.B10]: 'B10',
  [PackageSector.WC]: 'WC',
  [PackageSector.BRAK]: 'Bez sektora',
};

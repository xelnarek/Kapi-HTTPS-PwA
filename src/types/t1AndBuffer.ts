import type { PackageCarrier, PackageSector, PackageStatus } from './packages';

export type BufferItemKind = 'OK' | 'WARNING' | 'DUPLICATE' | 'ERROR';
export type BufferDuplicateAction = 'SKIP' | 'UPDATE';

export interface BufferItem {
  id: string;
  rawLine: string;
  awb: string;
  carrier: PackageCarrier;
  sector: PackageSector;
  status: PackageStatus;
  colliTotal: number;
  weightKg: number;
  notes: string;
  kind: BufferItemKind;
  issues: string[];
  anomalyRequiresConfirm: boolean;
  anomalyConfirmed: boolean;
  duplicateSource: 'NONE' | 'DB' | 'BUFFER';
  duplicateAction: BufferDuplicateAction;
  createdAt: number;
}

export type LocalPhotoOwnerType = 'ATYPICAL_T1' | 'GATE_DELIVERY' | 'GATE_DISPATCH';
export type LocalPhotoSyncStatus = 'LOCAL_ONLY' | 'PENDING' | 'SYNCED' | 'ERROR';

export interface LocalPhotoRecord {
  id: string;
  ownerType: LocalPhotoOwnerType;
  ownerId: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  syncStatus: LocalPhotoSyncStatus;
  createdAt: number;
  retentionExpiresAt: number;
  storagePath?: string;
  storageUploaded?: boolean;
  category?: 'STAN_PRZYJECIA' | 'USZKODZENIE' | 'PLOMBA' | 'DOKUMENT' | 'ZALADUNEK';
  notes?: string;
  isDemoOrTest?: boolean;
  lastError?: string | null;
  updatedAt?: number;
}

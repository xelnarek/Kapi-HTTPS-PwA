import {
  getProductionConfigBlockerReason,
  isExplicitDevMockRequested,
  isFirebaseConfigured,
  isMockModeAllowed,
} from '../config/env';
import type {
  AtypicalRecord,
  AtypicalStatus,
  AuditLogEntry,
  PackageCarrier,
  PackageRecord,
  PackageSector,
  PackageStatus,
} from '../types/packages';
import type {
  GateAuditEntry,
  GateDelivery,
  GateDispatch,
  GateDispatchReopenEntry,
  GateDispatchUnit,
  GateDriver,
  GatePhoto,
  GateUnit,
  GateUnitStatus,
} from '../types/gate';
import type { LocalPhotoRecord } from '../types/t1AndBuffer';
import type { UserRole } from '../config/roles';
import type { Department } from '../types/auth';
import type { GateDeliveryInput, GateDispatchInput, GateUnitInput } from './gateCrudHelper';
import type { GateDriverInput } from './gateDriverRepoHelper';
import type { AddPhotoInput } from './gatePhotoRepoHelper';
import type { GateMutationResult } from './gateRepoHelper';
import { MockAdapter } from './mockAdapter';
import { FirebaseAdapter } from './firebaseAdapter';

export interface PackageUpsertInput {
  id?: string;
  awb: string;
  carrier: PackageCarrier;
  sector: PackageSector;
  status: PackageStatus;
  colliTotal: number;
  colliScanned: number;
  weightKg: number;
  isMulti: boolean;
  notes?: string;
  isDemoOrTest?: boolean;
  createdByUid: string;
  updatedByUid: string;
  operatorName: string;
}

export interface AtypicalUpsertInput {
  id?: string;
  mrn: string;
  awb?: string;
  groupId?: string;
  carrierSide?: 'DHL' | 'FEDEX';
  sender: string;
  consignee: string;
  status: AtypicalStatus;
  deadlineAt: number | null;
  colliTotal: number;
  weightKg: number;
  notes?: string;
  hasLocalPhoto: boolean;
  localPhotoId: string | null;
  isDemoOrTest?: boolean;
  updatedByUid: string;
  operatorName: string;
}

export interface GateStateSnapshot {
  deliveries: GateDelivery[];
  units: GateUnit[];
  dispatches: GateDispatch[];
  dispatchUnits: GateDispatchUnit[];
  reopenHistory: GateDispatchReopenEntry[];
  photos: GatePhoto[];
  localPhotos: LocalPhotoRecord[];
  drivers: GateDriver[];
  gateAudit: GateAuditEntry[];
}

export interface RepositoryStateListener {
  onPackages?: (items: PackageRecord[]) => void;
  onAtypicalRecords?: (items: AtypicalRecord[]) => void;
  onAuditLogs?: (items: AuditLogEntry[]) => void;
  onGateData?: (data: GateStateSnapshot) => void;
}

export interface WmsRepository {
  readonly mode: 'MOCK' | 'FIREBASE';
  init(): Promise<void>;
  subscribe(listener: RepositoryStateListener): () => void;
  setActiveDepartment(department: Department): void;
  setUserRole?(role: UserRole): void;
  setVisibilityPaused(paused: boolean): void;
  upsertPackage(input: PackageUpsertInput): Promise<PackageRecord>;
  batchUpsertPackages(items: PackageUpsertInput[]): Promise<PackageRecord[]>;
  batchUpdatePackageStatus(
    ids: string[],
    status: PackageStatus,
    updatedByUid: string,
    operatorName: string,
  ): Promise<void>;
  batchUpdatePackageSector(
    ids: string[],
    sector: PackageSector,
    updatedByUid: string,
    operatorName: string,
  ): Promise<void>;
  batchIssuePackagesToSector(
    ids: string[],
    sector: PackageSector,
    updatedByUid: string,
    operatorName: string,
  ): Promise<{ updated: number; skippedIssued: number }>;
  deletePackages(ids: string[], updatedByUid: string, operatorName: string): Promise<void>;
  clearPackages(updatedByUid: string, operatorName: string): Promise<void>;
  upsertAtypicalRecord(input: AtypicalUpsertInput): Promise<AtypicalRecord>;
  batchUpsertAtypicalRecords(items: AtypicalUpsertInput[]): Promise<AtypicalRecord[]>;
  deleteAtypicalRecord(id: string, updatedByUid: string, operatorName: string): Promise<void>;
  saveGateDelivery(input: GateDeliveryInput): Promise<GateMutationResult<GateDelivery>>;
  deleteGateDelivery(deliveryId: string, actorUid: string, userRole: UserRole): Promise<GateMutationResult>;
  approveDeliveryExportReport(deliveryId: string, reportRef: string, actorUid: string, userRole?: UserRole): Promise<GateMutationResult<GateDelivery>>;
  closeDeliveryForming(deliveryId: string, actorUid: string): Promise<GateMutationResult<GateDelivery>>;
  saveGateUnits(inputs: GateUnitInput[]): Promise<GateMutationResult<GateUnit[]>>;
  deleteGateUnit(unitId: string, actorUid: string, userRole: UserRole): Promise<GateMutationResult>;
  updateGateUnitState(input: {
    unitId: string;
    patch: { location?: string; status?: GateUnitStatus; isDamaged?: boolean; damageNote?: string; blockReason?: string };
    actorUid: string;
    userRole: UserRole;
    reason?: string;
  }): Promise<GateMutationResult<GateUnit>>;
  saveGateDispatch(input: GateDispatchInput): Promise<GateMutationResult<GateDispatch>>;
  assignUnitToDispatch(dispatchId: string, unitId: string, actorUid: string): Promise<GateMutationResult<GateDispatchUnit>>;
  unassignUnitFromDispatch(dispatchId: string, unitId: string, actorUid: string): Promise<GateMutationResult>;
  setDispatchUnitLoaded(dispatchId: string, unitId: string, loaded: boolean, actorUid: string): Promise<GateMutationResult<GateDispatchUnit>>;
  closeDispatch(input: { dispatchId: string; actorUid: string; userRole: UserRole; overrideNote?: string }): Promise<GateMutationResult>;
  reopenDispatch(input: { dispatchId: string; actorUid: string; userRole: UserRole; reason: string }): Promise<GateMutationResult<GateDispatchReopenEntry>>;
  loadArchivedDispatches(afterUpdatedAt: number | null): Promise<GateDispatch[]>;
  saveGateDriver(input: GateDriverInput): Promise<GateMutationResult<GateDriver>>;
  checkoutGateDriver(driverId: string, actorUid: string): Promise<GateMutationResult<GateDriver>>;
  undoCheckoutGateDriver(driverId: string, actorUid: string, userRole: UserRole): Promise<GateMutationResult<GateDriver>>;
  anonymizeExpiredDrivers(actorUid: string, userRole: UserRole): Promise<GateMutationResult<number>>;
  addKartotekaPhoto(input: AddPhotoInput): Promise<GateMutationResult<LocalPhotoRecord>>;
  retryKartotekaPhotoUpload(photoId: string, actorUid: string): Promise<GateMutationResult<LocalPhotoRecord>>;
  deleteKartotekaPhoto(photoId: string, actorUid: string, userRole: UserRole): Promise<GateMutationResult>;
  purgeExpiredKartotekaPhotos(actorUid: string, userRole: UserRole): Promise<GateMutationResult<number>>;
  undoLastScan(operatorName: string): Promise<PackageRecord | null>;
  loadArchivedPackages(afterUpdatedAt: number | null): Promise<PackageRecord[]>;
  loadOlderPackages?(afterUpdatedAt: number | null): Promise<PackageRecord[]>;
  loadOlderAtypicalRecords?(afterUpdatedAt: number | null): Promise<AtypicalRecord[]>;
  loadOlderGateDeliveries?(afterUpdatedAt: number | null): Promise<GateDelivery[]>;
  loadOlderGateUnits?(afterUpdatedAt: number | null): Promise<GateUnit[]>;
  refreshGateData?(): Promise<void>;
  forceCloudRefresh?(): Promise<{ packagesPulled: number; atypicalPulled: number }>;
  dispose(): void;
}

let activeRepository: WmsRepository | null = null;
let activeAuthProvider: 'LOCAL_PASS' | 'FIREBASE' | 'MOCK' = 'MOCK';

export function setRepositoryAuthProvider(provider: 'LOCAL_PASS' | 'FIREBASE' | 'MOCK'): void {
  if (activeAuthProvider !== provider) {
    activeAuthProvider = provider;
    resetWmsRepository();
  }
}

export function selectRepositoryMode(): 'FIREBASE' | 'MOCK' {
  if (activeAuthProvider === 'LOCAL_PASS' || activeAuthProvider === 'MOCK') {
    return 'MOCK';
  }
  const blocker = getProductionConfigBlockerReason();
  if (blocker) {
    throw new Error(blocker);
  }
  if (isExplicitDevMockRequested() && isMockModeAllowed()) {
    return 'MOCK';
  }
  return isFirebaseConfigured() ? 'FIREBASE' : 'MOCK';
}

export function getWmsRepository(): WmsRepository {
  if (!activeRepository) {
    activeRepository = selectRepositoryMode() === 'FIREBASE' ? new FirebaseAdapter() : new MockAdapter();
  }
  return activeRepository;
}

export function resetWmsRepository(): void {
  if (activeRepository) {
    activeRepository.dispose();
    activeRepository = null;
  }
}

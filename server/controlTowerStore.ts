import { buildSafeCsv } from '../src/utils/csvSafe';
import {
  ALL_SECTORS,
  PACKAGE_CARRIERS,
  PACKAGE_STATUSES,
  PackageCarrier,
  PackageSector,
  PackageStatus,
} from '../src/types/packages';

export interface TowerPackageItem {
  id: string;
  awb: string;
  carrier: PackageCarrier;
  sector: PackageSector;
  status: PackageStatus;
  colliTotal: number;
  weightKg: number;
  notes: string;
  createdAt: number;
  updatedAt: number;
  updatedByUid: string;
}

export interface TowerGateDeliveryItem {
  id: string;
  reference: string;
  alley: string;
  ramp: string;
  status: 'SCHEDULED' | 'ARRIVED' | 'LOADING' | 'CLOSED';
  palletsTotal: number;
  palletsLoaded: number;
  photoPaths: string[];
  updatedAt: number;
}

export interface TowerT1Item {
  id: string;
  mrn: string;
  awb: string;
  status: 'OPEN' | 'CLEARED' | 'BLOCKED';
  updatedAt: number;
}

export interface TowerAuditEvent {
  id: string;
  at: number;
  actorUid: string;
  actorRole: string;
  action: string;
  detail?: string;
}

export interface TowerSnapshotData {
  updatedAt: number;
  updatedByUid: string;
  packagesCount: number;
  atypicalCount: number;
  deliveriesCount: number;
  unitsCount: number;
  dispatchesCount: number;
  pendingOutboxCount: number;
  deadLetterCount: number;
}

export interface ControlTowerStore {
  packages: Map<string, TowerPackageItem>;
  gateDeliveries: Map<string, TowerGateDeliveryItem>;
  t1Records: Map<string, TowerT1Item>;
  events: TowerAuditEvent[];
  latestSnapshot: TowerSnapshotData | null;
}

export function createControlTowerStore(): ControlTowerStore {
  return {
    packages: new Map(),
    gateDeliveries: new Map(),
    t1Records: new Map(),
    events: [],
    latestSnapshot: null,
  };
}

export function recordTowerAudit(
  store: ControlTowerStore,
  actorUid: string,
  actorRole: string,
  action: string,
  detail?: string,
): void {
  store.events.unshift({
    id: `tw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    actorUid,
    actorRole,
    action,
    ...(detail ? { detail: detail.slice(0, 180) } : {}),
  });
  if (store.events.length > 200) store.events.length = 200;
}

export function sanitizeCarrier(val: unknown): PackageCarrier {
  const s = typeof val === 'string' ? val.trim().toUpperCase() : '';
  return (PACKAGE_CARRIERS as readonly string[]).includes(s) ? (s as PackageCarrier) : PackageCarrier.INNE;
}

export function sanitizeSector(val: unknown): PackageSector {
  const s = typeof val === 'string' ? val.trim().toUpperCase() : '';
  return (ALL_SECTORS as readonly string[]).includes(s) ? (s as PackageSector) : PackageSector.BRAK;
}

export function sanitizeStatus(val: unknown): PackageStatus {
  const s = typeof val === 'string' ? val.trim().toUpperCase() : '';
  return (PACKAGE_STATUSES as readonly string[]).includes(s) ? (s as PackageStatus) : PackageStatus.OCZEKIWANIE;
}

export function queryTowerPackages(
  store: ControlTowerStore,
  opts: { sector?: string; carrier?: string; status?: string; limit?: number; offset?: number },
): { items: TowerPackageItem[]; total: number; nextOffset: number | null } {
  const all = Array.from(store.packages.values())
    .filter((p) => (!opts.sector || p.sector === opts.sector.toUpperCase()))
    .filter((p) => (!opts.carrier || p.carrier === opts.carrier.toUpperCase()))
    .filter((p) => (!opts.status || p.status === opts.status.toUpperCase()))
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const offset = Math.max(0, Math.floor(opts.offset ?? 0));
  const limit = Math.min(200, Math.max(1, Math.floor(opts.limit ?? 50)));
  const items = all.slice(offset, offset + limit);
  const nextOffset = offset + items.length < all.length ? offset + items.length : null;
  return { items, total: all.length, nextOffset };
}

export function exportTowerGateCsv(store: ControlTowerStore): string {
  const rows = Array.from(store.gateDeliveries.values()).map((d) => [
    d.id,
    d.reference,
    d.status,
    d.alley,
    d.ramp,
    String(d.palletsLoaded),
    String(d.palletsTotal),
    String(d.photoPaths.length),
  ]);
  return buildSafeCsv(
    ['ID', 'Referencja', 'Status', 'Alejka', 'Rampa', 'Załadowane palety', 'Plan palet', 'Zdjęcia'],
    rows,
  );
}

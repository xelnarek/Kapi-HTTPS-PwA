import { PackageSector, PackageStatus, type PackageRecord } from '../types/packages';

export function buildBulkIssuePatch(
  existing: PackageRecord,
  targetSector: PackageSector,
  updatedByUid: string,
  now: number,
  mode: 'MOCK' | 'FIREBASE',
): PackageRecord | null {
  if (targetSector === PackageSector.BRAK) return null;
  if (existing.status === PackageStatus.WYDANE) return null;
  const total = Math.max(1, existing.colliTotal || 1);
  return {
    ...existing,
    status: PackageStatus.WYDANE,
    sector: targetSector,
    colliTotal: total,
    colliScanned: total,
    isMulti: total > 1 || existing.isMulti,
    updatedAt: now,
    serverUpdatedAt: mode === 'MOCK' ? now : existing.serverUpdatedAt,
    updatedByUid,
  };
}

import {
  PackageCarrier,
  PackageSector,
  PackageStatus,
  type PackageRecord,
} from '../../types/packages';

export type RecentOpsFilter = 'ALL' | PackageCarrier | PackageSector | 'ZOSTAJE';

export interface RecentOpsCounts {
  ALL: number;
  [PackageCarrier.DHL]: number;
  [PackageCarrier.FEDEX]: number;
  [PackageCarrier.DPD]: number;
  [PackageCarrier.GLS]: number;
  [PackageCarrier.INPOST]: number;
  [PackageCarrier.INNE]: number;
  [PackageSector.PATON]: number;
  [PackageSector.B25]: number;
  [PackageSector.B10]: number;
  [PackageSector.WC]: number;
  [PackageSector.BRAK]: number;
  ZOSTAJE: number;
}

export function computeRecentOpsCounts(packages: readonly PackageRecord[]): RecentOpsCounts {
  const counts: RecentOpsCounts = {
    ALL: packages.length,
    [PackageCarrier.DHL]: 0,
    [PackageCarrier.FEDEX]: 0,
    [PackageCarrier.DPD]: 0,
    [PackageCarrier.GLS]: 0,
    [PackageCarrier.INPOST]: 0,
    [PackageCarrier.INNE]: 0,
    [PackageSector.PATON]: 0,
    [PackageSector.B25]: 0,
    [PackageSector.B10]: 0,
    [PackageSector.WC]: 0,
    [PackageSector.BRAK]: 0,
    ZOSTAJE: 0,
  };

  for (const pkg of packages) {
    counts[pkg.carrier] = (counts[pkg.carrier] ?? 0) + 1;
    counts[pkg.sector] = (counts[pkg.sector] ?? 0) + 1;
    if (pkg.status === PackageStatus.ZOSTAJE) counts.ZOSTAJE += 1;
  }

  return counts;
}

export function filterRecentPackages(
  packages: readonly PackageRecord[],
  filter: RecentOpsFilter,
  limit = 12,
): PackageRecord[] {
  const matched = packages.filter((pkg) => {
    if (filter === 'ALL') return true;
    if (filter === 'ZOSTAJE') return pkg.status === PackageStatus.ZOSTAJE;
    if (
      filter === PackageCarrier.DHL ||
      filter === PackageCarrier.FEDEX ||
      filter === PackageCarrier.DPD ||
      filter === PackageCarrier.GLS ||
      filter === PackageCarrier.INPOST ||
      filter === PackageCarrier.INNE
    ) {
      return pkg.carrier === filter;
    }
    return pkg.sector === filter;
  });

  return matched.slice(0, limit);
}

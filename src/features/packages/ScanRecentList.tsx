import { useMemo, useState } from 'react';
import { ScanBarcode } from 'lucide-react';
import {
  CARRIER_LABELS,
  PackageCarrier,
  PackageSector,
  SECTOR_LABELS,
  STATUS_LABELS,
  type PackageRecord,
} from '../../types/packages';
import type { FeedbackKind } from '../../utils/feedback';
import { WarehouseFormatters } from '../../utils/formatters';
import {
  computeRecentOpsCounts,
  filterRecentPackages,
  type RecentOpsFilter,
} from './scanRecentFilter';

interface ScanRecentListProps {
  packages: readonly PackageRecord[];
  highlightedId: string | null;
  highlightKind: FeedbackKind;
  highlightSeq: number;
}

export function ScanRecentList({
  packages,
  highlightedId,
  highlightKind,
  highlightSeq,
}: ScanRecentListProps) {
  const [recentFilter, setRecentFilter] = useState<RecentOpsFilter>('ALL');

  const counts = useMemo(() => computeRecentOpsCounts(packages), [packages]);
  const filteredItems = useMemo(
    () => filterRecentPackages(packages, recentFilter, 12),
    [packages, recentFilter],
  );

  const filterChips = useMemo(() => {
    const base: Array<{ id: RecentOpsFilter; label: string; count: number }> = [
      { id: 'ALL', label: 'WSZYSTKIE', count: counts.ALL },
      { id: PackageCarrier.DHL, label: 'DHL', count: counts[PackageCarrier.DHL] },
      { id: PackageCarrier.FEDEX, label: 'FEDEX', count: counts[PackageCarrier.FEDEX] },
    ];
    for (const c of [PackageCarrier.DPD, PackageCarrier.GLS, PackageCarrier.INPOST]) {
      if (counts[c] > 0 || recentFilter === c) {
        base.push({ id: c, label: CARRIER_LABELS[c].toUpperCase(), count: counts[c] });
      }
    }
    base.push(
      { id: PackageCarrier.INNE, label: 'INNE', count: counts[PackageCarrier.INNE] },
      { id: PackageSector.PATON, label: 'PATON', count: counts[PackageSector.PATON] },
      { id: PackageSector.B25, label: 'B25', count: counts[PackageSector.B25] },
      { id: PackageSector.B10, label: 'B10', count: counts[PackageSector.B10] },
      { id: PackageSector.WC, label: 'WC', count: counts[PackageSector.WC] },
      { id: 'ZOSTAJE', label: 'ZOSTAJE', count: counts.ZOSTAJE },
    );
    return base;
  }, [counts, recentFilter]);

  return (
    <section aria-label="Ostatnie operacje skanowania" className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#8896AA]">
          Ostatnie operacje skanowania
        </h2>
        <span className="font-mono text-[12px] text-[#8896AA] tabular-nums">
          {filteredItems.length} z {packages.length}
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtruj ostatnie operacje">
        {filterChips.map((chip) => {
          const active = recentFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setRecentFilter(chip.id)}
              aria-pressed={active}
              className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-semibold tabular-nums whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                  : 'bg-[#141920] border-[#26303D] text-[#8896AA] hover:text-[#E3E8EF]'
              }`}
            >
              {chip.label} ({chip.count})
            </button>
          );
        })}
      </div>

      {filteredItems.length === 0 ? (
        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-6 text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-xl bg-[#0F1318] border border-[#26303D] flex items-center justify-center">
            <ScanBarcode className="w-6 h-6 text-[#6B9EC8]" aria-hidden="true" />
          </div>
          <div className="text-[14px] font-bold tracking-wide text-[#E3E8EF]">
            {packages.length === 0 ? 'TERMINAL SKANERA GOTOWY' : 'BRAK WPISÓW DLA FILTRA'}
          </div>
          <p className="text-[12px] text-[#8896AA]">
            {packages.length === 0
              ? 'Wpisz numer AWB powyżej lub kliknij APARAT aby skanować.'
              : 'Wybierz inny filtr przewoźnika, sektora lub statusu.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#26303D] rounded-xl bg-[#141920] border border-[#26303D] overflow-hidden">
          {filteredItems.map((pkg) => {
            const isFresh = highlightedId !== null && (pkg.id === highlightedId || pkg.awb === highlightedId);
            const rowAnim = isFresh
              ? highlightKind === 'warn'
                ? 'scan-row-warn'
                : 'scan-row-ok'
              : 'transition-colors duration-200';
            return (
              <div
                key={isFresh ? `${pkg.id}-${highlightSeq}` : pkg.id}
                className={`px-3.5 py-2.5 flex items-center justify-between gap-3 ${rowAnim}`}
              >
                <div className="min-w-0">
                  <div className="font-mono text-[13px] font-semibold text-[#E3E8EF] tabular-nums truncate">
                    {pkg.awb}
                  </div>
                  <div className="text-[12px] text-[#8896AA] flex items-center gap-1.5 flex-wrap">
                    <span>{CARRIER_LABELS[pkg.carrier]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{SECTOR_LABELS[pkg.sector]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{STATUS_LABELS[pkg.status]}</span>
                  </div>
                </div>
                <span className="font-mono text-[12px] text-[#97A3B4] tabular-nums shrink-0">
                  {WarehouseFormatters.formatTimeShort(pkg.updatedAt)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

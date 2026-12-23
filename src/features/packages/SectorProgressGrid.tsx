import {
  ACTIVE_SECTORS,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  type PackageRecord,
  type SectorProgress,
} from '../../types/packages';

interface SectorProgressGridProps {
  packages: readonly PackageRecord[];
  selectedSector: PackageSector | null;
  onSelectSector: (sector: PackageSector) => void;
}

const SECTOR_TITLE_COLOR: Record<PackageSector, string> = {
  [PackageSector.PATON]: 'text-[#3BB273]',
  [PackageSector.B25]: 'text-[#6B9EC8]',
  [PackageSector.B10]: 'text-[#A393E8]',
  [PackageSector.WC]: 'text-[#8896AA]',
  [PackageSector.BRAK]: 'text-[#8896AA]',
};

export function computeSectorProgress(
  packages: readonly PackageRecord[],
): Array<SectorProgress & { colliIssued: number; colliTotal: number }> {
  const operational = packages.filter((p) => !p.isDemoOrTest);
  return ACTIVE_SECTORS.map((sector) => {
    const items = operational.filter((p) => p.sector === sector);
    const issuedItems = items.filter((p) => p.status === PackageStatus.WYDANE);
    const waiting = items.filter((p) => p.status === PackageStatus.OCZEKIWANIE).length;
    const colliTotal = items.reduce((s, p) => s + (p.colliTotal || 1), 0);
    const colliIssued = issuedItems.reduce((s, p) => s + (p.colliTotal || 1), 0);
    return {
      sector,
      done: issuedItems.length,
      total: items.length,
      issued: issuedItems.length,
      waiting,
      colliIssued,
      colliTotal,
    };
  });
}

export function SectorProgressGrid({
  packages,
  selectedSector,
  onSelectSector,
}: SectorProgressGridProps) {
  const stats = computeSectorProgress(packages);
  const radius = 22;
  const circumference = 2 * Math.PI * radius;

  return (
    <section aria-label="Podsumowanie wydań i sektorów" className="space-y-2">
      <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#8896AA] px-0.5">
        Podsumowanie wydań i sektorów
      </h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {stats.map((item) => {
          const isZero = item.total === 0;
          const isComplete = !isZero && item.done >= item.total;
          const ratio = isZero ? 0 : Math.min(1, item.done / item.total);
          const pct = Math.round(ratio * 100);
          const dashOffset = circumference * (1 - ratio);
          const active = selectedSector === item.sector;

          // WC (oraz każdy sektor) przy 0/0 jest neutralny #8896AA — NIGDY czerwony!
          const strokeColor = isZero
            ? '#465870'
            : isComplete
              ? '#3BB273'
              : '#6B9EC8';

          const titleTone =
            item.sector === PackageSector.WC && !isZero
              ? 'text-[#E06C6C]'
              : SECTOR_TITLE_COLOR[item.sector];

          return (
            <button
              key={item.sector}
              type="button"
              onClick={() => onSelectSector(item.sector)}
              aria-pressed={active}
              className={`min-h-[82px] p-3 rounded-xl border text-left transition-colors flex items-center gap-3 min-w-0 ${
                active
                  ? 'bg-[#1B222C] border-[#6B9EC8]'
                  : 'bg-[#141920] border-[#26303D] hover:border-[#465870]'
              }`}
            >
              <div className="relative w-[52px] h-[52px] shrink-0">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
                  <circle
                    cx="28"
                    cy="28"
                    r={radius}
                    fill="none"
                    stroke="#232C38"
                    strokeWidth="4.5"
                  />
                  {!isZero && (
                    <circle
                      cx="28"
                      cy="28"
                      r={radius}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth="4.5"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                      className="transition-[stroke-dashoffset] duration-300"
                    />
                  )}
                </svg>
                <span
                  className={`absolute inset-0 flex items-center justify-center font-mono text-[11px] font-semibold tabular-nums ${
                    isZero ? 'text-[#8896AA]' : 'text-[#E3E8EF]'
                  }`}
                >
                  {pct}%
                </span>
              </div>

              <div className="min-w-0">
                <div className={`text-[12px] font-bold truncate ${titleTone}`}>
                  {SECTOR_LABELS[item.sector]}
                </div>
                <div className="font-mono text-[14px] font-bold text-[#E3E8EF] tabular-nums truncate">
                  {item.done}/{item.total} szt.
                </div>
                <div className="text-[11px] text-[#8896AA] tabular-nums truncate">
                  colli {item.colliIssued}/{item.colliTotal}
                </div>
                {!isZero && item.waiting > 0 && (
                  <div className="text-[10px] text-[#6E7D92] tabular-nums truncate">
                    Ocz.: {item.waiting}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

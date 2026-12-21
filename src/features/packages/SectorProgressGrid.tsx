import { ACTIVE_SECTORS, SECTOR_LABELS, type PackageRecord, type SectorProgress } from '../../types/packages';
import { PackageSector, PackageStatus } from '../../types/packages';

interface SectorProgressGridProps {
  packages: readonly PackageRecord[];
  selectedSector: PackageSector | null;
  onSelectSector: (sector: PackageSector) => void;
}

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
    <section aria-label="Postęp sektorów">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {stats.map((item) => {
          const isZero = item.total === 0;
          const isComplete = !isZero && item.done >= item.total;
          const ratio = isZero ? 0 : Math.min(1, item.done / item.total);
          const dashOffset = circumference * (1 - ratio);
          const active = selectedSector === item.sector;

          // WC (oraz każdy sektor) przy 0/0 jest neutralny #8896AA — NIGDY czerwony!
          const strokeColor = isZero
            ? '#465870'
            : isComplete
              ? '#3BB273'
              : '#6B9EC8';

          const valueTextColor = isZero
            ? 'text-[#8896AA]'
            : 'text-[#E3E8EF]';

          return (
            <button
              key={item.sector}
              type="button"
              onClick={() => onSelectSector(item.sector)}
              aria-pressed={active}
              className={`min-h-[76px] p-3 rounded-xl border text-left transition-colors flex items-center gap-3 min-w-0 ${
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
                    />
                  )}
                </svg>
                <span
                  className={`absolute inset-0 flex items-center justify-center font-mono text-[12px] font-semibold tabular-nums ${valueTextColor}`}
                >
                  {item.done}/{item.total}
                </span>
              </div>

              <div className="min-w-0">
                <div className="text-[13px] font-bold text-[#E3E8EF] truncate">
                  {SECTOR_LABELS[item.sector]}
                </div>
                <div className="text-[11px] text-[#8896AA] tabular-nums truncate">
                  {isZero ? 'colli 0/0' : `colli ${item.colliIssued}/${item.colliTotal}`}
                </div>
                {!isZero && (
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

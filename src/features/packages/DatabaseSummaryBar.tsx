import { Copy } from 'lucide-react';
import { PackageStatus, type PackageRecord } from '../../types/packages';
import { WarehouseFormatters } from '../../utils/formatters';

interface DatabaseSummaryBarProps {
  packages: readonly PackageRecord[];
  filteredAwbs: readonly string[];
  onCopyAll: () => void;
}

export function DatabaseSummaryBar({
  packages,
  filteredAwbs,
  onCopyAll,
}: DatabaseSummaryBarProps) {
  const real = packages.filter((p) => !p.isDemoOrTest);
  const inBuffer = real.filter((p) => p.status !== PackageStatus.WYDANE);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const issuedToday = real.filter(
    (p) => p.status === PackageStatus.WYDANE && p.updatedAt >= todayStart.getTime(),
  );

  const bufColli = inBuffer.reduce((s, p) => s + (p.colliTotal || 1), 0);
  const bufWeight = inBuffer.reduce((s, p) => s + (p.weightKg > 0 ? p.weightKg : 0), 0);
  const issColli = issuedToday.reduce((s, p) => s + (p.colliTotal || 1), 0);
  const issWeight = issuedToday.reduce((s, p) => s + (p.weightKg > 0 ? p.weightKg : 0), 0);

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[#8896AA]">
            W buforze
          </div>
          <div className="mt-0.5 text-[15px] font-bold text-[#E3E8EF] tabular-nums">
            {WarehouseFormatters.formatPackageCount(inBuffer.length)}
          </div>
          <div className="text-[11px] text-[#97A3B4] tabular-nums">
            {bufColli} colli · {WarehouseFormatters.formatWeightOrDash(bufWeight)}
          </div>
        </div>

        <div className="rounded-xl bg-[#141920] border border-[#3BB273]/35 p-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[#3BB273]">
            Wydane dzisiaj
          </div>
          <div className="mt-0.5 text-[15px] font-bold text-[#E3E8EF] tabular-nums">
            {WarehouseFormatters.formatPackageCount(issuedToday.length)}
          </div>
          <div className="text-[11px] text-[#97A3B4] tabular-nums">
            {issColli} colli · {WarehouseFormatters.formatWeightOrDash(issWeight)}
          </div>
        </div>
      </div>

      {filteredAwbs.length > 0 && (
        <button
          type="button"
          onClick={onCopyAll}
          className="w-full min-h-[38px] px-3 rounded-xl bg-[#141920] hover:bg-[#1B222C] border border-[#26303D] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5 tabular-nums"
        >
          <Copy className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
          <span>Kopiuj numery ({filteredAwbs.length})</span>
        </button>
      )}
    </div>
  );
}

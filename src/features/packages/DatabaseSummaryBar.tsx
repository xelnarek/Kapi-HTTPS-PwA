import { Copy, FolderPlus, ShieldCheck } from 'lucide-react';
import type { PackageRecord } from '../../types/packages';

interface DatabaseSummaryBarProps {
  filteredRecords: readonly PackageRecord[];
  selectedCount: number;
  onCopyAll: () => void;
  onOpenSectors: () => void;
}

export function DatabaseSummaryBar({
  filteredRecords,
  selectedCount,
  onCopyAll,
  onOpenSectors,
}: DatabaseSummaryBarProps) {
  const totalPackages = filteredRecords.length;
  const totalColli = filteredRecords.reduce((s, p) => s + Math.max(1, p.colliTotal || 1), 0);
  const copyCount = selectedCount > 0 ? selectedCount : totalPackages;

  return (
    <section
      aria-label="Kopiowanie AWB dla Administratora"
      className="rounded-2xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#97A3B4]">
          <ShieldCheck className="w-4 h-4 text-[#9E8EE8] shrink-0" aria-hidden="true" />
          <span>KOPIOWANIE AWB DLA ADMINISTRATORA</span>
        </div>
        <span className="font-mono text-[11px] text-[#97A3B4] tabular-nums shrink-0">
          {totalPackages} przesyłek ({totalColli} szt)
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={copyCount === 0}
          onClick={onCopyAll}
          className="min-h-[44px] px-2.5 rounded-xl bg-[#1B222C] border border-[#9E8EE8]/55 hover:border-[#9E8EE8] disabled:opacity-40 text-[12px] font-bold text-[#E3E8EF] flex items-center justify-center gap-1.5 tabular-nums transition-colors"
        >
          <Copy className="w-3.5 h-3.5 text-[#9E8EE8] shrink-0" aria-hidden="true" />
          <span className="truncate">KOPIUJ NUMERY ({copyCount})</span>
        </button>

        <button
          type="button"
          onClick={onOpenSectors}
          className="min-h-[44px] px-2.5 rounded-xl bg-[#0F1318] border border-[#26303D] hover:border-[#6B9EC8] text-[12px] font-bold text-[#E3E8EF] flex items-center justify-center gap-1.5 transition-colors"
        >
          <FolderPlus className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <span className="truncate">+ SEKTORY</span>
        </button>
      </div>
    </section>
  );
}

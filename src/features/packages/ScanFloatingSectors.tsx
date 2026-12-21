import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Layers } from 'lucide-react';
import {
  ACTIVE_SECTORS,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  type PackageRecord,
} from '../../types/packages';

interface ScanFloatingSectorsProps {
  packages: readonly PackageRecord[];
  selectedSector: PackageSector;
  onSelectSector: (sector: PackageSector) => void;
}

export function ScanFloatingSectors({
  packages,
  selectedSector,
  onSelectSector,
}: ScanFloatingSectorsProps) {
  const [collapsed, setCollapsed] = useState(true);

  const stats = useMemo(() => {
    const real = packages.filter((p) => !p.isDemoOrTest);
    return ACTIVE_SECTORS.map((sec) => {
      const items = real.filter((p) => p.sector === sec);
      const total = items.length;
      const done = items.filter((p) => p.status === PackageStatus.WYDANE).length;
      return { sector: sec, done, total };
    });
  }, [packages]);

  return (
    <div
      className="fixed right-3 z-30 max-w-[260px] rounded-2xl bg-[#141920]/95 backdrop-blur border border-[#313E50] shadow-xl overflow-hidden"
      style={{ bottom: 'calc(68px + env(safe-area-inset-bottom, 0px))' }}
    >
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        aria-expanded={!collapsed}
        className="w-full min-h-[40px] px-3 flex items-center justify-between gap-2 text-[12px] font-semibold text-[#E3E8EF] hover:bg-[#1B222C]"
      >
        <span className="flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
          <span>Sektor: {SECTOR_LABELS[selectedSector]}</span>
        </span>
        {collapsed ? (
          <ChevronUp className="w-4 h-4 text-[#8896AA]" aria-hidden="true" />
        ) : (
          <ChevronDown className="w-4 h-4 text-[#8896AA]" aria-hidden="true" />
        )}
      </button>

      {!collapsed && (
        <div className="p-2 pt-0 grid grid-cols-2 gap-1.5">
          {stats.map((st) => {
            const active = selectedSector === st.sector;
            const isNeutralWc = st.sector === PackageSector.WC && st.total === 0;
            return (
              <button
                key={st.sector}
                type="button"
                onClick={() => {
                  onSelectSector(st.sector);
                  setCollapsed(true);
                }}
                aria-pressed={active}
                className={`min-h-[38px] px-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-1.5 ${
                  active
                    ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#0F1318] border-[#26303D] text-[#97A3B4] hover:text-[#E3E8EF]'
                }`}
              >
                <span className="text-[11px] font-semibold truncate">{SECTOR_LABELS[st.sector]}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    isNeutralWc ? 'text-[#8896AA]' : 'text-[#E3E8EF]'
                  }`}
                >
                  {st.done}/{st.total}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

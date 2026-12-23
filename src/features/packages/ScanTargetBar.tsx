import { Printer } from 'lucide-react';
import {
  ALL_SECTORS,
  PACKAGE_STATUSES,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  STATUS_LABELS,
} from '../../types/packages';

interface ScanTargetBarProps {
  targetStatus: PackageStatus;
  selectedSector: PackageSector;
  canPrint: boolean;
  onSelectStatus: (status: PackageStatus) => void;
  onSelectSector: (sector: PackageSector) => void;
  onPrintLabel: () => void;
}

export function ScanTargetBar({
  targetStatus,
  selectedSector,
  canPrint,
  onSelectStatus,
  onSelectSector,
  onPrintLabel,
}: ScanTargetBarProps) {
  const statusTone = (st: PackageStatus, active: boolean) => {
    if (!active) return 'bg-[#0F1318] border-[#26303D] text-[#8896AA] hover:text-[#E3E8EF]';
    if (st === PackageStatus.WYDANE) return 'bg-[#3BB273]/18 border-[#3BB273] text-[#E3E8EF]';
    if (st === PackageStatus.ZOSTAJE) return 'bg-[#6B9EC8]/20 border-[#6B9EC8] text-[#E3E8EF]';
    return 'bg-[#D6983A]/18 border-[#D6983A] text-[#E3E8EF]';
  };

  return (
    <section className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5 space-y-2.5" aria-label="Cel skanowania">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#8896AA]">
            Docelowy status skanu
          </span>
          <button
            type="button"
            disabled={!canPrint}
            onClick={onPrintLabel}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] disabled:opacity-40 text-[11px] font-semibold text-[#E3E8EF] flex items-center gap-1 shrink-0"
          >
            <Printer className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
            <span>DRUKUJ ETYKIETĘ</span>
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Docelowy status">
          {PACKAGE_STATUSES.map((st) => {
            const active = targetStatus === st;
            return (
              <button
                key={st}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectStatus(st)}
                className={`min-h-[40px] px-1.5 rounded-lg border text-[11px] font-bold uppercase tracking-tight truncate transition-all duration-150 active:scale-[0.97] ${statusTone(st, active)}`}
              >
                {STATUS_LABELS[st].toUpperCase()}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1">
        <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#8896AA]">
          Sektor docelowy
        </span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Wybór sektora">
          {ALL_SECTORS.map((sec) => {
            const active = selectedSector === sec;
            return (
              <button
                key={sec}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectSector(sec)}
                className={`min-h-[38px] px-2.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap transition-all duration-150 active:scale-[0.96] ${
                  active
                    ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF] shadow-[0_0_0_1px_rgba(107,158,200,0.25)]'
                    : 'bg-[#0F1318] border-[#26303D] text-[#8896AA] hover:text-[#E3E8EF]'
                }`}
              >
                {sec === PackageSector.BRAK ? 'BRAK' : SECTOR_LABELS[sec]}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

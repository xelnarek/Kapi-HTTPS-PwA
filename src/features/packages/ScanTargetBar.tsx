import { Printer } from 'lucide-react';
import {
  ALL_SECTORS,
  PackageSector,
  SECTOR_LABELS,
} from '../../types/packages';

interface ScanTargetBarProps {
  selectedSector: PackageSector;
  canPrint: boolean;
  onSelectSector: (sector: PackageSector) => void;
  onPrintLabel: () => void;
}

export function ScanTargetBar({
  selectedSector,
  canPrint,
  onSelectSector,
  onPrintLabel,
}: ScanTargetBarProps) {
  const isIssuingSector = selectedSector !== PackageSector.BRAK;

  return (
    <section className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5 space-y-2" aria-label="Sektor docelowy skanowania">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#8896AA]">
          Sektor docelowy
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
                  ? sec === PackageSector.BRAK
                    ? 'bg-[#3BB273]/15 border-[#3BB273] text-[#E3E8EF]'
                    : 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF] shadow-[0_0_0_1px_rgba(107,158,200,0.25)]'
                  : 'bg-[#0F1318] border-[#26303D] text-[#8896AA] hover:text-[#E3E8EF]'
              }`}
            >
              {sec === PackageSector.BRAK ? 'BRAK' : SECTOR_LABELS[sec]}
            </button>
          );
        })}
      </div>

      <p className="text-[11px] text-[#8896AA] leading-snug">
        {isIssuingSector
          ? `Aktywny sektor ${SECTOR_LABELS[selectedSector]}: zeskanowanie nada sektor i wyda paczkę (WYDANE).`
          : 'Brak sektora: skan przenosi z OCZEKIWANIA na ZOSTAJE (kolejne skany w ZOSTAJE bez zmian).'}
      </p>
    </section>
  );
}

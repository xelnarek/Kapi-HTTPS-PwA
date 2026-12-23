import { CheckSquare, FileDown, FileJson, Printer, Trash2 } from 'lucide-react';
import { WarehouseFormatters } from '../../utils/formatters';

export type DbViewTab = 'TO_SORT' | 'ISSUED_HISTORY';

interface DatabaseActionToolbarProps {
  viewTab: DbViewTab;
  toSortCount: number;
  toSortColli: number;
  issuedCount: number;
  issuedColli: number;
  selectionMode: boolean;
  printCount: number;
  canDelete: boolean;
  onSelectViewTab: (tab: DbViewTab) => void;
  onExportReport: () => void;
  onToggleSelectionMode: () => void;
  onOpenPrint: () => void;
  onOpenClearConfirm: () => void;
  onOpenMigration: () => void;
}

export function DatabaseActionToolbar({
  viewTab,
  toSortCount,
  toSortColli,
  issuedCount,
  issuedColli,
  selectionMode,
  printCount,
  canDelete,
  onSelectViewTab,
  onExportReport,
  onToggleSelectionMode,
  onOpenPrint,
  onOpenClearConfirm,
  onOpenMigration,
}: DatabaseActionToolbarProps) {
  return (
    <>
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#0F1318] border border-[#26303D]">
        <button
          type="button"
          onClick={() => onSelectViewTab('TO_SORT')}
          className={`min-h-[48px] px-2 py-1 rounded-xl text-center transition-colors ${
            viewTab === 'TO_SORT'
              ? 'bg-[#141920] border border-[#9E8EE8]/65 text-[#E3E8EF]'
              : 'text-[#8896AA] hover:text-[#E3E8EF] border border-transparent'
          }`}
        >
          <div className="text-[11px] font-bold uppercase tracking-wide truncate">DO ROZDZIELENIA</div>
          <div className="text-[10px] font-mono text-[#9E8EE8] tabular-nums">
            {WarehouseFormatters.formatPackageCount(toSortCount)} • {toSortColli} colli
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSelectViewTab('ISSUED_HISTORY')}
          className={`min-h-[48px] px-2 py-1 rounded-xl text-center transition-colors ${
            viewTab === 'ISSUED_HISTORY'
              ? 'bg-[#141920] border border-[#9E8EE8]/65 text-[#E3E8EF]'
              : 'text-[#8896AA] hover:text-[#E3E8EF] border border-transparent'
          }`}
        >
          <div className="text-[11px] font-bold uppercase tracking-wide truncate">HISTORIA WYDANYCH</div>
          <div className="text-[10px] font-mono text-[#8896AA] tabular-nums">
            {WarehouseFormatters.formatPackageCount(issuedCount)} • {issuedColli} colli
          </div>
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
        <button
          type="button"
          onClick={onExportReport}
          className="min-h-[42px] px-2 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#465870] text-[11px] font-bold text-[#E3E8EF] flex items-center justify-center gap-1.5"
        >
          <FileDown className="w-3.5 h-3.5 text-[#E06C6C] shrink-0" aria-hidden="true" />
          <span className="truncate">RAPORT</span>
        </button>

        <button
          type="button"
          onClick={onToggleSelectionMode}
          aria-pressed={selectionMode}
          className={`min-h-[42px] px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
            selectionMode
              ? 'bg-[#1B222C] border-[#9E8EE8] text-[#E3E8EF]'
              : 'bg-[#141920] border-[#26303D] hover:border-[#465870] text-[#E3E8EF]'
          }`}
        >
          <CheckSquare className="w-3.5 h-3.5 text-[#9E8EE8] shrink-0" aria-hidden="true" />
          <span className="truncate">ZAZNACZ</span>
        </button>

        <button
          type="button"
          onClick={onOpenPrint}
          className="min-h-[42px] px-2 rounded-xl bg-[#82B0D6] hover:bg-[#95BEE0] text-[#0B0E12] text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
        >
          <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">DRUK ({printCount})</span>
        </button>

        <button
          type="button"
          disabled={!canDelete}
          title={canDelete ? 'Wyczyść bieżącą listę paczek' : 'Wymaga roli Kierownika lub Administratora'}
          onClick={onOpenClearConfirm}
          className="min-h-[42px] px-2 rounded-xl bg-[#141920] border border-[#E06C6C]/40 hover:bg-[#E06C6C]/12 text-[11px] font-bold text-[#E06C6C] flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">WYCZYŚĆ</span>
        </button>

        <button
          type="button"
          onClick={onOpenMigration}
          className="col-span-2 sm:col-span-1 min-h-[42px] px-2 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#465870] text-[11px] font-bold text-[#97A3B4] hover:text-[#E3E8EF] flex items-center justify-center gap-1.5"
        >
          <FileJson className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <span className="truncate">JSON v10</span>
        </button>
      </div>
    </>
  );
}

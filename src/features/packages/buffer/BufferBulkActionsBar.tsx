import { CheckCheck, Clock, Inbox, Trash2 } from 'lucide-react';
import { PackageStatus } from '../../../types/packages';

interface BufferBulkActionsBarProps {
  totalCount: number;
  committableCount: number;
  committing: boolean;
  onSetAllStatus: (status: PackageStatus) => void;
  onConfirmOk: () => void;
  onClearAll: () => void;
}

export function BufferBulkActionsBar({
  totalCount,
  committableCount,
  committing,
  onSetAllStatus,
  onConfirmOk,
  onClearAll,
}: BufferBulkActionsBarProps) {
  if (totalCount === 0) return null;

  return (
    <div className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5 space-y-2">
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => onSetAllStatus(PackageStatus.OCZEKIWANIE)}
          className="min-h-[36px] px-2 rounded-lg bg-[#0F1318] border border-[#D6983A]/45 text-[11px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1"
        >
          <Clock className="w-3.5 h-3.5 text-[#D6983A] shrink-0" aria-hidden="true" />
          <span className="truncate">Wszystkie: OCZEKIWANIE</span>
        </button>
        <button
          type="button"
          onClick={() => onSetAllStatus(PackageStatus.ZOSTAJE)}
          className="min-h-[36px] px-2 rounded-lg bg-[#0F1318] border border-[#6B9EC8]/55 text-[11px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1"
        >
          <Inbox className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <span className="truncate">Wszystkie: ZOSTAJE</span>
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onClearAll}
          className="min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#97A3B4] hover:text-[#E06C6C] flex items-center gap-1.5 shrink-0"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
          <span>Wyczyść</span>
        </button>
        <button
          type="button"
          disabled={committableCount === 0 || committing}
          onClick={onConfirmOk}
          className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-45 text-[#0B0E12] text-[12px] font-bold tabular-nums flex items-center justify-center gap-1.5"
        >
          <CheckCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{committing ? 'Zapisywanie…' : `Zatwierdź OK (${committableCount})`}</span>
        </button>
      </div>
    </div>
  );
}

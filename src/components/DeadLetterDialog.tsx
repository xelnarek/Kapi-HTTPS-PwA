import { AlertTriangle, RefreshCw, Trash2, X } from 'lucide-react';
import type { SyncOutboxItem } from '../types/sync';
import { WarehouseFormatters } from '../utils/formatters';

interface DeadLetterDialogProps {
  open: boolean;
  items: readonly SyncOutboxItem[];
  onClose: () => void;
  onRetry: (id: number) => void;
  onRetryAll?: () => void;
  onCancel: (id: number) => void;
}

export function DeadLetterDialog({
  open,
  items,
  onClose,
  onRetry,
  onRetryAll,
  onCancel,
}: DeadLetterDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Błędy kolejki wysyłki"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 shadow-2xl space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-[#E06C6C]" aria-hidden="true" />
            <h2 className="text-[16px] font-semibold text-[#E3E8EF]">
              Niewysłane zmiany ({items.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            aria-label="Zamknij"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {items.length > 1 && onRetryAll && (
          <button
            type="button"
            onClick={onRetryAll}
            className="w-full min-h-[40px] px-3 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-semibold flex items-center justify-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ponów wszystkie ({items.length})</span>
          </button>
        )}

        {items.length === 0 ? (
          <p className="text-[13px] text-[#97A3B4] py-4 text-center">
            Brak zablokowanych wpisów w kolejce.
          </p>
        ) : (
          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {items.map((item) => (
              <div
                key={item.id ?? item.clientOpId}
                className="rounded-xl bg-[#141920] border border-[#E06C6C]/40 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[12px] font-semibold text-[#E3E8EF] truncate">
                    {item.entityType} · {item.entityKey}
                  </span>
                  <span className="text-[11px] text-[#8896AA] tabular-nums shrink-0">
                    {WarehouseFormatters.formatDateTimeShort(item.createdAt)}
                  </span>
                </div>
                <p className="text-[12px] text-[#E06C6C]">
                  {item.lastError ?? 'Przekroczono limit 8 prób wysyłki.'}
                </p>
                {item.id !== undefined && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onRetry(item.id!)}
                      className="min-h-[38px] px-2.5 rounded-lg bg-[#232C38] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
                      <span>Ponów</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onCancel(item.id!)}
                      className="min-h-[38px] px-2.5 rounded-lg bg-[#141920] border border-[#E06C6C]/40 text-[12px] font-semibold text-[#E06C6C] flex items-center justify-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Usuń</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

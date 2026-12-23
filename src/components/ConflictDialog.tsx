import { AlertTriangle, Lock, RefreshCw, X } from 'lucide-react';
import type { SyncConflictRecord } from '../types/sync';
import { WarehouseFormatters } from '../utils/formatters';

interface ConflictDialogProps {
  open: boolean;
  conflicts: readonly SyncConflictRecord[];
  onClose: () => void;
  onAcceptServer: (conflictId: string) => void;
  onKeepLocal: (conflictId: string) => void;
}

/**
 * Dialog rozwiązywania konfliktów serverUpdatedAt.
 * Wyjątek bezpieczeństwa: przy konflikcie blokady palety (activeDispatchId)
 * NIE udostępnia ślepego „Zachowaj moją zmianę" — wymusza odświeżenie z serwera.
 */
export function ConflictDialog({
  open,
  conflicts,
  onClose,
  onAcceptServer,
  onKeepLocal,
}: ConflictDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Konflikty synchronizacji"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 shadow-2xl space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-[#D6983A]" aria-hidden="true" />
            <h2 className="text-[16px] font-semibold text-[#E3E8EF]">
              Konflikty danych ({conflicts.length})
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

        {conflicts.length === 0 ? (
          <p className="text-[13px] text-[#97A3B4] py-4 text-center">
            Brak konfliktów do rozstrzygnięcia.
          </p>
        ) : (
          <div className="max-h-80 overflow-y-auto space-y-2.5 pr-1">
            {conflicts.map((conflict) => {
              const isDispatchLock = Boolean(conflict.lockedActiveDispatchId);
              return (
                <div
                  key={conflict.id}
                  className="rounded-xl bg-[#141920] border border-[#D6983A]/45 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[12px] font-semibold text-[#E3E8EF] truncate">
                      {conflict.entityType} · {conflict.displayKey ?? conflict.entityKey}
                    </span>
                    <span className="text-[11px] text-[#8896AA] tabular-nums shrink-0">
                      {WarehouseFormatters.formatDateTimeShort(conflict.createdAt)}
                    </span>
                  </div>

                  <div className="space-y-1 text-[12px]">
                    <p className="text-[#97A3B4]">
                      Twoja zmiana: <span className="text-[#E3E8EF]">{conflict.localSummary}</span>
                    </p>
                    <p className="text-[#97A3B4]">
                      Wersja serwera: <span className="text-[#E3E8EF]">{conflict.remoteSummary}</span>
                    </p>
                  </div>

                  {isDispatchLock ? (
                    <div className="space-y-2">
                      <div className="rounded-lg bg-[#E06C6C]/12 border border-[#E06C6C]/40 px-2.5 py-2 text-[12px] text-[#E06C6C] flex items-start gap-2">
                        <Lock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          Paleta jest zablokowana przez wydanie{' '}
                          <span className="font-mono font-semibold">
                            {conflict.lockedActiveDispatchId}
                          </span>
                          . Nie można nadpisać blokady — odśwież stan z serwera.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAcceptServer(conflict.id)}
                        className="w-full min-h-[42px] px-3 rounded-lg bg-[#6B9EC8] text-[#0B0E12] text-[12px] font-semibold flex items-center justify-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Odśwież i przyjmij z serwera</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => onAcceptServer(conflict.id)}
                        className="min-h-[40px] px-2.5 rounded-lg bg-[#232C38] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF]"
                      >
                        Przyjmij z serwera
                      </button>
                      <button
                        type="button"
                        onClick={() => onKeepLocal(conflict.id)}
                        className="min-h-[40px] px-2.5 rounded-lg bg-[#6B9EC8] text-[#0B0E12] text-[12px] font-semibold"
                      >
                        Zachowaj moją zmianę
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

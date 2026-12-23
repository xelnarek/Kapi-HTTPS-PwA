import { AlertTriangle, CheckCircle2, CloudOff, RefreshCw, ShieldAlert } from 'lucide-react';
import type { ConnectionState } from '../types/sync';

interface SyncStatusPopoverProps {
  open: boolean;
  repoMode: 'MOCK' | 'FIREBASE';
  statusLabel: string;
  connection: ConnectionState;
  pendingCount: number;
  deadLetterCount: number;
  conflictCount?: number;
  onlineDevicesCount?: number;
  pausedForAuth?: boolean;
  lastSyncAt?: number | null;
  onSyncNow: () => void;
  onOpenDeadLetters: () => void;
  onOpenConflicts?: () => void;
  onClose: () => void;
}

function formatSyncTime(ts: number | null | undefined): string {
  if (!ts) return 'Brak w tej sesji';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 10) return 'przed chwilą';
  if (diffSec < 60) return `${diffSec} s temu`;
  return new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function SyncStatusPopover({
  open,
  repoMode,
  statusLabel,
  connection,
  pendingCount,
  deadLetterCount,
  conflictCount = 0,
  onlineDevicesCount,
  pausedForAuth = false,
  lastSyncAt,
  onSyncNow,
  onOpenDeadLetters,
  onOpenConflicts,
  onClose,
}: SyncStatusPopoverProps) {
  if (!open) return null;

  const isLocal = repoMode === 'MOCK';
  const Icon =
    connection === 'OFFLINE'
      ? CloudOff
      : connection === 'SYNC'
        ? RefreshCw
        : CheckCircle2;
  const iconTone =
    connection === 'OFFLINE'
      ? 'text-[#E06C6C]'
      : connection === 'SYNC'
        ? 'text-[#D6983A]'
        : isLocal
          ? 'text-[#6B9EC8]'
          : 'text-[#3BB273]';

  return (
    <>
      <button
        type="button"
        aria-label="Zamknij panel synchronizacji"
        className="fixed inset-0 z-50 cursor-default"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-label="Stan połączenia i kolejki synchronizacji"
        className="fixed top-[60px] left-3 right-3 sm:absolute sm:top-auto sm:left-auto sm:right-0 sm:mt-1.5 sm:w-72 z-[60] rounded-xl bg-[#1B222C] border border-[#313E50] shadow-2xl p-3.5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Icon className={`w-4 h-4 shrink-0 ${iconTone} ${connection === 'SYNC' ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span className="text-[13px] font-semibold text-[#E3E8EF]">
              {isLocal ? `Tryb: ${statusLabel}` : connection === 'LIVE' ? 'Połączenie na żywo' : connection === 'SYNC' ? 'Synchronizacja…' : 'Tryb offline'}
            </span>
          </div>
          <span className={`text-[11px] font-mono font-semibold ${iconTone}`}>{statusLabel}</span>
        </div>

        <dl className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[12px] tabular-nums bg-[#141920] rounded-lg border border-[#26303D] p-2.5">
          <dt className="text-[#8896AA]">Ostatnia wysyłka</dt>
          <dd className="text-[#E3E8EF] font-mono text-right">{formatSyncTime(lastSyncAt)}</dd>
          <dt className="text-[#8896AA]">W kolejce offline</dt>
          <dd className={`font-mono text-right ${pendingCount > 0 ? 'text-[#D6983A]' : 'text-[#E3E8EF]'}`}>
            {pendingCount}
          </dd>
          <dt className="text-[#8896AA]">Błędy wysyłki</dt>
          <dd className={`font-mono text-right ${deadLetterCount > 0 ? 'text-[#E06C6C]' : 'text-[#3BB273]'}`}>
            {deadLetterCount}
          </dd>
          {repoMode === 'FIREBASE' && onlineDevicesCount !== undefined && (
            <>
              <dt className="text-[#8896AA]">Urządzenia online</dt>
              <dd className="text-[#3BB273] font-mono text-right">{onlineDevicesCount}</dd>
            </>
          )}
          {conflictCount > 0 && (
            <>
              <dt className="text-[#8896AA]">Konflikty</dt>
              <dd className="text-[#D6983A] font-mono text-right">{conflictCount}</dd>
            </>
          )}
        </dl>

        {pausedForAuth && (
          <div className="flex items-start gap-2 rounded-lg bg-[#E06C6C]/10 border border-[#E06C6C]/35 p-2 text-[11px] text-[#E3E8EF]">
            <ShieldAlert className="w-4 h-4 text-[#E06C6C] shrink-0 mt-0.5" aria-hidden="true" />
            <span>Kolejka wstrzymana do odświeżenia sesji. Kliknij „Synchronizuj teraz”.</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2">
          <button
            type="button"
            onClick={() => {
              onSyncNow();
              onClose();
            }}
            className="w-full min-h-[40px] px-3 rounded-lg bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Synchronizuj teraz</span>
          </button>

          {conflictCount > 0 && onOpenConflicts && (
            <button
              type="button"
              onClick={() => {
                onOpenConflicts();
                onClose();
              }}
              className="w-full min-h-[38px] px-3 rounded-lg bg-[#141920] border border-[#D6983A]/55 hover:border-[#D6983A] text-[#D6983A] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Rozwiąż konflikty ({conflictCount})</span>
            </button>
          )}

          {deadLetterCount > 0 && (
            <button
              type="button"
              onClick={() => {
                onOpenDeadLetters();
                onClose();
              }}
              className="w-full min-h-[38px] px-3 rounded-lg bg-[#141920] border border-[#E06C6C]/45 hover:border-[#E06C6C] text-[#E06C6C] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Otwórz błędy kolejki ({deadLetterCount})</span>
            </button>
          )}
        </div>
      </div>
    </>
  );
}

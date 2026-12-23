import { type ReactNode } from 'react';
import { AlertTriangle, CloudOff, RefreshCw } from 'lucide-react';
import type { Department, GlobalTab, PaczkiTab } from '../types/auth';
import type { ConnectionState } from '../types/sync';
import { TopBar } from './TopBar';
import { BottomBar } from './BottomBar';
import { StorageHealthBanner } from './StorageHealthBanner';

interface AppShellProps {
  title: string;
  department: Department;
  paczkiTab: PaczkiTab;
  globalTab: GlobalTab;
  pendingPackagesCount?: number;
  repoMode: 'MOCK' | 'FIREBASE';
  statusLabelOverride?: string;
  connection: ConnectionState;
  pendingCount: number;
  deadLetterCount: number;
  conflictCount?: number;
  onlineDevicesCount?: number;
  pausedForAuth?: boolean;
  lastSyncAt?: number | null;
  quotaExceeded: boolean;
  updateAvailable: boolean;
  printerConnected: boolean;
  printerQueuedCount?: number;
  printerHasError?: boolean;
  ttsMuted: boolean;
  hidEnabled?: boolean;
  hasPlVoice: boolean;
  onSyncNow?: () => void;
  onSelectPaczkiTab: (tab: PaczkiTab) => void;
  onSelectGlobalTab: (tab: GlobalTab) => void;
  onToggleTts: () => void;
  onToggleHid?: () => void;
  onOpenVoiceSettings?: () => void;
  onOpenShiftHandover?: () => void;
  onOpenZebra: () => void;
  onSwitchDepartment: () => void;
  onOpenDeadLetters: () => void;
  onOpenConflicts?: () => void;
  onApplySwUpdate: () => void;
  onLogout: () => void;
  children: ReactNode;
}

export function AppShell({
  title,
  department,
  paczkiTab,
  globalTab,
  pendingPackagesCount = 0,
  repoMode,
  statusLabelOverride,
  connection,
  pendingCount,
  deadLetterCount,
  conflictCount = 0,
  onlineDevicesCount,
  pausedForAuth = false,
  lastSyncAt = null,
  quotaExceeded,
  updateAvailable,
  printerConnected,
  printerQueuedCount = 0,
  printerHasError = false,
  ttsMuted,
  hidEnabled,
  hasPlVoice,
  onSyncNow,
  onSelectPaczkiTab,
  onSelectGlobalTab,
  onToggleTts,
  onToggleHid,
  onOpenVoiceSettings,
  onOpenShiftHandover,
  onOpenZebra,
  onSwitchDepartment,
  onOpenDeadLetters,
  onOpenConflicts,
  onApplySwUpdate,
  onLogout,
  children,
}: AppShellProps) {
  return (
    <div className="min-h-dvh flex flex-col bg-[#0B0E12] text-[#97A3B4]">
      <TopBar
        title={title}
        repoMode={repoMode}
        statusLabelOverride={statusLabelOverride}
        connection={connection}
        pendingCount={pendingCount}
        deadLetterCount={deadLetterCount}
        conflictCount={conflictCount}
        onlineDevicesCount={onlineDevicesCount}
        pausedForAuth={pausedForAuth}
        lastSyncAt={lastSyncAt}
        printerConnected={printerConnected}
        printerQueuedCount={printerQueuedCount}
        printerHasError={printerHasError}
        ttsMuted={ttsMuted}
        hidEnabled={hidEnabled}
        department={department}
        hasPlVoice={hasPlVoice}
        onSyncNow={onSyncNow}
        onToggleTts={onToggleTts}
        onToggleHid={onToggleHid}
        onOpenVoiceSettings={onOpenVoiceSettings}
        onOpenShiftHandover={onOpenShiftHandover}
        onOpenZebra={onOpenZebra}
        onSwitchDepartment={onSwitchDepartment}
        onOpenDeadLetters={onOpenDeadLetters}
        onOpenConflicts={onOpenConflicts}
        onLogout={onLogout}
      />

      {(connection === 'OFFLINE' || (connection === 'SYNC' && pendingCount > 0)) && (
        <div
          role="status"
          className={`no-print border-b px-3 py-2 text-[12px] text-[#E3E8EF] ${
            connection === 'OFFLINE'
              ? 'bg-[#E06C6C]/12 border-[#E06C6C]/35'
              : 'bg-[#D6983A]/10 border-[#D6983A]/35'
          }`}
        >
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {connection === 'OFFLINE' ? (
                <CloudOff className="w-4 h-4 text-[#E06C6C] shrink-0" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-4 h-4 text-[#D6983A] animate-spin shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">
                {connection === 'OFFLINE'
                  ? pausedForAuth
                    ? 'Kolejka wstrzymana — odśwież sesję, aby wysłać zmiany.'
                    : `Tryb offline — zapisuję lokalnie.${pendingCount > 0 ? ` W kolejce: ${pendingCount} (auto-wysyłka po powrocie sieci).` : ''}`
                  : `Synchronizacja kolejki offline (${pendingCount})…`}
              </span>
            </div>
            {connection === 'OFFLINE' && onSyncNow && (
              <button
                type="button"
                onClick={onSyncNow}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[11px] font-semibold text-[#E3E8EF] whitespace-nowrap shrink-0"
              >
                Ponów
              </button>
            )}
          </div>
        </div>
      )}

      {quotaExceeded && (
        <div
          role="alert"
          className="no-print bg-[#E06C6C]/15 border-b border-[#E06C6C]/40 px-3 py-2.5 text-[13px] text-[#E3E8EF]"
        >
          <div className="max-w-6xl mx-auto flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#E06C6C] shrink-0" aria-hidden="true" />
            <span>
              Brak wolnego miejsca w pamięci urządzenia. Usuń stare szkice lub zsynchronizuj dane, aby kontynuować zapis.
            </span>
          </div>
        </div>
      )}

      <StorageHealthBanner />

      {updateAvailable && (
        <div
          role="status"
          className="no-print bg-[#1B222C] border-b border-[#6B9EC8]/50 px-3 py-2.5 text-[13px] text-[#E3E8EF]"
        >
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
            <span>Dostępna jest nowa wersja aplikacji KapiKluska WMS.</span>
            <button
              type="button"
              onClick={onApplySwUpdate}
              className="min-h-[40px] px-3 rounded-lg bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Odśwież</span>
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 pt-3 pb-[84px] min-w-0 print:max-w-none print:p-0">
        {children}
      </main>

      <BottomBar
        department={department}
        paczkiTab={paczkiTab}
        globalTab={globalTab}
        pendingPackagesCount={pendingPackagesCount}
        onSelectPaczkiTab={onSelectPaczkiTab}
        onSelectGlobalTab={onSelectGlobalTab}
      />
    </div>
  );
}

import { type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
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
  repoMode: 'MOCK' | 'FIREBASE';
  statusLabelOverride?: string;
  connection: ConnectionState;
  pendingCount: number;
  deadLetterCount: number;
  quotaExceeded: boolean;
  updateAvailable: boolean;
  printerConnected: boolean;
  printerQueuedCount?: number;
  printerHasError?: boolean;
  ttsMuted: boolean;
  hidEnabled?: boolean;
  hasPlVoice: boolean;
  onSelectPaczkiTab: (tab: PaczkiTab) => void;
  onSelectGlobalTab: (tab: GlobalTab) => void;
  onToggleTts: () => void;
  onToggleHid?: () => void;
  onOpenVoiceSettings?: () => void;
  onOpenShiftHandover?: () => void;
  onOpenZebra: () => void;
  onSwitchDepartment: () => void;
  onOpenDeadLetters: () => void;
  onApplySwUpdate: () => void;
  onLogout: () => void;
  children: ReactNode;
}

export function AppShell({
  title,
  department,
  paczkiTab,
  globalTab,
  repoMode,
  statusLabelOverride,
  connection,
  pendingCount,
  deadLetterCount,
  quotaExceeded,
  updateAvailable,
  printerConnected,
  printerQueuedCount = 0,
  printerHasError = false,
  ttsMuted,
  hidEnabled,
  hasPlVoice,
  onSelectPaczkiTab,
  onSelectGlobalTab,
  onToggleTts,
  onToggleHid,
  onOpenVoiceSettings,
  onOpenShiftHandover,
  onOpenZebra,
  onSwitchDepartment,
  onOpenDeadLetters,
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
        printerConnected={printerConnected}
        printerQueuedCount={printerQueuedCount}
        printerHasError={printerHasError}
        ttsMuted={ttsMuted}
        hidEnabled={hidEnabled}
        department={department}
        hasPlVoice={hasPlVoice}
        onToggleTts={onToggleTts}
        onToggleHid={onToggleHid}
        onOpenVoiceSettings={onOpenVoiceSettings}
        onOpenShiftHandover={onOpenShiftHandover}
        onOpenZebra={onOpenZebra}
        onSwitchDepartment={onSwitchDepartment}
        onOpenDeadLetters={onOpenDeadLetters}
        onLogout={onLogout}
      />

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
        onSelectPaczkiTab={onSelectPaczkiTab}
        onSelectGlobalTab={onSelectGlobalTab}
      />
    </div>
  );
}

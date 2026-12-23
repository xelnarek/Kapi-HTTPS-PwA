import { useEffect, useState } from 'react';
import {
  MoreVertical,
  Printer,
  RefreshCw,
  Volume2,
  VolumeX,
  ArrowLeftRight,
  LogOut,
  AlertTriangle,
  Download,
  ScanBarcode,
  FileSpreadsheet,
  Sliders,
} from 'lucide-react';
import { SyncStatusPopover } from './SyncStatusPopover';
import type { ConnectionState } from '../types/sync';
import type { Department } from '../types/auth';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface TopBarProps {
  title: string;
  repoMode: 'MOCK' | 'FIREBASE';
  statusLabelOverride?: string;
  connection: ConnectionState;
  pendingCount: number;
  deadLetterCount: number;
  conflictCount?: number;
  onlineDevicesCount?: number;
  pausedForAuth?: boolean;
  lastSyncAt?: number | null;
  printerConnected: boolean;
  printerQueuedCount?: number;
  printerHasError?: boolean;
  ttsMuted: boolean;
  hidEnabled?: boolean;
  department: Department;
  hasPlVoice: boolean;
  onSyncNow?: () => void;
  onToggleTts: () => void;
  onToggleHid?: () => void;
  onOpenVoiceSettings?: () => void;
  onOpenShiftHandover?: () => void;
  onOpenZebra: () => void;
  onSwitchDepartment: () => void;
  onOpenDeadLetters: () => void;
  onOpenConflicts?: () => void;
  onLogout: () => void;
}

export function TopBar({
  title,
  repoMode,
  statusLabelOverride,
  connection,
  pendingCount,
  deadLetterCount,
  conflictCount = 0,
  onlineDevicesCount,
  pausedForAuth = false,
  lastSyncAt = null,
  printerConnected,
  printerQueuedCount = 0,
  printerHasError = false,
  ttsMuted,
  hidEnabled = false,
  department,
  hasPlVoice,
  onSyncNow,
  onToggleTts,
  onToggleHid,
  onOpenVoiceSettings,
  onOpenShiftHandover,
  onOpenZebra,
  onSwitchDepartment,
  onOpenDeadLetters,
  onOpenConflicts,
  onLogout,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    setIsStandalone(
      window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true,
    );
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    setMenuOpen(false);
  };

  const isMockMode = repoMode === 'MOCK';
  const badgeLabel =
    isMockMode && connection === 'LIVE' ? (statusLabelOverride ?? 'MOCK') : connection;

  const statusColor =
    isMockMode && connection === 'LIVE'
      ? statusLabelOverride
        ? 'bg-[#6B9EC8]'
        : 'bg-[#8896AA]'
      : connection === 'LIVE'
        ? 'bg-[#3BB273]'
        : connection === 'SYNC'
          ? 'bg-[#D6983A]'
          : 'bg-[#E06C6C]';

  const statusTextColor =
    isMockMode && connection === 'LIVE'
      ? 'text-[#97A3B4]'
      : connection === 'LIVE'
        ? 'text-[#3BB273]'
        : connection === 'SYNC'
          ? 'text-[#D6983A]'
          : 'text-[#E06C6C]';

  const printerDotColor = printerHasError
    ? 'bg-[#E06C6C]'
    : printerConnected
      ? 'bg-[#3BB273]'
      : printerQueuedCount > 0
        ? 'bg-[#D6983A]'
        : 'bg-[#97A3B4]';

  return (
    <header className="no-print sticky top-0 z-40 w-full bg-[#0F1318] border-b border-[#26303D] pt-safe">
      <div className="h-[56px] max-w-6xl mx-auto px-2.5 sm:px-4 flex items-center justify-between gap-1.5 min-w-0">
        {/* Tytuł — zawsze pełny i czytelny na 360px */}
        <h1 className="text-[15px] sm:text-base font-bold tracking-tight text-[#E3E8EF] whitespace-nowrap shrink-0">
          <span className="min-[380px]:hidden">{title === 'ZESPÓŁ I LOG' ? 'ZESPÓŁ' : title}</span>
          <span className="hidden min-[380px]:inline">{title}</span>
        </h1>

        {/* Prawa strefa */}
        <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setSyncOpen((v) => !v);
              }}
              aria-expanded={syncOpen}
              className="min-h-[44px] px-1.5 sm:px-2 flex items-center gap-1.5 rounded-lg hover:bg-[#1B222C] transition-colors whitespace-nowrap shrink-0"
              aria-label={`Status połączenia: ${badgeLabel}${pendingCount > 0 ? `, w kolejce ${pendingCount}` : ''}`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${statusColor} ${connection === 'SYNC' ? 'animate-pulse' : ''}`}
                aria-hidden="true"
              />
              <span className={`text-[12px] font-semibold font-mono tabular-nums ${statusTextColor}`}>
                {badgeLabel}
              </span>
              {pendingCount > 0 && (
                <span className="text-[12px] font-mono tabular-nums text-[#97A3B4]">
                  {pendingCount}
                </span>
              )}
              {deadLetterCount > 0 && (
                <AlertTriangle className="w-3.5 h-3.5 text-[#E06C6C]" aria-hidden="true" />
              )}
            </button>
            <SyncStatusPopover
              open={syncOpen}
              repoMode={repoMode}
              statusLabel={badgeLabel}
              connection={connection}
              pendingCount={pendingCount}
              deadLetterCount={deadLetterCount}
              conflictCount={conflictCount}
              onlineDevicesCount={onlineDevicesCount}
              pausedForAuth={pausedForAuth}
              lastSyncAt={lastSyncAt}
              onSyncNow={() => onSyncNow?.()}
              onOpenDeadLetters={onOpenDeadLetters}
              onOpenConflicts={onOpenConflicts}
              onClose={() => setSyncOpen(false)}
            />
          </div>

          <button
            type="button"
            onClick={onOpenZebra}
            className="relative w-10 h-10 flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF] hover:bg-[#1B222C] transition-colors shrink-0"
            aria-label="Operator zmiany i drukarka Zebra"
          >
            <Printer className="w-[18px] h-[18px]" aria-hidden="true" />
            <span
              className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ring-1 ring-[#0F1318] ${printerDotColor}`}
              aria-hidden="true"
            />
          </button>

          {/* Poniżej 380px chowamy TTS do menu ⋮, aby tytuły DOSTAWY/WYDANIA/KARTOTEKA nie ucinały się */}
          <button
            type="button"
            onClick={onToggleTts}
            className="hidden min-[380px]:flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF] hover:bg-[#1B222C] transition-colors shrink-0"
            aria-label={ttsMuted ? 'Włącz komunikaty głosowe' : 'Wycisz komunikaty głosowe'}
            aria-pressed={!ttsMuted}
          >
            {ttsMuted ? (
              <VolumeX className="w-[18px] h-[18px] text-[#8896AA]" aria-hidden="true" />
            ) : (
              <Volume2 className="w-[18px] h-[18px] text-[#6B9EC8]" aria-hidden="true" />
            )}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF] hover:bg-[#1B222C] transition-colors shrink-0"
              aria-label="Więcej opcji"
              aria-expanded={menuOpen}
            >
              <MoreVertical className="w-[18px] h-[18px]" aria-hidden="true" />
            </button>

            {menuOpen && (
              <>
                <button
                  type="button"
                  aria-label="Zamknij menu"
                  className="fixed inset-0 z-40 cursor-default"
                  onClick={() => setMenuOpen(false)}
                />
                <div className="absolute right-0 mt-1.5 w-60 z-50 rounded-xl bg-[#1B222C] border border-[#313E50] shadow-xl py-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onToggleTts();
                      setMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left text-[13px] text-[#E3E8EF] hover:bg-[#232C38] min-[380px]:hidden"
                  >
                    {ttsMuted ? (
                      <VolumeX className="w-4 h-4 text-[#8896AA]" aria-hidden="true" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
                    )}
                    <span>{ttsMuted ? 'Włącz głos (TTS)' : 'Wycisz głos (TTS)'}</span>
                  </button>

                  {!hasPlVoice && !ttsMuted && (
                    <div className="px-3.5 py-2 text-[12px] text-[#D6983A] border-b border-[#26303D]">
                      Brak głosu pl-PL w przeglądarce — używam sygnałów dźwiękowych.
                    </div>
                  )}

                  {onToggleHid && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleHid();
                        setMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] px-3.5 flex items-center justify-between gap-2 text-left text-[13px] text-[#E3E8EF] hover:bg-[#232C38]"
                      aria-pressed={hidEnabled}
                    >
                      <span className="flex items-center gap-3">
                        <ScanBarcode className={`w-4 h-4 ${hidEnabled ? 'text-[#3BB273]' : 'text-[#8896AA]'}`} aria-hidden="true" />
                        <span>Czytnik HID</span>
                      </span>
                      <span className={`text-[11px] font-mono font-semibold ${hidEnabled ? 'text-[#3BB273]' : 'text-[#8896AA]'}`}>
                        {hidEnabled ? 'WŁ.' : 'WYŁ.'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onSwitchDepartment();
                      setMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left text-[13px] text-[#E3E8EF] hover:bg-[#232C38]"
                  >
                    <ArrowLeftRight className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
                    <span>
                      Przejdź na {department === 'PACZKI' ? 'Global' : 'Paczki'}
                    </span>
                  </button>

                  {onOpenShiftHandover && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenShiftHandover();
                        setMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left text-[13px] text-[#E3E8EF] hover:bg-[#232C38]"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
                      <span>Raport zmiany</span>
                    </button>
                  )}

                  {onOpenVoiceSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenVoiceSettings();
                        setMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left text-[13px] text-[#E3E8EF] hover:bg-[#232C38]"
                    >
                      <Sliders className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
                      <span>Ustawienia głosu (TTS)</span>
                    </button>
                  )}

                  {deadLetterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenDeadLetters();
                        setMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left text-[13px] text-[#E06C6C] hover:bg-[#232C38]"
                    >
                      <RefreshCw className="w-4 h-4" aria-hidden="true" />
                      <span className="tabular-nums">Błędy kolejki ({deadLetterCount})</span>
                    </button>
                  )}

                  {!isStandalone && deferredPrompt && (
                    <button
                      type="button"
                      onClick={() => void handleInstall()}
                      className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left text-[13px] text-[#6B9EC8] hover:bg-[#232C38]"
                    >
                      <Download className="w-4 h-4" aria-hidden="true" />
                      <span>Zainstaluj aplikację</span>
                    </button>
                  )}

                  <div className="my-1 border-t border-[#26303D]" />

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left text-[13px] text-[#97A3B4] hover:text-[#E3E8EF] hover:bg-[#232C38]"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    <span>Wyloguj się</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

import {
  Archive,
  Box,
  Database,
  DoorOpen,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  PackagePlus,
  ScanBarcode,
  Truck,
} from 'lucide-react';
import type { Department, GlobalTab, PaczkiTab } from '../types/auth';
import { useVisualViewport } from '../hooks/useVisualViewport';

interface NavItem<T extends string> {
  id: T;
  label: string;
  icon: typeof ScanBarcode;
}

const PACZKI_ITEMS: readonly NavItem<PaczkiTab>[] = [
  { id: 'SKANUJ', label: 'SKANUJ', icon: ScanBarcode },
  { id: 'BUFOR', label: 'BUFOR', icon: Archive },
  { id: 'T1_MRN', label: 'T1/MRN', icon: FileText },
  { id: 'BAZA', label: 'BAZA', icon: Database },
  { id: 'RAPORT', label: 'RAPORT', icon: FileSpreadsheet },
];

const GLOBAL_ITEMS: readonly NavItem<GlobalTab>[] = [
  { id: 'PULPIT', label: 'Pulpit', icon: LayoutGrid },
  { id: 'DOSTAWY', label: 'Dostawy', icon: PackagePlus },
  { id: 'WYDANIA', label: 'Wydania', icon: Truck },
  { id: 'STANY', label: 'Stany', icon: Box },
  { id: 'BRAMA', label: 'Brama', icon: DoorOpen },
];

interface BottomBarProps {
  department: Department;
  paczkiTab: PaczkiTab;
  globalTab: GlobalTab;
  pendingPackagesCount?: number;
  onSelectPaczkiTab: (tab: PaczkiTab) => void;
  onSelectGlobalTab: (tab: GlobalTab) => void;
}

export function BottomBar({
  department,
  paczkiTab,
  globalTab,
  pendingPackagesCount = 0,
  onSelectPaczkiTab,
  onSelectGlobalTab,
}: BottomBarProps) {
  const { isKeyboardOpen } = useVisualViewport();
  const isPaczki = department === 'PACZKI';

  if (isKeyboardOpen) {
    return null;
  }

  return (
    <nav
      aria-label={isPaczki ? 'Nawigacja Paczki' : 'Nawigacja Global'}
      className="no-print fixed bottom-0 left-0 right-0 z-40 bg-[#0F1318] border-t border-[#26303D] pb-safe"
    >
      <div className="max-w-6xl mx-auto grid grid-cols-5 h-[62px]">
        {isPaczki
          ? PACZKI_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = paczkiTab === item.id;
              const showBadge = item.id === 'BAZA' && pendingPackagesCount > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectPaczkiTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  aria-label={showBadge ? `${item.label} (${pendingPackagesCount})` : item.label}
                  className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 px-0.5 transition-colors ${
                    active ? 'text-[#6B9EC8]' : 'text-[#8896AA] hover:text-[#E3E8EF]'
                  }`}
                >
                  {active && (
                    <span
                      className="absolute top-0 left-3 right-3 h-[2px] bg-[#6B9EC8] rounded-b"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative inline-flex items-center justify-center">
                    <Icon className="w-[19px] h-[19px] shrink-0" aria-hidden="true" />
                    {showBadge && (
                      <span
                        data-testid="baza-nav-badge"
                        className="absolute -top-1.5 -right-3 min-w-[16px] h-[16px] px-1 rounded-full bg-[#3BB273] text-[#0B0E12] text-[10px] font-bold leading-none flex items-center justify-center tabular-nums"
                      >
                        {pendingPackagesCount > 99 ? '99+' : pendingPackagesCount}
                      </span>
                    )}
                  </span>
                  <span className="text-[11px] leading-none font-semibold tracking-tight whitespace-nowrap truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              );
            })
          : GLOBAL_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = globalTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectGlobalTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 px-0.5 transition-colors ${
                    active ? 'text-[#6B9EC8]' : 'text-[#8896AA] hover:text-[#E3E8EF]'
                  }`}
                >
                  {active && (
                    <span
                      className="absolute top-0 left-3 right-3 h-[2px] bg-[#6B9EC8] rounded-b"
                      aria-hidden="true"
                    />
                  )}
                  <Icon className="w-[19px] h-[19px] shrink-0" aria-hidden="true" />
                  <span className="text-[11px] leading-none font-semibold tracking-tight whitespace-nowrap truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              );
            })}
      </div>
    </nav>
  );
}

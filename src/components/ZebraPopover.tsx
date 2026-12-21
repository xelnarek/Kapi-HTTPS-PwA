import { KeyRound, Printer, ScanBarcode, Shield, UserCheck, X } from 'lucide-react';
import { getRoleLabel, UserRole } from '../config/roles';
import type { PrinterBridgeStatus, ShiftOperator } from '../types/auth';

interface ZebraPopoverProps {
  open: boolean;
  operator: ShiftOperator;
  printerStatus: PrinterBridgeStatus;
  queuedCount?: number;
  hasError?: boolean;
  hidEnabled?: boolean;
  isMockMode?: boolean;
  activeRole?: UserRole;
  onSwitchMockRole?: (role: UserRole) => void;
  onToggleHid?: () => void;
  onOpenZebraPanel: () => void;
  onClose: () => void;
  onOpenPinSwitch: () => void;
}

const TESTABLE_ROLES: UserRole[] = [
  UserRole.WAREHOUSE,
  UserRole.OFFICE,
  UserRole.MANAGER,
  UserRole.ADMIN,
];

export function ZebraPopover({
  open,
  operator,
  printerStatus,
  queuedCount = 0,
  hasError = false,
  hidEnabled = false,
  isMockMode = false,
  activeRole,
  onSwitchMockRole,
  onToggleHid,
  onOpenZebraPanel,
  onClose,
  onOpenPinSwitch,
}: ZebraPopoverProps) {
  if (!open) return null;

  const dotColor = hasError
    ? 'bg-[#E06C6C]'
    : printerStatus.connected
      ? 'bg-[#3BB273]'
      : queuedCount > 0
        ? 'bg-[#D6983A]'
        : 'bg-[#97A3B4]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-end p-3 pt-[62px] bg-[#0B0E12]/60"
      role="dialog"
      aria-modal="true"
      aria-label="Operator zmiany i drukarka Zebra"
    >
      <div className="w-full max-w-xs rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 shadow-2xl space-y-3">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#26303D]">
          <h2 className="text-[14px] font-semibold text-[#E3E8EF]">Stanowisko i drukarka</h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF] hover:bg-[#232C38]"
            aria-label="Zamknij panel"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-start gap-3">
          <span className="w-9 h-9 rounded-lg bg-[#232C38] flex items-center justify-center shrink-0">
            <UserCheck className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-[12px] text-[#8896AA]">Aktywny operator zmiany</div>
            <div className="text-[14px] font-semibold text-[#E3E8EF] truncate">{operator.name}</div>
            <div className="text-[12px] text-[#97A3B4]">{operator.roleLabel}</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenPinSwitch();
          }}
          className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#232C38] border border-[#313E50] hover:border-[#6B9EC8] text-[13px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-2 transition-colors"
        >
          <KeyRound className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
          <span>Przełącz operatora (PIN)</span>
        </button>

        {isMockMode && onSwitchMockRole && activeRole && (
          <div className="pt-2.5 border-t border-[#26303D] space-y-1.5">
            <div className="flex items-center gap-1.5 text-[12px] text-[#8896AA]">
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Rola testowa (tylko tryb lokalny)</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {TESTABLE_ROLES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => onSwitchMockRole(r)}
                  className={`min-h-[38px] px-2 rounded-lg text-[12px] font-semibold border transition-colors ${
                    activeRole === r
                      ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]'
                      : 'bg-[#141920] border-[#26303D] text-[#97A3B4]'
                  }`}
                >
                  {getRoleLabel(r)}
                </button>
              ))}
            </div>
          </div>
        )}

        {onToggleHid && (
          <div className="pt-2.5 border-t border-[#26303D]">
            <button
              type="button"
              onClick={onToggleHid}
              aria-pressed={hidEnabled}
              className={`w-full min-h-[42px] px-3 rounded-xl border text-[12px] font-semibold flex items-center justify-between gap-2 transition-colors ${
                hidEnabled
                  ? 'bg-[#3BB273]/10 border-[#3BB273]/50 text-[#E3E8EF]'
                  : 'bg-[#141920] border-[#26303D] text-[#97A3B4]'
              }`}
            >
              <span className="flex items-center gap-2">
                <ScanBarcode className={`w-4 h-4 ${hidEnabled ? 'text-[#3BB273]' : 'text-[#8896AA]'}`} aria-hidden="true" />
                <span>Czytnik HID (USB / BT)</span>
              </span>
              <span className={`font-mono ${hidEnabled ? 'text-[#3BB273]' : 'text-[#8896AA]'}`}>
                {hidEnabled ? 'WŁ.' : 'WYŁ.'}
              </span>
            </button>
          </div>
        )}

        <div className="pt-2.5 border-t border-[#26303D] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] text-[#E3E8EF]">
              <Printer className="w-4 h-4 text-[#97A3B4]" aria-hidden="true" />
              <span>Drukarka Zebra</span>
            </div>
            <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[#97A3B4]">
              <span className={`w-2 h-2 rounded-full ${dotColor}`} aria-hidden="true" />
              {hasError
                ? 'Błąd kolejki'
                : printerStatus.connected
                  ? 'LAN online'
                  : queuedCount > 0
                    ? `Kolejka: ${queuedCount}`
                    : 'Offline / .zpl'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenZebraPanel();
            }}
            className="w-full min-h-[44px] px-3 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[13px] font-bold flex items-center justify-center gap-2"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            <span>Otwórz panel Zebra</span>
          </button>
        </div>
      </div>
    </div>
  );
}

import { AlertTriangle, LogOut, RotateCcw } from 'lucide-react';
import type { GateDriver, GateDriverStatus } from '../../../types/gate';
import { WarehouseFormatters } from '../../../utils/formatters';
import {
  GATE_DRIVER_STATUS_LABELS,
  getOpenEntryAgeWarning,
  isDriverRetentionExpired,
} from './gateDriverGuards';

const STATUS_STYLE: Record<GateDriverStatus, string> = {
  OCZEKUJE: 'text-[#97A3B4] bg-[#97A3B4]/15',
  NA_PLACU: 'text-[#6B9EC8] bg-[#6B9EC8]/15',
  NA_RAMPIE: 'text-[#D6983A] bg-[#D6983A]/15',
  WYJECHAL: 'text-[#3BB273] bg-[#3BB273]/15',
};

interface GateDriverCardProps {
  driver: GateDriver;
  now: number;
  canManage: boolean;
  deliveryRef?: string;
  dispatchPlate?: string;
  onEdit: (driver: GateDriver) => void;
  onOpenActions?: (driver: GateDriver) => void;
  onCheckout: (driver: GateDriver) => void;
  onUndoCheckout: (driver: GateDriver) => void;
}

export function GateDriverCard({
  driver: drv,
  now,
  canManage,
  deliveryRef,
  dispatchPlate,
  onEdit,
  onOpenActions,
  onCheckout,
  onUndoCheckout,
}: GateDriverCardProps) {
  const ageWarn = getOpenEntryAgeWarning(drv, now);
  const expired = isDriverRetentionExpired(drv, now);

  return (
    <article className="rounded-2xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono text-[15px] font-semibold text-[#E3E8EF] tabular-nums">
              {drv.tractorPlate}
            </span>
            {drv.trailerPlate && (
              <span className="font-mono text-[12px] text-[#8896AA] tabular-nums">
                / {drv.trailerPlate}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-[#97A3B4] mt-0.5">
            <span>{drv.carrier || '—'}</span>
            {drv.driverName && <span>{drv.driverName}</span>}
            {drv.dock && <span className="text-[#E3E8EF]">{drv.dock}</span>}
          </div>
        </div>
        <span className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 ${STATUS_STYLE[drv.status]}`}>
          {GATE_DRIVER_STATUS_LABELS[drv.status]}
        </span>
      </div>

      {(ageWarn !== 'NONE' || expired || drv.anonymizedAt || drv.isBlocked) && (
        <div className="flex flex-wrap gap-1.5">
          {drv.isBlocked && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E06C6C]/15 text-[#E06C6C] text-[11px] font-semibold">
              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
              Pojazd zablokowany{drv.blockReason ? `: ${drv.blockReason}` : ''}
            </span>
          )}
          {ageWarn === 'OVER_90D' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E06C6C]/15 text-[#E06C6C] text-[11px] font-semibold">
              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
              Otwarty &gt;90 dni
            </span>
          )}
          {ageWarn === 'OVER_7D' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#D6983A]/15 text-[#D6983A] text-[11px] font-semibold">
              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
              Otwarty &gt;7 dni
            </span>
          )}
          {expired && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#D6983A]/15 text-[#D6983A] text-[11px] font-semibold">
              Po okresie retencji (90 dni)
            </span>
          )}
          {drv.anonymizedAt && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#232C38] text-[#97A3B4] text-[11px] font-semibold">
              Zanonimizowano (tylko odczyt)
            </span>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#8896AA] tabular-nums">
        {drv.bookingRef && <span className="font-mono">{drv.bookingRef}</span>}
        <span>Wjazd: {WarehouseFormatters.formatDateTimeShort(drv.createdAt)}</span>
        {drv.checkedOutAt && <span>Wyjazd: {WarehouseFormatters.formatDateTimeShort(drv.checkedOutAt)}</span>}
        {deliveryRef && <span>Dostawa: {deliveryRef}</span>}
        {dispatchPlate && <span>Wydanie: {dispatchPlate}</span>}
      </div>

      {drv.notes && <p className="text-[12px] text-[#97A3B4] leading-snug">{drv.notes}</p>}

      <div className="flex flex-wrap gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => onEdit(drv)}
          className="min-h-[40px] px-3 rounded-lg bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[12px] font-semibold text-[#E3E8EF]"
        >
          {drv.anonymizedAt ? 'Podgląd' : 'Edytuj'}
        </button>
        {!drv.anonymizedAt && onOpenActions && (
          <button
            type="button"
            onClick={() => onOpenActions(drv)}
            className="min-h-[40px] px-3 rounded-lg bg-[#1B222C] border border-[#6B9EC8]/50 hover:border-[#6B9EC8] text-[12px] font-semibold text-[#6B9EC8]"
          >
            Akcje CFS
          </button>
        )}
        {drv.status !== 'WYJECHAL' && !drv.anonymizedAt && (
          <button
            type="button"
            onClick={() => onCheckout(drv)}
            className="min-h-[40px] px-3 rounded-lg bg-[#1B222C] border border-[#3BB273]/50 hover:border-[#3BB273] text-[12px] font-semibold text-[#3BB273] flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Zarejestruj wyjazd</span>
          </button>
        )}
        {drv.status === 'WYJECHAL' && !drv.anonymizedAt && canManage && (
          <button
            type="button"
            onClick={() => onUndoCheckout(drv)}
            className="min-h-[40px] px-3 rounded-lg bg-[#1B222C] border border-[#D6983A]/50 hover:border-[#D6983A] text-[12px] font-semibold text-[#D6983A] flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Cofnij wyjazd</span>
          </button>
        )}
      </div>
    </article>
  );
}

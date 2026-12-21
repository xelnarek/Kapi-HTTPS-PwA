import React from 'react';
import { Camera, History, MapPin, Package, Truck, X } from 'lucide-react';
import type {
  GateAuditEntry,
  GateDelivery,
  GateDispatch,
  GatePhoto,
  GateUnit,
} from '../../../types/gate';
import type { LocalPhotoRecord } from '../../../types/t1AndBuffer';
import { WarehouseFormatters } from '../../../utils/formatters';

interface GateUnitTraceDialogProps {
  isOpen: boolean;
  onClose: () => void;
  unit: GateUnit | null;
  delivery?: GateDelivery;
  dispatch?: GateDispatch;
  photos: readonly GatePhoto[];
  localPhotos: readonly LocalPhotoRecord[];
  auditEntries: readonly GateAuditEntry[];
}

export const GateUnitTraceDialog: React.FC<GateUnitTraceDialogProps> = ({
  isOpen,
  onClose,
  unit,
  delivery,
  dispatch,
  photos,
  localPhotos,
  auditEntries,
}) => {
  if (!isOpen || !unit) return null;

  const relPhotos = photos.filter(
    (p) => p.deliveryId === unit.deliveryId || p.ownerId === unit.id || p.ownerId === unit.deliveryId,
  );
  const relLocal = localPhotos.filter(
    (p) => p.ownerId === unit.deliveryId || p.ownerId === unit.id,
  );
  const relAudit = auditEntries
    .filter((a) => a.entityId === unit.id || a.deliveryId === unit.deliveryId)
    .slice(0, 10);

  const dimsText =
    unit.lengthCm || unit.widthCm || unit.heightCm
      ? `${unit.lengthCm ?? '—'}×${unit.widthCm ?? '—'}×${unit.heightCm ?? '—'} cm`
      : '—';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="unit-trace-title"
      className="no-print fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 shadow-2xl text-[#E3E8EF] space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#26303D]">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-[#6B9EC8]" aria-hidden="true" />
            <div>
              <h2 id="unit-trace-title" className="text-[15px] font-bold text-[#E3E8EF]">
                Śledzenie palety (Trace)
              </h2>
              <p className="text-[12px] text-[#8896AA] font-mono">{unit.unitCode}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij trace"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <ol className="space-y-3 border-l-2 border-[#313E50] pl-4 ml-2">
          <li className="relative">
            <Package className="w-4 h-4 text-[#6B9EC8] -left-[25px] top-0.5 absolute bg-[#1B222C]" aria-hidden="true" />
            <div className="text-[12px] font-semibold text-[#E3E8EF]">
              Dostawa źródłowa: {delivery?.reference ?? '—'}
            </div>
            <div className="text-[11px] text-[#8896AA]">
              {delivery?.supplier ?? '—'} · Rampa: {delivery?.ramp || '—'} · {unit.origin || 'PIERWOTNE'}
            </div>
          </li>

          <li className="relative">
            <MapPin className="w-4 h-4 text-[#3BB273] -left-[25px] top-0.5 absolute bg-[#1B222C]" aria-hidden="true" />
            <div className="text-[12px] font-semibold text-[#E3E8EF]">
              Posadzka / Alejka: {unit.location || '—'}
            </div>
            <div className="text-[11px] text-[#8896AA] tabular-nums">
              Waga: {WarehouseFormatters.formatWeightOrDash(unit.weightKg)} · Wymiary: {dimsText}
            </div>
          </li>

          <li className="relative">
            <Truck className="w-4 h-4 text-[#D6983A] -left-[25px] top-0.5 absolute bg-[#1B222C]" aria-hidden="true" />
            <div className="text-[12px] font-semibold text-[#E3E8EF]">
              Wydanie TIR: {dispatch ? `${dispatch.truckPlate} (${dispatch.status})` : 'Nieprzypisana'}
            </div>
            {dispatch?.ramp && (
              <div className="text-[11px] text-[#8896AA]">Rampa wyjazdowa: {dispatch.ramp}</div>
            )}
          </li>

          <li className="relative">
            <Camera className="w-4 h-4 text-[#97A3B4] -left-[25px] top-0.5 absolute bg-[#1B222C]" aria-hidden="true" />
            <div className="text-[12px] font-semibold text-[#E3E8EF]">
              Dokumentacja foto: {relPhotos.length + relLocal.length} szt.
            </div>
          </li>
        </ol>

        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-1.5">
          <div className="text-[11px] font-semibold text-[#8896AA] uppercase">
            Ostatnie zdarzenia audytu (bez PII)
          </div>
          {relAudit.length === 0 ? (
            <p className="text-[12px] text-[#8896AA]">Brak zarejestrowanych zdarzeń.</p>
          ) : (
            <ul className="space-y-1.5">
              {relAudit.map((entry) => (
                <li key={entry.id} className="text-[11px] border-t border-[#26303D] pt-1 first:border-t-0 first:pt-0">
                  <div className="text-[#E3E8EF]">{entry.summary}</div>
                  <div className="text-[#8896AA] tabular-nums">{WarehouseFormatters.formatDateTimeShort(entry.createdAt)}</div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[42px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]"
        >
          Zamknij
        </button>
      </div>
    </div>
  );
};

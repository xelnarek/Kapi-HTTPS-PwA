import React, { useEffect, useState } from 'react';
import { FileCheck2, X } from 'lucide-react';
import type { GateDelivery, GateUnit } from '../../../types/gate';
import { WarehouseFormatters } from '../../../utils/formatters';

interface GateAdminReportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  delivery: GateDelivery;
  units: readonly GateUnit[];
  onConfirmReport: (reportRef: string) => Promise<void>;
}

export const GateAdminReportDialog: React.FC<GateAdminReportDialogProps> = ({
  isOpen,
  onClose,
  delivery,
  units,
  onConfirmReport,
}) => {
  const [reportRef, setReportRef] = useState(
    delivery.exportReportRef || `RPT-${delivery.reference}`,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setReportRef(delivery.exportReportRef || `RPT-${delivery.reference}`);
      setError(null);
    }
  }, [isOpen, delivery]);

  if (!isOpen) return null;

  const totalWeight = units.reduce((acc, u) => acc + (u.weightKg > 0 ? u.weightKg : 0), 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRef = reportRef.trim().toUpperCase();
    if (cleanRef.length < 3) {
      setError('Numer raportu musi mieć co najmniej 3 znaki.');
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      await onConfirmReport(cleanRef);
      onClose();
    } catch {
      setError('Nie udało się zatwierdzić Raportu 100%.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report100-dialog-title"
      className="no-print fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 shadow-2xl text-[#E3E8EF]">
        <div className="flex items-center justify-between pb-3 border-b border-[#26303D]">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[#3BB273]/15 text-[#3BB273] border border-[#3BB273]/30">
              <FileCheck2 className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="report100-dialog-title" className="text-[15px] font-bold text-[#E3E8EF]">
                Raport 100% · Biuro / Eksport
              </h2>
              <p className="text-[12px] text-[#8896AA] font-mono">{delivery.reference}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij raport 100%"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
          <div className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-1.5 text-[12px]">
            <div className="flex justify-between">
              <span className="text-[#8896AA]">Kierunek / Zleceniodawca</span>
              <span className="text-[#E3E8EF] font-semibold">
                {delivery.direction || 'EXPORT'} · {delivery.principal || delivery.supplier}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#8896AA]">Booking / HBL</span>
              <span className="font-mono text-[#E3E8EF]">
                {delivery.bookingRef || '—'} / {delivery.fileHbl || '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#8896AA]">Palety / Waga faktyczna</span>
              <span className="tabular-nums text-[#E3E8EF] font-semibold">
                {WarehouseFormatters.formatPalletCount(units.length)} · {WarehouseFormatters.formatWeightOrDash(totalWeight)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#8896AA]">Status C.I.R.</span>
              <span className={delivery.cirStatus === 'DISCREPANCY' ? 'text-[#E06C6C] font-semibold' : 'text-[#3BB273] font-semibold'}>
                {delivery.cirStatus === 'DISCREPANCY' ? 'NIEZGODNOŚĆ' : 'OK • BEZ UWAG'}
              </span>
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">
              Numer referencyjny raportu wywozowego *
            </span>
            <input
              type="text"
              value={reportRef}
              onChange={(e) => setReportRef(e.target.value)}
              placeholder="np. EXP-2026-104"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] font-mono uppercase placeholder:normal-case placeholder:text-[#6E7D92]"
            />
          </label>

          {error && <p className="text-[12px] text-[#E06C6C]">{error}</p>}

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#26303D]">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="min-h-[44px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]"
            >
              Anuluj
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[44px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[13px] font-bold disabled:opacity-50"
            >
              {isSubmitting ? 'Zatwierdzanie…' : 'Zatwierdź Raport 100%'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

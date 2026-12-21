import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import type { GateDelivery } from '../../../types/gate';

interface GateCirReportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  delivery: GateDelivery;
  onSave: (status: 'OK' | 'DISCREPANCY', notes?: string) => Promise<void>;
}

export const GateCirReportDialog: React.FC<GateCirReportDialogProps> = ({
  isOpen,
  onClose,
  delivery,
  onSave,
}) => {
  const [status, setStatus] = useState<'OK' | 'DISCREPANCY'>(delivery.cirStatus || 'OK');
  const [notes, setNotes] = useState(delivery.cirNotes || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setStatus(delivery.cirStatus || 'OK');
      setNotes(delivery.cirNotes || '');
      setError(null);
    }
  }, [isOpen, delivery]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (status === 'DISCREPANCY' && notes.trim().length < 3) {
      setError('Dla statusu NIEZGODNOŚĆ wpisz opis uszkodzeń / rozbieżności (min. 3 znaki).');
      return;
    }
    setError(null);
    setIsSubmitting(true);
    try {
      await onSave(status, notes.trim() || undefined);
      onClose();
    } catch {
      setError('Nie udało się zapisać statusu C.I.R.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cir-dialog-title"
      className="no-print fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 shadow-2xl text-[#E3E8EF]">
        <div className="flex items-center justify-between pb-3 border-b border-[#26303D]">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[#D6983A]/15 text-[#D6983A] border border-[#D6983A]/30">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="cir-dialog-title" className="text-[15px] font-bold text-[#E3E8EF]">
                Weryfikacja C.I.R. · Dostawa
              </h2>
              <p className="text-[12px] text-[#8896AA] font-mono">{delivery.reference}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij C.I.R."
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          <div>
            <span className="block text-[11px] font-semibold text-[#8896AA] mb-2 uppercase tracking-wider">
              Status ładunku (Cargo Irregularity Report)
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setStatus('OK');
                  setError(null);
                }}
                className={`min-h-[44px] flex items-center justify-center gap-1.5 p-2.5 rounded-xl border text-[12px] font-semibold transition-colors ${
                  status === 'OK'
                    ? 'bg-[#3BB273]/15 text-[#3BB273] border-[#3BB273]/60'
                    : 'bg-[#141920] text-[#97A3B4] border-[#26303D]'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>OK • BEZ UWAG</span>
              </button>

              <button
                type="button"
                onClick={() => setStatus('DISCREPANCY')}
                className={`min-h-[44px] flex items-center justify-center gap-1.5 p-2.5 rounded-xl border text-[12px] font-semibold transition-colors ${
                  status === 'DISCREPANCY'
                    ? 'bg-[#E06C6C]/15 text-[#E06C6C] border-[#E06C6C]/60'
                    : 'bg-[#141920] text-[#97A3B4] border-[#26303D]'
                }`}
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>NIEZGODNOŚĆ</span>
              </button>
            </div>
          </div>

          {status === 'DISCREPANCY' && (
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[#E06C6C]">
                Opis uszkodzeń / niezgodności (wymagany) *
              </span>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Opisz braki ilościowe, uszkodzenia opakowania lub zerwane plomby..."
                rows={3}
                required
                className="w-full rounded-xl bg-[#0F1318] border border-[#E06C6C]/50 p-2.5 text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
              />
            </label>
          )}

          {error && (
            <p className="text-[12px] text-[#E06C6C] bg-[#E06C6C]/10 border border-[#E06C6C]/30 p-2.5 rounded-lg">
              {error}
            </p>
          )}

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
              {isSubmitting ? 'Zapisywanie…' : 'Zatwierdź C.I.R.'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

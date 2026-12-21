import React, { useEffect, useState } from 'react';
import { Flame, ShieldAlert, X } from 'lucide-react';
import type { GateDelivery } from '../../../types/gate';

interface GateAdrDialogProps {
  isOpen: boolean;
  onClose: () => void;
  delivery: GateDelivery;
  onSave: (data: {
    adrUn?: string;
    adrClass?: string;
    adrPackingGroup?: 'I' | 'II' | 'III' | null;
    adrNotes?: string;
  }) => Promise<void>;
}

const COMMON_UN_PRESETS = [
  { un: '1263', cls: '3', grp: 'III' as const, label: 'UN 1263 · Farby' },
  { un: '1993', cls: '3', grp: 'II' as const, label: 'UN 1993 · Ciecz zapalna' },
  { un: '3082', cls: '9', grp: 'III' as const, label: 'UN 3082 · Środowiskowe' },
  { un: '3480', cls: '9', grp: 'II' as const, label: 'UN 3480 · Baterie Li-ion' },
];

export const GateAdrDialog: React.FC<GateAdrDialogProps> = ({
  isOpen,
  onClose,
  delivery,
  onSave,
}) => {
  const [adrUn, setAdrUn] = useState(delivery.adrUn || '');
  const [adrClass, setAdrClass] = useState(delivery.adrClass || '');
  const [packingGroup, setPackingGroup] = useState<'I' | 'II' | 'III' | ''>(
    delivery.adrPackingGroup || '',
  );
  const [adrNotes, setAdrNotes] = useState(delivery.adrNotes || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setAdrUn(delivery.adrUn || '');
      setAdrClass(delivery.adrClass || '');
      setPackingGroup(delivery.adrPackingGroup || '');
      setAdrNotes(delivery.adrNotes || '');
      setError(null);
    }
  }, [isOpen, delivery]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUn = adrUn.trim();
    if (cleanUn && !/^\d{4}$/.test(cleanUn)) {
      setError('Numer UN musi składać się z dokładnie 4 cyfr (np. 1263).');
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      await onSave({
        adrUn: cleanUn || undefined,
        adrClass: adrClass.trim() || undefined,
        adrPackingGroup: (packingGroup as 'I' | 'II' | 'III') || null,
        adrNotes: adrNotes.trim() || undefined,
      });
      onClose();
    } catch {
      setError('Błąd zapisu danych ADR.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="adr-dialog-title"
      className="no-print fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 shadow-2xl text-[#E3E8EF]">
        <div className="flex items-center justify-between pb-3 border-b border-[#26303D]">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[#D6983A]/15 text-[#D6983A] border border-[#D6983A]/30">
              <Flame className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="adr-dialog-title" className="text-[15px] font-bold text-[#E3E8EF]">
                Towary Niebezpieczne ADR
              </h2>
              <p className="text-[12px] text-[#8896AA] font-mono">{delivery.reference}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij ADR"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
          <div>
            <span className="block text-[11px] font-semibold text-[#8896AA] mb-1.5 uppercase">
              Presety UN:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {COMMON_UN_PRESETS.map((p) => (
                <button
                  key={p.un}
                  type="button"
                  onClick={() => {
                    setAdrUn(p.un);
                    setAdrClass(p.cls);
                    setPackingGroup(p.grp);
                  }}
                  className="min-h-[34px] px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[#E3E8EF]"
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setAdrUn('');
                  setAdrClass('');
                  setPackingGroup('');
                  setAdrNotes('');
                }}
                className="min-h-[34px] px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-[#E06C6C]/15 border border-[#E06C6C]/40 text-[#E06C6C]"
              >
                Wyczyść ADR
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[#97A3B4]">Numer UN</span>
              <input
                type="text"
                maxLength={4}
                value={adrUn}
                onChange={(e) => setAdrUn(e.target.value.replace(/\D/g, ''))}
                placeholder="np. 1263"
                className="w-full min-h-[42px] rounded-xl bg-[#0F1318] border border-[#313E50] px-3 text-[13px] text-[#E3E8EF] font-mono placeholder:text-[#6E7D92]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[#97A3B4]">Klasa ADR</span>
              <input
                type="text"
                value={adrClass}
                onChange={(e) => setAdrClass(e.target.value)}
                placeholder="np. 3 lub 9"
                className="w-full min-h-[42px] rounded-xl bg-[#0F1318] border border-[#313E50] px-3 text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
              />
            </label>
          </div>

          <div>
            <span className="block text-[12px] font-medium text-[#97A3B4] mb-1.5">
              Grupa pakowania
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {(['', 'I', 'II', 'III'] as const).map((grp) => (
                <button
                  key={grp || 'none'}
                  type="button"
                  onClick={() => setPackingGroup(grp)}
                  className={`min-h-[38px] rounded-lg border text-[12px] font-semibold ${
                    packingGroup === grp
                      ? 'bg-[#D6983A]/15 text-[#D6983A] border-[#D6983A]/60'
                      : 'bg-[#141920] text-[#97A3B4] border-[#26303D]'
                  }`}
                >
                  {grp ? `Gr. ${grp}` : 'Brak'}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Uwagi ADR</span>
            <textarea
              value={adrNotes}
              onChange={(e) => setAdrNotes(e.target.value)}
              placeholder="Instrukcje składowania, wentylacja..."
              rows={2}
              className="w-full rounded-xl bg-[#0F1318] border border-[#313E50] p-2.5 text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
            />
          </label>

          {error && <p className="text-[12px] text-[#E06C6C]">{error}</p>}

          <div className="flex items-center gap-1.5 text-[11px] text-[#8896AA]">
            <ShieldAlert className="w-3.5 h-3.5 text-[#D6983A]" aria-hidden="true" />
            <span>Zalecana strefa składowania: ADR-STREFA</span>
          </div>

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
              {isSubmitting ? 'Zapisywanie…' : 'Zapisz ADR'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

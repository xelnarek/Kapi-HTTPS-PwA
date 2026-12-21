import React, { useEffect, useState } from 'react';
import { Layers, X } from 'lucide-react';
import { GATE_ALLEYS } from '../../../config/gateAlleys';
import type { GateUnit } from '../../../types/gate';
import { parseDecimalInput } from '../../../utils/formatters';

interface GateUnitSealDialogProps {
  isOpen: boolean;
  onClose: () => void;
  unit: GateUnit | null;
  onSave: (input: {
    unitId: string;
    location: string;
    origin: 'OBCE' | 'PIERWOTNE';
    weightKg: number;
    lengthCm: number | null;
    widthCm: number | null;
    heightCm: number | null;
    sealToAdd?: string;
  }) => Promise<void>;
}

export const GateUnitSealDialog: React.FC<GateUnitSealDialogProps> = ({
  isOpen,
  onClose,
  unit,
  onSave,
}) => {
  const [location, setLocation] = useState('ML-10');
  const [origin, setOrigin] = useState<'OBCE' | 'PIERWOTNE'>('PIERWOTNE');
  const [weightRaw, setWeightRaw] = useState('');
  const [lengthRaw, setLengthRaw] = useState('');
  const [widthRaw, setWidthRaw] = useState('');
  const [heightRaw, setHeightRaw] = useState('');
  const [seal, setSeal] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen && unit) {
      setLocation(unit.location || 'ML-10');
      setOrigin(unit.origin || 'PIERWOTNE');
      setWeightRaw(unit.weightKg > 0 ? String(unit.weightKg) : '');
      setLengthRaw(unit.lengthCm ? String(unit.lengthCm) : '');
      setWidthRaw(unit.widthCm ? String(unit.widthCm) : '');
      setHeightRaw(unit.heightCm ? String(unit.heightCm) : '');
      setSeal('');
    }
  }, [isOpen, unit]);

  if (!isOpen || !unit) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        unitId: unit.id,
        location,
        origin,
        weightKg: parseDecimalInput(weightRaw) ?? 0,
        lengthCm: parseDecimalInput(lengthRaw) ?? null,
        widthCm: parseDecimalInput(widthRaw) ?? null,
        heightCm: parseDecimalInput(heightRaw) ?? null,
        sealToAdd: seal.trim() || undefined,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="unit-seal-dialog-title"
      className="no-print fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 shadow-2xl text-[#E3E8EF]">
        <div className="flex items-center justify-between pb-3 border-b border-[#26303D]">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#6B9EC8]" aria-hidden="true" />
            <div>
              <h2 id="unit-seal-dialog-title" className="text-[15px] font-bold text-[#E3E8EF]">
                Parametry palety · CFS
              </h2>
              <p className="text-[12px] text-[#8896AA] font-mono">{unit.unitCode}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij edycję palety"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Alejka posadzkowa (12 stref)</span>
            <select
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF]"
            >
              {GATE_ALLEYS.map((a) => (
                <option key={a.code} value={a.code}>{a.label}</option>
              ))}
            </select>
          </label>

          <div>
            <span className="block text-[12px] font-medium text-[#97A3B4] mb-1">Pochodzenie nośnika</span>
            <div className="grid grid-cols-2 gap-2">
              {(['PIERWOTNE', 'OBCE'] as const).map((orig) => (
                <button
                  key={orig}
                  type="button"
                  onClick={() => setOrigin(orig)}
                  className={`min-h-[40px] rounded-xl border text-[12px] font-semibold ${
                    origin === orig
                      ? 'bg-[#6B9EC8]/15 border-[#6B9EC8] text-[#E3E8EF]'
                      : 'bg-[#141920] border-[#26303D] text-[#97A3B4]'
                  }`}
                >
                  {orig === 'PIERWOTNE' ? 'PIERWOTNE (CFS)' : 'OBCE (Dostawca)'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <span className="block text-[12px] font-medium text-[#97A3B4]">Wymiary (cm) i waga</span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => { setLengthRaw('120'); setWidthRaw('80'); setHeightRaw('140'); }}
                className="px-2 py-1 rounded bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[11px] font-semibold text-[#6B9EC8]"
              >
                EUR 120×80×140
              </button>
              <button
                type="button"
                onClick={() => { setLengthRaw('120'); setWidthRaw('100'); setHeightRaw('160'); }}
                className="px-2 py-1 rounded bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[11px] font-semibold text-[#6B9EC8]"
              >
                ISO 120×100×160
              </button>
              <button
                type="button"
                onClick={() => { setLengthRaw('80'); setWidthRaw('60'); setHeightRaw('120'); }}
                className="px-2 py-1 rounded bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[11px] font-semibold text-[#6B9EC8]"
              >
                Półpaleta 80×60×120
              </button>
              <button
                type="button"
                onClick={() => { setLengthRaw('120'); setWidthRaw('80'); setHeightRaw('100'); }}
                className="px-2 py-1 rounded bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[11px] font-semibold text-[#6B9EC8]"
              >
                Skrzynia 120×80×100
              </button>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <input
              type="text"
              inputMode="decimal"
              value={lengthRaw}
              onChange={(e) => setLengthRaw(e.target.value)}
              placeholder="Dł —"
              aria-label="Długość cm"
              className="min-h-[40px] px-2 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF] tabular-nums placeholder:text-[#6E7D92]"
            />
            <input
              type="text"
              inputMode="decimal"
              value={widthRaw}
              onChange={(e) => setWidthRaw(e.target.value)}
              placeholder="Sz —"
              aria-label="Szerokość cm"
              className="min-h-[40px] px-2 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF] tabular-nums placeholder:text-[#6E7D92]"
            />
            <input
              type="text"
              inputMode="decimal"
              value={heightRaw}
              onChange={(e) => setHeightRaw(e.target.value)}
              placeholder="Wys —"
              aria-label="Wysokość cm"
              className="min-h-[40px] px-2 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF] tabular-nums placeholder:text-[#6E7D92]"
            />
            <input
              type="text"
              inputMode="decimal"
              value={weightRaw}
              onChange={(e) => setWeightRaw(e.target.value)}
              placeholder="Waga —"
              aria-label="Waga kg"
              className="min-h-[40px] px-2 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF] tabular-nums placeholder:text-[#6E7D92]"
            />
          </div>

          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Dopisz numer plomby dostawy (opcj.)</span>
            <input
              type="text"
              value={seal}
              onChange={(e) => setSeal(e.target.value)}
              placeholder="np. PL-99812"
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] font-mono uppercase text-[#E3E8EF] placeholder:normal-case placeholder:text-[#6E7D92]"
            />
          </label>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#26303D]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]"
            >
              Anuluj
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[13px] font-bold disabled:opacity-50"
            >
              {saving ? 'Zapisywanie…' : 'Zapisz zmiany'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { DRAFT_KEYS } from '../../../config/constants';
import { kapiDb } from '../../../db/kapiDb';
import type { GateDispatchInput } from '../../../services/gateCrudHelper';
import type { GateDispatch } from '../../../types/gate';

interface DispatchFormModalProps {
  open: boolean;
  initial?: GateDispatch | null;
  actorUid: string;
  onClose: () => void;
  onSave: (input: GateDispatchInput) => Promise<{ ok: boolean; error?: string }>;
}

interface DispatchDraft {
  truckPlate: string;
  trailerPlate: string;
  carrierName: string;
  ramp: string;
  destination: string;
  sealNumber: string;
  plannedUnitCount: string;
}

export function DispatchFormModal({
  open,
  initial,
  actorUid,
  onClose,
  onSave,
}: DispatchFormModalProps) {
  const [truckPlate, setTruckPlate] = useState('');
  const [trailerPlate, setTrailerPlate] = useState('');
  const [carrierName, setCarrierName] = useState('');
  const [ramp, setRamp] = useState('');
  const [destination, setDestination] = useState('');
  const [sealNumber, setSealNumber] = useState('');
  const [plannedUnitCount, setPlannedUnitCount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (initial) {
      setTruckPlate(initial.truckPlate);
      setTrailerPlate(initial.trailerPlate ?? '');
      setCarrierName(initial.carrierName);
      setRamp(initial.ramp ?? '');
      setDestination(initial.destination ?? '');
      setSealNumber(initial.sealNumber ?? '');
      setPlannedUnitCount(initial.plannedUnitCount ? String(initial.plannedUnitCount) : '');
      return;
    }
    void kapiDb.drafts.get(DRAFT_KEYS.GATE_DISPATCH_FORM).then((row) => {
      if (!row?.value) {
        setTruckPlate('');
        setTrailerPlate('');
        setCarrierName('');
        setRamp('');
        setDestination('');
        setSealNumber('');
        setPlannedUnitCount('');
        return;
      }
      try {
        const d = JSON.parse(row.value) as Partial<DispatchDraft>;
        setTruckPlate(d.truckPlate ?? '');
        setTrailerPlate(d.trailerPlate ?? '');
        setCarrierName(d.carrierName ?? '');
        setRamp(d.ramp ?? '');
        setDestination(d.destination ?? '');
        setSealNumber(d.sealNumber ?? '');
        setPlannedUnitCount(d.plannedUnitCount ?? '');
      } catch {
        // ignore invalid draft
      }
    });
  }, [open, initial]);

  useEffect(() => {
    if (!open || initial) return;
    const payload: DispatchDraft = {
      truckPlate,
      trailerPlate,
      carrierName,
      ramp,
      destination,
      sealNumber,
      plannedUnitCount,
    };
    void kapiDb.drafts.put({
      key: DRAFT_KEYS.GATE_DISPATCH_FORM,
      value: JSON.stringify(payload),
      updatedAt: Date.now(),
    });
  }, [open, initial, truckPlate, trailerPlate, carrierName, ramp, destination, sealNumber, plannedUnitCount]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (truckPlate.trim().length < 3) {
      setError('Podaj numer rejestracyjny ciągnika (min. 3 znaki).');
      return;
    }
    if (carrierName.trim().length < 2) {
      setError('Podaj nazwę przewoźnika.');
      return;
    }
    setSaving(true);
    setError(null);
    const res = await onSave({
      id: initial?.id,
      truckPlate,
      trailerPlate,
      carrierName,
      ramp,
      destination,
      sealNumber,
      plannedUnitCount: Math.max(0, Math.trunc(Number(plannedUnitCount.replace(/\D+/g, '')) || 0)),
      actorUid,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? 'Nie udało się zapisać wydania.');
      return;
    }
    if (!initial) {
      await kapiDb.drafts.delete(DRAFT_KEYS.GATE_DISPATCH_FORM);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={initial ? 'Edycja wydania' : 'Nowe wydanie'}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 space-y-3 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#26303D]">
          <h2 className="text-[16px] font-bold text-[#E3E8EF]">
            {initial ? 'Edytuj wydanie' : 'Nowe wydanie'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            aria-label="Zamknij formularz"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Ciągnik *</span>
            <input
              value={truckPlate}
              onChange={(e) => setTruckPlate(e.target.value)}
              placeholder="WA 12345"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF] font-mono uppercase placeholder:normal-case placeholder:text-[#6E7D92]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Naczepa</span>
            <input
              value={trailerPlate}
              onChange={(e) => setTrailerPlate(e.target.value)}
              placeholder="Opcjonalnie"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF] font-mono uppercase placeholder:normal-case placeholder:text-[#6E7D92]"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-[#97A3B4]">Przewoźnik *</span>
          <input
            value={carrierName}
            onChange={(e) => setCarrierName(e.target.value)}
            placeholder="Nazwa firmy transportowej"
            className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
          />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Rampa</span>
            <input
              value={ramp}
              onChange={(e) => setRamp(e.target.value)}
              placeholder="Brama 2"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Plan palet</span>
            <input
              type="text"
              inputMode="numeric"
              value={plannedUnitCount}
              onChange={(e) => setPlannedUnitCount(e.target.value.replace(/[^\d]/g, ''))}
              placeholder="—"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF] tabular-nums placeholder:text-[#6E7D92]"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Kierunek</span>
            <input
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="np. DE / FRA"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Numer plomby</span>
            <input
              value={sealNumber}
              onChange={(e) => setSealNumber(e.target.value)}
              placeholder="Wymagany do wyjazdu"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF] font-mono uppercase placeholder:normal-case placeholder:text-[#6E7D92]"
            />
          </label>
        </div>

        {error && <p className="text-[12px] text-[#E06C6C]">{error}</p>}

        <div className="grid grid-cols-2 gap-2 pt-1">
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
            className="min-h-[44px] rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[13px] font-bold disabled:opacity-50"
          >
            {saving ? 'Zapisywanie…' : 'Zapisz wydanie'}
          </button>
        </div>
      </form>
    </div>
  );
}

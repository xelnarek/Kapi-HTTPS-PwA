import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { DRAFT_KEYS } from '../../../config/constants';
import { kapiDb } from '../../../db/kapiDb';
import type { GateDeliveryInput } from '../../../services/gateCrudHelper';
import type { GateDelivery } from '../../../types/gate';

interface DeliveryFormModalProps {
  open: boolean;
  initial?: GateDelivery | null;
  actorUid: string;
  onClose: () => void;
  onSave: (input: GateDeliveryInput) => Promise<{ ok: boolean; error?: string }>;
}

interface DeliveryDraft {
  reference: string;
  supplier: string;
  direction: 'EXPORT' | 'IMPORT';
  principal: string;
  bookingRef: string;
  expectedUnits: string;
  ramp: string;
  notes: string;
}

export function DeliveryFormModal({
  open,
  initial,
  actorUid,
  onClose,
  onSave,
}: DeliveryFormModalProps) {
  const [reference, setReference] = useState('');
  const [supplier, setSupplier] = useState('');
  const [direction, setDirection] = useState<'EXPORT' | 'IMPORT'>('EXPORT');
  const [principal, setPrincipal] = useState('');
  const [bookingRef, setBookingRef] = useState('');
  const [expectedUnits, setExpectedUnits] = useState('');
  const [ramp, setRamp] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (initial) {
      setReference(initial.reference);
      setSupplier(initial.supplier);
      setDirection(initial.direction ?? 'EXPORT');
      setPrincipal(initial.principal ?? '');
      setBookingRef(initial.bookingRef ?? '');
      setExpectedUnits(initial.expectedUnits > 0 ? String(initial.expectedUnits) : '');
      setRamp(initial.ramp ?? '');
      setNotes(initial.notes ?? '');
      return;
    }
    void kapiDb.drafts.get(DRAFT_KEYS.GATE_DELIVERY_FORM).then((row) => {
      if (!row?.value) {
        setReference('');
        setSupplier('');
        setDirection('EXPORT');
        setPrincipal('');
        setBookingRef('');
        setExpectedUnits('');
        setRamp('');
        setNotes('');
        return;
      }
      try {
        const d = JSON.parse(row.value) as Partial<DeliveryDraft>;
        setReference(d.reference ?? '');
        setSupplier(d.supplier ?? '');
        setDirection(d.direction ?? 'EXPORT');
        setPrincipal(d.principal ?? '');
        setBookingRef(d.bookingRef ?? '');
        setExpectedUnits(d.expectedUnits ?? '');
        setRamp(d.ramp ?? '');
        setNotes(d.notes ?? '');
      } catch {
        // ignore invalid draft
      }
    });
  }, [open, initial]);

  useEffect(() => {
    if (!open || initial) return;
    const payload: DeliveryDraft = { reference, supplier, direction, principal, bookingRef, expectedUnits, ramp, notes };
    void kapiDb.drafts.put({
      key: DRAFT_KEYS.GATE_DELIVERY_FORM,
      value: JSON.stringify(payload),
      updatedAt: Date.now(),
    });
  }, [open, initial, reference, supplier, direction, principal, bookingRef, expectedUnits, ramp, notes]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ref = reference.trim().toUpperCase();
    const sup = supplier.trim();
    if (ref.length < 3) {
      setError('Podaj numer referencyjny dostawy (min. 3 znaki).');
      return;
    }
    if (sup.length < 2) {
      setError('Podaj nazwę dostawcy / kontrahenta.');
      return;
    }
    setSaving(true);
    setError(null);
    const parsedCount = Math.max(0, Math.trunc(Number(expectedUnits.replace(/\D+/g, '')) || 0));
    const res = await onSave({
      id: initial?.id,
      reference: ref,
      supplier: sup,
      direction,
      principal: principal.trim() || undefined,
      bookingRef: bookingRef.trim().toUpperCase() || undefined,
      expectedUnits: parsedCount,
      ramp,
      notes,
      actorUid,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? 'Nie udało się zapisać dostawy.');
      return;
    }
    if (!initial) {
      await kapiDb.drafts.delete(DRAFT_KEYS.GATE_DELIVERY_FORM);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={initial ? 'Edycja dostawy Gate CFS' : 'Nowa dostawa Gate CFS'}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 space-y-3 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#26303D]">
          <h2 className="text-[16px] font-bold text-[#E3E8EF]">
            {initial ? 'Edytuj dostawę' : 'Nowa dostawa'}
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

        <div className="grid grid-cols-2 gap-2">
          {(['EXPORT', 'IMPORT'] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              onClick={() => setDirection(dir)}
              className={`min-h-[38px] rounded-xl border text-[12px] font-bold ${
                direction === dir
                  ? 'bg-[#6B9EC8]/15 border-[#6B9EC8] text-[#E3E8EF]'
                  : 'bg-[#141920] border-[#26303D] text-[#97A3B4]'
              }`}
            >
              {dir === 'EXPORT' ? 'EXPORT (CFS)' : 'IMPORT'}
            </button>
          ))}
        </div>

        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-[#97A3B4]">Numer referencyjny *</span>
          <input
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="np. CFS-2026-041"
            className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF] font-mono uppercase placeholder:normal-case placeholder:text-[#6E7D92]"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-[#97A3B4]">Dostawca / klient *</span>
          <input
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
            placeholder="Nazwa dostawcy"
            className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
          />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Nr Bookingu</span>
            <input
              value={bookingRef}
              onChange={(e) => setBookingRef(e.target.value)}
              placeholder="np. BK-HAM-9012"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] font-mono uppercase text-[#E3E8EF] placeholder:normal-case placeholder:text-[#6E7D92]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Zleceniodawca</span>
            <input
              value={principal}
              onChange={(e) => setPrincipal(e.target.value)}
              placeholder="Opcjonalnie"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Planowane palety</span>
            <input
              type="text"
              inputMode="numeric"
              value={expectedUnits}
              onChange={(e) => setExpectedUnits(e.target.value.replace(/[^\d]/g, ''))}
              placeholder="—"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF] tabular-nums placeholder:text-[#6E7D92]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Strefa / Rampa</span>
            <input
              value={ramp}
              onChange={(e) => setRamp(e.target.value)}
              placeholder="np. ML-10 lub R-01"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-[#97A3B4]">Uwagi</span>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Opcjonalne uwagi magazynowe"
            className="w-full p-2.5 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
          />
        </label>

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
            {saving ? 'Zapisywanie…' : 'Zapisz dostawę'}
          </button>
        </div>
      </form>
    </div>
  );
}

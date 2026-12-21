import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { DRAFT_KEYS } from '../../../config/constants';
import { clearDraft, loadDraft, saveDraft } from '../../../db/kapiDb';
import type { GateDelivery, GateDispatch, GateDriver, GateDriverStatus } from '../../../types/gate';
import type { GateDriverInput } from '../../../services/gateDriverRepoHelper';
import {
  detectRodoWarningInFreeText,
  GATE_DRIVER_STATUS_LABELS,
  normalizePlate,
} from './gateDriverGuards';

interface GateDriverFormModalProps {
  open: boolean;
  editing: GateDriver | null;
  deliveries: GateDelivery[];
  dispatches: GateDispatch[];
  actorUid: string;
  onSave: (input: GateDriverInput) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

const ACTIVE_STATUSES: GateDriverStatus[] = ['OCZEKUJE', 'NA_PLACU', 'NA_RAMPIE'];

interface DraftShape {
  tractorPlate: string;
  trailerPlate: string;
  carrier: string;
  driverName: string;
  bookingRef: string;
  linkedDeliveryId: string;
  linkedDispatchId: string;
  dock: string;
  status: GateDriverStatus;
  notes: string;
}

const EMPTY_DRAFT: DraftShape = {
  tractorPlate: '',
  trailerPlate: '',
  carrier: '',
  driverName: '',
  bookingRef: '',
  linkedDeliveryId: '',
  linkedDispatchId: '',
  dock: '',
  status: 'OCZEKUJE',
  notes: '',
};

export function GateDriverFormModal({
  open,
  editing,
  deliveries,
  dispatches,
  actorUid,
  onSave,
  onClose,
}: GateDriverFormModalProps) {
  const [form, setForm] = useState<DraftShape>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAnonymized = Boolean(editing?.anonymizedAt);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setForm({
        tractorPlate: editing.tractorPlate,
        trailerPlate: editing.trailerPlate,
        carrier: editing.carrier,
        driverName: editing.driverName,
        bookingRef: editing.bookingRef,
        linkedDeliveryId: editing.linkedDeliveryId ?? '',
        linkedDispatchId: editing.linkedDispatchId ?? '',
        dock: editing.dock,
        status: editing.status,
        notes: editing.notes,
      });
      return;
    }
    let mounted = true;
    void loadDraft(DRAFT_KEYS.GATE_DRIVER_FORM).then((saved) => {
      if (!mounted) return;
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as Partial<DraftShape>;
          setForm({ ...EMPTY_DRAFT, ...parsed });
          return;
        } catch {
          // ignore malformed draft
        }
      }
      setForm(EMPTY_DRAFT);
    });
    return () => {
      mounted = false;
    };
  }, [open, editing]);

  const updateField = <K extends keyof DraftShape>(key: K, value: DraftShape[K]) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (!editing) void saveDraft(DRAFT_KEYS.GATE_DRIVER_FORM, JSON.stringify(next));
      return next;
    });
  };

  if (!open) return null;

  const rodoWarning = isAnonymized
    ? null
    : detectRodoWarningInFreeText({ driverName: form.driverName, notes: form.notes });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAnonymized) return;
    const plate = normalizePlate(form.tractorPlate);
    if (plate.length < 3) {
      setError('Podaj numer rejestracyjny ciągnika (min. 3 znaki).');
      return;
    }
    setSaving(true);
    setError(null);
    const res = await onSave({
      id: editing?.id,
      tractorPlate: plate,
      trailerPlate: normalizePlate(form.trailerPlate),
      carrier: form.carrier.trim(),
      driverName: form.driverName.trim(),
      bookingRef: normalizePlate(form.bookingRef),
      linkedDeliveryId: form.linkedDeliveryId || null,
      linkedDispatchId: form.linkedDispatchId || null,
      dock: form.dock.trim(),
      status: editing?.status === 'WYJECHAL' ? 'WYJECHAL' : form.status,
      notes: form.notes.trim(),
      actorUid,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? 'Nie udało się zapisać wpisu bramy.');
      return;
    }
    if (!editing) void clearDraft(DRAFT_KEYS.GATE_DRIVER_FORM);
    onClose();
  };

  const activeDeliveries = deliveries.filter((d) => !d.isDemoOrTest);
  const activeDispatches = dispatches.filter((d) => !d.isDemoOrTest);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gate-driver-form-title"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="gate-driver-form-title" className="text-[16px] font-semibold text-[#E3E8EF]">
            {editing ? (isAnonymized ? 'Podgląd wpisu (zanonimizowany)' : 'Edycja wpisu bramy') : 'Rejestracja wjazdu'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF] hover:bg-[#232C38]"
            aria-label="Zamknij formularz"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[12px] text-[#8896AA] leading-snug">
          Minimalizacja danych RODO: nie zbieramy numerów dokumentów, PESEL ani telefonów kierowców.
        </p>

        {isAnonymized && (
          <div className="rounded-xl bg-[#141920] border border-[#313E50] px-3 py-2.5 text-[12px] text-[#97A3B4]">
            Wpis został zanonimizowany po okresie retencji. Rekord jest wyłącznie do odczytu.
          </div>
        )}

        {rodoWarning && (
          <div className="rounded-xl bg-[#D6983A]/15 border border-[#D6983A]/50 px-3 py-2.5 flex items-start gap-2 text-[12px] text-[#E3E8EF]">
            <AlertTriangle className="w-4 h-4 text-[#D6983A] shrink-0 mt-0.5" aria-hidden="true" />
            <span>{rodoWarning}</span>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-[#E06C6C]/15 border border-[#E06C6C]/50 px-3 py-2 text-[12px] text-[#E06C6C]">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Ciągnik (nr rej.) *</span>
            <input
              type="text"
              required
              disabled={isAnonymized}
              value={form.tractorPlate}
              onChange={(e) => updateField('tractorPlate', e.target.value.toUpperCase())}
              placeholder="np. GD 4481K"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[14px] font-mono uppercase text-[#E3E8EF] tabular-nums disabled:opacity-60"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Naczepa (nr rej.)</span>
            <input
              type="text"
              disabled={isAnonymized}
              value={form.trailerPlate}
              onChange={(e) => updateField('trailerPlate', e.target.value.toUpperCase())}
              placeholder="np. GD 8812T"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[14px] font-mono uppercase text-[#E3E8EF] tabular-nums disabled:opacity-60"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Przewoźnik</span>
            <input
              type="text"
              disabled={isAnonymized}
              value={form.carrier}
              onChange={(e) => updateField('carrier', e.target.value)}
              placeholder="np. EuroTrans"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[14px] text-[#E3E8EF] disabled:opacity-60"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Kierowca (opcj. imię / inicjały)</span>
            <input
              type="text"
              disabled={isAnonymized}
              value={form.driverName}
              onChange={(e) => updateField('driverName', e.target.value)}
              placeholder="np. Jan K."
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[14px] text-[#E3E8EF] disabled:opacity-60"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Nr awizacji</span>
            <input
              type="text"
              disabled={isAnonymized}
              value={form.bookingRef}
              onChange={(e) => updateField('bookingRef', e.target.value.toUpperCase())}
              placeholder="np. AWZ-2026-104"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[14px] font-mono uppercase text-[#E3E8EF] tabular-nums disabled:opacity-60"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Rampa / plac</span>
            <input
              type="text"
              disabled={isAnonymized}
              value={form.dock}
              onChange={(e) => updateField('dock', e.target.value)}
              placeholder="np. Brama 2"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[14px] text-[#E3E8EF] disabled:opacity-60"
            />
          </label>
        </div>

        {editing?.status !== 'WYJECHAL' && (
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Status na bramie</span>
            <select
              disabled={isAnonymized}
              value={form.status}
              onChange={(e) => updateField('status', e.target.value as GateDriverStatus)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[14px] text-[#E3E8EF] disabled:opacity-60"
            >
              {ACTIVE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {GATE_DRIVER_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Powiązana dostawa</span>
            <select
              disabled={isAnonymized}
              value={form.linkedDeliveryId}
              onChange={(e) => updateField('linkedDeliveryId', e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[13px] text-[#E3E8EF] disabled:opacity-60"
            >
              <option value="">Brak powiązania</option>
              {activeDeliveries.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.reference} · {d.supplier}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Powiązane wydanie</span>
            <select
              disabled={isAnonymized}
              value={form.linkedDispatchId}
              onChange={(e) => updateField('linkedDispatchId', e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[13px] text-[#E3E8EF] disabled:opacity-60"
            >
              <option value="">Brak powiązania</option>
              {activeDispatches.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.truckPlate} · {d.carrierName}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-[#97A3B4]">Uwagi operacyjne</span>
          <textarea
            rows={2}
            disabled={isAnonymized}
            value={form.notes}
            onChange={(e) => updateField('notes', e.target.value)}
            placeholder="Krótka notatka operacyjna (bez danych osobowych)"
            className="w-full p-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[14px] text-[#E3E8EF] disabled:opacity-60"
          />
        </label>

        <div className="pt-1 flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#232C38] border border-[#313E50] text-[14px] font-semibold text-[#E3E8EF] hover:bg-[#2c3746]"
          >
            {isAnonymized ? 'Zamknij' : 'Anuluj'}
          </button>
          {!isAnonymized && (
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[14px] font-semibold hover:bg-[#82B0D6] disabled:opacity-60"
            >
              {saving ? 'Zapisywanie...' : editing ? 'Zapisz zmiany' : 'Zarejestruj'}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

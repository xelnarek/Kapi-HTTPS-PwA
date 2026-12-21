import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Trash2, X } from 'lucide-react';
import { DRAFT_KEYS, IMPORT_LIMITS, PHOTO_LIMITS } from '../../../config/constants';
import { clearDraft, deleteLocalPhotoById, loadDraft, saveDraft, saveLocalPhoto } from '../../../db/kapiDb';
import type { AtypicalUpsertInput } from '../../../services/repository';
import {
  ATYPICAL_STATUSES,
  ATYPICAL_STATUS_LABELS,
  AtypicalStatus,
  type AtypicalRecord,
  type T1CarrierSide,
} from '../../../types/packages';
import { compressPhotoFile } from '../../../utils/imageCompress';
import { normalizeMrn, validateMrn } from './mrnValidator';
import { generateNextT1GroupId } from './t1Groups';

interface T1FormModalProps {
  open: boolean;
  editing: AtypicalRecord | null;
  allRecords?: AtypicalRecord[];
  uid: string;
  operatorName: string;
  onSave: (input: AtypicalUpsertInput) => Promise<void>;
  onClose: () => void;
  onError: (msg: string) => void;
}

function toDatetimeLocalValue(ts: number | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function T1FormModal({
  open,
  editing,
  allRecords = [],
  uid,
  operatorName,
  onSave,
  onClose,
  onError,
}: T1FormModalProps) {
  const [mrn, setMrn] = useState('');
  const [awb, setAwb] = useState('');
  const [groupId, setGroupId] = useState('');
  const [carrierSide, setCarrierSide] = useState<'' | T1CarrierSide>('');
  const [sender, setSender] = useState('');
  const [consignee, setConsignee] = useState('');
  const [status, setStatus] = useState<AtypicalStatus>(AtypicalStatus.NOWE);
  const [deadlineLocal, setDeadlineLocal] = useState('');
  const [colliTotal, setColliTotal] = useState(1);
  const [weightKg, setWeightKg] = useState('');
  const [notes, setNotes] = useState('');
  const [isDemoOrTest, setIsDemoOrTest] = useState(false);
  const [localPhotoId, setLocalPhotoId] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setMrn(editing.mrn);
      setAwb(editing.awb ?? '');
      setGroupId(editing.groupId ?? '');
      setCarrierSide(editing.carrierSide ?? '');
      setSender(editing.sender);
      setConsignee(editing.consignee);
      setStatus(editing.status);
      setDeadlineLocal(toDatetimeLocalValue(editing.deadlineAt));
      setColliTotal(editing.colliTotal);
      setWeightKg(editing.weightKg > 0 ? String(editing.weightKg) : '');
      setNotes(editing.notes);
      setIsDemoOrTest(editing.isDemoOrTest);
      setLocalPhotoId(editing.localPhotoId);
      return;
    }

    void loadDraft(DRAFT_KEYS.T1_FORM).then((raw) => {
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as Partial<Record<string, unknown>>;
          setMrn(typeof parsed.mrn === 'string' ? parsed.mrn : '');
          setAwb(typeof parsed.awb === 'string' ? parsed.awb : '');
          setGroupId(typeof parsed.groupId === 'string' ? parsed.groupId : '');
          setCarrierSide(parsed.carrierSide === 'DHL' || parsed.carrierSide === 'FEDEX' ? parsed.carrierSide : '');
          setSender(typeof parsed.sender === 'string' ? parsed.sender : '');
          setConsignee(typeof parsed.consignee === 'string' ? parsed.consignee : '');
          setStatus(
            ATYPICAL_STATUSES.includes(parsed.status as AtypicalStatus)
              ? (parsed.status as AtypicalStatus)
              : AtypicalStatus.NOWE,
          );
          setDeadlineLocal(typeof parsed.deadlineLocal === 'string' ? parsed.deadlineLocal : '');
          setColliTotal(typeof parsed.colliTotal === 'number' ? Math.max(1, parsed.colliTotal) : 1);
          setWeightKg(typeof parsed.weightKg === 'string' ? parsed.weightKg : '');
          setNotes(typeof parsed.notes === 'string' ? parsed.notes : '');
          setIsDemoOrTest(Boolean(parsed.isDemoOrTest));
          setLocalPhotoId(null);
          return;
        } catch {
          // ignore invalid draft
        }
      }
      setMrn('');
      setAwb('');
      setGroupId('');
      setCarrierSide('');
      setSender('');
      setConsignee('');
      setStatus(AtypicalStatus.NOWE);
      setDeadlineLocal('');
      setColliTotal(1);
      setWeightKg('');
      setNotes('');
      setIsDemoOrTest(false);
      setLocalPhotoId(null);
    });
  }, [open, editing]);

  useEffect(() => {
    if (!open || editing) return;
    const draft = JSON.stringify({ mrn, awb, groupId, carrierSide, sender, consignee, status, deadlineLocal, colliTotal, weightKg, notes, isDemoOrTest });
    void saveDraft(DRAFT_KEYS.T1_FORM, draft);
  }, [open, editing, mrn, awb, groupId, carrierSide, sender, consignee, status, deadlineLocal, colliTotal, weightKg, notes, isDemoOrTest]);

  const mrnCheck = useMemo(() => validateMrn(mrn), [mrn]);

  if (!open) return null;

  const handlePhotoSelected = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > IMPORT_LIMITS.T1_PHOTO_MAX_INPUT_BYTES) {
      onError('Zdjęcie przekracza limit wejściowy 10 MB.');
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    setPhotoBusy(true);
    try {
      const compressed = await compressPhotoFile(file, PHOTO_LIMITS.MAX_DIMENSION_PX, PHOTO_LIMITS.JPEG_QUALITY);
      const photoId = `t1p-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const now = Date.now();
      const res = await saveLocalPhoto({
        id: photoId,
        ownerType: 'ATYPICAL_T1',
        ownerId: editing?.id ?? 'pending',
        blob: compressed.blob,
        mimeType: compressed.mimeType,
        sizeBytes: compressed.sizeBytes,
        syncStatus: 'LOCAL_ONLY',
        createdAt: now,
        retentionExpiresAt: now + PHOTO_LIMITS.RETENTION_DAYS * 24 * 60 * 60 * 1000,
      });
      if (!res.ok) {
        onError(res.error);
        return;
      }
      if (localPhotoId && localPhotoId !== editing?.localPhotoId) {
        await deleteLocalPhotoById(localPhotoId);
      }
      setLocalPhotoId(photoId);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Nie udało się przetworzyć zdjęcia.');
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mrnCheck.valid) {
      onError(mrnCheck.error ?? 'Nieprawidłowy numer MRN.');
      return;
    }
    setSaving(true);
    try {
      const parsedWeight = Number(weightKg.replace(',', '.'));
      await onSave({
        id: editing?.id,
        mrn: mrnCheck.normalized,
        awb: awb.trim() ? awb.trim().toUpperCase() : undefined,
        groupId: groupId.trim() ? groupId.trim().toUpperCase() : undefined,
        carrierSide: carrierSide || undefined,
        sender: sender.trim(),
        consignee: consignee.trim(),
        status,
        deadlineAt: deadlineLocal ? new Date(deadlineLocal).getTime() : null,
        colliTotal: Math.max(1, Math.round(colliTotal || 1)),
        weightKg: Number.isFinite(parsedWeight) && parsedWeight > 0 ? Math.round(parsedWeight * 100) / 100 : 0,
        notes: notes.trim(),
        hasLocalPhoto: Boolean(localPhotoId),
        localPhotoId,
        isDemoOrTest,
        updatedByUid: uid,
        operatorName,
      });
      if (editing?.localPhotoId && editing.localPhotoId !== localPhotoId) {
        await deleteLocalPhotoById(editing.localPhotoId);
      }
      if (!editing) await clearDraft(DRAFT_KEYS.T1_FORM);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#0B0E12]/80 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="t1-form-title">
      <form onSubmit={(e) => void handleSubmit(e)} className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 space-y-3 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 id="t1-form-title" className="text-[16px] font-semibold text-[#E3E8EF]">
            {editing ? 'Edytuj wpis T1 / MRN' : 'Nowy wpis T1 / MRN'}
          </h2>
          <button type="button" onClick={onClose} className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]" aria-label="Zamknij">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-[#97A3B4]">Numer MRN *</span>
          <input
            type="text"
            value={mrn}
            onChange={(e) => setMrn(normalizeMrn(e.target.value))}
            placeholder="np. 25PL310000123456A1"
            className="w-full min-h-[42px] rounded-xl bg-[#0F1318] border border-[#313E50] px-3 font-mono text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
            required
          />
          {mrn && !mrnCheck.valid && <p className="text-[11px] text-[#E06C6C]">{mrnCheck.error}</p>}
          {mrn && mrnCheck.valid && mrnCheck.warning && <p className="text-[11px] text-[#D6983A]">{mrnCheck.warning}</p>}
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-[11px] text-[#97A3B4]">AWB (opcjonalnie)</span>
            <input type="text" value={awb} onChange={(e) => setAwb(e.target.value.toUpperCase())} className="w-full min-h-[40px] rounded-xl bg-[#0F1318] border border-[#313E50] px-2.5 font-mono text-[12px] text-[#E3E8EF]" />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-[#97A3B4]">Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as AtypicalStatus)} className="w-full min-h-[40px] rounded-xl bg-[#0F1318] border border-[#313E50] px-2.5 text-[12px] text-[#E3E8EF]">
              {ATYPICAL_STATUSES.map((st) => <option key={st} value={st}>{ATYPICAL_STATUS_LABELS[st]}</option>)}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-[11px] text-[#97A3B4]">Grupa KK-NST</span>
            <div className="flex gap-1">
              <input
                type="text"
                value={groupId}
                onChange={(e) => setGroupId(e.target.value.toUpperCase())}
                placeholder="KK-NST-001"
                className="w-full min-h-[40px] rounded-xl bg-[#0F1318] border border-[#313E50] px-2.5 font-mono text-[12px] text-[#E3E8EF]"
              />
              <button
                type="button"
                onClick={() => setGroupId(generateNextT1GroupId(allRecords))}
                className="min-h-[40px] px-2 rounded-xl bg-[#232C38] border border-[#313E50] text-[11px] font-semibold text-[#6B9EC8] shrink-0"
              >
                +KK
              </button>
            </div>
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-[#97A3B4]">Strona przewoźnika</span>
            <select
              value={carrierSide}
              onChange={(e) => setCarrierSide(e.target.value as '' | T1CarrierSide)}
              className="w-full min-h-[40px] rounded-xl bg-[#0F1318] border border-[#313E50] px-2.5 text-[12px] text-[#E3E8EF]"
            >
              <option value="">Brak</option>
              <option value="DHL">DHL</option>
              <option value="FEDEX">FEDEX</option>
            </select>
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] text-[#97A3B4]">Nadawca</span>
          <input type="text" value={sender} maxLength={160} onChange={(e) => setSender(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#0F1318] border border-[#313E50] px-3 text-[13px] text-[#E3E8EF]" />
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] text-[#97A3B4]">Odbiorca</span>
          <input type="text" value={consignee} maxLength={160} onChange={(e) => setConsignee(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#0F1318] border border-[#313E50] px-3 text-[13px] text-[#E3E8EF]" />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-[11px] text-[#97A3B4]">Liczba opakowań</span>
            <input type="number" min={1} max={999} value={colliTotal} onChange={(e) => setColliTotal(Math.max(1, Number(e.target.value) || 1))} className="w-full min-h-[40px] rounded-xl bg-[#0F1318] border border-[#313E50] px-2.5 font-mono text-[12px] text-[#E3E8EF] tabular-nums" />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-[#97A3B4]">Waga (kg)</span>
            <input type="number" min={0} step="0.1" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} placeholder="0" className="w-full min-h-[40px] rounded-xl bg-[#0F1318] border border-[#313E50] px-2.5 font-mono text-[12px] text-[#E3E8EF] tabular-nums placeholder:text-[#6E7D92]" />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] text-[#97A3B4]">Termin odprawy</span>
          <input type="datetime-local" value={deadlineLocal} onChange={(e) => setDeadlineLocal(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#0F1318] border border-[#313E50] px-2.5 text-[12px] text-[#E3E8EF]" />
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] text-[#97A3B4]">Uwagi</span>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-xl bg-[#0F1318] border border-[#313E50] p-2.5 text-[12px] text-[#E3E8EF]" />
        </label>

        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#0F1318] border border-[#26303D] p-2.5">
          <div className="text-[11px] text-[#97A3B4]">
            Zdjęcie dokumentu (max 10 MB, <span className="text-[#D6983A]">LOCAL_ONLY</span>)
            {localPhotoId && <p className="text-[#3BB273] mt-0.5">Załączono lokalną kopię JPEG (1280px).</p>}
          </div>
          <div className="flex gap-1.5 shrink-0">
            {localPhotoId && (
              <button
                type="button"
                onClick={() => {
                  if (localPhotoId !== editing?.localPhotoId) void deleteLocalPhotoById(localPhotoId);
                  setLocalPhotoId(null);
                }}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#1B222C] border border-[#313E50] text-[#E06C6C]"
                aria-label="Usuń zdjęcie"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <button type="button" disabled={photoBusy} onClick={() => fileRef.current?.click()} className="min-h-[38px] px-2.5 rounded-lg bg-[#232C38] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center gap-1.5">
              <Camera className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
              {photoBusy ? 'Kompresuję…' : localPhotoId ? 'Zmień' : 'Dodaj'}
            </button>
          </div>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => void handlePhotoSelected(e.target.files?.[0])} />
        </div>

        <label className="flex items-center gap-2 text-[12px] text-[#97A3B4] cursor-pointer">
          <input type="checkbox" checked={isDemoOrTest} onChange={(e) => setIsDemoOrTest(e.target.checked)} className="h-4 w-4 accent-[#6B9EC8]" />
          Wpis testowy / demonstracyjny (ukryj alerty terminu)
        </label>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" onClick={onClose} className="min-h-[44px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]">Anuluj</button>
          <button type="submit" disabled={saving || photoBusy} className="min-h-[44px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-50 text-[#0B0E12] text-[13px] font-bold">
            {saving ? 'Zapisywanie…' : 'Zapisz wpis'}
          </button>
        </div>
      </form>
    </div>
  );
}

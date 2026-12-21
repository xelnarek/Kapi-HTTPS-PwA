import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ImagePlus, X } from 'lucide-react';
import type { AddPhotoInput } from '../../../services/gatePhotoRepoHelper';
import type { GateDelivery, GateDispatch, GatePhotoCategory } from '../../../types/gate';
import type { AtypicalRecord } from '../../../types/packages';
import type { LocalPhotoOwnerType } from '../../../types/t1AndBuffer';
import { compressPhotoFile } from '../../../utils/imageCompress';
import {
  PHOTO_CATEGORY_LABELS,
  PHOTO_OWNER_LABELS,
  validateIncomingPhotoFile,
} from './photoStorageContract';

const CATEGORIES: GatePhotoCategory[] = [
  'STAN_PRZYJECIA',
  'USZKODZENIE',
  'PLOMBA',
  'DOKUMENT',
  'ZALADUNEK',
];

const OWNER_TYPES: LocalPhotoOwnerType[] = [
  'GATE_DELIVERY',
  'GATE_DISPATCH',
  'ATYPICAL_T1',
];

interface PhotoAddModalProps {
  open: boolean;
  deliveries: GateDelivery[];
  dispatches: GateDispatch[];
  atypicalRecords: AtypicalRecord[];
  actorUid: string;
  onAdd: (input: AddPhotoInput) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

export function PhotoAddModal({
  open,
  deliveries,
  dispatches,
  atypicalRecords,
  actorUid,
  onAdd,
  onClose,
}: PhotoAddModalProps) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const [ownerType, setOwnerType] = useState<LocalPhotoOwnerType>('GATE_DELIVERY');
  const [ownerId, setOwnerId] = useState('');
  const [category, setCategory] = useState<GatePhotoCategory>('STAN_PRZYJECIA');
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const ownerOptions = useMemo(() => {
    if (ownerType === 'GATE_DELIVERY') {
      return deliveries.filter((d) => !d.isDemoOrTest).map((d) => ({ id: d.id, label: `${d.reference} · ${d.supplier}` }));
    }
    if (ownerType === 'GATE_DISPATCH') {
      return dispatches.filter((d) => !d.isDemoOrTest).map((d) => ({ id: d.id, label: `${d.truckPlate} · ${d.carrierName}` }));
    }
    return atypicalRecords.filter((r) => !r.isDemoOrTest).map((r) => ({ id: r.id, label: `${r.mrn} · ${r.sender}` }));
  }, [ownerType, deliveries, dispatches, atypicalRecords]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotes('');
    setSelectedFile(null);
    setCategory('STAN_PRZYJECIA');
  }, [open]);

  useEffect(() => {
    if (ownerOptions.length > 0 && !ownerOptions.some((o) => o.id === ownerId)) {
      setOwnerId(ownerOptions[0].id);
    } else if (ownerOptions.length === 0) {
      setOwnerId('');
    }
  }, [ownerOptions, ownerId]);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [selectedFile]);

  if (!open) return null;

  const handleFilePick = (file: File | undefined) => {
    if (!file) return;
    const valid = validateIncomingPhotoFile({ type: file.type, size: file.size });
    if (!valid.ok) {
      setError(valid.error ?? 'Nieprawidłowy plik obrazu.');
      return;
    }
    setError(null);
    setSelectedFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Zrób zdjęcie aparatem lub wybierz plik z galerii.');
      return;
    }
    if (!ownerId) {
      setError('Wybierz powiązany wpis (dostawa, wydanie lub T1/MRN).');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const compressed = await compressPhotoFile(selectedFile);
      const res = await onAdd({
        ownerType,
        ownerId,
        blob: compressed.blob,
        mimeType: compressed.mimeType,
        sizeBytes: compressed.sizeBytes,
        category,
        notes: notes.trim(),
        isDemoOrTest: false,
        actorUid,
      });
      if (!res.ok) {
        setError(res.error ?? 'Nie udało się zapisać zdjęcia.');
        return;
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się skompresować zdjęcia.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="photo-add-title"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="photo-add-title" className="text-[16px] font-semibold text-[#E3E8EF]">
            Dodaj zdjęcie do kartoteki
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF] hover:bg-[#232C38]"
            aria-label="Zamknij okno"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[12px] text-[#8896AA] leading-snug">
          Zdjęcie jest kompresowane lokalnie do JPEG (max 1280 px, 82%) z usunięciem metadanych EXIF/GPS.
          Limit wejścia: 10 MB.
        </p>

        {error && (
          <div className="rounded-xl bg-[#E06C6C]/15 border border-[#E06C6C]/50 px-3 py-2 text-[12px] text-[#E06C6C]">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleFilePick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <input
            ref={galleryRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              handleFilePick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            className="min-h-[46px] px-3 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[13px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-2"
          >
            <Camera className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            <span>Aparat</span>
          </button>
          <button
            type="button"
            onClick={() => galleryRef.current?.click()}
            className="min-h-[46px] px-3 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[13px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-2"
          >
            <ImagePlus className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            <span>Galeria</span>
          </button>
        </div>

        {previewUrl && (
          <div className="rounded-xl overflow-hidden border border-[#26303D] bg-[#0F1318]">
            <img src={previewUrl} alt="Podgląd wybranego zdjęcia" className="w-full h-44 object-contain" />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Typ obiektu</span>
            <select
              value={ownerType}
              onChange={(e) => setOwnerType(e.target.value as LocalPhotoOwnerType)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[13px] text-[#E3E8EF]"
            >
              {OWNER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {PHOTO_OWNER_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Kategoria</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as GatePhotoCategory)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[13px] text-[#E3E8EF]"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {PHOTO_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-[#97A3B4]">Powiązany rekord *</span>
          <select
            required
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
            className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[13px] text-[#E3E8EF]"
          >
            {ownerOptions.length === 0 ? (
              <option value="">Brak dostępnych wpisów</option>
            ) : (
              ownerOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))
            )}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-[#97A3B4]">Opis</span>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Krótki opis stanu, uszkodzenia lub numer plomby"
            className="w-full p-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[14px] text-[#E3E8EF]"
          />
        </label>

        <div className="pt-1 flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#232C38] border border-[#313E50] text-[14px] font-semibold text-[#E3E8EF] hover:bg-[#2c3746]"
          >
            Anuluj
          </button>
          <button
            type="submit"
            disabled={saving || !selectedFile || !ownerId}
            className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[14px] font-semibold hover:bg-[#82B0D6] disabled:opacity-50"
          >
            {saving ? 'Kompresja...' : 'Zapisz zdjęcie'}
          </button>
        </div>
      </form>
    </div>
  );
}

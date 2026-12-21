import { useEffect, useState } from 'react';
import { HardDrive, X } from 'lucide-react';
import { getLocalPhoto } from '../../../db/kapiDb';

interface T1PhotoPreviewModalProps {
  photoId: string | null;
  mrn: string;
  onClose: () => void;
}

export function T1PhotoPreviewModal({ photoId, mrn, onClose }: T1PhotoPreviewModalProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [sizeKb, setSizeKb] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!photoId) return;
    let active = true;
    let createdUrl: string | null = null;

    setObjectUrl(null);
    setError(null);

    void getLocalPhoto(photoId).then((rec) => {
      if (!active) return;
      if (!rec) {
        setError('Brak lokalnego pliku zdjęcia na tym urządzeniu.');
        return;
      }
      createdUrl = URL.createObjectURL(rec.blob);
      setSizeKb(Math.max(1, Math.round(rec.sizeBytes / 1024)));
      setObjectUrl(createdUrl);
    });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [photoId]);

  if (!photoId) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E12]/85 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="t1-photo-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 shadow-2xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 id="t1-photo-title" className="text-[15px] font-semibold text-[#E3E8EF] truncate">
              Zdjęcie dokumentu T1
            </h2>
            <p className="font-mono text-[11px] text-[#8896AA] truncate">{mrn}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            aria-label="Zamknij podgląd zdjęcia"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg bg-[#0F1318] border border-[#26303D] px-2.5 py-1.5 text-[11px] text-[#97A3B4]">
          <HardDrive className="w-3.5 h-3.5 text-[#D6983A] shrink-0" aria-hidden="true" />
          <span>Zapis lokalny (LOCAL_ONLY){sizeKb > 0 ? ` · ${sizeKb} KB` : ''} — nie wysłano do chmury</span>
        </div>

        {error && (
          <p className="rounded-xl bg-[#E06C6C]/12 border border-[#E06C6C]/40 p-3 text-[12px] text-[#E06C6C]">
            {error}
          </p>
        )}

        {objectUrl && (
          <div className="rounded-xl overflow-hidden bg-[#0F1318] border border-[#26303D] max-h-[60dvh] flex items-center justify-center">
            <img src={objectUrl} alt={`Dokument T1 ${mrn}`} className="max-h-[60dvh] w-auto object-contain" />
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]"
        >
          Zamknij
        </button>
      </div>
    </div>
  );
}

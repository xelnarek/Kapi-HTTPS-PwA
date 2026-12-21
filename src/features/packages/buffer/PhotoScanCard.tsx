import { useRef, useState } from 'react';
import { Camera, Image as ImageIcon, ShieldOff } from 'lucide-react';
import { decodeBarcodeFromImageFile } from '../../../services/scannerService';
import type { ParsedAwbResult } from '../../../utils/awbValidator';

interface PhotoScanCardProps {
  ocrStatusReason?: string;
  onDecoded: (result: ParsedAwbResult) => void;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export function PhotoScanCard({ ocrStatusReason, onDecoded, onNotify }: PhotoScanCardProps) {
  const [busy, setBusy] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const result = await decodeBarcodeFromImageFile(file);
      if (!result) {
        onNotify('warn', 'Nie znaleziono czytelnego kodu kreskowego ani QR na zdjęciu.');
        return;
      }
      onDecoded(result);
    } finally {
      setBusy(false);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  return (
    <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Camera className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF] truncate">
            Skaner zdjęć (offline ZXing)
          </h3>
        </div>
        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#0F1318] border border-[#26303D] text-[#8896AA] shrink-0">
          AI OCR: OFF
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => cameraInputRef.current?.click()}
          className="min-h-[42px] px-3 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] disabled:opacity-45 text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
        >
          <Camera className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
          <span>{busy ? 'Dekoduję…' : 'APARAT'}</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => galleryInputRef.current?.click()}
          className="min-h-[42px] px-3 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] disabled:opacity-45 text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
        >
          <ImageIcon className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
          <span>GALERIA</span>
        </button>
      </div>

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />

      {ocrStatusReason && (
        <div className="flex items-start gap-2 rounded-lg bg-[#0F1318] border border-[#26303D] p-2 text-[11px] text-[#8896AA]">
          <ShieldOff className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#8896AA]" aria-hidden="true" />
          <span>{ocrStatusReason} Kody kreskowe i QR ze zdjęć działają lokalnie offline.</span>
        </div>
      )}
    </section>
  );
}

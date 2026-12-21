import { useEffect, useRef, useState } from 'react';
import { Camera, Image as ImageIcon, ShieldAlert, Sparkles } from 'lucide-react';
import { requestServerLabelOcr } from '../../../services/ocrApiClient';
import { decodeBarcodeFromImageFile } from '../../../services/scannerService';
import type { ParsedAwbResult } from '../../../utils/awbValidator';

interface PhotoScanCardProps {
  ocrStatusReason?: string;
  onDecoded: (result: ParsedAwbResult) => void;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export function PhotoScanCard({ ocrStatusReason, onDecoded, onNotify }: PhotoScanCardProps) {
  const [busy, setBusy] = useState(false);
  const [aiConsent, setAiConsent] = useState(false);
  const [cooldownLeftSec, setCooldownLeftSec] = useState(0);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const aiInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (cooldownLeftSec <= 0) return;
    const t = setTimeout(() => setCooldownLeftSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldownLeftSec]);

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

  const handleAiOcrFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const res = await requestServerLabelOcr(file, aiConsent);
      if (!res.ok) {
        if (res.retryAfterSec) setCooldownLeftSec(res.retryAfterSec);
        onNotify('warn', res.error ?? 'AI OCR nie zwrócił wyniku.');
        return;
      }
      const candidates = (res.results ?? []).filter((r) => r.valid);
      if (candidates.length === 0) {
        onNotify('warn', 'AI OCR nie rozpoznał poprawnego numeru AWB — sprawdź etykietę ręcznie.');
        return;
      }
      for (const item of candidates) {
        onDecoded(item);
      }
      onNotify('ok', `AI OCR odczytał ${candidates.length} numer(ów) AWB do bufora.`);
    } finally {
      setBusy(false);
      if (aiInputRef.current) aiInputRef.current.value = '';
    }
  };

  return (
    <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Camera className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF] truncate">
            Skaner zdjęć (ZXing + AI OCR)
          </h3>
        </div>
        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#0F1318] border border-[#26303D] text-[#6B9EC8] shrink-0">
          {cooldownLeftSec > 0 ? `COOLDOWN ${cooldownLeftSec}s` : 'PROXY /API'}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => cameraInputRef.current?.click()}
          className="min-h-[42px] px-2 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] disabled:opacity-45 text-[11px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1"
        >
          <Camera className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <span>{busy ? '…' : 'APARAT'}</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => galleryInputRef.current?.click()}
          className="min-h-[42px] px-2 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] disabled:opacity-45 text-[11px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1"
        >
          <ImageIcon className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <span>GALERIA</span>
        </button>
        <button
          type="button"
          disabled={busy || !aiConsent || cooldownLeftSec > 0}
          onClick={() => aiInputRef.current?.click()}
          className="min-h-[42px] px-2 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#6B9EC8]/60 disabled:opacity-40 text-[11px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <span>AI OCR</span>
        </button>
      </div>

      <label className="flex items-center gap-2 text-[11px] text-[#97A3B4] cursor-pointer">
        <input
          type="checkbox"
          checked={aiConsent}
          onChange={(e) => setAiConsent(e.target.checked)}
          className="w-3.5 h-3.5 accent-[#6B9EC8]"
        />
        <span>Zgoda operatora: wyślij zdjęcie etykiety do proxy AI OCR (bez zapisu po stronie AI)</span>
      </label>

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
      <input
        ref={aiInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={(e) => void handleAiOcrFile(e.target.files?.[0])}
      />

      {ocrStatusReason && (
        <div className="flex items-start gap-2 rounded-lg bg-[#0F1318] border border-[#26303D] p-2 text-[11px] text-[#8896AA]">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#8896AA]" aria-hidden="true" />
          <span>Kody kreskowe i QR działają lokalnie offline; AI OCR wymaga autoryzowanego połączenia z serwerem.</span>
        </div>
      )}
    </section>
  );
}

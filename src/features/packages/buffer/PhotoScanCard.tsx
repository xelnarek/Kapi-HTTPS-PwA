import { useEffect, useRef, useState } from 'react';
import { Camera, FileSearch, Image as ImageIcon, ShieldAlert, Sparkles } from 'lucide-react';
import { runLocalOfflineOcr } from '../../../services/localOcrService';
import { requestServerLabelOcr } from '../../../services/ocrApiClient';
import { decodeBarcodeFromImageFile } from '../../../services/scannerService';
import type { ParsedAwbResult } from '../../../utils/awbValidator';
import { fuseOcrCandidates } from '../../../utils/ocrFusion';
import { enhanceImageForOcr } from '../../../utils/ocrImageEnhancer';
import { OCR_AI_MAX_PX } from '../../../utils/ocrPixelFilters';
import { OcrDebugModal, type OcrDebugPayload } from './OcrDebugModal';

interface PhotoScanCardProps {
  ocrStatusReason?: string;
  onDecoded: (result: ParsedAwbResult) => void;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export function PhotoScanCard({ ocrStatusReason, onDecoded, onNotify }: PhotoScanCardProps) {
  const [busy, setBusy] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [aiConsent, setAiConsent] = useState(false);
  const [cooldownLeftSec, setCooldownLeftSec] = useState(0);
  const [debugPayload, setDebugPayload] = useState<OcrDebugPayload | null>(null);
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
    setProgressPct(0);
    try {
      const barcode = await decodeBarcodeFromImageFile(file);
      if (barcode && barcode.valid && barcode.validationStatus === 'VALID') {
        onDecoded(barcode);
        return;
      }

      const enhanced = await enhanceImageForOcr(file, {
        includeBinaryAndStrips: true,
      }).catch(() => null);

      if (!enhanced) {
        setDebugPayload({
          title: 'Podgląd OCR / Fallback',
          rawText: barcode?.raw ?? '',
          candidates: barcode ? [barcode] : [],
          requiresConfirmation: true,
          note: 'Nie udało się przetworzyć obrazu — wklej tekst ze schowka lub spróbuj ponownie.',
        });
        return;
      }

      const localOcr = await runLocalOfflineOcr(enhanced, (pct) => setProgressPct(pct));
      const fused = fuseOcrCandidates({
        barcodeResults: barcode ? [barcode] : [],
        localOcrText: localOcr.rawText,
        localOcrConfidence: localOcr.meanConfidence,
      });

      if (fused.best && !fused.requiresConfirmation && fused.candidates.length === 1) {
        onDecoded(fused.best);
        onNotify('ok', `Offline OCR rozpoznał ${fused.best.awb} (${fused.best.carrier}).`);
        return;
      }

      setDebugPayload({
        title: localOcr.ok ? 'Lokalny OCR Offline (Tesseract)' : 'Podgląd OCR / Fallback',
        previewDataUrl: enhanced.dataUrl,
        binaryPreviewUrl: enhanced.binaryDataUrl,
        dimensionsLabel: `${enhanced.width}×${enhanced.height}px`,
        stripsCount: enhanced.stripDataUrls?.length ?? 1,
        rawText: fused.combinedRawText || localOcr.rawText,
        candidates: fused.candidates,
        requiresConfirmation: fused.requiresConfirmation,
        note: !localOcr.ok
          ? `Lokalny OCR: ${localOcr.error ?? 'błąd silnika'} — popraw tekst ręcznie lub użyj AI OCR.`
          : fused.candidates.length === 0
            ? 'Brak pewnego numeru AWB po lokalnym OCR — sprawdź tekst lub uruchom AI OCR.'
            : `Rozpoznano offline w ${localOcr.durationMs} ms (${Math.round(localOcr.meanConfidence * 100)}% pewności). Zatwierdź przed zapisem.`,
      });
    } finally {
      setBusy(false);
      setProgressPct(null);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  const handleAiOcrFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const enhanced = await enhanceImageForOcr(file, {
        maxPx: OCR_AI_MAX_PX,
        includeBinaryAndStrips: true,
      }).catch(() => null);
      const uploadFile = enhanced
        ? new File([enhanced.blob], file.name || 'ocr.jpg', { type: 'image/jpeg' })
        : file;
      const res = await requestServerLabelOcr(uploadFile, aiConsent);
      if (!res.ok) {
        if (res.retryAfterSec) setCooldownLeftSec(res.retryAfterSec);
        const localFallback = enhanced ? await runLocalOfflineOcr(enhanced) : null;
        const fused = fuseOcrCandidates({
          localOcrText: localFallback?.rawText,
          localOcrConfidence: localFallback?.meanConfidence,
        });
        setDebugPayload({
          title: 'Diagnostyka OCR (lokalny fallback)',
          previewDataUrl: enhanced?.dataUrl,
          binaryPreviewUrl: enhanced?.binaryDataUrl,
          dimensionsLabel: enhanced ? `${enhanced.width}×${enhanced.height}px` : undefined,
          rawText: fused.combinedRawText,
          candidates: fused.candidates,
          requiresConfirmation: true,
          note: res.error ?? 'AI OCR niedostępne — użyto lokalnego OCR / schowka.',
        });
        return;
      }

      const fused = fuseOcrCandidates({ aiResults: res.results ?? [] });
      setDebugPayload({
        title: 'Wynik AI OCR + walidator',
        previewDataUrl: enhanced?.dataUrl,
        binaryPreviewUrl: enhanced?.binaryDataUrl,
        dimensionsLabel: enhanced ? `${enhanced.width}×${enhanced.height}px` : undefined,
        rawText: res.rawText || fused.combinedRawText,
        candidates: fused.candidates,
        requiresConfirmation: fused.requiresConfirmation,
      });
      if (fused.candidates.length === 0) {
        onNotify('warn', 'AI OCR nie rozpoznał poprawnego numeru AWB — sprawdź etykietę w oknie podglądu.');
      }
    } finally {
      setBusy(false);
      if (aiInputRef.current) aiInputRef.current.value = '';
    }
  };

  return (
    <>
      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Camera className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF] truncate">
              Zdjęcie OCR / Galeria {progressPct !== null ? `(${progressPct}%)` : ''}
            </h3>
          </div>
          <button
            type="button"
            onClick={() =>
              setDebugPayload({
                title: 'Diagnostyka OCR / Schowek',
                rawText: '',
                candidates: [],
                note: 'Wklej tekst ze schowka lub uruchom skanowanie etykiety (lokalny Tesseract offline + kontrast 1.32 + binaryzacja Otsu).',
              })
            }
            className="text-[10px] font-semibold px-2 py-1 rounded-lg bg-[#0F1318] border border-[#26303D] hover:border-[#6B9EC8] text-[#6B9EC8] shrink-0 flex items-center gap-1"
          >
            <FileSearch className="w-3 h-3" aria-hidden="true" />
            <span>{cooldownLeftSec > 0 ? `COOLDOWN ${cooldownLeftSec}s` : 'OCR DEBUG'}</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => cameraInputRef.current?.click()}
            className="min-h-[42px] px-2 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] disabled:opacity-45 text-[11px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1"
          >
            <Camera className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <span>{busy ? 'OCR…' : 'ZDJĘCIE'}</span>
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
          <span>Zgoda operatora: wyślij zdjęcie etykiety (1600 px, szarość) do proxy AI OCR</span>
        </label>

        <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => void handleFile(e.target.files?.[0])} />
        <input ref={galleryInputRef} type="file" accept="image/*" className="sr-only" onChange={(e) => void handleFile(e.target.files?.[0])} />
        <input ref={aiInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void handleAiOcrFile(e.target.files?.[0])} />

        {ocrStatusReason && (
          <div className="flex items-start gap-2 rounded-lg bg-[#0F1318] border border-[#26303D] p-2 text-[11px] text-[#8896AA]">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#8896AA]" aria-hidden="true" />
            <span>Kody kreskowe i lokalny Tesseract OCR działają offline; AI OCR wymaga proxy serwera i zgody operatora.</span>
          </div>
        )}
      </section>

      <OcrDebugModal
        payload={debugPayload}
        onClose={() => setDebugPayload(null)}
        onSendToBuffer={(items) => {
          for (const item of items) onDecoded(item);
          onNotify('ok', `Dodano ${items.length} rozpoznanych AWB z podglądu OCR do bufora.`);
        }}
      />
    </>
  );
}

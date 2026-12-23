import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Clock,
  Compass,
  FileSearch,
  Image as ImageIcon,
  Inbox,
  Package,
  ScanText,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { runLocalOfflineOcr } from '../../../services/localOcrService';
import { requestServerLabelOcr } from '../../../services/ocrApiClient';
import { decodeBarcodeFromImageFile } from '../../../services/scannerService';
import { PackageStatus } from '../../../types/packages';
import type { ParsedAwbResult } from '../../../utils/awbValidator';
import { fuseOcrCandidates } from '../../../utils/ocrFusion';
import { enhanceImageForOcr } from '../../../utils/ocrImageEnhancer';
import { OCR_AI_MAX_PX } from '../../../utils/ocrPixelFilters';
import { OcrDebugModal, type OcrDebugPayload } from './OcrDebugModal';
import { parseSectorAssignments } from './sectorBatchParser';

export type PhotoOcrTargetMode = 'PACZKI' | 'SEKTORY';

interface PhotoScanCardProps {
  sectionStatus: PackageStatus;
  ocrStatusReason?: string;
  onChangeStatus: (st: PackageStatus) => void;
  onDecoded: (result: ParsedAwbResult, status: PackageStatus) => void;
  onSectorLinesDecoded: (text: string) => Promise<void>;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export function PhotoScanCard({
  sectionStatus,
  ocrStatusReason,
  onChangeStatus,
  onDecoded,
  onSectorLinesDecoded,
  onNotify,
}: PhotoScanCardProps) {
  const [ocrMode, setOcrMode] = useState<PhotoOcrTargetMode>('PACZKI');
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
      const barcode = ocrMode === 'PACZKI' ? await decodeBarcodeFromImageFile(file) : null;
      if (ocrMode === 'PACZKI' && barcode && barcode.valid && barcode.validationStatus === 'VALID') {
        onDecoded(barcode, sectionStatus);
        return;
      }

      const enhanced = await enhanceImageForOcr(file, {
        includeBinaryAndStrips: true,
      }).catch(() => null);

      if (!enhanced) {
        setDebugPayload({
          title: ocrMode === 'SEKTORY' ? 'OCR Sektorów / Fallback' : 'Podgląd OCR / Fallback',
          mode: ocrMode === 'SEKTORY' ? 'SECTORS' : 'PACKAGES',
          rawText: barcode?.raw ?? '',
          candidates: barcode ? [barcode] : [],
          requiresConfirmation: true,
          note: 'Nie udało się przetworzyć obrazu — wklej tekst ze schowka lub spróbuj ponownie.',
        });
        return;
      }

      const localOcr = await runLocalOfflineOcr(enhanced, (pct) => setProgressPct(pct));
      if (ocrMode === 'SEKTORY') {
        const parsedSectors = parseSectorAssignments(localOcr.rawText);
        setDebugPayload({
          title: 'OCR Sektorów (Zatwierdź pary AWB → Sektor)',
          mode: 'SECTORS',
          previewDataUrl: enhanced.dataUrl,
          binaryPreviewUrl: enhanced.binaryDataUrl,
          dimensionsLabel: `${enhanced.width}×${enhanced.height}px`,
          stripsCount: enhanced.stripDataUrls?.length ?? 1,
          rawText: localOcr.rawText,
          candidates: [],
          requiresConfirmation: parsedSectors.entries.length === 0,
          note: parsedSectors.entries.length > 0
            ? `Wykryto ${parsedSectors.entries.length} przypisań sektorów — sprawdź przed aktualizacją.`
            : 'Brak jednoznacznych par AWB + sektor. Edytuj tekst lub użyj AI OCR.',
        });
        return;
      }

      const fused = fuseOcrCandidates({
        barcodeResults: barcode ? [barcode] : [],
        localOcrText: localOcr.rawText,
        localOcrConfidence: localOcr.meanConfidence,
      });

      if (fused.best && !fused.requiresConfirmation && fused.candidates.length === 1) {
        onDecoded(fused.best, sectionStatus);
        onNotify('ok', `Offline OCR rozpoznał ${fused.best.awb} (${fused.best.carrier}).`);
        return;
      }

      setDebugPayload({
        title: localOcr.ok ? 'Lokalny OCR Offline (Tesseract)' : 'Podgląd OCR / Fallback',
        mode: 'PACKAGES',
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
          mode: ocrMode === 'SEKTORY' ? 'SECTORS' : 'PACKAGES',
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
        title: ocrMode === 'SEKTORY' ? 'Wynik AI OCR (Tryb Sektory)' : 'Wynik AI OCR + walidator',
        mode: ocrMode === 'SEKTORY' ? 'SECTORS' : 'PACKAGES',
        previewDataUrl: enhanced?.dataUrl,
        binaryPreviewUrl: enhanced?.binaryDataUrl,
        dimensionsLabel: enhanced ? `${enhanced.width}×${enhanced.height}px` : undefined,
        rawText: res.rawText || fused.combinedRawText,
        candidates: fused.candidates,
        requiresConfirmation: fused.requiresConfirmation,
      });
      if (ocrMode === 'PACZKI' && fused.candidates.length === 0) {
        onNotify('warn', 'AI OCR nie rozpoznał poprawnego numeru AWB — sprawdź etykietę w oknie podglądu.');
      }
    } finally {
      setBusy(false);
      if (aiInputRef.current) aiInputRef.current.value = '';
    }
  };

  return (
    <>
      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#0F1318] border border-[#26303D] flex items-center justify-center shrink-0">
              <ScanText className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            </span>
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF] truncate">
              Skaner zdjęć / OCR {progressPct !== null ? `(${progressPct}%)` : ''}
            </h3>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] text-[#8896AA] whitespace-nowrap">
              {aiConsent ? 'AI Vision + OCR' : 'Lokalny OCR'}
            </span>
            <button
              type="button"
              onClick={() =>
                setDebugPayload({
                  title: ocrMode === 'SEKTORY' ? 'Diagnostyka OCR Sektorów' : 'Diagnostyka OCR / Schowek',
                  mode: ocrMode === 'SEKTORY' ? 'SECTORS' : 'PACKAGES',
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
        </div>

        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Tryb skanera OCR">
          <button
            type="button"
            onClick={() => setOcrMode('PACZKI')}
            aria-pressed={ocrMode === 'PACZKI'}
            className={`min-h-[40px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              ocrMode === 'PACZKI'
                ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Package className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <span>PACZKI</span>
          </button>
          <button
            type="button"
            onClick={() => setOcrMode('SEKTORY')}
            aria-pressed={ocrMode === 'SEKTORY'}
            className={`min-h-[40px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              ocrMode === 'SEKTORY'
                ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <span>SEKTORY</span>
          </button>
        </div>

        <div className="text-[11px] text-[#8896AA]">
          {ocrMode === 'PACZKI' ? 'Status rozpoznanych paczek ze zdjęcia:' : 'Domyślny status fallback (tryb sektorów):'}
        </div>

        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Status paczek ze zdjęcia">
          <button
            type="button"
            onClick={() => onChangeStatus(PackageStatus.OCZEKIWANIE)}
            aria-pressed={sectionStatus === PackageStatus.OCZEKIWANIE}
            className={`min-h-[40px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              sectionStatus === PackageStatus.OCZEKIWANIE
                ? 'bg-[#D6983A]/15 border-[#D6983A] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>OCZEKIWANIE</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeStatus(PackageStatus.ZOSTAJE)}
            aria-pressed={sectionStatus === PackageStatus.ZOSTAJE}
            className={`min-h-[40px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              sectionStatus === PackageStatus.ZOSTAJE
                ? 'bg-[#6B9EC8]/20 border-[#6B9EC8] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Inbox className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>ZOSTAJE</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => cameraInputRef.current?.click()}
            className="min-h-[42px] px-2 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-45 text-[#0B0E12] text-[12px] font-bold flex items-center justify-center gap-1.5"
          >
            <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{busy ? 'OCR…' : 'APARAT'}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => galleryInputRef.current?.click()}
            className="min-h-[42px] px-2 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] disabled:opacity-45 text-[#E3E8EF] text-[12px] font-semibold flex items-center justify-center gap-1.5"
          >
            <ImageIcon className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <span>GALERIA</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <label className="flex items-center gap-2 text-[11px] text-[#97A3B4] cursor-pointer flex-1 min-w-0">
            <input
              type="checkbox"
              checked={aiConsent}
              onChange={(e) => setAiConsent(e.target.checked)}
              className="w-3.5 h-3.5 accent-[#6B9EC8] shrink-0"
            />
            <span className="truncate">AI Vision OCR (zgoda na wysyłkę do proxy)</span>
          </label>
          <button
            type="button"
            disabled={busy || !aiConsent || cooldownLeftSec > 0}
            onClick={() => aiInputRef.current?.click()}
            className="min-h-[32px] px-2.5 rounded-lg bg-[#0F1318] border border-[#6B9EC8]/60 disabled:opacity-40 text-[11px] font-semibold text-[#E3E8EF] flex items-center gap-1 shrink-0"
          >
            <Sparkles className="w-3 h-3 text-[#6B9EC8]" aria-hidden="true" />
            <span>AI OCR</span>
          </button>
        </div>

        <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => void handleFile(e.target.files?.[0])} />
        <input ref={galleryInputRef} type="file" accept="image/*" className="sr-only" onChange={(e) => void handleFile(e.target.files?.[0])} />
        <input ref={aiInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void handleAiOcrFile(e.target.files?.[0])} />

        {ocrStatusReason && !aiConsent && (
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
          for (const item of items) onDecoded(item, sectionStatus);
          onNotify('ok', `Dodano ${items.length} rozpoznanych AWB z podglądu OCR do bufora.`);
        }}
        onApplySectors={(text) => {
          void onSectorLinesDecoded(text);
        }}
      />
    </>
  );
}

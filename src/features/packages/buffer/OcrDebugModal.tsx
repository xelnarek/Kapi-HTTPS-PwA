import { useState } from 'react';
import { AlertTriangle, ClipboardPaste, Compass, Sparkles, X } from 'lucide-react';
import { SECTOR_LABELS, STATUS_LABELS } from '../../../types/packages';
import { parseAwbInput, type ParsedAwbResult } from '../../../utils/awbValidator';
import type { FusedOcrCandidate } from '../../../utils/ocrFusion';
import { parseSectorAssignments } from './sectorBatchParser';

export interface OcrDebugPayload {
  title: string;
  mode?: 'PACKAGES' | 'SECTORS';
  previewDataUrl?: string;
  binaryPreviewUrl?: string;
  dimensionsLabel?: string;
  stripsCount?: number;
  rawText: string;
  candidates: Array<ParsedAwbResult | FusedOcrCandidate>;
  requiresConfirmation?: boolean;
  note?: string;
}

interface OcrDebugModalProps {
  payload: OcrDebugPayload | null;
  onSendToBuffer: (items: ParsedAwbResult[]) => void;
  onApplySectors?: (text: string) => void;
  onClose: () => void;
}

export function OcrDebugModal({ payload, onSendToBuffer, onApplySectors, onClose }: OcrDebugModalProps) {
  const [editedText, setEditedText] = useState(payload?.rawText ?? '');
  const [lastPayload, setLastPayload] = useState<OcrDebugPayload | null>(payload);
  const [showBinary, setShowBinary] = useState(false);

  if (payload !== lastPayload) {
    setLastPayload(payload);
    setEditedText(payload?.rawText ?? '');
    setShowBinary(false);
  }

  if (!payload) return null;

  const isSectorMode = payload.mode === 'SECTORS';
  const sectorPreview = isSectorMode ? parseSectorAssignments(editedText) : null;
  const parsedFromText = parseAwbInput(editedText);
  const effectiveCandidates =
    editedText.trim() === payload.rawText.trim() && payload.candidates.length > 0
      ? payload.candidates
      : parsedFromText;
  const validCandidates = effectiveCandidates.filter((c) => c.valid);
  const activePreview =
    showBinary && payload.binaryPreviewUrl ? payload.binaryPreviewUrl : payload.previewDataUrl;

  const handlePasteClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) setEditedText(clip);
    } catch {
      // ignoruj odmowę schowka
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#0B0E12]/85 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ocr-debug-title"
      data-hid-block="true"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 shadow-2xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {isSectorMode ? (
              <Compass className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            ) : (
              <Sparkles className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            )}
            <h2 id="ocr-debug-title" className="text-[15px] font-bold text-[#E3E8EF] truncate">
              {payload.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij podgląd OCR"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {payload.requiresConfirmation && (
          <div className="rounded-lg bg-[#2A2013] border border-[#D6983A]/60 p-2.5 flex items-start gap-2 text-[11px] text-[#F2D399]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#D6983A]" aria-hidden="true" />
            <span>Niska pewność odczytu lub niezweryfikowany przewoźnik — sprawdź numery przed zapisem.</span>
          </div>
        )}

        {payload.note && (
          <div className="rounded-lg bg-[#0F1318] border border-[#D6983A]/45 p-2.5 text-[11px] text-[#E3E8EF]">
            {payload.note}
          </div>
        )}

        {activePreview && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#8896AA]">
              <span>
                Obróbka OCR (szarość, kontrast 1.32{payload.dimensionsLabel ? `, ${payload.dimensionsLabel}` : ''}
                {payload.stripsCount && payload.stripsCount > 1 ? `, ${payload.stripsCount} pasy` : ''})
              </span>
              {payload.binaryPreviewUrl && (
                <button
                  type="button"
                  onClick={() => setShowBinary((v) => !v)}
                  className="px-2 py-0.5 rounded bg-[#141920] border border-[#313E50] text-[10px] font-semibold text-[#6B9EC8]"
                >
                  {showBinary ? 'Pokaż szarość' : 'Pokaż Otsu B/W'}
                </button>
              )}
            </div>
            <img
              src={activePreview}
              alt="Podgląd obrazu OCR"
              className="w-full max-h-48 object-contain rounded-lg bg-[#0B0E12] border border-[#26303D]"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="ocr-raw-text" className="text-[11px] font-semibold text-[#97A3B4]">
              {isSectorMode ? 'Odczytane linie (AWB SEKTOR)' : 'Surowy tekst OCR / fallback ze schowka'}
            </label>
            <button
              type="button"
              onClick={() => void handlePasteClipboard()}
              className="min-h-[30px] px-2 rounded-lg bg-[#141920] border border-[#313E50] text-[11px] font-semibold text-[#E3E8EF] flex items-center gap-1"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
              <span>Wklej schowek</span>
            </button>
          </div>
          <textarea
            id="ocr-raw-text"
            rows={4}
            value={editedText}
            onChange={(e) => setEditedText(e.target.value)}
            placeholder={isSectorMode ? 'np. 1234567891 PATON' : 'Wklej lub popraw odczytany tekst z etykiety…'}
            className="w-full rounded-lg bg-[#0F1318] border border-[#313E50] p-2.5 font-mono text-[12px] text-[#E3E8EF]"
          />
        </div>

        {isSectorMode && sectorPreview ? (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[#97A3B4]">
              Wykryte przypisania sektorów ({sectorPreview.entries.length})
            </div>
            {sectorPreview.entries.length === 0 ? (
              <div className="rounded-lg bg-[#0F1318] border border-[#26303D] p-2.5 text-[11px] text-[#8896AA]">
                Brak par AWB → sektor. Dopisz sektor (PATON, B25, B10, WC) obok numeru powyżej.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {sectorPreview.entries.map((entry, idx) => (
                  <div
                    key={`${entry.awb}-${idx}`}
                    className="rounded-lg bg-[#0F1318] border border-[#26303D] px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="font-mono font-bold text-[#E3E8EF] truncate">{entry.awb}</span>
                    <span className="text-[#6B9EC8] font-semibold shrink-0">
                      {entry.sector ? SECTOR_LABELS[entry.sector] : '—'}
                      {entry.statusHint ? ` · ${STATUS_LABELS[entry.statusHint]}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[#97A3B4]">
              Kandydaci AWB ({effectiveCandidates.length})
            </div>
            {effectiveCandidates.length === 0 ? (
              <div className="rounded-lg bg-[#0F1318] border border-[#26303D] p-2.5 text-[11px] text-[#8896AA]">
                Brak rozpoznanych numerów AWB — edytuj tekst powyżej lub użyj przycisku Wklej schowek.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {effectiveCandidates.map((c) => {
                  const sources = 'sources' in c && Array.isArray(c.sources) ? c.sources.join('+') : '';
                  return (
                    <div
                      key={c.awb}
                      className="rounded-lg bg-[#0F1318] border border-[#26303D] px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-[#E3E8EF] truncate">{c.awb}</div>
                        <div className="text-[#8896AA] truncate">
                          {c.carrier} · {c.validationStatus} · conf {Math.round((c.confidence ?? 0) * 100)}%
                          {sources ? ` · ${sources}` : ''}
                        </div>
                      </div>
                      <span
                        className={`font-semibold shrink-0 ${
                          c.validationStatus === 'VALID'
                            ? 'text-[#3BB273]'
                            : c.valid
                              ? 'text-[#D6983A]'
                              : 'text-[#E06C6C]'
                        }`}
                      >
                        {c.validationStatus === 'VALID' ? 'OK' : c.valid ? 'SPRAWDŹ' : 'BŁĄD'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl bg-[#232C38] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF]"
          >
            Zamknij
          </button>
          {isSectorMode ? (
            <button
              type="button"
              disabled={!sectorPreview || sectorPreview.entries.length === 0}
              onClick={() => {
                onApplySectors?.(editedText);
                onClose();
              }}
              className="min-h-[42px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-40 text-[#0B0E12] text-[12px] font-bold"
            >
              Zastosuj sektory ({sectorPreview?.entries.length ?? 0})
            </button>
          ) : (
            <button
              type="button"
              disabled={validCandidates.length === 0}
              onClick={() => {
                onSendToBuffer(validCandidates);
                onClose();
              }}
              className="min-h-[42px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-40 text-[#0B0E12] text-[12px] font-bold"
            >
              Wyślij do bufora ({validCandidates.length})
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

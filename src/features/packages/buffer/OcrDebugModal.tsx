import { useState } from 'react';
import { ClipboardPaste, Sparkles, X } from 'lucide-react';
import { parseAwbInput, type ParsedAwbResult } from '../../../utils/awbValidator';

export interface OcrDebugPayload {
  title: string;
  previewDataUrl?: string;
  dimensionsLabel?: string;
  rawText: string;
  candidates: ParsedAwbResult[];
  note?: string;
}

interface OcrDebugModalProps {
  payload: OcrDebugPayload | null;
  onSendToBuffer: (items: ParsedAwbResult[]) => void;
  onClose: () => void;
}

export function OcrDebugModal({ payload, onSendToBuffer, onClose }: OcrDebugModalProps) {
  const [editedText, setEditedText] = useState(payload?.rawText ?? '');
  const [lastPayload, setLastPayload] = useState<OcrDebugPayload | null>(payload);

  if (payload !== lastPayload) {
    setLastPayload(payload);
    setEditedText(payload?.rawText ?? '');
  }

  if (!payload) return null;

  const parsedFromText = parseAwbInput(editedText);
  const effectiveCandidates =
    editedText.trim() === payload.rawText.trim() && payload.candidates.length > 0
      ? payload.candidates
      : parsedFromText;
  const validCandidates = effectiveCandidates.filter((c) => c.valid);

  const handlePasteClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) setEditedText(clip);
    } catch {
      // ignore clipboard denial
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
            <Sparkles className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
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

        {payload.note && (
          <div className="rounded-lg bg-[#0F1318] border border-[#D6983A]/45 p-2.5 text-[11px] text-[#E3E8EF]">
            {payload.note}
          </div>
        )}

        {payload.previewDataUrl && (
          <div className="space-y-1">
            <div className="text-[11px] text-[#8896AA]">
              Obraz po obróbce OCR (szarość, kontrast 1.32{payload.dimensionsLabel ? `, ${payload.dimensionsLabel}` : ''})
            </div>
            <img
              src={payload.previewDataUrl}
              alt="Podgląd obrazu OCR"
              className="w-full max-h-48 object-contain rounded-lg bg-[#0B0E12] border border-[#26303D]"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="ocr-raw-text" className="text-[11px] font-semibold text-[#97A3B4]">
              Surowy tekst OCR / fallback ze schowka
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
            placeholder="Wklej lub popraw odczytany tekst z etykiety…"
            className="w-full rounded-lg bg-[#0F1318] border border-[#313E50] p-2.5 font-mono text-[12px] text-[#E3E8EF]"
          />
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[#97A3B4]">
            Kandydaci AWB ({effectiveCandidates.length})
          </div>
          {effectiveCandidates.length === 0 ? (
            <div className="rounded-lg bg-[#0F1318] border border-[#26303D] p-2.5 text-[11px] text-[#8896AA]">
              Brak rozpoznanych numerów AWB — edytuj tekst powyżej lub użyj przycisku Wklej schowek.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {effectiveCandidates.map((c) => (
                <div
                  key={c.awb}
                  className="rounded-lg bg-[#0F1318] border border-[#26303D] px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-[#E3E8EF] truncate">{c.awb}</div>
                    <div className="text-[#8896AA]">
                      {c.carrier} · pkt {c.ocrScore ?? 0} · conf {Math.round((c.confidence ?? 0) * 100)}%
                    </div>
                  </div>
                  <span className={`font-semibold shrink-0 ${c.valid ? 'text-[#3BB273]' : 'text-[#E06C6C]'}`}>
                    {c.valid ? 'OK' : 'BŁĄD'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl bg-[#232C38] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF]"
          >
            Zamknij
          </button>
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
        </div>
      </div>
    </div>
  );
}

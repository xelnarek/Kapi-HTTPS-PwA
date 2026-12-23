import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Clock,
  Download,
  Inbox,
  SlidersHorizontal,
  Zap,
} from 'lucide-react';
import {
  ALL_SECTORS,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
} from '../../../types/packages';

interface BufferImportHeaderProps {
  defaultStatus: PackageStatus;
  pasteStatus: PackageStatus;
  defaultSector: PackageSector;
  pasteText: string;
  onChangeGlobalStatus: (status: PackageStatus) => void;
  onChangePasteStatus: (status: PackageStatus) => void;
  onChangeSector: (sector: PackageSector) => void;
  onChangePasteText: (val: string) => void;
  onPasteFromClipboard: () => void;
  onSmartPaste: (target: 'BUFFER' | 'DB') => void;
}

export function BufferImportHeader({
  defaultStatus,
  pasteStatus,
  defaultSector,
  pasteText,
  onChangeGlobalStatus,
  onChangePasteStatus,
  onChangeSector,
  onChangePasteText,
  onPasteFromClipboard,
  onSmartPaste,
}: BufferImportHeaderProps) {
  const [defaultCardOpen, setDefaultCardOpen] = useState(true);
  const globalShort = defaultStatus === PackageStatus.ZOSTAJE ? 'ZOSTAJE' : 'OCZEKIWANIE';
  const pasteStatusLabel = pasteStatus === PackageStatus.ZOSTAJE ? 'ZOSTAJE' : 'OCZEKIWANIE';

  return (
    <div className="space-y-3">
      <p className="text-[12px] text-[#8896AA] leading-snug px-0.5">
        Obsługiwane separatory: spacja, przecinek, średnik, tabulator oraz ułamki (np. 1/2). Wpisuj od razu do bazy lub prześlij do bufora.
      </p>

      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setDefaultCardOpen((v) => !v)}
            aria-expanded={defaultCardOpen}
            className="flex items-center gap-2 text-left min-w-0 flex-1"
          >
            <SlidersHorizontal className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <span className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF]">
              Domyślny status:{' '}
              <strong className={defaultStatus === PackageStatus.ZOSTAJE ? 'text-[#6B9EC8]' : 'text-[#D6983A]'}>
                {globalShort}
              </strong>
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <label className="flex items-center gap-1.5 text-[11px] text-[#8896AA]">
              <span className="hidden sm:inline">Sektor:</span>
              <select
                aria-label="Domyślny sektor"
                value={defaultSector}
                onChange={(e) => onChangeSector(e.target.value as PackageSector)}
                className="min-h-[34px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2 text-[12px] text-[#E3E8EF]"
              >
                {ALL_SECTORS.map((s) => (
                  <option key={s} value={s}>{SECTOR_LABELS[s]}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => setDefaultCardOpen((v) => !v)}
              aria-label={defaultCardOpen ? 'Zwiń domyślny status' : 'Rozwiń domyślny status'}
              className="min-h-[34px] min-w-[34px] rounded-lg bg-[#0F1318] border border-[#26303D] text-[#97A3B4] hover:text-[#E3E8EF] flex items-center justify-center"
            >
              {defaultCardOpen ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {defaultCardOpen && (
          <div className="space-y-2.5 pt-0.5">
            <p className="text-[11px] text-[#8896AA] leading-snug">
              Wybierz bazowy status dla wszystkich metod (Poczta, Pliki, Wklejanie, Skaner zdjęć/OCR). Możesz też zmienić status pojedynczo poniżej.
            </p>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChangeGlobalStatus(PackageStatus.OCZEKIWANIE)}
                aria-pressed={defaultStatus === PackageStatus.OCZEKIWANIE}
                className={`min-h-[42px] px-2 rounded-xl border text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  defaultStatus === PackageStatus.OCZEKIWANIE
                    ? 'bg-[#D6983A]/15 border-[#D6983A] text-[#E3E8EF]'
                    : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
                }`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">OCZEKIWANIE (Awiz.)</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeGlobalStatus(PackageStatus.ZOSTAJE)}
                aria-pressed={defaultStatus === PackageStatus.ZOSTAJE}
                className={`min-h-[42px] px-2 rounded-xl border text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  defaultStatus === PackageStatus.ZOSTAJE
                    ? 'bg-[#6B9EC8]/20 border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
                }`}
              >
                <Inbox className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">ZOSTAJE (Mag.)</span>
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF]">
            1. Wklejanie paczek z maila
          </h2>
          <button
            type="button"
            onClick={onPasteFromClipboard}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[11px] font-semibold text-[#E3E8EF] flex items-center gap-1 shrink-0"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
            <span>WKLEJ SCHOWEK</span>
          </button>
        </div>

        <div className="text-[11px] text-[#8896AA] leading-relaxed space-y-0.5">
          <div>Separatory (spacja, przecinek, średnik, pipe, ułamki):</div>
          <div className="font-mono text-[#97A3B4] break-words">
            • 11111111111 1 20 | 11111111111,1,30 | 11111111111;1;10 | 11111111111|1|10
          </div>
          <div className="font-mono text-[#97A3B4] break-words">
            • 11111111111;2 | 11111111111 1/2 20 | 11111111111 (min. 1 sztuka, waga opcjonalna)
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Status dla wklejanych paczek">
          <button
            type="button"
            onClick={() => onChangePasteStatus(PackageStatus.OCZEKIWANIE)}
            aria-pressed={pasteStatus === PackageStatus.OCZEKIWANIE}
            className={`min-h-[40px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              pasteStatus === PackageStatus.OCZEKIWANIE
                ? 'bg-[#D6983A]/15 border-[#D6983A] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>OCZEKIWANIE</span>
          </button>
          <button
            type="button"
            onClick={() => onChangePasteStatus(PackageStatus.ZOSTAJE)}
            aria-pressed={pasteStatus === PackageStatus.ZOSTAJE}
            className={`min-h-[40px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              pasteStatus === PackageStatus.ZOSTAJE
                ? 'bg-[#6B9EC8]/20 border-[#6B9EC8] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Inbox className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>ZOSTAJE</span>
          </button>
        </div>

        <textarea
          rows={4}
          value={pasteText}
          onChange={(e) => onChangePasteText(e.target.value)}
          placeholder={'Wklej treść maila lub listę:\n11111111111 1 20\n11111111111,1,30\n794644790131;1/2;15,5'}
          className="w-full rounded-xl bg-[#0F1318] border border-[#313E50] p-2.5 font-mono text-[12px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onSmartPaste('DB')}
            className="min-h-[42px] px-2 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-bold flex items-center justify-center gap-1.5 truncate"
          >
            <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              BAZA (
              <span className="sm:hidden">{pasteStatus === PackageStatus.ZOSTAJE ? 'ZOST.' : 'OCZ.'}</span>
              <span className="hidden sm:inline">{pasteStatusLabel}</span>
              )
            </span>
          </button>
          <button
            type="button"
            onClick={() => onSmartPaste('BUFFER')}
            className="min-h-[42px] px-2 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5 truncate"
          >
            <Download className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <span className="truncate">DO BUFORA</span>
          </button>
        </div>
      </section>
    </div>
  );
}

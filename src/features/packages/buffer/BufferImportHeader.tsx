import { ClipboardPaste, Clock, FileSpreadsheet, FileText, Inbox, Zap } from 'lucide-react';
import {
  ALL_SECTORS,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
} from '../../../types/packages';

interface BufferImportHeaderProps {
  defaultStatus: PackageStatus;
  defaultSector: PackageSector;
  pasteText: string;
  busySource: string | null;
  onChangeStatus: (status: PackageStatus) => void;
  onChangeSector: (sector: PackageSector) => void;
  onChangePasteText: (val: string) => void;
  onPasteFromClipboard: () => void;
  onSmartPaste: (target: 'BUFFER' | 'DB') => void;
  onPickCsv: () => void;
  onPickXlsx: () => void;
}

export function BufferImportHeader({
  defaultStatus,
  defaultSector,
  pasteText,
  busySource,
  onChangeStatus,
  onChangeSector,
  onChangePasteText,
  onPasteFromClipboard,
  onSmartPaste,
  onPickCsv,
  onPickXlsx,
}: BufferImportHeaderProps) {
  const statusShort = defaultStatus === PackageStatus.ZOSTAJE ? 'ZOSTAJE' : 'OCZEKIWANIE';
  const statusCompact = defaultStatus === PackageStatus.ZOSTAJE ? 'ZOST.' : 'OCZ.';

  return (
    <div className="space-y-3">
      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#8896AA]">
            Domyślny status:{' '}
            <strong className={defaultStatus === PackageStatus.ZOSTAJE ? 'text-[#6B9EC8]' : 'text-[#D6983A]'}>
              {statusShort}
            </strong>
          </span>
          <label className="flex items-center gap-1.5 text-[11px] text-[#8896AA]">
            <span>Sektor:</span>
            <select
              value={defaultSector}
              onChange={(e) => onChangeSector(e.target.value as PackageSector)}
              className="min-h-[34px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2 text-[12px] text-[#E3E8EF]"
            >
              {ALL_SECTORS.map((s) => (
                <option key={s} value={s}>{SECTOR_LABELS[s]}</option>
              ))}
            </select>
          </label>
        </div>

        <p className="text-[11px] text-[#8896AA] leading-snug">
          Bazowy status dla wszystkich metod importu (poczta .eml, wklejanie, CSV/XLSX, zdjęcie).
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onChangeStatus(PackageStatus.OCZEKIWANIE)}
            aria-pressed={defaultStatus === PackageStatus.OCZEKIWANIE}
            className={`min-h-[42px] px-2 rounded-xl border text-[12px] font-semibold flex items-center justify-center gap-1.5 ${
              defaultStatus === PackageStatus.OCZEKIWANIE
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
            aria-pressed={defaultStatus === PackageStatus.ZOSTAJE}
            className={`min-h-[42px] px-2 rounded-xl border text-[12px] font-semibold flex items-center justify-center gap-1.5 ${
              defaultStatus === PackageStatus.ZOSTAJE
                ? 'bg-[#6B9EC8]/20 border-[#6B9EC8] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Inbox className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>ZOSTAJE</span>
          </button>
        </div>
      </section>

      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF]">
            1. Wklejanie paczek i pliki
          </h2>
          <button
            type="button"
            onClick={onPasteFromClipboard}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[11px] font-semibold text-[#E3E8EF] flex items-center gap-1 shrink-0"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
            <span>Wklej schowek</span>
          </button>
        </div>

        <p className="text-[11px] text-[#8896AA] font-mono leading-snug">
          AWB 1 20 · AWB,1,30 · AWB;2;15.5 · AWB|1|10 · AWB;PATON
        </p>

        <textarea
          rows={3}
          value={pasteText}
          onChange={(e) => onChangePasteText(e.target.value)}
          placeholder={'1234567891 1 20\n794644790138;2;15.5\n612999888777666;PATON'}
          className="w-full rounded-xl bg-[#0F1318] border border-[#313E50] p-2.5 font-mono text-[12px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onSmartPaste('DB')}
            className="min-h-[42px] px-2 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-bold flex items-center justify-center gap-1 truncate"
          >
            <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">BAZA ({statusCompact})</span>
          </button>
          <button
            type="button"
            onClick={() => onSmartPaste('BUFFER')}
            className="min-h-[42px] px-2 rounded-xl bg-[#232C38] hover:bg-[#2C3746] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1 truncate"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <span className="truncate">DO BUFORA</span>
          </button>

          <button
            type="button"
            onClick={onPickCsv}
            disabled={busySource !== null}
            className="min-h-[42px] px-2 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#26303D] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
          >
            <FileText className="w-4 h-4 text-[#97A3B4]" aria-hidden="true" />
            {busySource === 'CSV' ? 'Czytam CSV…' : 'CSV / TXT'}
          </button>
          <button
            type="button"
            onClick={onPickXlsx}
            disabled={busySource !== null}
            className="min-h-[42px] px-2 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#26303D] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#97A3B4]" aria-hidden="true" />
            {busySource === 'XLSX' ? 'Czytam XLSX…' : 'XLSX (max 15 MB)'}
          </button>
        </div>
      </section>
    </div>
  );
}

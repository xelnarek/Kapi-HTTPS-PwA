import { useState } from 'react';
import { Clock, Compass, FileSpreadsheet, FileUp, Inbox } from 'lucide-react';
import { PackageStatus } from '../../../types/packages';
import { FILE_IMPORT_MODE_OPTIONS, type FileImportMode } from './fileImportMode';
import { parseSectorAssignments } from './sectorBatchParser';

export interface StructuredFilePickRequest {
  target: 'DB' | 'BUFFER' | 'SECTORS';
  mode: FileImportMode;
  status: PackageStatus;
}

interface SectorBatchCardProps {
  fileStatus: PackageStatus;
  fileMode: FileImportMode;
  busySource: string | null;
  onChangeFileStatus: (st: PackageStatus) => void;
  onChangeFileMode: (mode: FileImportMode) => void;
  onApplySectorBatch: (text: string) => Promise<void>;
  onPickStructuredFile: (req: StructuredFilePickRequest) => void;
  disabled?: boolean;
}

export function SectorBatchCard({
  fileStatus,
  fileMode,
  busySource,
  onChangeFileStatus,
  onChangeFileMode,
  onApplySectorBatch,
  onPickStructuredFile,
  disabled,
}: SectorBatchCardProps) {
  const [text, setText] = useState('');
  const [applying, setApplying] = useState(false);

  const preview = text.trim() ? parseSectorAssignments(text) : null;
  const statusLabel = fileStatus === PackageStatus.ZOSTAJE ? 'ZOSTAJE' : 'OCZEKIWANIE';
  const busyFile = busySource === 'CSV' || busySource === 'XLSX' || busySource === 'FILE';

  const handleApply = async () => {
    if (!text.trim()) return;
    setApplying(true);
    try {
      await onApplySectorBatch(text);
      setText('');
    } finally {
      setApplying(false);
    }
  };

  return (
    <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Compass className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF] truncate">
            2. Sektory i pliki (Excel / CSV / TXT)
          </h3>
        </div>
      </div>

      <p className="text-[11px] text-[#8896AA] leading-snug">
        Separatory sektorów:{' '}
        <span className="font-mono text-[#97A3B4]">11111111111 WC</span> |{' '}
        <span className="font-mono text-[#97A3B4]">11111111111,WC</span> |{' '}
        <span className="font-mono text-[#97A3B4]">11111111111;WC</span> |{' '}
        <span className="font-mono text-[#97A3B4]">11111111111|WC</span> (PATON, B25, B10)
      </p>

      <textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'Wklej sektory:\n11111111111 WC\n11111111111;PATON\n11111111111,ZOSTAJE'}
        className="w-full rounded-xl bg-[#0F1318] border border-[#313E50] p-2.5 font-mono text-[12px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
      />

      {preview && (
        <p className="text-[11px] text-[#97A3B4] tabular-nums">
          Rozpoznano: <strong className="text-[#E3E8EF]">{preview.entries.length}</strong> przypisań
          {preview.invalidLines > 0 && (
            <span className="text-[#D6983A]"> · pominięto linii: {preview.invalidLines}</span>
          )}
        </p>
      )}

      <button
        type="button"
        disabled={disabled || applying || !preview || preview.entries.length === 0}
        onClick={() => void handleApply()}
        className="w-full min-h-[42px] px-3 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] disabled:opacity-45 text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
      >
        <Compass className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
        <span>{applying ? 'Przypisuję…' : 'DODAJ SEKTORY'}</span>
      </button>

      <div className="border-t border-[#26303D] pt-3 space-y-2.5">
        <div className="text-[11px] text-[#8896AA]">Status dla paczek z wczytywanych plików:</div>

        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Status dla paczek z plików">
          <button
            type="button"
            onClick={() => onChangeFileStatus(PackageStatus.OCZEKIWANIE)}
            aria-pressed={fileStatus === PackageStatus.OCZEKIWANIE}
            className={`min-h-[40px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              fileStatus === PackageStatus.OCZEKIWANIE
                ? 'bg-[#D6983A]/15 border-[#D6983A] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>OCZEKIWANIE</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeFileStatus(PackageStatus.ZOSTAJE)}
            aria-pressed={fileStatus === PackageStatus.ZOSTAJE}
            className={`min-h-[40px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              fileStatus === PackageStatus.ZOSTAJE
                ? 'bg-[#6B9EC8]/20 border-[#6B9EC8] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Inbox className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>ZOSTAJE</span>
          </button>
        </div>

        <label className="block">
          <span className="sr-only">Tryb rozpoznawania pliku</span>
          <select
            aria-label="Tryb rozpoznawania pliku"
            value={fileMode}
            onChange={(e) => onChangeFileMode(e.target.value as FileImportMode)}
            className="w-full min-h-[42px] rounded-xl bg-[#0F1318] border border-[#313E50] px-3 text-[12px] font-semibold text-[#E3E8EF]"
          >
            {FILE_IMPORT_MODE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <div className="space-y-2">
          <button
            type="button"
            disabled={disabled || busyFile}
            onClick={() => onPickStructuredFile({ target: 'DB', mode: fileMode, status: fileStatus })}
            className="w-full min-h-[44px] px-3 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-45 text-[#0B0E12] text-[12px] font-bold flex items-center justify-center gap-1.5"
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{busyFile ? 'Wczytuję plik…' : `PLIK DO BAZY (${statusLabel})`}</span>
          </button>

          <button
            type="button"
            disabled={disabled || busyFile}
            onClick={() => onPickStructuredFile({ target: 'SECTORS', mode: 'FORCE_SECTORS', status: fileStatus })}
            className="w-full min-h-[42px] px-3 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] disabled:opacity-45 text-[#E3E8EF] text-[12px] font-semibold flex items-center justify-center gap-1.5"
          >
            <Compass className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <span>PLIK DO SEKTORÓW</span>
          </button>

          <button
            type="button"
            disabled={disabled || busyFile}
            onClick={() => onPickStructuredFile({ target: 'BUFFER', mode: fileMode, status: fileStatus })}
            className="w-full min-h-[42px] px-3 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] disabled:opacity-45 text-[#E3E8EF] text-[12px] font-semibold flex items-center justify-center gap-1.5"
          >
            <FileUp className="w-4 h-4 text-[#97A3B4] shrink-0" aria-hidden="true" />
            <span>WCZYTAJ CSV / EXCEL ({statusLabel})</span>
          </button>
        </div>

        <p className="text-[11px] text-[#8896AA] leading-snug">
          Tryb auto rozpoznaje układ kolumn. Wybrany status trafia do bazy lub bufora dla wszystkich importowanych wierszy.
        </p>
      </div>
    </section>
  );
}

import { useMemo } from 'react';
import { ClipboardPaste, Clock, Inbox, X } from 'lucide-react';
import { ACTIVE_SECTORS, PackageSector, PackageStatus, SECTOR_LABELS } from '../../types/packages';
import { parseBatchLines } from './parseBatchInput';

interface BulkPasteModalProps {
  open: boolean;
  value: string;
  sector: PackageSector;
  status: PackageStatus;
  onChangeValue: (val: string) => void;
  onChangeSector: (sector: PackageSector) => void;
  onChangeStatus: (status: PackageStatus) => void;
  onSubmit: () => void;
  onClose: () => void;
}

export function BulkPasteModal({
  open,
  value,
  sector,
  status,
  onChangeValue,
  onChangeSector,
  onChangeStatus,
  onSubmit,
  onClose,
}: BulkPasteModalProps) {
  const preview = useMemo(() => {
    if (!open || !value.trim()) return null;
    const items = parseBatchLines(value, new Set(), sector, status);
    const validCount = items.filter((i) => i.kind !== 'ERROR').length;
    const warnCount = items.filter((i) => i.kind === 'WARNING').length;
    const errCount = items.filter((i) => i.kind === 'ERROR').length;
    return { total: items.length, validCount, warnCount, errCount };
  }, [open, value, sector, status]);

  if (!open) return null;

  const statusLabel = status === PackageStatus.ZOSTAJE ? 'ZOSTAJE' : 'OCZEKIWANIE';

  const handleClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) onChangeValue(value.trim() ? `${value}\n${text}` : text);
    } catch {
      // Clipboard blocked — user can paste manually
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-paste-title"
      data-hid-block="true"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 shadow-2xl space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="bulk-paste-title" className="text-[16px] font-semibold text-[#E3E8EF]">
            Wklejanie paczek masowo
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            aria-label="Zamknij"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[12px] text-[#97A3B4]">
          Wybierz status docelowy. Aktywny sektor:{' '}
          <strong className="text-[#E3E8EF]">{SECTOR_LABELS[sector]}</strong>.
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onChangeStatus(PackageStatus.OCZEKIWANIE)}
            aria-pressed={status === PackageStatus.OCZEKIWANIE}
            className={`min-h-[40px] px-2 rounded-xl border text-[12px] font-semibold flex items-center justify-center gap-1.5 ${
              status === PackageStatus.OCZEKIWANIE
                ? 'bg-[#D6983A]/15 border-[#D6983A] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>OCZEKIWANIE</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeStatus(PackageStatus.ZOSTAJE)}
            aria-pressed={status === PackageStatus.ZOSTAJE}
            className={`min-h-[40px] px-2 rounded-xl border text-[12px] font-semibold flex items-center justify-center gap-1.5 ${
              status === PackageStatus.ZOSTAJE
                ? 'bg-[#6B9EC8]/20 border-[#6B9EC8] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" aria-hidden="true" />
            <span>ZOSTAJE</span>
          </button>
        </div>

        <textarea
          rows={5}
          value={value}
          onChange={(e) => onChangeValue(e.target.value)}
          placeholder={'1234567891\n0987654321;2;15.5\n1122334455;PATON'}
          className="w-full rounded-xl bg-[#0F1318] border border-[#313E50] p-3 font-mono text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
        />

        <div className="flex items-center justify-between gap-2">
          <div className="text-[12px] tabular-nums text-[#97A3B4]">
            {preview ? (
              <>
                Wykryto: <strong className="text-[#E3E8EF]">{preview.validCount}</strong>
                {preview.warnCount > 0 && (
                  <span className="text-[#D6983A]"> · {preview.warnCount} uwag</span>
                )}
                {preview.errCount > 0 && (
                  <span className="text-[#E06C6C]"> · {preview.errCount} błędów</span>
                )}
              </>
            ) : (
              <span>Separatory: spacja, ; , |</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleClipboard()}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#141920] border border-[#313E50] text-[11px] font-semibold text-[#E3E8EF] flex items-center gap-1 shrink-0"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
            <span>Schowek</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[46px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]"
          >
            Anuluj
          </button>
          <button
            type="button"
            onClick={onSubmit}
            className="min-h-[46px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-bold truncate px-2"
          >
            Zapisz ({statusLabel})
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-1">
          {ACTIVE_SECTORS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChangeSector(s)}
              className={`min-h-[36px] px-2.5 rounded-lg border text-[12px] font-semibold ${
                sector === s
                  ? 'bg-[#141920] border-[#6B9EC8] text-[#E3E8EF]'
                  : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
              }`}
            >
              {SECTOR_LABELS[s]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

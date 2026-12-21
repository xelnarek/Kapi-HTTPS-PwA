import { useMemo } from 'react';
import { X } from 'lucide-react';
import { ACTIVE_SECTORS, PackageSector, SECTOR_LABELS } from '../../types/packages';
import { parseBatchLines } from './parseBatchInput';

interface BulkPasteModalProps {
  open: boolean;
  value: string;
  sector: PackageSector;
  onChangeValue: (val: string) => void;
  onChangeSector: (sector: PackageSector) => void;
  onSubmit: () => void;
  onClose: () => void;
}

export function BulkPasteModal({
  open,
  value,
  sector,
  onChangeValue,
  onChangeSector,
  onSubmit,
  onClose,
}: BulkPasteModalProps) {
  const preview = useMemo(() => {
    if (!open || !value.trim()) return null;
    const items = parseBatchLines(value, new Set(), sector);
    const validCount = items.filter((i) => i.kind !== 'ERROR').length;
    const warnCount = items.filter((i) => i.kind === 'WARNING').length;
    const errCount = items.filter((i) => i.kind === 'ERROR').length;
    return { total: items.length, validCount, warnCount, errCount };
  }, [open, value, sector]);

  if (!open) return null;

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
            Wklej masowo numery AWB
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
          Separatory: spacja, przecinek, średnik, tab, nowa linia lub pionowa kreska.
          Aktywny sektor: <strong className="text-[#E3E8EF]">{SECTOR_LABELS[sector]}</strong>.
        </p>
        <textarea
          rows={5}
          value={value}
          onChange={(e) => onChangeValue(e.target.value)}
          placeholder={'JJD00034019283746\n794644790138, 1234567891'}
          className="w-full rounded-xl bg-[#0F1318] border border-[#313E50] p-3 font-mono text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
        />
        {preview && (
          <p className="text-[12px] tabular-nums text-[#97A3B4]">
            Wykryto: <strong className="text-[#E3E8EF]">{preview.validCount}</strong> poprawnych
            {preview.warnCount > 0 && (
              <span className="text-[#D6983A]"> · {preview.warnCount} uwag</span>
            )}
            {preview.errCount > 0 && (
              <span className="text-[#E06C6C]"> · {preview.errCount} błędów</span>
            )}
          </p>
        )}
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
            className="min-h-[46px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[13px] font-bold"
          >
            Dodaj listę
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

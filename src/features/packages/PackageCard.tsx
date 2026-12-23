import {
  AlertTriangle,
  Archive,
  Check,
  Copy,
  ExternalLink,
  Info,
  Printer,
  Scale,
  Trash2,
} from 'lucide-react';
import {
  CARRIER_LABELS,
  PackageCarrier,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  STATUS_LABELS,
  type PackageRecord,
} from '../../types/packages';

interface PackageCardProps {
  record: PackageRecord;
  selected: boolean;
  selectionMode?: boolean;
  canDelete?: boolean;
  onToggleSelect: (id: string) => void;
  onCopyAwb: (awb: string) => void;
  onPrintLabel?: (record: PackageRecord) => void;
  onOpenDetail?: (record: PackageRecord) => void;
  onOpenTracking?: (awb: string) => void;
  onDeleteSingle?: (id: string) => void;
}

export function PackageCard({
  record,
  selected,
  selectionMode = false,
  canDelete = false,
  onToggleSelect,
  onCopyAwb,
  onPrintLabel,
  onOpenDetail,
  onOpenTracking,
  onDeleteSingle,
}: PackageCardProps) {
  const statusBadgeClass =
    record.status === PackageStatus.WYDANE
      ? 'bg-[#6B9EC8]/15 border-[#6B9EC8]/55 text-[#8BC0EC]'
      : record.status === PackageStatus.ZOSTAJE
        ? 'bg-[#3BB273]/15 border-[#3BB273]/55 text-[#5BD08E]'
        : 'bg-[#D6983A]/15 border-[#D6983A]/55 text-[#E8B86B]';

  const carrierBadgeClass =
    record.carrier === PackageCarrier.FEDEX
      ? 'bg-[#9E8EE8]/15 border-[#9E8EE8]/45 text-[#B9ACF2]'
      : record.carrier === PackageCarrier.DHL
        ? 'bg-[#D6983A]/15 border-[#D6983A]/45 text-[#E8B86B]'
        : 'bg-[#1B222C] border-[#313E50] text-[#E3E8EF]';

  const showCheck = selectionMode || selected;
  const weightText = `${Number.isInteger(record.weightKg) ? record.weightKg : record.weightKg.toFixed(1)} kg`;
  const colliText =
    record.colliTotal > 1 && record.colliScanned < record.colliTotal
      ? `Colli: ${record.colliScanned}/${record.colliTotal} szt.`
      : `Colli: ${record.colliTotal || 1} szt.`;

  return (
    <article
      className={`rounded-2xl border p-3 transition-colors space-y-2.5 ${
        selected ? 'bg-[#1B222C] border-[#6B9EC8]' : 'bg-[#141920] border-[#26303D]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {showCheck && (
            <button
              type="button"
              onClick={() => onToggleSelect(record.id)}
              aria-pressed={selected}
              aria-label={`Zaznacz ${record.awb}`}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg shrink-0"
            >
              <span
                className={`w-5 h-5 rounded-md border flex items-center justify-center ${
                  selected
                    ? 'bg-[#6B9EC8] border-[#6B9EC8] text-[#0B0E12]'
                    : 'border-[#465870] bg-[#0F1318]'
                }`}
              >
                {selected && <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />}
              </span>
            </button>
          )}

          <span
            className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold uppercase shrink-0 ${carrierBadgeClass}`}
          >
            {CARRIER_LABELS[record.carrier].toUpperCase()}
          </span>

          <button
            type="button"
            onClick={() => (selectionMode ? onToggleSelect(record.id) : onOpenDetail?.(record))}
            className="font-mono text-[13px] sm:text-[14px] font-semibold text-[#E3E8EF] tabular-nums break-all text-left hover:underline"
          >
            {record.awb}
          </button>

          <button
            type="button"
            onClick={() => onCopyAwb(record.awb)}
            aria-label={`Kopiuj AWB ${record.awb}`}
            className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF] shrink-0"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold uppercase whitespace-nowrap ${statusBadgeClass}`}
          >
            {STATUS_LABELS[record.status].toUpperCase()}
          </span>
          <span className="px-2 py-0.5 rounded-lg border border-[#313E50] bg-[#0F1318] text-[10px] font-bold uppercase text-[#CBD5E1] whitespace-nowrap">
            {record.sector === PackageSector.BRAK ? 'BRAK' : SECTOR_LABELS[record.sector]}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-semibold text-[#CBD5E1]">
          <span className="px-2.5 py-1 rounded-lg bg-[#0F1318] border border-[#26303D] inline-flex items-center gap-1.5 tabular-nums">
            <Archive className="w-3.5 h-3.5 text-[#8896AA]" aria-hidden="true" />
            <span>{colliText}</span>
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[#0F1318] border border-[#26303D] inline-flex items-center gap-1.5 tabular-nums">
            <Scale className="w-3.5 h-3.5 text-[#8896AA]" aria-hidden="true" />
            <span>{weightText}</span>
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onPrintLabel && (
            <button
              type="button"
              onClick={() => onPrintLabel(record)}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#6B9EC8] hover:bg-[#1B222C]"
              aria-label={`Drukuj etykietę ${record.awb}`}
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {onOpenTracking && (
            <button
              type="button"
              onClick={() => onOpenTracking(record.awb)}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#6B9EC8] hover:bg-[#1B222C]"
              aria-label={`Śledź ${record.awb}`}
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {onOpenDetail && (
            <button
              type="button"
              onClick={() => onOpenDetail(record)}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF] hover:bg-[#1B222C]"
              aria-label={`Szczegóły paczki ${record.awb}`}
            >
              <Info className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {canDelete && onDeleteSingle && (
            <button
              type="button"
              onClick={() => onDeleteSingle(record.id)}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#E06C6C] hover:bg-[#E06C6C]/15"
              aria-label={`Usuń ${record.awb}`}
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {record.conflictFlag && (
        <div className="flex items-center gap-1.5 text-[12px] text-[#D6983A]">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{record.conflictNote ?? 'Konflikt wersji — sprawdź wpis.'}</span>
        </div>
      )}
    </article>
  );
}

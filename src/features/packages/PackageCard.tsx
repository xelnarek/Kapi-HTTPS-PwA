import { AlertTriangle, Check, Copy, ExternalLink } from 'lucide-react';
import {
  CARRIER_LABELS,
  PackageStatus,
  SECTOR_LABELS,
  STATUS_LABELS,
  type PackageRecord,
} from '../../types/packages';
import { WarehouseFormatters } from '../../utils/formatters';

interface PackageCardProps {
  record: PackageRecord;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onCopyAwb: (awb: string) => void;
  onOpenDetail?: (record: PackageRecord) => void;
  onOpenTracking?: (awb: string) => void;
}

export function PackageCard({
  record,
  selected,
  onToggleSelect,
  onCopyAwb,
  onOpenDetail,
  onOpenTracking,
}: PackageCardProps) {
  const statusBadgeClass =
    record.status === PackageStatus.WYDANE
      ? 'bg-[#3BB273]/12 text-[#3BB273]'
      : record.status === PackageStatus.ZOSTAJE
        ? 'bg-[#D6983A]/12 text-[#D6983A]'
        : 'bg-[#6B9EC81F] text-[#6B9EC8]';

  return (
    <article
      className={`rounded-xl border p-3 transition-colors ${
        selected
          ? 'bg-[#1B222C] border-[#6B9EC8]'
          : 'bg-[#141920] border-[#26303D]'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          onClick={() => onToggleSelect(record.id)}
          aria-pressed={selected}
          aria-label={`Zaznacz ${record.awb}`}
          className={`min-h-[44px] min-w-[44px] -ml-1 -mt-1 flex items-center justify-center rounded-lg shrink-0 transition-colors ${
            selected ? 'text-[#6B9EC8]' : 'text-[#6E7D92] hover:text-[#E3E8EF]'
          }`}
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

        <button
          type="button"
          onClick={() => onOpenDetail?.(record)}
          className="flex-1 min-w-0 text-left rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6B9EC8]"
          aria-label={`Szczegóły paczki ${record.awb}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[14px] font-semibold text-[#E3E8EF] tabular-nums break-all">
              {record.awb}
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 ${statusBadgeClass}`}
            >
              {STATUS_LABELS[record.status]}
            </span>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#97A3B4]">
            <span className="font-semibold text-[#E3E8EF]">
              {CARRIER_LABELS[record.carrier]}
            </span>
            <span>{SECTOR_LABELS[record.sector]}</span>
            <span className="tabular-nums whitespace-nowrap">
              {WarehouseFormatters.formatPackagingCount(record.colliScanned, record.colliTotal)}
            </span>
            <span className="font-mono tabular-nums whitespace-nowrap">
              {WarehouseFormatters.formatWeightOrDash(record.weightKg)}
            </span>
          </div>

          {record.notes && (
            <p className="mt-1 text-[12px] text-[#8896AA] break-words">{record.notes}</p>
          )}

          {record.conflictFlag && (
            <div className="mt-1.5 flex items-center gap-1.5 text-[12px] text-[#D6983A]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{record.conflictNote ?? 'Konflikt wersji — sprawdź wpis.'}</span>
            </div>
          )}
        </button>

        <div className="flex flex-col gap-0.5 -mr-1 -mt-1 shrink-0">
          <button
            type="button"
            onClick={() => onCopyAwb(record.awb)}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF] hover:bg-[#232C38]"
            aria-label={`Kopiuj AWB ${record.awb}`}
          >
            <Copy className="w-4 h-4" aria-hidden="true" />
          </button>
          {onOpenTracking && (
            <button
              type="button"
              onClick={() => onOpenTracking(record.awb)}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#6B9EC8] hover:bg-[#232C38]"
              aria-label={`Śledź ${record.awb}`}
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

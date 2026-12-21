import { Copy, ExternalLink, Printer, Trash2, X } from 'lucide-react';
import { canRoleDelete, UserRole } from '../../config/roles';
import {
  ALL_SECTORS,
  CARRIER_LABELS,
  PACKAGE_STATUSES,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  STATUS_LABELS,
  type PackageRecord,
} from '../../types/packages';
import { WarehouseFormatters } from '../../utils/formatters';
import type { ZebraDraftTarget } from '../zebra/useZebraState';

interface PackageDetailModalProps {
  record: PackageRecord | null;
  userRole: UserRole;
  onClose: () => void;
  onCopyAwb: (awb: string) => void;
  onOpenTracking: (awb: string) => void;
  onOpenZebra: (target: ZebraDraftTarget) => void;
  onChangeSector: (id: string, sector: PackageSector) => Promise<void>;
  onChangeStatus: (id: string, status: PackageStatus) => Promise<void>;
  onDeleteSingle: (id: string) => Promise<void>;
}

export function PackageDetailModal({
  record,
  userRole,
  onClose,
  onCopyAwb,
  onOpenTracking,
  onOpenZebra,
  onChangeSector,
  onChangeStatus,
  onDeleteSingle,
}: PackageDetailModalProps) {
  if (!record) return null;
  const canDelete = canRoleDelete(userRole);

  const zebraTarget: ZebraDraftTarget = {
    templateType: 'PACZKA',
    targetId: record.id,
    code: record.awb,
    title: CARRIER_LABELS[record.carrier],
    subtitle: `Sektor: ${SECTOR_LABELS[record.sector]} · ${STATUS_LABELS[record.status]}`,
    metaLine: WarehouseFormatters.formatPackagingCount(record.colliScanned, record.colliTotal),
    weightText: WarehouseFormatters.formatWeightOrDash(record.weightKg),
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Szczegóły paczki"
    >
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 shadow-2xl space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[16px] font-semibold text-[#E3E8EF]">Szczegóły paczki</h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            aria-label="Zamknij szczegóły"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-xl bg-[#0F1318] border border-[#26303D] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[15px] font-bold text-[#E3E8EF] break-all tabular-nums">
              {record.awb}
            </span>
            <button
              type="button"
              onClick={() => onCopyAwb(record.awb)}
              className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center gap-1 shrink-0"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              Kopiuj
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[12px] text-[#97A3B4] tabular-nums">
            <span>Przewoźnik: <strong className="text-[#E3E8EF]">{CARRIER_LABELS[record.carrier]}</strong></span>
            <span>Opakowania: <strong className="text-[#E3E8EF]">{record.colliScanned}/{record.colliTotal}</strong></span>
            <span>Waga: <strong className="text-[#E3E8EF]">{WarehouseFormatters.formatWeightOrDash(record.weightKg)}</strong></span>
            <span>Aktualizacja: <strong className="text-[#E3E8EF]">{WarehouseFormatters.formatDateTimeShort(record.updatedAt)}</strong></span>
          </div>
          {record.notes && (
            <p className="text-[12px] text-[#8896AA] pt-1 border-t border-[#26303D]">{record.notes}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <span className="text-[12px] text-[#8896AA] block">Zmień sektor</span>
          <div className="flex flex-wrap gap-1.5">
            {ALL_SECTORS.map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => void onChangeSector(record.id, sec)}
                className={`min-h-[38px] px-2.5 rounded-lg border text-[12px] font-semibold ${
                  record.sector === sec
                    ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#141920] border-[#26303D] text-[#97A3B4]'
                }`}
              >
                {SECTOR_LABELS[sec]}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="text-[12px] text-[#8896AA] block">Zmień status</span>
          <div className="grid grid-cols-3 gap-1.5">
            {PACKAGE_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => void onChangeStatus(record.id, st)}
                className={`min-h-[40px] px-2 rounded-lg border text-[12px] font-semibold ${
                  record.status === st
                    ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#141920] border-[#26303D] text-[#97A3B4]'
                }`}
              >
                {STATUS_LABELS[st]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenZebra(zebraTarget);
            }}
            className="w-full min-h-[46px] px-3 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[13px] font-bold flex items-center justify-center gap-2"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            <span>Edytuj i drukuj etykietę Zebra</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onOpenTracking(record.awb)}
              className="min-h-[44px] px-3 rounded-xl bg-[#141920] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
            >
              <ExternalLink className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
              <span>Śledź</span>
            </button>

            <button
              type="button"
              disabled={!canDelete}
              title={canDelete ? 'Usuń tę paczkę' : 'Usuwanie wymaga roli Kierownika lub Administratora'}
              onClick={() => void onDeleteSingle(record.id).then(onClose)}
              className="min-h-[44px] px-3 rounded-xl bg-[#141920] border border-[#E06C6C]/40 text-[12px] font-semibold text-[#E06C6C] flex items-center justify-center gap-1.5 disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>Usuń</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

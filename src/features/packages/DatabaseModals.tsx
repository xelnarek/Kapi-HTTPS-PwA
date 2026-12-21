import { X } from 'lucide-react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import type { UserRole } from '../../config/roles';
import type { PackageUpsertInput } from '../../services/repository';
import {
  ALL_SECTORS,
  PACKAGE_STATUSES,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  STATUS_LABELS,
  type PackageRecord,
} from '../../types/packages';
import type { ZebraDraftTarget } from '../zebra/useZebraState';
import { JsonMigrationModal } from './JsonMigrationModal';
import { LabelPreviewModal } from './LabelPreviewModal';
import { PackageDetailModal } from './PackageDetailModal';
import { TrackingModal } from './TrackingModal';

interface DatabaseModalsProps {
  packages: readonly PackageRecord[];
  selectedCount: number;
  uid: string;
  userRole: UserRole;
  operatorName: string;
  sectorDialogOpen: boolean;
  statusDialogOpen: boolean;
  clearConfirmOpen: boolean;
  bulkDeleteConfirmOpen: boolean;
  migrationOpen: boolean;
  printPreviewRecord: PackageRecord | null;
  detailRecord: PackageRecord | null;
  trackingAwb: string | null;
  onCloseSectorDialog: () => void;
  onCloseStatusDialog: () => void;
  onCloseClearConfirm: () => void;
  onCloseBulkDeleteConfirm: () => void;
  onCloseMigration: () => void;
  onClosePrintPreview: () => void;
  onCloseDetail: () => void;
  onCloseTracking: () => void;
  onApplySector: (sector: PackageSector) => Promise<void>;
  onApplyStatus: (status: PackageStatus) => Promise<void>;
  onConfirmClearAll: () => void;
  onConfirmBulkDelete: () => Promise<void>;
  onCopyAwb: (awb: string) => void;
  onOpenTracking: (awb: string) => void;
  onOpenZebra: (target: ZebraDraftTarget) => void;
  onChangeSingleSector: (id: string, sector: PackageSector) => Promise<void>;
  onChangeSingleStatus: (id: string, status: PackageStatus) => Promise<void>;
  onDeleteSingle: (id: string) => Promise<void>;
  onImportPackages: (items: PackageUpsertInput[]) => Promise<void>;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export function DatabaseModals(props: DatabaseModalsProps) {
  return (
    <>
      {props.sectorDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Przypisz sektor">
          <div className="w-full max-w-xs rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-[#E3E8EF]">Przypisz sektor</h2>
              <button type="button" onClick={props.onCloseSectorDialog} className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]" aria-label="Zamknij">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-[12px] text-[#97A3B4] tabular-nums">Zaznaczone paczki: {props.selectedCount}</p>
            <div className="grid grid-cols-2 gap-2">
              {ALL_SECTORS.map((s) => (
                <button key={s} type="button" onClick={() => void props.onApplySector(s)} className="min-h-[46px] px-3 rounded-xl bg-[#141920] border border-[#313E50] hover:border-[#6B9EC8] text-[13px] font-semibold text-[#E3E8EF]">
                  {SECTOR_LABELS[s]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {props.statusDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Zmień status">
          <div className="w-full max-w-xs rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-[#E3E8EF]">Zmień status</h2>
              <button type="button" onClick={props.onCloseStatusDialog} className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]" aria-label="Zamknij">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-[12px] text-[#97A3B4] tabular-nums">Zaznaczone paczki: {props.selectedCount}</p>
            <div className="space-y-2">
              {PACKAGE_STATUSES.map((st) => (
                <button key={st} type="button" onClick={() => void props.onApplyStatus(st)} className="w-full min-h-[46px] px-3 rounded-xl bg-[#141920] border border-[#313E50] hover:border-[#6B9EC8] text-[13px] font-semibold text-[#E3E8EF]">
                  {STATUS_LABELS[st]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <LabelPreviewModal record={props.printPreviewRecord} onClose={props.onClosePrintPreview} />

      <PackageDetailModal
        record={props.detailRecord}
        userRole={props.userRole}
        onClose={props.onCloseDetail}
        onCopyAwb={props.onCopyAwb}
        onOpenTracking={props.onOpenTracking}
        onOpenZebra={props.onOpenZebra}
        onChangeSector={props.onChangeSingleSector}
        onChangeStatus={props.onChangeSingleStatus}
        onDeleteSingle={props.onDeleteSingle}
      />

      <TrackingModal awb={props.trackingAwb} onClose={props.onCloseTracking} onNotify={props.onNotify} />

      <JsonMigrationModal
        open={props.migrationOpen}
        packages={props.packages}
        uid={props.uid}
        userRole={props.userRole}
        operatorName={props.operatorName}
        onImportPackages={props.onImportPackages}
        onClose={props.onCloseMigration}
        onNotify={props.onNotify}
      />

      <ConfirmDialog
        open={props.clearConfirmOpen}
        title="Wyczyścić listę paczek?"
        description="Wszystkie bieżące wpisy paczek zostaną usunięte z widoku roboczego. Operacja zostanie zapisana w dzienniku."
        confirmLabel="Wyczyść"
        destructive
        onCancel={props.onCloseClearConfirm}
        onConfirm={props.onConfirmClearAll}
      />

      <ConfirmDialog
        open={props.bulkDeleteConfirmOpen}
        title={`Usunąć zaznaczone (${props.selectedCount})?`}
        description="Wybrane paczki zostaną trwale usunięte z bazy. Operacja zostanie zapisana w dzienniku audytu."
        confirmLabel="Usuń zaznaczone"
        destructive
        onCancel={props.onCloseBulkDeleteConfirm}
        onConfirm={() => void props.onConfirmBulkDelete()}
      />
    </>
  );
}

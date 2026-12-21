import { useCallback } from 'react';
import type { ToastMessage } from '../components/ToastBanner';
import { canRoleDelete, type UserRole } from '../config/roles';
import { processScanBatch } from '../features/packages/scanHandler';
import type { WmsRepository } from '../services/repository';
import {
  PackageCarrier,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  STATUS_LABELS,
  type PackageRecord,
} from '../types/packages';
import type { ParsedAwbResult } from '../utils/awbValidator';
import { triggerScanFeedback, type FeedbackKind } from '../utils/feedback';

interface UsePackageHandlersArgs {
  uid: string | undefined;
  userRole: UserRole | undefined;
  operatorName: string;
  packages: readonly PackageRecord[];
  repo: WmsRepository;
  notify: (kind: ToastMessage['kind'], text: string) => void;
}

export function usePackageHandlers({
  uid,
  userRole,
  operatorName,
  packages,
  repo,
  notify,
}: UsePackageHandlersArgs) {
  const handleScanSubmit = useCallback(
    async (
      items: ParsedAwbResult[],
      opts: {
        sector: PackageSector;
        multiEnabled: boolean;
        multiTotal: number;
        carrierOverride: PackageCarrier | 'ALL';
        defaultStatus?: PackageStatus;
      },
    ): Promise<FeedbackKind> => {
      if (!uid) return 'err';
      return processScanBatch({
        items,
        sector: opts.sector,
        multiEnabled: opts.multiEnabled,
        multiTotal: opts.multiTotal,
        carrierOverride: opts.carrierOverride,
        defaultStatus: opts.defaultStatus,
        packages,
        repo,
        uid,
        operatorName,
        onNotify: notify,
      });
    },
    [uid, packages, repo, operatorName, notify],
  );

  const handleUndoLast = useCallback(async () => {
    const reverted = await repo.undoLastScan(operatorName);
    if (reverted) {
      triggerScanFeedback('warn', 'Cofnięto');
      notify('info', `Cofnięto ostatnią zmianę dla ${reverted.awb}.`);
    } else {
      notify('info', 'Brak operacji do cofnięcia.');
    }
  }, [repo, operatorName, notify]);

  const handleAssignSector = useCallback(
    async (ids: string[], sector: PackageSector) => {
      if (!uid || ids.length === 0) return;
      await repo.batchUpdatePackageSector(ids, sector, uid, operatorName);
      notify('ok', `Przypisano sektor ${SECTOR_LABELS[sector]} (${ids.length}).`);
    },
    [uid, repo, operatorName, notify],
  );

  const handleAssignStatus = useCallback(
    async (ids: string[], status: PackageStatus) => {
      if (!uid || ids.length === 0) return;
      await repo.batchUpdatePackageStatus(ids, status, uid, operatorName);
      notify('ok', `Zmieniono status na ${STATUS_LABELS[status]} (${ids.length}).`);
    },
    [uid, repo, operatorName, notify],
  );

  const handleDeletePackages = useCallback(
    async (ids: string[]) => {
      if (!uid || !userRole || ids.length === 0) return;
      if (!canRoleDelete(userRole)) {
        notify('warn', 'Usuwanie paczek wymaga roli Kierownika lub Administratora.');
        return;
      }
      await repo.deletePackages(ids, uid, operatorName);
      notify('info', `Usunięto ${ids.length} paczek.`);
    },
    [uid, userRole, repo, operatorName, notify],
  );

  const handleClearAll = useCallback(async () => {
    if (!uid || !userRole) return;
    if (!canRoleDelete(userRole)) {
      notify('warn', 'Czyszczenie listy paczek wymaga roli Kierownika lub Administratora.');
      return;
    }
    await repo.clearPackages(uid, operatorName);
    notify('info', 'Wyczyszczono listę paczek.');
  }, [uid, userRole, repo, operatorName, notify]);

  return {
    handleScanSubmit,
    handleUndoLast,
    handleAssignSector,
    handleAssignStatus,
    handleDeletePackages,
    handleClearAll,
  };
}

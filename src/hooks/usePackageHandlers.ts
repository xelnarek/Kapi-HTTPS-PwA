import { useCallback, useEffect, useRef } from 'react';
import type { ToastMessage } from '../components/ToastBanner';
import { canRoleDelete, type UserRole } from '../config/roles';
import {
  clearScanOverlayCache,
  processScanBatch,
  type ProcessScanOutcome,
} from '../features/packages/scanHandler';
import type { WmsRepository } from '../services/repository';
import {
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  STATUS_LABELS,
  type CarrierScanMode,
  type PackageRecord,
} from '../types/packages';
import type { ParsedAwbResult } from '../utils/awbValidator';
import { triggerScanFeedback } from '../utils/feedback';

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
  const packagesRef = useRef<readonly PackageRecord[]>(packages);
  useEffect(() => {
    packagesRef.current = packages;
  }, [packages]);

  const handleScanSubmit = useCallback(
    async (
      items: ParsedAwbResult[],
      opts: {
        sector: PackageSector;
        multiEnabled: boolean;
        multiTotal: number;
        carrierOverride: CarrierScanMode;
        defaultStatus?: PackageStatus;
      },
    ): Promise<ProcessScanOutcome> => {
      if (!uid) {
        return {
          feedback: 'err',
          detail: {
            kind: 'err',
            timestamp: Date.now(),
            headline: 'BRAK SESJI',
            subtitle: 'Zaloguj się ponownie, aby skanować paczki.',
            awb: items[0]?.awb ?? '',
            carrier: items[0]?.carrier ?? ('INNE' as PackageRecord['carrier']),
            serviceLabel: 'SESJA',
            status: PackageStatus.ZOSTAJE,
            sector: opts.sector,
            colliScanned: 0,
            colliTotal: 1,
            isComplete: false,
          },
        };
      }
      return processScanBatch({
        items,
        sector: opts.sector,
        multiEnabled: opts.multiEnabled,
        multiTotal: opts.multiTotal,
        carrierOverride: opts.carrierOverride,
        defaultStatus: opts.defaultStatus,
        packages: packagesRef.current,
        repo,
        uid,
        operatorName,
        onNotify: notify,
      });
    },
    [uid, repo, operatorName, notify],
  );

  const handleQuickIssueToSector = useCallback(
    async (pkg: PackageRecord, targetSector: PackageSector): Promise<PackageRecord | null> => {
      if (!uid) return null;
      if (pkg.status === PackageStatus.WYDANE) {
        triggerScanFeedback('warn', `Duplikat, już wydana ${SECTOR_LABELS[pkg.sector]}`);
        notify('warn', `Duplikat: ${pkg.awb} została już wcześniej wydana (sektor ${SECTOR_LABELS[pkg.sector]}).`);
        return null;
      }
      const saved = await repo.upsertPackage({
        id: pkg.id,
        awb: pkg.awb,
        carrier: pkg.carrier,
        sector: targetSector,
        status: PackageStatus.WYDANE,
        colliTotal: Math.max(1, pkg.colliTotal),
        colliScanned: Math.max(1, pkg.colliTotal),
        weightKg: pkg.weightKg,
        isMulti: pkg.isMulti || pkg.colliTotal > 1,
        notes: pkg.notes,
        createdByUid: pkg.createdByUid,
        updatedByUid: uid,
        operatorName,
      });
      triggerScanFeedback('ok', SECTOR_LABELS[targetSector]);
      notify('ok', `Wydano ${pkg.awb} -> ${SECTOR_LABELS[targetSector]} (${saved.colliScanned}/${saved.colliTotal} szt.).`);
      return saved;
    },
    [uid, repo, operatorName, notify],
  );

  const handleCompleteMultiPack = useCallback(
    async (pkg: PackageRecord): Promise<PackageRecord | null> => {
      if (!uid) return null;
      const total = Math.max(1, pkg.colliTotal);
      const saved = await repo.upsertPackage({
        id: pkg.id,
        awb: pkg.awb,
        carrier: pkg.carrier,
        sector: pkg.sector,
        status: pkg.status,
        colliTotal: total,
        colliScanned: total,
        weightKg: pkg.weightKg,
        isMulti: total > 1,
        notes: pkg.notes,
        createdByUid: pkg.createdByUid,
        updatedByUid: uid,
        operatorName,
      });
      triggerScanFeedback('ok', `Komplet wielopaczki ${total} z ${total}`, { multiComplete: total > 1 });
      notify('ok', `Potwierdzono całość wielopaczki ${pkg.awb}: ${total}/${total} szt.`);
      return saved;
    },
    [uid, repo, operatorName, notify],
  );

  const handleUndoLast = useCallback(async () => {
    clearScanOverlayCache();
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

  const handleBulkIssueSector = useCallback(
    async (ids: string[], sector: PackageSector) => {
      if (!uid || ids.length === 0) return;
      const { updated, skippedIssued } = await repo.batchIssuePackagesToSector(ids, sector, uid, operatorName);
      if (updated === 0) {
        notify('warn', `Wszystkie zaznaczone paczki były już wydane (pominięto ${skippedIssued}).`);
        return;
      }
      const skipNote = skippedIssued > 0 ? ` (pominięto ${skippedIssued} już wydanych)` : '';
      notify('ok', `Wydano ${updated} paczek do sektora ${SECTOR_LABELS[sector]}${skipNote}.`);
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
      clearScanOverlayCache();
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
    clearScanOverlayCache();
    await repo.clearPackages(uid, operatorName);
    notify('info', 'Wyczyszczono listę paczek.');
  }, [uid, userRole, repo, operatorName, notify]);

  return {
    handleScanSubmit,
    handleQuickIssueToSector,
    handleCompleteMultiPack,
    handleUndoLast,
    handleAssignSector,
    handleBulkIssueSector,
    handleAssignStatus,
    handleDeletePackages,
    handleClearAll,
  };
}

import { useMemo, useState } from 'react';
import { canRoleDelete, UserRole } from '../../config/roles';
import type { PackageUpsertInput } from '../../services/repository';
import {
  ACTIVE_SECTORS,
  CARRIER_LABELS,
  PackageCarrier,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  STATUS_LABELS,
  type PackageRecord,
} from '../../types/packages';
import { buildSafeCsv, triggerCsvDownload } from '../../utils/csvSafe';
import { WarehouseFormatters } from '../../utils/formatters';
import type { ZebraDraftTarget } from '../zebra/useZebraState';
import { DatabaseActionToolbar, type DbViewTab } from './DatabaseActionToolbar';
import { DatabaseFilterBar } from './DatabaseFilterBar';
import { DatabaseModals } from './DatabaseModals';
import { DatabasePaginationBar } from './DatabasePaginationBar';
import { DatabaseSearchBar } from './DatabaseSearchBar';
import { DatabaseSummaryBar } from './DatabaseSummaryBar';
import { PackageCard } from './PackageCard';

interface DatabaseTabProps {
  packages: readonly PackageRecord[];
  uid: string;
  userRole: UserRole;
  operatorName: string;
  onAssignSector: (ids: string[], sector: PackageSector) => Promise<void>;
  onBulkIssueSector: (ids: string[], sector: PackageSector) => Promise<void>;
  onAssignStatus: (ids: string[], status: PackageStatus) => Promise<void>;
  onDeletePackages: (ids: string[]) => Promise<void>;
  onImportPackages: (items: PackageUpsertInput[]) => Promise<void>;
  onOpenZebra: (target: ZebraDraftTarget) => void;
  onClearAll: () => Promise<void>;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export function DatabaseTab({
  packages,
  uid,
  userRole,
  operatorName,
  onAssignSector,
  onBulkIssueSector,
  onAssignStatus,
  onDeletePackages,
  onImportPackages,
  onOpenZebra,
  onClearAll,
  onNotify,
}: DatabaseTabProps) {
  const canDelete = canRoleDelete(userRole);
  const [viewTab, setViewTab] = useState<DbViewTab>('TO_SORT');
  const [searchQuery, setSearchQuery] = useState('');
  const [carrierFilter, setCarrierFilter] = useState<PackageCarrier | 'ALL'>('ALL');
  const [sectorFilter, setSectorFilter] = useState<PackageSector | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<PackageStatus | 'ALL'>('ALL');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [sectorDialogOpen, setSectorDialogOpen] = useState(false);
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [migrationOpen, setMigrationOpen] = useState(false);
  const [printPreviewRecord, setPrintPreviewRecord] = useState<PackageRecord | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [trackingAwb, setTrackingAwb] = useState<string | null>(null);

  const realPackages = useMemo(() => packages.filter((p) => !p.isDemoOrTest), [packages]);
  const toSortRecords = useMemo(
    () => realPackages.filter((p) => p.status !== PackageStatus.WYDANE),
    [realPackages],
  );
  const issuedRecords = useMemo(
    () => realPackages.filter((p) => p.status === PackageStatus.WYDANE),
    [realPackages],
  );

  const toSortColli = useMemo(
    () => toSortRecords.reduce((s, p) => s + Math.max(1, p.colliTotal || 1), 0),
    [toSortRecords],
  );
  const issuedColli = useMemo(
    () => issuedRecords.reduce((s, p) => s + Math.max(1, p.colliTotal || 1), 0),
    [issuedRecords],
  );

  const baseForTab = viewTab === 'ISSUED_HISTORY' ? issuedRecords : toSortRecords;

  const detailRecord = useMemo(
    () => (detailId ? packages.find((p) => p.id === detailId) ?? null : null),
    [detailId, packages],
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return baseForTab
      .filter((p) => (carrierFilter === 'ALL' ? true : p.carrier === carrierFilter))
      .filter((p) => (sectorFilter === 'ALL' ? true : p.sector === sectorFilter))
      .filter((p) => (statusFilter === 'ALL' ? true : p.status === statusFilter))
      .filter((p) => {
        if (!q) return true;
        const dateStr = new Date(p.updatedAt).toLocaleDateString('pl-PL');
        return (
          p.awb.toLowerCase().includes(q) ||
          SECTOR_LABELS[p.sector].toLowerCase().includes(q) ||
          STATUS_LABELS[p.status].toLowerCase().includes(q) ||
          CARRIER_LABELS[p.carrier].toLowerCase().includes(q) ||
          dateStr.includes(q)
        );
      });
  }, [baseForTab, searchQuery, carrierFilter, sectorFilter, statusFilter]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyAwb = async (awb: string) => {
    try {
      await navigator.clipboard.writeText(awb);
      onNotify('ok', `Skopiowano AWB: ${awb}`);
    } catch {
      onNotify('warn', 'Nie udało się skopiować do schowka.');
    }
  };

  const handleCopyAllFiltered = async () => {
    const source = selectedIds.size > 0 ? filtered.filter((p) => selectedIds.has(p.id)) : filtered;
    if (source.length === 0) return;
    try {
      await navigator.clipboard.writeText(source.map((p) => p.awb).join('\n'));
      onNotify('ok', `Skopiowano ${source.length} numerów AWB.`);
    } catch {
      onNotify('warn', 'Nie udało się skopiować numerów do schowka.');
    }
  };

  const handleExportReport = () => {
    const source = selectedIds.size > 0 ? filtered.filter((p) => selectedIds.has(p.id)) : filtered;
    if (source.length === 0) {
      onNotify('warn', 'Brak rekordów do eksportu CSV.');
      return;
    }
    const csv = buildSafeCsv(
      ['AWB', 'Przewoźnik', 'Sektor', 'Status', 'Liczba opakowań', 'Waga (kg)', 'Uwagi'],
      source.map((p) => [
        p.awb,
        CARRIER_LABELS[p.carrier],
        SECTOR_LABELS[p.sector],
        STATUS_LABELS[p.status],
        `${p.colliScanned}/${p.colliTotal}`,
        WarehouseFormatters.formatWeightOrDash(p.weightKg),
        p.notes,
      ]),
    );
    triggerCsvDownload(`kapikluska-baza-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    onNotify('ok', `Wyeksportowano raport CSV (${source.length}).`);
  };

  const handleOpenPrint = () => {
    const target = filtered.find((p) => selectedIds.has(p.id)) ?? filtered[0] ?? null;
    if (!target) {
      onNotify('warn', 'Brak paczki do podglądu etykiety.');
      return;
    }
    setPrintPreviewRecord(target);
  };

  const handleApplySector = async (targetSector: PackageSector) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      onNotify('info', 'Najpierw kliknij ZAZNACZ i wybierz paczki na liście.');
      setSectorDialogOpen(false);
      return;
    }
    await onAssignSector(ids, targetSector);
    setSelectedIds(new Set());
    setSelectionMode(false);
    setSectorDialogOpen(false);
  };

  const handleApplyStatus = async (targetStatus: PackageStatus) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      onNotify('info', 'Najpierw kliknij ZAZNACZ i wybierz paczki na liście.');
      setStatusDialogOpen(false);
      return;
    }
    await onAssignStatus(ids, targetStatus);
    setSelectedIds(new Set());
    setSelectionMode(false);
    setStatusDialogOpen(false);
  };

  const handleBulkIssue = async (targetSector: PackageSector) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    await onBulkIssueSector(ids, targetSector);
    setSelectedIds(new Set());
    setSelectionMode(false);
  };

  const issuableSelectedCount =
    selectedIds.size > 0
      ? filtered.filter((p) => selectedIds.has(p.id) && p.status !== PackageStatus.WYDANE).length
      : 0;

  const printCount = selectedIds.size > 0 ? selectedIds.size : filtered.length;

  return (
    <div className="space-y-3">
      <DatabaseFilterBar
        baseRecords={baseForTab}
        viewTab={viewTab}
        carrierFilter={carrierFilter}
        sectorFilter={sectorFilter}
        statusFilter={statusFilter}
        onChangeCarrier={setCarrierFilter}
        onChangeSector={setSectorFilter}
        onChangeStatus={setStatusFilter}
      />

      <DatabaseActionToolbar
        viewTab={viewTab}
        toSortCount={toSortRecords.length}
        toSortColli={toSortColli}
        issuedCount={issuedRecords.length}
        issuedColli={issuedColli}
        selectionMode={selectionMode}
        printCount={printCount}
        canDelete={canDelete}
        onSelectViewTab={(tab) => {
          setViewTab(tab);
          if (tab === 'ISSUED_HISTORY') setStatusFilter('ALL');
          setSelectedIds(new Set());
        }}
        onExportReport={handleExportReport}
        onToggleSelectionMode={() => {
          const next = !selectionMode;
          setSelectionMode(next);
          if (!next) setSelectedIds(new Set());
        }}
        onOpenPrint={handleOpenPrint}
        onOpenClearConfirm={() => setClearConfirmOpen(true)}
        onOpenMigration={() => setMigrationOpen(true)}
      />

      <DatabaseSummaryBar
        filteredRecords={filtered}
        selectedCount={selectedIds.size}
        onCopyAll={() => void handleCopyAllFiltered()}
        onOpenSectors={() => setSectorDialogOpen(true)}
      />

      <DatabaseSearchBar value={searchQuery} onChange={setSearchQuery} />

      {selectedIds.size > 0 && (
        <div className="rounded-xl bg-[#1B222C] border border-[#6B9EC8]/60 p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[#6B9EC8] tabular-nums">
              Zaznaczono: {selectedIds.size}
            </span>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setSectorDialogOpen(true)} className="min-h-[36px] px-2.5 rounded-lg bg-[#141920] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF]">
                Zmień sektor
              </button>
              <button type="button" onClick={() => setStatusDialogOpen(true)} className="min-h-[36px] px-2.5 rounded-lg bg-[#141920] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF]">
                Zmień status
              </button>
              <button
                type="button"
                disabled={!canDelete}
                onClick={() => setBulkDeleteConfirmOpen(true)}
                className="min-h-[36px] px-2.5 rounded-lg bg-[#141920] border border-[#E06C6C]/45 text-[12px] font-semibold text-[#E06C6C] disabled:opacity-35"
              >
                Usuń zaznaczone
              </button>
            </div>
          </div>
          {issuableSelectedCount > 0 && (
            <div className="pt-2 border-t border-[#26303D] flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#3BB273] uppercase tracking-wide mr-1">
                Wydaj od razu ({issuableSelectedCount}):
              </span>
              {ACTIVE_SECTORS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => void handleBulkIssue(sec)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-[#3BB273]/18 border border-[#3BB273]/55 hover:bg-[#3BB273]/28 text-[12px] font-bold text-[#3BB273] transition-colors"
                >
                  {SECTOR_LABELS[sec]}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-6 text-center text-[13px] text-[#8896AA]">
          Brak paczek spełniających wybrane filtry.
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((pkg) => (
            <PackageCard
              key={pkg.id}
              record={pkg}
              selected={selectedIds.has(pkg.id)}
              selectionMode={selectionMode}
              canDelete={canDelete}
              onToggleSelect={toggleSelect}
              onCopyAwb={(awb) => void handleCopyAwb(awb)}
              onPrintLabel={(rec) => setPrintPreviewRecord(rec)}
              onOpenDetail={(rec) => setDetailId(rec.id)}
              onOpenTracking={(awb) => setTrackingAwb(awb)}
              onDeleteSingle={(id) => void onDeletePackages([id])}
            />
          ))}
        </div>
      )}

      <DatabasePaginationBar viewTab={viewTab} packages={packages} onNotify={onNotify} />

      <DatabaseModals
        packages={packages}
        selectedCount={selectedIds.size}
        uid={uid}
        userRole={userRole}
        operatorName={operatorName}
        sectorDialogOpen={sectorDialogOpen}
        statusDialogOpen={statusDialogOpen}
        clearConfirmOpen={clearConfirmOpen}
        bulkDeleteConfirmOpen={bulkDeleteConfirmOpen}
        migrationOpen={migrationOpen}
        printPreviewRecord={printPreviewRecord}
        detailRecord={detailRecord}
        trackingAwb={trackingAwb}
        onCloseSectorDialog={() => setSectorDialogOpen(false)}
        onCloseStatusDialog={() => setStatusDialogOpen(false)}
        onCloseClearConfirm={() => setClearConfirmOpen(false)}
        onCloseBulkDeleteConfirm={() => setBulkDeleteConfirmOpen(false)}
        onCloseMigration={() => setMigrationOpen(false)}
        onClosePrintPreview={() => setPrintPreviewRecord(null)}
        onCloseDetail={() => setDetailId(null)}
        onCloseTracking={() => setTrackingAwb(null)}
        onApplySector={handleApplySector}
        onApplyStatus={handleApplyStatus}
        onConfirmClearAll={() => {
          setClearConfirmOpen(false);
          setSelectedIds(new Set());
          void onClearAll();
        }}
        onConfirmBulkDelete={async () => {
          const ids = Array.from(selectedIds);
          setBulkDeleteConfirmOpen(false);
          setSelectedIds(new Set());
          await onDeletePackages(ids);
        }}
        onCopyAwb={(awb) => void handleCopyAwb(awb)}
        onOpenTracking={(awb) => setTrackingAwb(awb)}
        onOpenZebra={onOpenZebra}
        onChangeSingleSector={(id, sec) => onAssignSector([id], sec)}
        onChangeSingleStatus={(id, st) => onAssignStatus([id], st)}
        onDeleteSingle={(id) => onDeletePackages([id])}
        onImportPackages={onImportPackages}
        onNotify={onNotify}
      />
    </div>
  );
}

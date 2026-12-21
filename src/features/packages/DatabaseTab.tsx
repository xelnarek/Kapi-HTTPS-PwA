import { useMemo, useState } from 'react';
import { FileDown, FileJson, FolderPlus, Printer, Trash2 } from 'lucide-react';
import { canRoleDelete, UserRole } from '../../config/roles';
import type { PackageUpsertInput } from '../../services/repository';
import {
  ALL_SECTORS,
  CARRIER_LABELS,
  PACKAGE_CARRIERS,
  PACKAGE_STATUSES,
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
  onAssignStatus: (ids: string[], status: PackageStatus) => Promise<void>;
  onDeletePackages: (ids: string[]) => Promise<void>;
  onImportPackages: (items: PackageUpsertInput[]) => Promise<void>;
  onOpenZebra: (target: ZebraDraftTarget) => void;
  onClearAll: () => Promise<void>;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

type DbViewTab = 'TO_SORT' | 'ISSUED_HISTORY';

export function DatabaseTab({
  packages,
  uid,
  userRole,
  operatorName,
  onAssignSector,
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [sectorDialogOpen, setSectorDialogOpen] = useState(false);
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [migrationOpen, setMigrationOpen] = useState(false);
  const [printPreviewRecord, setPrintPreviewRecord] = useState<PackageRecord | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [trackingAwb, setTrackingAwb] = useState<string | null>(null);

  const detailRecord = useMemo(
    () => (detailId ? packages.find((p) => p.id === detailId) ?? null : null),
    [detailId, packages],
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return packages
      .filter((p) => !p.isDemoOrTest)
      .filter((p) => (viewTab === 'ISSUED_HISTORY' ? p.status === PackageStatus.WYDANE : p.status !== PackageStatus.WYDANE))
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
  }, [packages, viewTab, searchQuery, carrierFilter, sectorFilter, statusFilter]);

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
      onNotify('info', 'Najpierw zaznacz paczki na liście.');
      setSectorDialogOpen(false);
      return;
    }
    await onAssignSector(ids, targetSector);
    setSelectedIds(new Set());
    setSectorDialogOpen(false);
  };

  const handleApplyStatus = async (targetStatus: PackageStatus) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      onNotify('info', 'Najpierw zaznacz paczki na liście.');
      setStatusDialogOpen(false);
      return;
    }
    await onAssignStatus(ids, targetStatus);
    setSelectedIds(new Set());
    setStatusDialogOpen(false);
  };

  const chipClass = (active: boolean) =>
    `min-h-[36px] px-2.5 rounded-lg border text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
      active
        ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
        : 'bg-[#141920] border-[#26303D] text-[#8896AA] hover:text-[#E3E8EF]'
    }`;

  return (
    <div className="space-y-3">
      <DatabaseSummaryBar
        packages={packages}
        filteredAwbs={filtered.map((p) => p.awb)}
        onCopyAll={() => void handleCopyAllFiltered()}
      />
      <DatabaseSearchBar value={searchQuery} onChange={setSearchQuery} />
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0F1318] border border-[#26303D]">
        <button
          type="button"
          onClick={() => {
            setViewTab('TO_SORT');
            setSelectedIds(new Set());
          }}
          className={`min-h-[42px] px-2 rounded-lg text-[12px] font-semibold transition-colors whitespace-nowrap truncate ${
            viewTab === 'TO_SORT'
              ? 'bg-[#1B222C] border border-[#6B9EC8] text-[#E3E8EF]'
              : 'text-[#8896AA] hover:text-[#E3E8EF] border border-transparent'
          }`}
        >
          DO ROZDZIELENIA
        </button>
        <button
          type="button"
          onClick={() => {
            setViewTab('ISSUED_HISTORY');
            setSelectedIds(new Set());
          }}
          className={`min-h-[42px] px-2 rounded-lg text-[12px] font-semibold transition-colors whitespace-nowrap truncate ${
            viewTab === 'ISSUED_HISTORY'
              ? 'bg-[#1B222C] border border-[#6B9EC8] text-[#E3E8EF]'
              : 'text-[#8896AA] hover:text-[#E3E8EF] border border-transparent'
          }`}
        >
          HISTORIA WYDANYCH
        </button>
      </div>

      <div className="rounded-xl bg-[#0F1318] border border-[#26303D] p-2.5 space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtr przewoźników">
          <span className="text-[11px] text-[#8896AA] w-12 shrink-0">Firma</span>
          <button type="button" onClick={() => setCarrierFilter('ALL')} className={chipClass(carrierFilter === 'ALL')}>Wszystkie</button>
          {PACKAGE_CARRIERS.map((c) => (
            <button key={c} type="button" onClick={() => setCarrierFilter(c)} className={chipClass(carrierFilter === c)}>{CARRIER_LABELS[c]}</button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtr sektorów">
          <span className="text-[11px] text-[#8896AA] w-12 shrink-0">Sektor</span>
          <button type="button" onClick={() => setSectorFilter('ALL')} className={chipClass(sectorFilter === 'ALL')}>Wszystkie</button>
          {ALL_SECTORS.map((s) => (
            <button key={s} type="button" onClick={() => setSectorFilter(s)} className={chipClass(sectorFilter === s)}>{SECTOR_LABELS[s]}</button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtr statusów">
          <span className="text-[11px] text-[#8896AA] w-12 shrink-0">Status</span>
          <button type="button" onClick={() => setStatusFilter('ALL')} className={chipClass(statusFilter === 'ALL')}>Wszystkie</button>
          {PACKAGE_STATUSES.map((st) => (
            <button key={st} type="button" onClick={() => setStatusFilter(st)} className={chipClass(statusFilter === st)}>{STATUS_LABELS[st]}</button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        <button type="button" onClick={() => setSectorDialogOpen(true)} className="min-h-[44px] px-2.5 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#465870] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5">
          <FolderPlus className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <span className="truncate">+ SEKTORY</span>
        </button>

        <button type="button" onClick={handleExportReport} className="min-h-[44px] px-2.5 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#465870] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5">
          <FileDown className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <span className="truncate">RAPORT</span>
        </button>

        <button type="button" onClick={() => setMigrationOpen(true)} className="min-h-[44px] px-2.5 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#465870] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5">
          <FileJson className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <span className="truncate">JSON v10</span>
        </button>

        <button type="button" onClick={handleOpenPrint} className="min-h-[44px] px-2.5 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-bold flex items-center justify-center gap-1.5 transition-colors">
          <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="truncate">DRUK</span>
        </button>

        <button
          type="button"
          disabled={!canDelete}
          title={canDelete ? 'Wyczyść bieżącą listę paczek' : 'Wymaga roli Kierownika lub Administratora'}
          onClick={() => setClearConfirmOpen(true)}
          className="col-span-2 sm:col-span-1 min-h-[44px] px-2.5 rounded-xl bg-[#141920] border border-[#E06C6C]/40 hover:bg-[#E06C6C]/12 text-[12px] font-semibold text-[#E06C6C] flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="truncate">WYCZYŚĆ</span>
        </button>
      </div>

      {selectedIds.size > 0 && (
        <div className="rounded-xl bg-[#1B222C] border border-[#6B9EC8]/60 p-2.5 flex flex-wrap items-center justify-between gap-2">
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
      )}

      <div className="flex items-center justify-between text-[12px] text-[#8896AA] px-0.5 tabular-nums">
        <span>{WarehouseFormatters.formatPackageCount(filtered.length)}</span>
        <span className="text-[#8896AA]">Dotknij paczkę, aby zobaczyć szczegóły</span>
      </div>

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
              onToggleSelect={toggleSelect}
              onCopyAwb={(awb) => void handleCopyAwb(awb)}
              onOpenDetail={(rec) => setDetailId(rec.id)}
              onOpenTracking={(awb) => setTrackingAwb(awb)}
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

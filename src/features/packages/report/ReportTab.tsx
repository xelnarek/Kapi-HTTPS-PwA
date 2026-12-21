import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Download, FileJson, FileSpreadsheet, Printer, Upload } from 'lucide-react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { ToastMessage } from '../../../components/ToastBanner';
import type { AtypicalUpsertInput, PackageUpsertInput } from '../../../services/repository';
import {
  ALL_SECTORS,
  CARRIER_LABELS,
  PACKAGE_CARRIERS,
  PackageCarrier,
  PackageSector,
  SECTOR_LABELS,
  STATUS_LABELS,
  type AtypicalRecord,
  type PackageRecord,
} from '../../../types/packages';
import { buildSafeCsv, triggerCsvDownload } from '../../../utils/csvSafe';
import { WarehouseFormatters } from '../../../utils/formatters';
import {
  buildSafeJsonBackup,
  computeReportSummary,
  filterReportPackages,
  validateAndPreviewJsonBackup,
  type BackupPreviewResult,
  type ReportDateRange,
} from './reportAnalytics';
import { ReportCharts } from './ReportCharts';
import { ReportPrintView } from './ReportPrintView';
import { FullBackupModal } from './FullBackupModal';

interface ReportTabProps {
  packages: PackageRecord[];
  atypicalRecords: AtypicalRecord[];
  deadLetterCount: number;
  uid: string;
  operatorName: string;
  onImportPackages: (items: PackageUpsertInput[]) => Promise<void>;
  onImportAtypical: (items: AtypicalUpsertInput[]) => Promise<void>;
  onOpenDeadLetters: () => void;
  onOpenShiftHandover?: () => void;
  onNotify: (kind: ToastMessage['kind'], text: string) => void;
}

const DATE_RANGES: ReadonlyArray<{ id: ReportDateRange; label: string }> = [
  { id: 'TODAY', label: 'Dziś' },
  { id: '7D', label: '7 dni' },
  { id: '30D', label: '30 dni' },
  { id: 'ALL', label: 'Wszystkie' },
];

export function ReportTab({
  packages,
  atypicalRecords,
  deadLetterCount,
  uid,
  operatorName,
  onImportPackages,
  onImportAtypical,
  onOpenDeadLetters,
  onOpenShiftHandover,
  onNotify,
}: ReportTabProps) {
  const [dateRange, setDateRange] = useState<ReportDateRange>('7D');
  const [carrier, setCarrier] = useState<'ALL' | PackageCarrier>('ALL');
  const [sector, setSector] = useState<'ALL' | PackageSector>('ALL');
  const [hideTest, setHideTest] = useState(true);
  const [printConfirmOpen, setPrintConfirmOpen] = useState(false);

  const [backupPreview, setBackupPreview] = useState<BackupPreviewResult | null>(null);
  const [importMode, setImportMode] = useState<'MERGE' | 'UPDATE'>('MERGE');
  const [fullBackupOpen, setFullBackupOpen] = useState(false);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(
    () => filterReportPackages(packages, { dateRange, carrier, sector, hideTest }),
    [packages, dateRange, carrier, sector, hideTest],
  );

  const summary = useMemo(() => computeReportSummary(filtered), [filtered]);
  const dateRangeLabel = DATE_RANGES.find((d) => d.id === dateRange)?.label ?? 'Wszystkie';

  const handleExportCsv = () => {
    const headers = ['AWB', 'Przewoźnik', 'Sektor', 'Status', 'Zeskanowane', 'Liczba opakowań', 'Waga kg', 'Uwagi', 'Testowy'];
    const rows = filtered.map((p) => [
      p.awb,
      CARRIER_LABELS[p.carrier],
      SECTOR_LABELS[p.sector],
      STATUS_LABELS[p.status],
      p.colliScanned,
      p.colliTotal,
      p.weightKg,
      p.notes,
      p.isDemoOrTest ? 'TAK' : 'NIE',
    ]);
    triggerCsvDownload(`raport-paczek-${new Date().toISOString().slice(0, 10)}.csv`, buildSafeCsv(headers, rows));
    onNotify('ok', `Wyeksportowano raport CSV (${WarehouseFormatters.formatEntryCount(filtered.length)}).`);
  };

  const handleExportJson = () => {
    const json = buildSafeJsonBackup(packages, atypicalRecords);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kapikluska-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify('ok', 'Pobrano bezpieczną kopię JSON (packages + atypical_records).');
  };

  const handleJsonSelected = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const preview = validateAndPreviewJsonBackup(text, file.size, packages, atypicalRecords, uid);
      if (!preview.ok) {
        onNotify('err', preview.error);
        return;
      }
      setImportMode('MERGE');
      setBackupPreview(preview);
    } finally {
      if (jsonInputRef.current) jsonInputRef.current.value = '';
    }
  };

  const handleConfirmJsonImport = async () => {
    if (!backupPreview) return;
    const pkgsToWrite = importMode === 'UPDATE'
      ? [...backupPreview.newPackages, ...backupPreview.dupPackages]
      : backupPreview.newPackages;
    const t1ToWrite = importMode === 'UPDATE'
      ? [...backupPreview.newAtypical, ...backupPreview.dupAtypical]
      : backupPreview.newAtypical;

    setBackupPreview(null);
    if (pkgsToWrite.length > 0) {
      await onImportPackages(
        pkgsToWrite.map((p) => ({
          id: importMode === 'UPDATE' ? undefined : p.id,
          awb: p.awb, carrier: p.carrier, sector: p.sector, status: p.status,
          colliTotal: p.colliTotal, colliScanned: p.colliScanned, weightKg: p.weightKg,
          isMulti: p.isMulti, notes: p.notes, isDemoOrTest: p.isDemoOrTest,
          createdByUid: uid, updatedByUid: uid, operatorName,
        })),
      );
    }
    if (t1ToWrite.length > 0) {
      await onImportAtypical(
        t1ToWrite.map((r) => ({
          id: importMode === 'UPDATE' ? undefined : r.id,
          mrn: r.mrn, awb: r.awb, sender: r.sender, consignee: r.consignee,
          status: r.status, deadlineAt: r.deadlineAt, colliTotal: r.colliTotal,
          weightKg: r.weightKg, notes: r.notes, hasLocalPhoto: false, localPhotoId: null,
          isDemoOrTest: r.isDemoOrTest, updatedByUid: uid, operatorName,
        })),
      );
    }
    onNotify(
      'ok',
      `Zaimportowano: ${pkgsToWrite.length} paczek, ${t1ToWrite.length} T1/MRN (odrzucono: ${backupPreview.rejectedCount}).`,
    );
  };

  const handlePrintPdf = () => {
    if (filtered.length > 1000) {
      setPrintConfirmOpen(true);
      return;
    }
    window.print();
  };

  return (
    <>
      <div className="space-y-3 no-print">
        <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Zakres dat raportu">
            {DATE_RANGES.map((dr) => (
              <button
                key={dr.id}
                type="button"
                onClick={() => setDateRange(dr.id)}
                className={`min-h-[36px] px-2.5 rounded-lg border text-[12px] font-semibold ${
                  dateRange === dr.id
                    ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
                }`}
              >
                {dr.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={carrier}
              onChange={(e) => setCarrier(e.target.value as 'ALL' | PackageCarrier)}
              aria-label="Filtruj przewoźnika"
              className="min-h-[38px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2.5 text-[12px] text-[#E3E8EF]"
            >
              <option value="ALL">Wszyscy przewoźnicy</option>
              {PACKAGE_CARRIERS.map((c) => <option key={c} value={c}>{CARRIER_LABELS[c]}</option>)}
            </select>

            <select
              value={sector}
              onChange={(e) => setSector(e.target.value as 'ALL' | PackageSector)}
              aria-label="Filtruj sektor"
              className="min-h-[38px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2.5 text-[12px] text-[#E3E8EF]"
            >
              <option value="ALL">Wszystkie sektory</option>
              {ALL_SECTORS.map((s) => <option key={s} value={s}>{SECTOR_LABELS[s]}</option>)}
            </select>
          </div>

          <label className="flex items-center gap-2 text-[12px] text-[#97A3B4] cursor-pointer">
            <input
              type="checkbox"
              checked={hideTest}
              onChange={(e) => setHideTest(e.target.checked)}
              className="h-4 w-4 accent-[#6B9EC8]"
            />
            Ukryj wpisy testowe
          </label>
        </section>

        <section className="grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-[#141920] border border-[#26303D] p-3">
            <p className="text-[11px] text-[#8896AA]">Wpisy</p>
            <p className="text-[20px] font-bold text-[#E3E8EF] tabular-nums">{summary.totalEntries}</p>
          </div>
          <div className="rounded-xl bg-[#141920] border border-[#26303D] p-3">
            <p className="text-[11px] text-[#8896AA]">Opakowania</p>
            <p className="text-[20px] font-bold text-[#E3E8EF] tabular-nums">{summary.totalColli}</p>
          </div>
          <div className="rounded-xl bg-[#141920] border border-[#26303D] p-3">
            <p className="text-[11px] text-[#8896AA]">Waga</p>
            <p className="text-[18px] font-bold text-[#E3E8EF] tabular-nums leading-tight mt-0.5">
              {WarehouseFormatters.formatWeightKg(summary.totalWeightKg)}
            </p>
          </div>
        </section>

        <ReportCharts summary={summary} />

        <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5">
          <h3 className="text-[13px] font-semibold text-[#E3E8EF]">Eksport i kopia zapasowa</h3>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
            >
              <Download className="w-4 h-4 text-[#97A3B4]" aria-hidden="true" />
              Eksport CSV
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="min-h-[44px] px-3 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-bold flex items-center justify-center gap-1.5"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              Druk / PDF
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
            >
              <FileJson className="w-4 h-4 text-[#97A3B4]" aria-hidden="true" />
              Pobierz JSON
            </button>
            <button
              type="button"
              onClick={() => jsonInputRef.current?.click()}
              className="min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
            >
              <Upload className="w-4 h-4 text-[#97A3B4]" aria-hidden="true" />
              Import JSON
            </button>
          </div>
          {onOpenShiftHandover && (
            <button
              type="button"
              onClick={onOpenShiftHandover}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#6B9EC8]/60 hover:border-[#6B9EC8] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-2"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
              Raport przekazania zmiany
            </button>
          )}
          <button
            type="button"
            onClick={() => setFullBackupOpen(true)}
            className="w-full min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-2"
          >
            <FileJson className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            Pełna kopia WMS v2 (9 domen)
          </button>
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(e) => void handleJsonSelected(e.target.files?.[0])}
          />
          <p className="text-[11px] text-[#8896AA]">
            Drukowanie systemowe może być ograniczone w niektórych widokach WebView — alternatywą jest zawsze CSV lub JSON.
            Kopia JSON zawiera wyłącznie <span className="font-mono">packages</span> oraz <span className="font-mono">atypical_records</span> (bez PIN, auth, tokenów i kolejki sync).
          </p>
        </section>

        <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle
              className={`w-5 h-5 shrink-0 ${deadLetterCount > 0 ? 'text-[#E06C6C]' : 'text-[#8896AA]'}`}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#E3E8EF]">Błędy synchronizacji</p>
              <p className={`text-[12px] tabular-nums ${deadLetterCount > 0 ? 'text-[#E06C6C]' : 'text-[#8896AA]'}`}>
                DEAD_LETTER: {deadLetterCount}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenDeadLetters}
            className="min-h-[40px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] shrink-0"
          >
            Otwórz listę
          </button>
        </section>
      </div>

      <ReportPrintView packages={filtered} summary={summary} dateRangeLabel={dateRangeLabel} />

      <ConfirmDialog
        open={printConfirmOpen}
        title="Duży raport do druku"
        description={`Raport obejmuje ${filtered.length} wpisów (powyżej 1000). Generowanie PDF może chwilę potrwać — chcesz kontynuować bez obcinania danych?`}
        confirmLabel="Drukuj wszystko"
        onCancel={() => setPrintConfirmOpen(false)}
        onConfirm={() => {
          setPrintConfirmOpen(false);
          setTimeout(() => window.print(), 80);
        }}
      />

      <ConfirmDialog
        open={backupPreview !== null}
        title="Podgląd importu kopii JSON"
        description={
          backupPreview
            ? `Paczki — nowe: ${backupPreview.newPackages.length}, duplikaty: ${backupPreview.dupPackages.length}. T1/MRN — nowe: ${backupPreview.newAtypical.length}, duplikaty: ${backupPreview.dupAtypical.length}. Odrzucone (błąd walidacji): ${backupPreview.rejectedCount}. Tryb: ${importMode === 'MERGE' ? 'Scal (domyślny — pomiń duplikaty)' : 'Aktualizuj duplikaty'}.`
            : ''
        }
        confirmLabel={importMode === 'MERGE' ? 'Scal nowe wpisy' : 'Importuj i aktualizuj'}
        cancelLabel="Anuluj"
        onCancel={() => setBackupPreview(null)}
        onConfirm={() => void handleConfirmJsonImport()}
      />
      {backupPreview !== null && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] flex gap-1.5 rounded-xl bg-[#1B222C] border border-[#313E50] p-1.5 shadow-2xl no-print">
          <button
            type="button"
            onClick={() => setImportMode('MERGE')}
            className={`min-h-[34px] px-3 rounded-lg border text-[12px] font-semibold ${
              importMode === 'MERGE' ? 'bg-[#141920] border-[#6B9EC8] text-[#E3E8EF]' : 'border-transparent text-[#8896AA]'
            }`}
          >
            Scal (domyślny)
          </button>
          <button
            type="button"
            onClick={() => setImportMode('UPDATE')}
            className={`min-h-[34px] px-3 rounded-lg border text-[12px] font-semibold ${
              importMode === 'UPDATE' ? 'bg-[#141920] border-[#6B9EC8] text-[#E3E8EF]' : 'border-transparent text-[#8896AA]'
            }`}
          >
            Aktualizuj duplikaty
          </button>
        </div>
      )}
      <FullBackupModal
        open={fullBackupOpen}
        onClose={() => setFullBackupOpen(false)}
        onImported={async () => { window.location.reload(); }}
        onNotify={onNotify}
      />
    </>
  );
}

import { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileJson, Upload, X } from 'lucide-react';
import { UserRole } from '../../config/roles';
import type { PackageUpsertInput } from '../../services/repository';
import { PackageSector, type PackageRecord } from '../../types/packages';
import {
  parseAndPreviewV10Json,
  stringifyV10JsonBackup,
  type V10ImportPreviewResult,
} from './backupJson';

interface JsonMigrationModalProps {
  open: boolean;
  packages: readonly PackageRecord[];
  uid: string;
  userRole: UserRole;
  operatorName: string;
  onImportPackages: (items: PackageUpsertInput[]) => Promise<void>;
  onClose: () => void;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export function JsonMigrationModal({
  open,
  packages,
  uid,
  userRole,
  operatorName,
  onImportPackages,
  onClose,
  onNotify,
}: JsonMigrationModalProps) {
  const canImport = userRole === UserRole.ADMIN || userRole === UserRole.MANAGER;
  const [includeTestExport, setIncludeTestExport] = useState(false);
  const [preview, setPreview] = useState<V10ImportPreviewResult | null>(null);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleExportV10 = () => {
    const json = stringifyV10JsonBackup(packages, { includeDemoOrTest: includeTestExport });
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kapikluska-v10-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify('ok', 'Wyeksportowano kopię JSON w formacie v10 (inbound + history).');
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const res = parseAndPreviewV10Json(text, file.size, packages);
      setPreview(res);
      if (!res.ok) {
        onNotify('err', res.error);
      }
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!canImport || !preview || !preview.ok || preview.readyToImport.length === 0) return;
    setImporting(true);
    try {
      const payload: PackageUpsertInput[] = preview.readyToImport.map((item) => ({
        awb: item.awb,
        carrier: item.carrier,
        sector: item.sector ?? PackageSector.BRAK,
        status: item.status,
        colliTotal: item.colliTotal,
        colliScanned: item.colliScanned,
        weightKg: item.weightKg,
        isMulti: item.colliTotal > 1,
        notes: item.warning ? `Migracja v10: ${item.warning}` : 'Migracja v10',
        isDemoOrTest: false,
        createdByUid: uid,
        updatedByUid: uid,
        operatorName,
      }));
      await onImportPackages(payload);
      onNotify('ok', `Zaimportowano ${payload.length} wpisów z pliku JSON v10.`);
      setPreview(null);
      onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Migracja JSON v10"
    >
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 shadow-2xl space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileJson className="w-5 h-5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <h2 className="text-[15px] font-semibold text-[#E3E8EF] truncate">
              Migracja JSON (v10)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            aria-label="Zamknij migrację"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5">
          <h3 className="text-[13px] font-semibold text-[#E3E8EF]">Eksport danych (inbound + history)</h3>
          <label className="flex items-center gap-2 text-[12px] text-[#97A3B4] cursor-pointer">
            <input
              type="checkbox"
              checked={includeTestExport}
              onChange={(e) => setIncludeTestExport(e.target.checked)}
              className="w-4 h-4 accent-[#6B9EC8]"
            />
            <span>Uwzględnij wpisy testowe w eksporcie</span>
          </label>
          <button
            type="button"
            onClick={handleExportV10}
            className="w-full min-h-[44px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            <span>Pobierz JSON v10</span>
          </button>
        </section>

        <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5">
          <h3 className="text-[13px] font-semibold text-[#E3E8EF]">Import z pliku JSON v10</h3>
          {!canImport ? (
            <p className="text-[12px] text-[#D6983A]">
              Import migracyjny JSON v10 wymaga roli Kierownika lub Administratora.
            </p>
          ) : (
            <>
              <p className="text-[12px] text-[#8896AA]">
                Limit: maks. 10 MB oraz po 5000 rekordów inbound i history. Zawsze najpierw podgląd przed zapisem.
              </p>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[13px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-2"
              >
                <Upload className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
                <span>Wybierz plik JSON do podglądu</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => void handleFileChange(e.target.files?.[0])}
              />
            </>
          )}

          {preview && !preview.ok && (
            <div className="rounded-lg bg-[#E06C6C]/10 border border-[#E06C6C]/40 p-2.5 text-[12px] text-[#E06C6C] flex gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{preview.error}</span>
            </div>
          )}

          {preview && preview.ok && (
            <div className="rounded-xl bg-[#0F1318] border border-[#26303D] p-3 space-y-2.5">
              <div className="grid grid-cols-2 gap-2 text-[12px] tabular-nums">
                <div className="text-[#3BB273] font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>OK do importu: {preview.okCount}</span>
                </div>
                <div className="text-[#97A3B4]">Duplikaty pominięte: {preview.duplicateCount}</div>
                <div className="text-[#D6983A]">Ostrzeżenia: {preview.warningCount}</div>
                <div className="text-[#E06C6C]">Błędy: {preview.errorCount}</div>
              </div>

              {preview.duplicatePreview.length > 0 && (
                <p className="text-[11px] text-[#8896AA] break-all">
                  Pominięte duplikaty (podgląd): {preview.duplicatePreview.join(', ')}
                </p>
              )}
              {preview.warningsPreview.length > 0 && (
                <p className="text-[11px] text-[#D6983A]">
                  Uwagi: {preview.warningsPreview.slice(0, 3).join(' · ')}
                </p>
              )}

              <button
                type="button"
                disabled={importing || preview.okCount === 0}
                onClick={() => void handleConfirmImport()}
                className="w-full min-h-[46px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-45 text-[#0B0E12] text-[13px] font-bold"
              >
                {importing ? 'Importowanie…' : `Zatwierdź import (${preview.okCount})`}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

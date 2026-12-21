import { useRef, useState } from 'react';
import { CheckCircle2, DatabaseBackup, Download, Upload, X } from 'lucide-react';
import {
  applyFullWmsBackupToDb,
  BACKUP_DOMAIN_LABELS,
  type BackupDomainKey,
  exportFullWmsBackupFromDb,
  type FullBackupApplySummary,
  type FullBackupPreviewResult,
  previewFullWmsBackupFromDb,
} from '../../../services/fullWmsBackup';

interface FullBackupModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => Promise<void>;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

const DOMAIN_ORDER: BackupDomainKey[] = [
  'packages',
  'atypicalRecords',
  'gateDeliveries',
  'gateUnits',
  'gateDispatches',
  'gateDispatchUnits',
  'gateDrivers',
  'gatePhotos',
  'auditLogs',
];

export function FullBackupModal({ open, onClose, onImported, onNotify }: FullBackupModalProps) {
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<FullBackupPreviewResult | null>(null);
  const [mode, setMode] = useState<'MERGE' | 'UPDATE'>('MERGE');
  const [summary, setSummary] = useState<FullBackupApplySummary | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleExport = async () => {
    setBusy(true);
    try {
      const json = await exportFullWmsBackupFromDb();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kapikluska-wms-full-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify('ok', 'Pobrano pełną kopię WMS v2 (wszystkie 9 domen).');
    } catch {
      onNotify('err', 'Nie udało się wygenerować pełnej kopii WMS.');
    } finally {
      setBusy(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setSummary(null);
    try {
      const text = await file.text();
      const res = await previewFullWmsBackupFromDb(text, file.size);
      if (!res.ok) {
        onNotify('err', res.error);
        setPreview(null);
        return;
      }
      setPreview(res);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleApply = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const applied = await applyFullWmsBackupToDb(preview, mode);
      setSummary(applied);
      setPreview(null);
      await onImported();
      onNotify('ok', 'Odtworzono pełną kopię WMS v2 do bazy lokalnej.');
    } catch {
      onNotify('err', 'Błąd zapisu podczas odtwarzania pełnej kopii WMS.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#0B0E12]/85 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="full-backup-title"
      data-hid-block="true"
    >
      <div className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 shadow-2xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <DatabaseBackup className="w-5 h-5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <h2 id="full-backup-title" className="text-[15px] font-bold text-[#E3E8EF] truncate">
              Pełna kopia WMS v2 (9 domen)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            aria-label="Zamknij"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[12px] text-[#97A3B4] leading-snug">
          Eksportuje i odtwarza wszystkie domeny: Paczki, T1/MRN, Dostawy, Palety, Wydania, Powiązania załadunku, Kierowców, Metadane zdjęć i Logi audytu (bez PIN-ów, tokenów i kolejki sync).
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExport()}
            className="min-h-[44px] px-3 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-45 text-[#0B0E12] text-[12px] font-bold flex items-center justify-center gap-1.5"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Pobierz WMS v2</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="min-h-[44px] px-3 rounded-xl bg-[#141920] border border-[#313E50] hover:border-[#6B9EC8] disabled:opacity-45 text-[#E3E8EF] text-[12px] font-semibold flex items-center justify-center gap-1.5"
          >
            <Upload className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            <span>Wczytaj kopię</span>
          </button>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          onChange={(e) => void handleFile(e.target.files?.[0])}
        />

        {preview && (
          <div className="rounded-xl bg-[#0F1318] border border-[#26303D] p-3 space-y-2.5">
            <div className="flex items-center justify-between text-[12px] font-semibold text-[#E3E8EF]">
              <span>Podgląd importu ({new Date(preview.exportedAt).toLocaleString('pl-PL')})</span>
              <span className="font-mono text-[#6B9EC8]">
                +{preview.totalNew} / dup:{preview.totalDup} / odrz:{preview.totalRejected}
              </span>
            </div>
            <div className="space-y-1 max-h-48 overflow-y-auto text-[11px]">
              {DOMAIN_ORDER.map((k) => {
                const st = preview.stats[k];
                return (
                  <div key={k} className="flex items-center justify-between border-b border-[#26303D]/60 py-1">
                    <span className="text-[#97A3B4]">{BACKUP_DOMAIN_LABELS[k]}</span>
                    <span className="font-mono text-[#E3E8EF] tabular-nums">
                      +{st.newItems.length} · dup:{st.dupItems.length} · err:{st.rejected}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setMode('MERGE')}
                className={`min-h-[36px] rounded-lg border text-[11px] font-semibold ${
                  mode === 'MERGE' ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]' : 'bg-[#141920] border-[#26303D] text-[#8896AA]'
                }`}
              >
                Scal (tylko nowe)
              </button>
              <button
                type="button"
                onClick={() => setMode('UPDATE')}
                className={`min-h-[36px] rounded-lg border text-[11px] font-semibold ${
                  mode === 'UPDATE' ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]' : 'bg-[#141920] border-[#26303D] text-[#8896AA]'
                }`}
              >
                Nadpisz duplikaty
              </button>
            </div>
            <button
              type="button"
              disabled={busy || (preview.totalNew === 0 && (mode === 'MERGE' || preview.totalDup === 0))}
              onClick={() => void handleApply()}
              className="w-full min-h-[42px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-45 text-[#0B0E12] text-[12px] font-bold"
            >
              Zastosuj odtwarzanie ({mode === 'MERGE' ? 'Scal' : 'Aktualizuj'})
            </button>
          </div>
        )}

        {summary && (
          <div className="rounded-xl bg-[#3BB273]/10 border border-[#3BB273]/40 p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#3BB273]">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>Podsumowanie odtwarzania</span>
            </div>
            <div className="space-y-1 text-[11px]">
              {DOMAIN_ORDER.map((k) => {
                const s = summary[k];
                return (
                  <div key={k} className="flex items-center justify-between text-[#E3E8EF]">
                    <span className="text-[#97A3B4]">{BACKUP_DOMAIN_LABELS[k]}</span>
                    <span className="font-mono tabular-nums">
                      dod:{s.added} · akt:{s.updated} · pom:{s.skipped} · err:{s.rejected}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

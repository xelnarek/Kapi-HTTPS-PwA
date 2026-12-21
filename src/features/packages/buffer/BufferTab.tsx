import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, FileSpreadsheet, FileText, Mail, ShieldOff, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { ToastMessage } from '../../../components/ToastBanner';
import { DRAFT_KEYS } from '../../../config/constants';
import { kapiDb, loadDraft, replaceBufferDrafts, saveDraft } from '../../../db/kapiDb';
import type { PackageUpsertInput } from '../../../services/repository';
import {
  ALL_SECTORS,
  PackageSector,
  SECTOR_LABELS,
  type PackageRecord,
} from '../../../types/packages';
import type { BufferItem, BufferItemKind } from '../../../types/t1AndBuffer';
import { WarehouseFormatters } from '../../../utils/formatters';
import { parseBatchLines, parseStructuredRows, reconcileBufferItems } from '../parseBatchInput';
import { BufferItemCard } from './BufferItemCard';
import { decodeCsvFile } from './csvDecoder';
import { parseEmlFile } from './emlParser';
import { checkOcrAvailability, DEFAULT_OCR_CONFIG } from './ocrAdapterContract';
import { parseXlsxFileStreaming } from './xlsxStreamParser';

type BufferFilter = 'ALL' | BufferItemKind;

interface BufferTabProps {
  packages: PackageRecord[];
  uid: string;
  operatorName: string;
  onCommit: (items: PackageUpsertInput[]) => Promise<void>;
  onNotify: (kind: ToastMessage['kind'], text: string) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: BufferFilter; label: string }> = [
  { id: 'ALL', label: 'Wszystkie' },
  { id: 'OK', label: 'OK' },
  { id: 'WARNING', label: 'Uwagi' },
  { id: 'DUPLICATE', label: 'Duplikaty' },
  { id: 'ERROR', label: 'Błędy' },
];

export function BufferTab({ packages, uid, operatorName, onCommit, onNotify }: BufferTabProps) {
  const [items, setItems] = useState<BufferItem[]>([]);
  const [pasteText, setPasteText] = useState('');
  const [defaultSector, setDefaultSector] = useState<PackageSector>(PackageSector.BRAK);
  const [filter, setFilter] = useState<BufferFilter>('ALL');
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [busySource, setBusySource] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const xlsxInputRef = useRef<HTMLInputElement | null>(null);
  const emlInputRef = useRef<HTMLInputElement | null>(null);

  const existingDbAwbs = useMemo(
    () => new Set(packages.map((p) => p.awb.trim().toUpperCase())),
    [packages],
  );

  useEffect(() => {
    void Promise.all([
      kapiDb.bufferDrafts.orderBy('createdAt').toArray(),
      loadDraft(DRAFT_KEYS.BUFFER_PASTE),
    ]).then(([storedItems, storedPaste]) => {
      if (storedItems.length > 0) setItems(reconcileBufferItems(storedItems, existingDbAwbs));
      if (storedPaste) setPasteText(storedPaste);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setItems((prev) => (prev.length > 0 ? reconcileBufferItems(prev, existingDbAwbs) : prev));
  }, [existingDbAwbs]);

  const persistItems = async (next: BufferItem[]) => {
    const reconciled = reconcileBufferItems(next, existingDbAwbs);
    setItems(reconciled);
    const res = await replaceBufferDrafts(reconciled);
    if (!res.ok) onNotify('err', res.error);
  };

  const appendItems = async (incoming: BufferItem[], sourceLabel: string) => {
    if (incoming.length === 0) {
      onNotify('warn', `${sourceLabel}: nie znaleziono żadnych wierszy z AWB.`);
      return;
    }
    await persistItems([...items, ...incoming]);
    onNotify('ok', `${sourceLabel}: dodano ${WarehouseFormatters.formatEntryCount(incoming.length)} do bufora.`);
  };

  const handleSmartPaste = async () => {
    if (!pasteText.trim()) {
      onNotify('warn', 'Wklej najpierw tekst lub numery AWB.');
      return;
    }
    const parsed = parseBatchLines(pasteText, existingDbAwbs, defaultSector);
    await appendItems(parsed, 'Smart Paste');
    setPasteText('');
    void saveDraft(DRAFT_KEYS.BUFFER_PASTE, '');
  };

  const handleCsvSelected = async (file: File | undefined) => {
    if (!file) return;
    setBusySource('CSV');
    try {
      const res = await decodeCsvFile(file);
      if (!res.ok) {
        onNotify('err', res.error);
        return;
      }
      const parsed = parseStructuredRows(res.rows, existingDbAwbs, defaultSector);
      await appendItems(parsed, `CSV (${res.encoding.toUpperCase()})`);
    } finally {
      setBusySource(null);
      if (csvInputRef.current) csvInputRef.current.value = '';
    }
  };

  const handleXlsxSelected = async (file: File | undefined) => {
    if (!file) return;
    setBusySource('XLSX');
    try {
      const res = await parseXlsxFileStreaming(file);
      if (!res.ok) {
        onNotify('err', res.error);
        return;
      }
      if (res.warning) onNotify('warn', res.warning);
      const parsed = parseStructuredRows(res.rows, existingDbAwbs, defaultSector);
      await appendItems(parsed, `XLSX (${res.sheetName})`);
    } finally {
      setBusySource(null);
      if (xlsxInputRef.current) xlsxInputRef.current.value = '';
    }
  };

  const handleEmlSelected = async (file: File | undefined) => {
    if (!file) return;
    setBusySource('EML');
    try {
      const res = await parseEmlFile(file);
      if (!res.ok) {
        onNotify('err', res.error);
        return;
      }
      const parsed = parseBatchLines(res.text, existingDbAwbs, defaultSector);
      await appendItems(parsed, res.subject ? `EML (${res.subject.slice(0, 24)})` : 'EML');
    } finally {
      setBusySource(null);
      if (emlInputRef.current) emlInputRef.current.value = '';
    }
  };

  const handleUpdateItem = (id: string, patch: Partial<BufferItem>) => {
    const next = items.map((item) => (item.id === id ? { ...item, ...patch } : item));
    void persistItems(next);
  };

  const handleRemoveItem = (id: string) => {
    void persistItems(items.filter((item) => item.id !== id));
  };

  const counts = useMemo(() => {
    const map: Record<BufferFilter, number> = { ALL: items.length, OK: 0, WARNING: 0, DUPLICATE: 0, ERROR: 0 };
    for (const item of items) map[item.kind] += 1;
    return map;
  }, [items]);

  const committableIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of items) {
      if (item.kind === 'ERROR') continue;
      if (item.anomalyRequiresConfirm && !item.anomalyConfirmed) continue;
      if (item.kind === 'DUPLICATE' && item.duplicateAction === 'SKIP') continue;
      ids.add(item.id);
    }
    return ids;
  }, [items]);

  const filteredItems = useMemo(
    () => (filter === 'ALL' ? items : items.filter((i) => i.kind === filter)),
    [items, filter],
  );

  const ocrStatus = useMemo(
    () => checkOcrAvailability(DEFAULT_OCR_CONFIG, { cooldownUntilMs: null, lastError: null }),
    [],
  );

  const handleCommit = async () => {
    const toCommit = items.filter((i) => committableIds.has(i.id));
    if (toCommit.length === 0) return;

    setCommitting(true);
    try {
      const payload: PackageUpsertInput[] = toCommit.map((item) => ({
        awb: item.awb,
        carrier: item.carrier,
        sector: item.sector,
        status: item.status,
        colliTotal: Math.max(1, Math.round(item.colliTotal)),
        colliScanned: Math.max(1, Math.round(item.colliTotal)),
        weightKg: Math.max(0, Math.round(item.weightKg * 100) / 100),
        isMulti: item.colliTotal > 1,
        notes: item.notes,
        createdByUid: uid,
        updatedByUid: uid,
        operatorName,
      }));
      await onCommit(payload);
      const remaining = items.filter((i) => !committableIds.has(i.id));
      await persistItems(remaining);
      onNotify(
        remaining.length > 0 ? 'warn' : 'ok',
        remaining.length > 0
          ? `Zapisano ${WarehouseFormatters.formatEntryCount(toCommit.length)}. W buforze pozostało ${remaining.length}.`
          : `Zapisano ${WarehouseFormatters.formatEntryCount(toCommit.length)} do bazy paczek.`,
      );
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-3 pb-24">
      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[14px] font-semibold text-[#E3E8EF]">Import i wklejanie do bufora</h2>
          <label className="flex items-center gap-1.5 text-[11px] text-[#8896AA]">
            <span>Domyślny sektor:</span>
            <select
              value={defaultSector}
              onChange={(e) => setDefaultSector(e.target.value as PackageSector)}
              className="min-h-[34px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2 text-[12px] text-[#E3E8EF]"
            >
              {ALL_SECTORS.map((s) => (
                <option key={s} value={s}>{SECTOR_LABELS[s]}</option>
              ))}
            </select>
          </label>
        </div>

        <textarea
          rows={3}
          value={pasteText}
          onChange={(e) => {
            setPasteText(e.target.value);
            void saveDraft(DRAFT_KEYS.BUFFER_PASTE, e.target.value);
          }}
          placeholder="Wklej AWB (opcjonalnie z wagą, np. 12,5 kg, 2 colli, PATON)..."
          className="w-full rounded-xl bg-[#0F1318] border border-[#313E50] p-2.5 font-mono text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleSmartPaste()}
            className="min-h-[42px] px-3 rounded-xl bg-[#232C38] hover:bg-[#2C3746] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
          >
            <ClipboardPaste className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            Smart Paste
          </button>

          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            disabled={busySource !== null}
            className="min-h-[42px] px-3 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#26303D] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
          >
            <FileText className="w-4 h-4 text-[#97A3B4]" aria-hidden="true" />
            {busySource === 'CSV' ? 'Czytam CSV…' : 'CSV / TXT'}
          </button>

          <button
            type="button"
            onClick={() => xlsxInputRef.current?.click()}
            disabled={busySource !== null}
            className="min-h-[42px] px-3 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#26303D] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#97A3B4]" aria-hidden="true" />
            {busySource === 'XLSX' ? 'Czytam XLSX…' : 'XLSX (max 15 MB)'}
          </button>

          <button
            type="button"
            onClick={() => emlInputRef.current?.click()}
            disabled={busySource !== null}
            className="min-h-[42px] px-3 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#26303D] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
          >
            <Mail className="w-4 h-4 text-[#97A3B4]" aria-hidden="true" />
            {busySource === 'EML' ? 'Czytam EML…' : 'Plik .eml (2 MB)'}
          </button>
        </div>

        <input
          ref={csvInputRef}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          className="sr-only"
          onChange={(e) => void handleCsvSelected(e.target.files?.[0])}
        />
        <input
          ref={xlsxInputRef}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          onChange={(e) => void handleXlsxSelected(e.target.files?.[0])}
        />
        <input
          ref={emlInputRef}
          type="file"
          accept=".eml,message/rfc822"
          className="sr-only"
          onChange={(e) => void handleEmlSelected(e.target.files?.[0])}
        />

        <div className="flex items-start gap-2 rounded-lg bg-[#0F1318] border border-[#26303D] p-2.5 text-[11px] text-[#8896AA]">
          <ShieldOff className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#8896AA]" aria-hidden="true" />
          <span>{ocrStatus.reason}</span>
        </div>
      </section>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtruj bufor">
        {FILTER_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setFilter(opt.id)}
            className={`min-h-[36px] px-2.5 rounded-lg border text-[12px] font-semibold tabular-nums ${
              filter === opt.id
                ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                : 'bg-[#141920] border-[#26303D] text-[#8896AA]'
            }`}
          >
            {opt.label} ({counts[opt.id]})
          </button>
        ))}
      </div>

      {filteredItems.length === 0 ? (
        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-6 text-center text-[13px] text-[#8896AA]">
          {items.length === 0
            ? 'Bufor jest pusty. Wklej listę AWB lub wczytaj plik CSV, XLSX albo .eml.'
            : 'Brak wpisów pasujących do wybranego filtra.'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredItems.map((item) => (
            <BufferItemCard
              key={item.id}
              item={item}
              onUpdate={handleUpdateItem}
              onRemove={handleRemoveItem}
            />
          ))}
        </div>
      )}

      {items.length > 0 && (
        <div
          className="fixed left-0 right-0 z-30 bg-[#0F1318]/95 backdrop-blur border-t border-[#26303D] px-3 py-2.5"
          style={{ bottom: 'calc(62px + env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="max-w-3xl mx-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setClearDialogOpen(true)}
              className="min-h-[44px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#97A3B4] hover:text-[#E06C6C] flex items-center gap-1.5 shrink-0"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              Wyczyść bufor
            </button>
            <button
              type="button"
              disabled={committableIds.size === 0 || committing}
              onClick={() => void handleCommit()}
              className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-45 text-[#0B0E12] text-[13px] font-bold tabular-nums"
            >
              {committing ? 'Zapisywanie…' : `Zatwierdź do bazy (${committableIds.size})`}
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={clearDialogOpen}
        title="Wyczyścić cały bufor?"
        description={`Usuniesz ${WarehouseFormatters.formatEntryCount(items.length)} z lokalnego szkicu bufora. Dane zapisane już w bazie pozostaną nietknięte.`}
        confirmLabel="Wyczyść bufor"
        destructive
        onCancel={() => setClearDialogOpen(false)}
        onConfirm={() => {
          setClearDialogOpen(false);
          void persistItems([]);
          onNotify('info', 'Wyczyszczono bufor.');
        }}
      />
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Inbox } from 'lucide-react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { ToastMessage } from '../../../components/ToastBanner';
import { DRAFT_KEYS } from '../../../config/constants';
import { kapiDb, loadDraft, saveDraft } from '../../../db/kapiDb';
import type { PackageUpsertInput } from '../../../services/repository';
import { PackageStatus, type PackageRecord } from '../../../types/packages';
import type { BufferItem, BufferItemKind } from '../../../types/t1AndBuffer';
import type { ParsedAwbResult } from '../../../utils/awbValidator';
import { WarehouseFormatters } from '../../../utils/formatters';
import { parseBatchLines, reconcileBufferItems } from '../parseBatchInput';
import { BufferBulkActionsBar } from './BufferBulkActionsBar';
import { BufferImportHeader } from './BufferImportHeader';
import { BufferItemCard } from './BufferItemCard';
import { BufferManualAddCard } from './BufferManualAddCard';
import { MailImportCard } from './MailImportCard';
import { checkOcrAvailability, DEFAULT_OCR_CONFIG } from './ocrAdapterContract';
import { PhotoScanCard } from './PhotoScanCard';
import { SectorBatchCard } from './SectorBatchCard';
import { useBufferImportHandlers } from './useBufferImportHandlers';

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
  const [filter, setFilter] = useState<BufferFilter>('ALL');
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [committing, setCommitting] = useState(false);

  const existingDbAwbs = useMemo(
    () => new Set(packages.map((p) => p.awb.trim().toUpperCase())),
    [packages],
  );

  const h = useBufferImportHandlers({
    items,
    setItems,
    packages,
    existingDbAwbs,
    uid,
    operatorName,
    onCommit,
    onNotify,
  });

  useEffect(() => {
    void Promise.all([
      kapiDb.bufferDrafts.orderBy('createdAt').toArray(),
      loadDraft(DRAFT_KEYS.BUFFER_PASTE),
    ]).then(([storedItems, storedPaste]) => {
      if (storedItems.length > 0) setItems(reconcileBufferItems(storedItems, existingDbAwbs));
      if (storedPaste) h.setPasteText(storedPaste);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setItems((prev) => (prev.length > 0 ? reconcileBufferItems(prev, existingDbAwbs) : prev));
  }, [existingDbAwbs]);

  const handlePhotoDecoded = (res: ParsedAwbResult, status: PackageStatus) => {
    const line = [
      res.awb,
      res.colliTotal && res.colliTotal > 1 ? `${res.colliTotal} colli` : '',
      res.weightKg && res.weightKg > 0 ? `${res.weightKg} kg` : '',
    ].filter(Boolean).join(' ');
    const parsed = parseBatchLines(line, existingDbAwbs, h.defaultSector, status);
    void h.appendItems(parsed, `Zdjęcie (${res.carrier})`);
  };

  const counts = useMemo(() => {
    const map: Record<BufferFilter, number> = { ALL: items.length, OK: 0, WARNING: 0, DUPLICATE: 0, ERROR: 0 };
    for (const item of items) map[item.kind] += 1;
    return map;
  }, [items]);

  const bufferStats = useMemo(() => {
    let totalColli = 0;
    let totalKg = 0;
    for (const item of items) {
      totalColli += Math.max(1, Math.round(item.colliTotal || 1));
      totalKg += Math.max(0, Number(item.weightKg) || 0);
    }
    return {
      shipments: items.length,
      colli: totalColli,
      weightLabel: WarehouseFormatters.formatWeightKg(totalKg),
    };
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
      await onCommit(h.toUpsertPayload(toCommit));
      const remaining = items.filter((i) => !committableIds.has(i.id));
      await h.persistItems(remaining);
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
    <div className="space-y-3.5 pb-24">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        <div className="space-y-3">
          <BufferImportHeader
            defaultStatus={h.defaultStatus}
            pasteStatus={h.pasteStatus}
            defaultSector={h.defaultSector}
            pasteText={h.pasteText}
            onChangeGlobalStatus={h.changeGlobalStatus}
            onChangePasteStatus={h.setPasteStatus}
            onChangeSector={h.setDefaultSector}
            onChangePasteText={(val) => { h.setPasteText(val); void saveDraft(DRAFT_KEYS.BUFFER_PASTE, val); }}
            onPasteFromClipboard={() => void h.handleClipboardPaste()}
            onSmartPaste={(target) => void h.handleSmartPaste(target)}
          />

          <BufferManualAddCard
            defaultSector={h.defaultSector}
            defaultStatus={h.defaultStatus}
            onAddManual={(line, sec, st) => void h.appendItems(parseBatchLines(line, existingDbAwbs, sec, st), 'Dodaj ręcznie')}
          />
        </div>

        <div className="space-y-3">
          <MailImportCard
            sectionStatus={h.mailStatus}
            busy={h.busySource === 'EML'}
            onChangeStatus={h.setMailStatus}
            onPickEml={h.triggerPickEml}
            onServerMailAwbs={(awbs, target, st) => void h.handleServerMailAwbs(awbs, target, st)}
            onNotify={onNotify}
          />

          <SectorBatchCard
            fileStatus={h.fileStatus}
            fileMode={h.fileMode}
            busySource={h.busySource}
            onChangeFileStatus={h.setFileStatus}
            onChangeFileMode={h.setFileMode}
            onApplySectorBatch={h.handleSectorBatch}
            onPickStructuredFile={h.triggerPickStructuredFile}
          />

          <PhotoScanCard
            sectionStatus={h.ocrStatusPref}
            ocrStatusReason={ocrStatus.reason}
            onChangeStatus={h.setOcrStatusPref}
            onDecoded={handlePhotoDecoded}
            onSectorLinesDecoded={h.handleSectorBatch}
            onNotify={onNotify}
          />
        </div>
      </div>

      <input
        ref={h.structuredFileInputRef}
        type="file"
        accept=".csv,.txt,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        onChange={(e) => void h.handleStructuredFileSelected(e.target.files?.[0])}
      />
      <input
        ref={h.emlInputRef}
        type="file"
        accept=".eml,message/rfc822"
        className="sr-only"
        onChange={(e) => void h.handleEmlSelected(e.target.files?.[0])}
      />

      <section aria-label="Bufor przesyłek" className="space-y-2.5">
        <div className="rounded-xl bg-[#141920] border border-[#26303D] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF] tabular-nums">
            Bufor przesyłek ({bufferStats.shipments} / {bufferStats.colli} szt. · {bufferStats.weightLabel})
          </h2>
          {items.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtruj bufor">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-semibold tabular-nums ${
                    filter === opt.id ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]' : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
                  }`}
                >
                  {opt.label} ({counts[opt.id]})
                </button>
              ))}
            </div>
          )}
        </div>

        {filteredItems.length === 0 ? (
          <div className="rounded-xl bg-[#141920] border border-[#26303D] p-7 text-center space-y-2">
            <div className="w-11 h-11 mx-auto rounded-xl bg-[#1B222C] border border-[#26303D] flex items-center justify-center">
              <Inbox className="w-5 h-5 text-[#8896AA]" aria-hidden="true" />
            </div>
            <div className="text-[14px] font-semibold text-[#E3E8EF]">
              {items.length === 0 ? 'Bufor przesyłek jest pusty' : 'Brak wpisów pasujących do filtra'}
            </div>
            <p className="text-[12px] text-[#8896AA] max-w-md mx-auto">
              {items.length === 0
                ? 'Wczytaj plik, zrób zdjęcie etykiety/manifestu lub wklej dane powyżej.'
                : 'Wybierz inny filtr bufora, aby zobaczyć pozostałe pozycje.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredItems.map((item) => (
              <BufferItemCard
                key={item.id}
                item={item}
                onUpdate={(id, patch) => void h.persistItems(items.map((i) => (i.id === id ? { ...i, ...patch } : i)))}
                onRemove={(id) => void h.persistItems(items.filter((i) => i.id !== id))}
              />
            ))}
          </div>
        )}
      </section>

      <BufferBulkActionsBar
        totalCount={items.length}
        committableCount={committableIds.size}
        committing={committing}
        onSetAllStatus={(st) => void h.persistItems(items.map((i) => ({ ...i, status: st })))}
        onConfirmOk={() => void handleCommit()}
        onClearAll={() => setClearDialogOpen(true)}
      />

      <ConfirmDialog
        open={clearDialogOpen}
        title="Wyczyścić cały bufor?"
        description={`Usuniesz ${WarehouseFormatters.formatEntryCount(items.length)} z lokalnego szkicu bufora. Dane zapisane już w bazie pozostaną nietknięte.`}
        confirmLabel="Wyczyść bufor"
        destructive
        onCancel={() => setClearDialogOpen(false)}
        onConfirm={() => { setClearDialogOpen(false); void h.persistItems([]); onNotify('info', 'Wyczyszczono bufor.'); }}
      />
    </div>
  );
}

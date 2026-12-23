import { useRef, useState } from 'react';
import type { ToastMessage } from '../../../components/ToastBanner';
import { DRAFT_KEYS } from '../../../config/constants';
import { replaceBufferDrafts, saveDraft } from '../../../db/kapiDb';
import type { PackageUpsertInput } from '../../../services/repository';
import { PackageSector, PackageStatus, type PackageRecord } from '../../../types/packages';
import type { BufferItem } from '../../../types/t1AndBuffer';
import type { ParsedAwbResult } from '../../../utils/awbValidator';
import { WarehouseFormatters } from '../../../utils/formatters';
import { parseBatchLines, parseStructuredRows, reconcileBufferItems } from '../parseBatchInput';
import { decodeCsvFile } from './csvDecoder';
import { parseEmlFile } from './emlParser';
import {
  detectStructuredImportKind,
  type FileImportMode,
  rowsToSectorAssignmentsText,
} from './fileImportMode';
import type { StructuredFilePickRequest } from './SectorBatchCard';
import { parseSectorAssignments } from './sectorBatchParser';
import { parseXlsxFileStreaming } from './xlsxStreamParser';

interface UseBufferImportHandlersArgs {
  items: BufferItem[];
  setItems: React.Dispatch<React.SetStateAction<BufferItem[]>>;
  packages: PackageRecord[];
  existingDbAwbs: Set<string>;
  uid: string;
  operatorName: string;
  onCommit: (items: PackageUpsertInput[]) => Promise<void>;
  onNotify: (kind: ToastMessage['kind'], text: string) => void;
}

export function useBufferImportHandlers({
  items,
  setItems,
  packages,
  existingDbAwbs,
  uid,
  operatorName,
  onCommit,
  onNotify,
}: UseBufferImportHandlersArgs) {
  const [pasteText, setPasteText] = useState('');
  const [defaultSector, setDefaultSector] = useState<PackageSector>(PackageSector.BRAK);
  const [defaultStatus, setDefaultStatus] = useState<PackageStatus>(PackageStatus.OCZEKIWANIE);
  const [mailStatus, setMailStatus] = useState<PackageStatus>(PackageStatus.OCZEKIWANIE);
  const [pasteStatus, setPasteStatus] = useState<PackageStatus>(PackageStatus.OCZEKIWANIE);
  const [fileStatus, setFileStatus] = useState<PackageStatus>(PackageStatus.OCZEKIWANIE);
  const [ocrStatusPref, setOcrStatusPref] = useState<PackageStatus>(PackageStatus.OCZEKIWANIE);
  const [fileMode, setFileMode] = useState<FileImportMode>('AUTO');
  const [busySource, setBusySource] = useState<string | null>(null);

  const emlTargetRef = useRef<{ target: 'BUFFER' | 'DB'; status: PackageStatus }>({
    target: 'BUFFER',
    status: PackageStatus.OCZEKIWANIE,
  });
  const filePickRef = useRef<StructuredFilePickRequest>({
    target: 'BUFFER',
    mode: 'AUTO',
    status: PackageStatus.OCZEKIWANIE,
  });

  const structuredFileInputRef = useRef<HTMLInputElement | null>(null);
  const emlInputRef = useRef<HTMLInputElement | null>(null);

  const changeGlobalStatus = (status: PackageStatus) => {
    setDefaultStatus(status);
    setMailStatus(status);
    setPasteStatus(status);
    setFileStatus(status);
    setOcrStatusPref(status);
  };

  const toUpsertPayload = (list: BufferItem[]): PackageUpsertInput[] =>
    list.map((item) => {
      const total = Math.max(1, Math.round(item.colliTotal));
      return {
        awb: item.awb,
        carrier: item.carrier,
        sector: item.sector,
        status: item.status,
        colliTotal: total,
        colliScanned: item.status === PackageStatus.OCZEKIWANIE && total > 1 ? 0 : total,
        weightKg: Math.max(0, Math.round(item.weightKg * 100) / 100),
        isMulti: total > 1,
        notes: item.notes,
        createdByUid: uid,
        updatedByUid: uid,
        operatorName,
      };
    });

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

  const saveDirectOrBuffer = async (incoming: BufferItem[], sourceLabel: string, target: 'BUFFER' | 'DB') => {
    if (incoming.length === 0) {
      onNotify('warn', `${sourceLabel}: nie znaleziono żadnych wierszy z AWB.`);
      return;
    }
    if (target === 'BUFFER') {
      await appendItems(incoming, sourceLabel);
      return;
    }
    const valid = incoming.filter((i) => i.kind !== 'ERROR' && i.kind !== 'DUPLICATE' && !i.anomalyRequiresConfirm);
    const held = incoming.filter((i) => !valid.includes(i));
    if (valid.length > 0) await onCommit(toUpsertPayload(valid));
    if (held.length > 0) {
      await persistItems([...items, ...held]);
      onNotify('warn', `${sourceLabel}: zapisano ${valid.length} do bazy, ${held.length} trafiło do bufora do sprawdzenia.`);
    } else {
      onNotify('ok', `${sourceLabel}: zapisano ${WarehouseFormatters.formatEntryCount(valid.length)} bezpośrednio do bazy.`);
    }
  };

  const handleSectorBatch = async (text: string) => {
    const { entries, invalidLines } = parseSectorAssignments(text);
    if (entries.length === 0) {
      onNotify('warn', 'Nie rozpoznano poprawnych par AWB → sektor.');
      return;
    }
    const updates: PackageUpsertInput[] = [];
    const entryByAwb = new Map(entries.map((e) => [e.awb.toUpperCase(), e]));
    let bufferUpdated = 0;
    let missing = 0;

    for (const entry of entries) {
      const match = packages.find((p) => !p.isDemoOrTest && p.awb.toUpperCase() === entry.awb);
      if (!match) continue;
      updates.push({
        id: match.id,
        awb: match.awb,
        carrier: match.carrier,
        sector: entry.sector ?? match.sector,
        status: entry.statusHint ?? match.status,
        colliTotal: match.colliTotal,
        colliScanned: match.colliScanned,
        weightKg: match.weightKg,
        isMulti: match.isMulti,
        notes: match.notes,
        createdByUid: match.createdByUid,
        updatedByUid: uid,
        operatorName,
      });
    }

    const dbMatchedAwbs = new Set(updates.map((u) => u.awb.toUpperCase()));
    const nextBuffer = items.map((item) => {
      const key = item.awb.trim().toUpperCase();
      const entry = entryByAwb.get(key);
      if (!entry) return item;
      bufferUpdated += 1;
      return {
        ...item,
        sector: entry.sector ?? item.sector,
        status: entry.statusHint ?? item.status,
      };
    });
    const bufferMatchedAwbs = new Set(items.map((i) => i.awb.trim().toUpperCase()));

    for (const entry of entries) {
      if (!dbMatchedAwbs.has(entry.awb) && !bufferMatchedAwbs.has(entry.awb)) {
        missing += 1;
      }
    }

    if (updates.length > 0) await onCommit(updates);
    if (bufferUpdated > 0) await persistItems(nextBuffer);

    const totalUpdated = updates.length + bufferUpdated;
    onNotify(
      totalUpdated > 0 ? 'ok' : 'warn',
      `Zaktualizowano sektory/statusy — baza: ${updates.length}, bufor: ${bufferUpdated} (nie znaleziono: ${missing}, pominięto linii: ${invalidLines}).`,
    );
  };

  const handleClipboardPaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        onNotify('info', 'Schowek jest pusty.');
        return;
      }
      const next = pasteText.trim() ? `${pasteText}\n${text}` : text;
      setPasteText(next);
      void saveDraft(DRAFT_KEYS.BUFFER_PASTE, next);
      onNotify('info', 'Wklejono zawartość schowka.');
    } catch {
      onNotify('warn', 'Brak dostępu do schowka — wklej tekst ręcznie w pole.');
    }
  };

  const handleSmartPaste = async (target: 'BUFFER' | 'DB') => {
    if (!pasteText.trim()) {
      onNotify('warn', 'Wklej najpierw tekst lub numery AWB.');
      return;
    }
    const parsed = parseBatchLines(pasteText, existingDbAwbs, defaultSector, pasteStatus);
    await saveDirectOrBuffer(parsed, 'Wklejanie', target);
    setPasteText('');
    void saveDraft(DRAFT_KEYS.BUFFER_PASTE, '');
  };

  const handleStructuredFileSelected = async (file: File | undefined) => {
    if (!file) return;
    const req = filePickRef.current;
    const isXlsx = file.name.toLowerCase().endsWith('.xlsx');
    setBusySource(isXlsx ? 'XLSX' : 'CSV');
    try {
      let rows: string[][];
      let sourceLabel: string;
      if (isXlsx) {
        const res = await parseXlsxFileStreaming(file);
        if (!res.ok) { onNotify('err', res.error); return; }
        if (res.warning) onNotify('warn', res.warning);
        rows = res.rows;
        sourceLabel = `XLSX (${res.sheetName})`;
      } else {
        const res = await decodeCsvFile(file);
        if (!res.ok) { onNotify('err', res.error); return; }
        rows = res.rows;
        sourceLabel = `CSV (${res.encoding.toUpperCase()})`;
      }

      const kind = detectStructuredImportKind(rows, req.mode);
      if (kind === 'SECTORS' || req.target === 'SECTORS') {
        const sectorText = rowsToSectorAssignmentsText(rows);
        await handleSectorBatch(sectorText);
        return;
      }

      const parsed = parseStructuredRows(rows, existingDbAwbs, defaultSector, req.status);
      await saveDirectOrBuffer(parsed, sourceLabel, req.target === 'DB' ? 'DB' : 'BUFFER');
    } finally {
      setBusySource(null);
      if (structuredFileInputRef.current) structuredFileInputRef.current.value = '';
    }
  };

  const handleEmlSelected = async (file: File | undefined) => {
    if (!file) return;
    setBusySource('EML');
    try {
      const res = await parseEmlFile(file);
      if (!res.ok) { onNotify('err', res.error); return; }
      const { target, status } = emlTargetRef.current;
      const parsed = parseBatchLines(res.text, existingDbAwbs, defaultSector, status);
      const attInfo = res.attachmentsCount > 0 ? ` +${res.attachmentsCount} zał.` : '';
      const label = res.subject ? `EML (${res.subject.slice(0, 20)}${attInfo})` : `EML${attInfo}`;
      await saveDirectOrBuffer(parsed, label, target);
    } finally {
      setBusySource(null);
      if (emlInputRef.current) emlInputRef.current.value = '';
    }
  };

  const handleServerMailAwbs = async (
    awbs: ParsedAwbResult[],
    target: 'BUFFER' | 'DB',
    status: PackageStatus,
  ) => {
    const lines = awbs.map((r) => {
      if (r.raw && r.raw.trim().length > r.awb.length && !r.raw.includes('\n')) return r.raw.trim();
      const colli = r.colliTotal && r.colliTotal > 1 ? `;${r.colliTotal}` : '';
      const weight = r.weightKg && r.weightKg > 0 ? `;${r.weightKg}kg` : '';
      return `${r.awb}${colli}${weight}`;
    });
    const parsed = parseBatchLines(lines.join('\n'), existingDbAwbs, defaultSector, status);
    await saveDirectOrBuffer(parsed, 'IMAP TLS', target);
  };

  return {
    pasteText, setPasteText, defaultSector, setDefaultSector, defaultStatus, changeGlobalStatus,
    mailStatus, setMailStatus, pasteStatus, setPasteStatus, fileStatus, setFileStatus,
    ocrStatusPref, setOcrStatusPref, fileMode, setFileMode, busySource,
    structuredFileInputRef, emlInputRef, toUpsertPayload, persistItems, appendItems,
    handleClipboardPaste, handleSmartPaste, handleSectorBatch, handleStructuredFileSelected,
    handleEmlSelected, handleServerMailAwbs,
    triggerPickEml: (target: 'BUFFER' | 'DB', status: PackageStatus) => {
      emlTargetRef.current = { target, status };
      emlInputRef.current?.click();
    },
    triggerPickStructuredFile: (req: StructuredFilePickRequest) => {
      filePickRef.current = req;
      structuredFileInputRef.current?.click();
    },
  };
}

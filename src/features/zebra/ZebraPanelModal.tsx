import { useEffect, useMemo, useState } from 'react';
import { Copy, Download, Layers, Printer, Send, Sliders, X } from 'lucide-react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import type {
  LabelBlock,
  PrintQueueItem,
  PrintTemplateType,
  ZebraConfigRecord,
  ZebraDpi,
  ZebraLabelPreset,
} from '../../types/gate';
import { LabelPreviewCanvas } from './LabelPreviewCanvas';
import { LabelTemplateBuilder } from './LabelTemplateBuilder';
import { PrinterProfilesCard } from './PrinterProfilesCard';
import type { ZebraDraftTarget } from './useZebraState';
import { ZebraQueueSection } from './ZebraQueueSection';
import {
  compileBlocksToZpl,
  getBuiltInPresetBlocks,
  MAX_ZEBRA_BATCH_LABELS,
  type LabelTokenContext,
} from './zplBlockRenderer';
import { clampCopies } from './zplGenerator';

interface ZebraPanelModalProps {
  open: boolean;
  config: ZebraConfigRecord;
  queue: PrintQueueItem[];
  bridgeOnline: boolean;
  pinging: boolean;
  draftTarget: ZebraDraftTarget | null;
  onClose: () => void;
  onSaveConfig: (patch: {
    bridgeUrl?: string;
    dpi?: ZebraDpi;
    labelPreset?: ZebraLabelPreset;
    darkness?: number;
    speed?: number;
    activeProfileId?: string;
  }) => Promise<boolean>;
  onPingBridge: (url?: string) => Promise<unknown>;
  onEnqueue: (input: {
    templateType: PrintTemplateType;
    targetId: string;
    title: string;
    zplPayload: string;
    copies: number;
    isRawCustom: boolean;
    sendImmediately?: boolean;
  }) => Promise<void>;
  onRetryJob: (id: string) => Promise<boolean>;
  onDeleteJob: (id: string) => Promise<void>;
  onClearQueue: () => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

const TEMPLATES: Array<{ id: PrintTemplateType; label: string }> = [
  { id: 'PALETA', label: 'Paleta' },
  { id: 'PACZKA', label: 'Paczka' },
  { id: 'T1_MRN', label: 'T1 / MRN' },
  { id: 'SZKODA_BLOKADA', label: 'Szkoda / Blokada' },
  { id: 'TESTOWA', label: 'Etykieta testowa' },
];

function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ZebraPanelModal(props: ZebraPanelModalProps) {
  const { open, config, queue, bridgeOnline, pinging, draftTarget, onClose } = props;
  const [templateType, setTemplateType] = useState<PrintTemplateType>('PALETA');
  const [code, setCode] = useState('PAL-001');
  const [kurier, setKurier] = useState('Gate CFS');
  const [sektor, setSektor] = useState('PATON');
  const [colli, setColli] = useState('1');
  const [weightText, setWeightText] = useState('—');
  const [uwagi, setUwagi] = useState('Brak uwag');
  const [copies, setCopies] = useState(1);
  const [splitSeries, setSplitSeries] = useState(false);
  const [seriesTotal, setSeriesTotal] = useState(2);
  const [blocks, setBlocks] = useState<LabelBlock[]>(() =>
    getBuiltInPresetBlocks('PALETA', config.labelPreset),
  );
  const [designerOpen, setDesignerOpen] = useState(false);
  const [isRawCustom, setIsRawCustom] = useState(false);
  const [rawZpl, setRawZpl] = useState('');
  const [rawConfirmed, setRawConfirmed] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  useEffect(() => {
    if (!draftTarget) return;
    setTemplateType(draftTarget.templateType);
    setCode(draftTarget.code);
    setKurier(draftTarget.title);
    setSektor(draftTarget.subtitle ?? 'BRAK');
    setUwagi(draftTarget.metaLine ?? 'Brak uwag');
    setWeightText(draftTarget.weightText ?? '—');
    setBlocks(getBuiltInPresetBlocks(draftTarget.templateType, config.labelPreset));
    setIsRawCustom(false);
    setRawConfirmed(false);
  }, [draftTarget, config.labelPreset]);

  const handleSelectPresetTemplate = (nextType: PrintTemplateType) => {
    setTemplateType(nextType);
    setBlocks(getBuiltInPresetBlocks(nextType, config.labelPreset));
    if (nextType === 'TESTOWA') {
      setCode('TEST-ZEBRA-001');
      setKurier('TEST ZEBRA');
      setSektor('PATON');
      setUwagi('Wydruk kontrolny 1D/QR');
    } else if (nextType === 'SZKODA_BLOKADA') {
      setUwagi('SZKODA / BLOKADA MAGAZYNOWA');
    }
    setIsRawCustom(false);
  };

  const tokenContext: LabelTokenContext = useMemo(
    () => ({
      awb: code,
      sektor,
      kurier,
      colli,
      waga: weightText,
      seria: splitSeries ? `1/${seriesTotal}` : '1/1',
      uwagi,
      data: new Date().toLocaleDateString('pl-PL'),
    }),
    [code, sektor, kurier, colli, weightText, splitSeries, seriesTotal, uwagi],
  );

  const compiled = useMemo(
    () =>
      compileBlocksToZpl({
        blocks,
        context: tokenContext,
        preset: config.labelPreset,
        dpi: config.dpi,
        darkness: config.darkness,
        speed: config.speed,
        copies: clampCopies(copies),
        splitSeries,
        seriesTotal,
      }),
    [blocks, tokenContext, config.labelPreset, config.dpi, config.darkness, config.speed, copies, splitSeries, seriesTotal],
  );

  const effectiveZpl = isRawCustom ? rawZpl : compiled.zpl;
  if (!open) return null;

  const canSubmit = isRawCustom
    ? rawConfirmed && rawZpl.trim().length > 0
    : compiled.ok && compiled.zpl.length > 0;

  const copyZpl = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      props.onToast('Skopiowano kod ZPL do schowka.', 'info');
    } catch {
      props.onToast('Nie udało się skopiować kodu ZPL.', 'warning');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B0E12] flex flex-col pt-safe pb-safe"
      role="dialog"
      aria-modal="true"
      aria-label="Panel drukarki Zebra ZPL II"
      data-hid-block="true"
    >
      <div className="h-[58px] px-3 flex items-center justify-between bg-[#0F1318] border-b border-[#26303D] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Printer className="w-5 h-5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold text-[#E3E8EF] truncate">Drukarka Zebra Pro (ZPL II)</h2>
            <p className="text-[12px] text-[#8896AA] truncate">
              {bridgeOnline ? 'Mostek LAN online' : 'Tryb offline / plik .zpl'} · {config.dpi} DPI
            </p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF] hover:bg-[#1B222C]" aria-label="Zamknij panel Zebra">
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-4">
        <PrinterProfilesCard
          config={config}
          bridgeOnline={bridgeOnline}
          pinging={pinging}
          onSaveConfig={props.onSaveConfig}
          onPingBridge={props.onPingBridge}
          onToast={props.onToast}
        />

        <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-[#E3E8EF]">Szablon i podgląd etykiety</h3>
            <button
              type="button"
              onClick={() => setDesignerOpen((v) => !v)}
              aria-expanded={designerOpen}
              className={`min-h-[36px] px-2.5 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 ${
                designerOpen ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]' : 'bg-[#1B222C] border-[#313E50] text-[#97A3B4]'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Kreator bloków</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSelectPresetTemplate(t.id)}
                className={`min-h-[38px] px-2.5 rounded-lg text-[12px] font-semibold border ${
                  templateType === t.id ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]' : 'bg-[#0F1318] border-[#26303D] text-[#97A3B4]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] text-[#8896AA] block mb-1">Kod AWB / Paleta</label>
              <input value={code} onChange={(e) => setCode(e.target.value)} className="w-full min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] font-mono" />
            </div>
            <div>
              <label className="text-[11px] text-[#8896AA] block mb-1">Kopie (max {MAX_ZEBRA_BATCH_LABELS} łącznie)</label>
              <input type="number" min={1} max={50} value={copies} onChange={(e) => setCopies(clampCopies(Number(e.target.value)))} className="w-full min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] tabular-nums" />
            </div>
            <input value={kurier} onChange={(e) => setKurier(e.target.value)} placeholder="Przewoźnik / dostawa" className="min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF]" />
            <input value={sektor} onChange={(e) => setSektor(e.target.value)} placeholder="Sektor / Rampa" className="min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF]" />
            <input value={colli} onChange={(e) => setColli(e.target.value)} placeholder="Colli" className="min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF]" />
            <input value={weightText} onChange={(e) => setWeightText(e.target.value)} placeholder="Waga (np. 12 kg lub —)" className="min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF]" />
          </div>
          <input value={uwagi} onChange={(e) => setUwagi(e.target.value)} placeholder="Uwagi na etykiecie" className="w-full min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF]" />

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0F1318] border border-[#26303D] px-3 py-2">
            <label className="flex items-center gap-2 text-[12px] text-[#E3E8EF] cursor-pointer">
              <input
                type="checkbox"
                checked={splitSeries}
                onChange={(e) => {
                  const next = e.target.checked;
                  setSplitSeries(next);
                  const parsedColli = Math.trunc(Number(colli.trim()));
                  if (next && Number.isFinite(parsedColli) && parsedColli >= 2 && parsedColli <= 50) {
                    setSeriesTotal(parsedColli);
                  }
                }}
                className="w-4 h-4 accent-[#6B9EC8]"
              />
              <Layers className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
              <span>Drukuj pod-paczki osobno (1/N..N/N)</span>
            </label>
            {splitSeries && (
              <label className="flex items-center gap-1.5 text-[12px] text-[#8896AA]">
                <span>N:</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={seriesTotal}
                  onChange={(e) => setSeriesTotal(Math.max(1, Math.min(50, Math.trunc(Number(e.target.value) || 1))))}
                  className="w-16 min-h-[34px] px-2 rounded bg-[#141920] border border-[#313E50] text-[#E3E8EF] font-mono tabular-nums"
                />
              </label>
            )}
          </div>

          {designerOpen && (
            <LabelTemplateBuilder
              blocks={blocks}
              preset={config.labelPreset}
              dpi={config.dpi}
              onChangeBlocks={setBlocks}
              onLoadTemplate={(tpl) => {
                setBlocks(tpl.blocks);
                void props.onSaveConfig({ labelPreset: tpl.preset, dpi: tpl.dpi });
                props.onToast(`Załadowano szablon: ${tpl.name}`, 'info');
              }}
              onToast={props.onToast}
            />
          )}

          <LabelPreviewCanvas
            preset={config.labelPreset}
            blocks={blocks}
            context={tokenContext}
            compileError={compiled.ok ? undefined : compiled.error}
          />

          <label className="flex items-center gap-2 text-[12px] text-[#97A3B4] min-h-[36px] cursor-pointer">
            <input
              type="checkbox"
              checked={isRawCustom}
              onChange={(e) => {
                const next = e.target.checked;
                setIsRawCustom(next);
                if (next && !rawZpl) setRawZpl(compiled.zpl);
                setRawConfirmed(false);
              }}
              className="w-4 h-4 accent-[#6B9EC8]"
            />
            <span>Edytuj surowy ZPL (zaawansowane)</span>
          </label>

          <textarea
            data-raw-zpl-editor="true"
            value={effectiveZpl}
            readOnly={!isRawCustom}
            onChange={(e) => setRawZpl(e.target.value)}
            rows={5}
            className="w-full p-2.5 rounded-lg bg-[#0B0E12] border border-[#26303D] font-mono text-[12px] text-[#97A3B4] leading-snug"
          />

          {isRawCustom && (
            <label className="flex items-start gap-2 rounded-lg bg-[#D6983A]/10 border border-[#D6983A]/40 p-2.5 text-[12px] text-[#D6983A] cursor-pointer">
              <input type="checkbox" checked={rawConfirmed} onChange={(e) => setRawConfirmed(e.target.checked)} className="w-4 h-4 mt-0.5 accent-[#D6983A]" />
              <span>Potwierdzam, że ręczny ZPL jest poprawny i nie zawiera niebezpiecznych komend drukarki.</span>
            </label>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={!canSubmit} onClick={() => void copyZpl(effectiveZpl)} className="min-h-[42px] rounded-lg bg-[#1B222C] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5 disabled:opacity-45">
              <Copy className="w-4 h-4" aria-hidden="true" />
              <span>Kopiuj ZPL</span>
            </button>
            <button type="button" disabled={!canSubmit} onClick={() => downloadTextFile(`${code || 'etykieta'}.zpl`, effectiveZpl)} className="min-h-[42px] rounded-lg bg-[#1B222C] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5 disabled:opacity-45">
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Pobierz .zpl</span>
            </button>
          </div>

          <button
            type="button"
            disabled={!canSubmit}
            onClick={() =>
              void props.onEnqueue({
                templateType,
                targetId: draftTarget?.targetId ?? code,
                title: `${kurier || templateType} · ${code}`,
                zplPayload: effectiveZpl,
                copies: compiled.labelCount,
                isRawCustom,
                sendImmediately: Boolean(config.bridgeUrl),
              })
            }
            className="w-full min-h-[46px] rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[14px] font-bold flex items-center justify-center gap-2 disabled:opacity-45"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span>{config.bridgeUrl ? `Wyślij do Zebry (${compiled.labelCount} et.)` : `Zapisz w kolejce (${compiled.labelCount} et.)`}</span>
          </button>
        </section>

        <ZebraQueueSection
          queue={queue}
          onRetryJob={props.onRetryJob}
          onDeleteJob={props.onDeleteJob}
          onRequestClear={() => setConfirmClearOpen(true)}
          onDownloadZpl={downloadTextFile}
          onCopyZpl={copyZpl}
        />
      </div>

      <ConfirmDialog
        open={confirmClearOpen}
        title="Wyczyścić kolejkę wydruku?"
        description="Wszystkie oczekujące i błędne zadania ZPL zostaną usunięte z pamięci tego urządzenia."
        confirmLabel="Wyczyść"
        destructive
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          setConfirmClearOpen(false);
          void props.onClearQueue();
        }}
      />
    </div>
  );
}

import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from 'lucide-react';
import {
  deleteZebraTemplate,
  listZebraTemplates,
  saveZebraTemplate,
} from '../../db/kapiDb';
import type {
  BarcodeSymbology,
  LabelBlock,
  LabelBlockKind,
  ZebraDpi,
  ZebraLabelPreset,
  ZebraLabelTemplate,
} from '../../types/gate';
import { SYMBOLOGY_LABELS } from './barcodeValidator';
import { LABEL_TOKENS } from './zplBlockRenderer';

interface LabelTemplateBuilderProps {
  blocks: LabelBlock[];
  preset: ZebraLabelPreset;
  dpi: ZebraDpi;
  onChangeBlocks: (next: LabelBlock[]) => void;
  onLoadTemplate: (tpl: ZebraLabelTemplate) => void;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

const SYMBOLOGIES: BarcodeSymbology[] = [
  'code128',
  'code39',
  'ean13',
  'itf14',
  'qrcode',
  'datamatrix',
  'pdf417',
];

const BLOCK_LABELS: Record<LabelBlockKind, string> = {
  header: 'Nagłówek',
  text: 'Tekst',
  keyValue: 'Klucz: Wartość',
  divider: 'Linia',
  barcode: 'Kod kreskowy',
};

export function LabelTemplateBuilder({
  blocks,
  preset,
  dpi,
  onChangeBlocks,
  onLoadTemplate,
  onToast,
}: LabelTemplateBuilderProps) {
  const [savedTemplates, setSavedTemplates] = useState<ZebraLabelTemplate[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);

  const reloadTemplates = async () => {
    setSavedTemplates(await listZebraTemplates());
  };

  useEffect(() => {
    void reloadTemplates();
  }, []);

  const addBlock = (kind: LabelBlockKind) => {
    const id = `blk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const yMm = Math.min(preset === '50x30' ? 24 : 135, 8 + blocks.length * 10);
    const nextBlock: LabelBlock =
      kind === 'divider'
        ? { id, kind, xMm: 4, yMm, widthMm: preset === '50x30' ? 42 : 90 }
        : kind === 'barcode'
          ? { id, kind, xMm: 4, yMm, text: '{{AWB}}', symbology: 'code128', heightMm: 16, moduleWidth: 3 }
          : kind === 'keyValue'
            ? { id, kind, xMm: 4, yMm, label: 'Sektor', text: '{{SEKTOR}}', fontPt: 11 }
            : { id, kind, xMm: 4, yMm, text: kind === 'header' ? 'KAPIKLUSKA WMS' : '{{UWAGI}}', fontPt: kind === 'header' ? 14 : 10 };
    onChangeBlocks([...blocks, nextBlock]);
    setFocusedBlockId(id);
  };

  const updateBlock = (id: string, patch: Partial<LabelBlock>) => {
    onChangeBlocks(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const moveBlock = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= blocks.length) return;
    const copy = [...blocks];
    const [item] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, item);
    onChangeBlocks(copy);
  };

  const removeBlock = (id: string) => {
    onChangeBlocks(blocks.filter((b) => b.id !== id));
  };

  const insertToken = (token: string) => {
    const target = blocks.find((b) => b.id === focusedBlockId) ?? blocks.find((b) => b.kind !== 'divider');
    if (!target) return;
    updateBlock(target.id, { text: `${target.text ?? ''}${target.text ? ' ' : ''}${token}` });
  };

  const handleSaveTemplate = async () => {
    const name = templateName.trim();
    if (!name) {
      onToast('Podaj nazwę szablonu przed zapisem.', 'warning');
      return;
    }
    const res = await saveZebraTemplate({
      id: `zt-${Date.now()}`,
      name,
      preset,
      dpi,
      blocks,
      updatedAt: Date.now(),
    });
    if (!res.ok) {
      onToast(res.error, 'danger');
      return;
    }
    setTemplateName('');
    await reloadTemplates();
    onToast(`Zapisano szablon: ${name}`, 'info');
  };

  return (
    <div className="space-y-3 rounded-xl bg-[#0F1318] border border-[#26303D] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-[#E3E8EF]">Kreator bloków etykiety</span>
        <div className="flex flex-wrap gap-1">
          {(['header', 'text', 'keyValue', 'barcode', 'divider'] as LabelBlockKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => addBlock(k)}
              className="min-h-[32px] px-2 rounded-lg bg-[#1B222C] border border-[#313E50] text-[11px] font-semibold text-[#6B9EC8] flex items-center gap-1"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              <span>{BLOCK_LABELS[k]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-1">
        {LABEL_TOKENS.map((tok) => (
          <button
            key={tok}
            type="button"
            onClick={() => insertToken(tok)}
            className="min-h-[28px] px-2 rounded bg-[#141920] border border-[#26303D] font-mono text-[10px] text-[#97A3B4] hover:border-[#6B9EC8] hover:text-[#E3E8EF]"
          >
            {tok}
          </button>
        ))}
      </div>

      <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
        {blocks.map((b, idx) => (
          <div
            key={b.id}
            onFocus={() => setFocusedBlockId(b.id)}
            className="rounded-lg bg-[#141920] border border-[#26303D] p-2 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#6B9EC8]">{BLOCK_LABELS[b.kind]}</span>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => moveBlock(idx, -1)} disabled={idx === 0} className="p-1 text-[#8896AA] disabled:opacity-30" aria-label="Przesuń wyżej">
                  <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => moveBlock(idx, 1)} disabled={idx === blocks.length - 1} className="p-1 text-[#8896AA] disabled:opacity-30" aria-label="Przesuń niżej">
                  <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => removeBlock(b.id)} className="p-1 text-[#E06C6C]" aria-label="Usuń blok">
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {b.kind === 'keyValue' && (
              <input
                value={b.label ?? ''}
                onChange={(e) => updateBlock(b.id, { label: e.target.value })}
                placeholder="Etykieta (np. Sektor)"
                className="w-full min-h-[34px] px-2 rounded bg-[#0B0E12] border border-[#313E50] text-[12px] text-[#E3E8EF]"
              />
            )}

            {b.kind !== 'divider' && (
              <input
                value={b.text ?? ''}
                onChange={(e) => updateBlock(b.id, { text: e.target.value })}
                placeholder="Treść lub {{AWB}}"
                className="w-full min-h-[34px] px-2 rounded bg-[#0B0E12] border border-[#313E50] font-mono text-[12px] text-[#E3E8EF]"
              />
            )}

            <div className="grid grid-cols-3 gap-1.5 text-[11px]">
              <label className="flex items-center gap-1 text-[#8896AA]">
                X:
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={b.xMm}
                  onChange={(e) => updateBlock(b.id, { xMm: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full min-h-[30px] px-1.5 rounded bg-[#0B0E12] border border-[#313E50] text-[#E3E8EF] tabular-nums"
                />
              </label>
              <label className="flex items-center gap-1 text-[#8896AA]">
                Y:
                <input
                  type="number"
                  min={0}
                  max={150}
                  value={b.yMm}
                  onChange={(e) => updateBlock(b.id, { yMm: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full min-h-[30px] px-1.5 rounded bg-[#0B0E12] border border-[#313E50] text-[#E3E8EF] tabular-nums"
                />
              </label>
              {b.kind === 'barcode' ? (
                <select
                  value={b.symbology ?? 'code128'}
                  onChange={(e) => updateBlock(b.id, { symbology: e.target.value as BarcodeSymbology })}
                  className="min-h-[30px] px-1.5 rounded bg-[#0B0E12] border border-[#313E50] text-[#E3E8EF]"
                >
                  {SYMBOLOGIES.map((sym) => (
                    <option key={sym} value={sym}>{SYMBOLOGY_LABELS[sym]}</option>
                  ))}
                </select>
              ) : (
                <label className="flex items-center gap-1 text-[#8896AA]">
                  {b.kind === 'divider' ? 'Szer:' : 'Rozm:'}
                  <input
                    type="number"
                    min={6}
                    max={95}
                    value={b.kind === 'divider' ? (b.widthMm ?? 90) : (b.fontPt ?? 11)}
                    onChange={(e) => {
                      const val = Math.max(6, Number(e.target.value) || 10);
                      updateBlock(b.id, b.kind === 'divider' ? { widthMm: val } : { fontPt: val });
                    }}
                    className="w-full min-h-[30px] px-1.5 rounded bg-[#0B0E12] border border-[#313E50] text-[#E3E8EF] tabular-nums"
                  />
                </label>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="flex gap-2 pt-1 border-t border-[#26303D]">
        <input
          value={templateName}
          onChange={(e) => setTemplateName(e.target.value)}
          placeholder="Nazwa własnego szablonu…"
          className="flex-1 min-w-0 min-h-[38px] px-2.5 rounded-lg bg-[#141920] border border-[#313E50] text-[12px] text-[#E3E8EF]"
        />
        <button
          type="button"
          onClick={() => void handleSaveTemplate()}
          className="min-h-[38px] px-3 rounded-lg bg-[#1B222C] border border-[#6B9EC8]/60 text-[12px] font-semibold text-[#6B9EC8] flex items-center gap-1 shrink-0"
        >
          <Save className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Zapisz</span>
        </button>
      </div>

      {savedTemplates.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {savedTemplates.map((tpl) => (
            <div key={tpl.id} className="inline-flex items-center rounded-lg bg-[#141920] border border-[#26303D] overflow-hidden">
              <button
                type="button"
                onClick={() => onLoadTemplate(tpl)}
                className="min-h-[32px] px-2.5 text-[11px] font-semibold text-[#E3E8EF] hover:bg-[#1B222C]"
              >
                {tpl.name}
              </button>
              <button
                type="button"
                onClick={() => void deleteZebraTemplate(tpl.id).then(reloadTemplates)}
                aria-label={`Usuń szablon ${tpl.name}`}
                className="min-h-[32px] px-1.5 text-[#8896AA] hover:text-[#E06C6C]"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

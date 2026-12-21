import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { BarcodeSymbology, LabelBlock, ZebraLabelPreset } from '../../types/gate';
import { renderBarcodeCanvas } from '../../utils/barcodeRender';
import { SYMBOLOGY_LABELS } from './barcodeValidator';
import {
  getPresetDimensionsMm,
  substituteRawText,
  type LabelTokenContext,
} from './zplBlockRenderer';

interface BarcodeBlockCanvasProps {
  value: string;
  symbology: BarcodeSymbology;
  compact: boolean;
}

function BarcodeBlockCanvas({ value, symbology, compact }: BarcodeBlockCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const canvas = canvasRef.current;
    if (!canvas) return;
    void renderBarcodeCanvas(canvas, value, symbology).then((res) => {
      if (!active) return;
      setErr(res.ok ? null : res.error);
    });
    return () => {
      active = false;
    };
  }, [value, symbology]);

  if (err) {
    return (
      <div className="rounded border border-[#E06C6C] bg-[#FFF5F5] px-1.5 py-1 text-[10px] font-semibold text-[#B91C1C]">
        {SYMBOLOGY_LABELS[symbology]}: {err}
      </div>
    );
  }

  const is2D = symbology === 'qrcode' || symbology === 'datamatrix';
  return (
    <canvas
      ref={canvasRef}
      className={
        is2D
          ? compact
            ? 'h-12 w-12 object-contain bg-white'
            : 'h-16 w-16 object-contain bg-white'
          : compact
            ? 'max-h-10 max-w-full object-contain bg-white'
            : 'max-h-16 max-w-full object-contain bg-white'
      }
      aria-label={`Podgląd ${SYMBOLOGY_LABELS[symbology]} dla ${value}`}
    />
  );
}

interface LabelPreviewCanvasProps {
  preset: ZebraLabelPreset;
  blocks: readonly LabelBlock[];
  context: LabelTokenContext;
  compileError?: string;
}

export function LabelPreviewCanvas({
  preset,
  blocks,
  context,
  compileError,
}: LabelPreviewCanvasProps) {
  const dims = getPresetDimensionsMm(preset);
  const compact = preset === '50x30';
  const ratioStyle = { aspectRatio: `${dims.widthMm} / ${dims.heightMm}` };

  return (
    <div className="space-y-2">
      {compileError && (
        <div className="rounded-lg bg-[#E06C6C]/15 border border-[#E06C6C]/50 px-3 py-2 text-[12px] text-[#E06C6C] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{compileError}</span>
        </div>
      )}

      {/* Biała powierzchnia wyłącznie na papierowy podgląd etykiety Zebra */}
      <div
        className="w-full max-w-[300px] mx-auto rounded-lg bg-white text-[#0B0E12] border border-[#313E50] p-3 shadow-inner overflow-hidden flex flex-col justify-between gap-1.5"
        style={ratioStyle}
        aria-label={`Podgląd etykiety Zebra ${preset} mm`}
      >
        <div className="space-y-1.5 min-w-0">
          {blocks.map((block) => {
            if (block.kind === 'divider') {
              return <hr key={block.id} className="border-t border-[#0B0E12]/80 my-1" />;
            }
            if (block.kind === 'header') {
              const txt = substituteRawText(block.text ?? '', context);
              return (
                <div
                  key={block.id}
                  className={`${compact ? 'text-[11px]' : 'text-[13px]'} font-bold uppercase tracking-tight leading-tight text-[#0B0E12] break-words`}
                >
                  {txt || 'NAGŁÓWEK'}
                </div>
              );
            }
            if (block.kind === 'text') {
              const txt = substituteRawText(block.text ?? '', context);
              return (
                <div
                  key={block.id}
                  className={`${compact ? 'text-[10px]' : 'text-[11px]'} text-[#1E293B] leading-tight break-words`}
                >
                  {txt}
                </div>
              );
            }
            if (block.kind === 'keyValue') {
              const val = substituteRawText(block.text ?? '', context) || '—';
              return (
                <div
                  key={block.id}
                  className={`${compact ? 'text-[10px]' : 'text-[11px]'} text-[#0B0E12] leading-tight break-words`}
                >
                  {block.label ? <strong>{block.label}: </strong> : null}
                  <span>{val}</span>
                </div>
              );
            }
            const rawVal = substituteRawText(block.text ?? '{{AWB}}', context);
            return (
              <div key={block.id} className="pt-0.5 flex items-center justify-start">
                <BarcodeBlockCanvas
                  value={rawVal}
                  symbology={block.symbology ?? 'code128'}
                  compact={compact}
                />
              </div>
            );
          })}
        </div>
        <div className="text-[9px] font-mono text-[#475569] border-t border-dashed border-[#CBD5E1] pt-1 flex justify-between">
          <span>{dims.widthMm}×{dims.heightMm} mm</span>
          <span>{context.seria || '1/1'}</span>
        </div>
      </div>
    </div>
  );
}

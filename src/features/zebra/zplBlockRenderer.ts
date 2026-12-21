import type {
  LabelBlock,
  PrintTemplateType,
  ZebraDpi,
  ZebraLabelPreset,
} from '../../types/gate';
import { validateBarcodePayload } from './barcodeValidator';
import { sanitizeZplText } from './zplGenerator';

export const MAX_ZEBRA_BATCH_LABELS = 50;

export const LABEL_TOKENS = [
  '{{AWB}}',
  '{{SEKTOR}}',
  '{{KURIER}}',
  '{{COLLI}}',
  '{{WAGA}}',
  '{{SERIA}}',
  '{{UWAGI}}',
  '{{DATA}}',
  '{{SECTOR}}',
  '{{CARRIER}}',
  '{{WEIGHT}}',
  '{{NOTE}}',
  '{{LOCATION}}',
  '{{REF}}',
  '{{FLAGS}}',
  '{{TIME}}',
  '{{HEADER}}',
  '{{OPERATOR}}',
  '{{SEQ}}',
] as const;

export const APK_BARCODE_PRESETS = [
  '{{AWB}}',
  '{{CARRIER}}|{{AWB}}|{{SECTOR}}',
  'WMS|{{AWB}}|{{SECTOR}}|{{COLLI}}|{{WEIGHT}}',
  '{{AWB}}-{{SEQ}}',
] as const;

export interface LabelTokenContext {
  awb: string;
  sektor: string;
  kurier: string;
  colli: string;
  waga: string;
  seria: string;
  uwagi: string;
  data: string;
  location?: string;
  ref?: string;
  flags?: string;
  time?: string;
  header?: string;
  operator?: string;
  seq?: string;
}

export function formatSeriesSeq(baseValue: number, index: number, step = 1, padWidth = 1): string {
  const safePad = Math.min(10, Math.max(1, Math.round(padWidth)));
  const safeStep = Number.isFinite(step) ? Math.trunc(step) : 1;
  const val = Math.max(0, Math.trunc(baseValue) + index * safeStep);
  return String(val).padStart(safePad, '0');
}

export interface CompileBlocksOptions {
  blocks: readonly LabelBlock[];
  context: LabelTokenContext;
  preset: ZebraLabelPreset;
  dpi: ZebraDpi;
  darkness?: number;
  speed?: number;
  copies?: number;
  splitSeries?: boolean;
  seriesTotal?: number;
}

export interface CompileBlocksResult {
  ok: boolean;
  zpl: string;
  labelCount: number;
  error?: string;
}

export function getPresetDimensionsMm(preset: ZebraLabelPreset): { widthMm: number; heightMm: number } {
  if (preset === '50x30') return { widthMm: 50, heightMm: 30 };
  if (preset === '100x100') return { widthMm: 100, heightMm: 100 };
  return { widthMm: 100, heightMm: 150 };
}

export function mmToDpiDots(mm: number, dpi: ZebraDpi): number {
  const dotsPerMm = dpi === 600 ? 23.622 : dpi === 300 ? 11.811 : 8;
  return Math.max(0, Math.round(mm * dotsPerMm));
}

export function clampDarkness(val: number | undefined): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 18;
  return Math.min(30, Math.max(0, Math.round(val)));
}

export function clampSpeed(val: number | undefined): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 4;
  return Math.min(14, Math.max(2, Math.round(val)));
}

export function substituteRawText(templateText: string, ctx: LabelTokenContext): string {
  return templateText
    .replace(/\{\{AWB\}\}/g, ctx.awb)
    .replace(/\{\{SEKTOR\}\}/g, ctx.sektor)
    .replace(/\{\{SECTOR\}\}/g, ctx.sektor)
    .replace(/\{\{KURIER\}\}/g, ctx.kurier)
    .replace(/\{\{CARRIER\}\}/g, ctx.kurier)
    .replace(/\{\{COLLI\}\}/g, ctx.colli)
    .replace(/\{\{WAGA\}\}/g, ctx.waga)
    .replace(/\{\{WEIGHT\}\}/g, ctx.waga)
    .replace(/\{\{SERIA\}\}/g, ctx.seria)
    .replace(/\{\{SEQ\}\}/g, ctx.seq ?? ctx.seria)
    .replace(/\{\{UWAGI\}\}/g, ctx.uwagi)
    .replace(/\{\{NOTE\}\}/g, ctx.uwagi)
    .replace(/\{\{DATA\}\}/g, ctx.data)
    .replace(/\{\{TIME\}\}/g, ctx.time ?? ctx.data)
    .replace(/\{\{LOCATION\}\}/g, ctx.location ?? ctx.sektor)
    .replace(/\{\{REF\}\}/g, ctx.ref ?? '')
    .replace(/\{\{FLAGS\}\}/g, ctx.flags ?? '')
    .replace(/\{\{HEADER\}\}/g, ctx.header ?? '')
    .replace(/\{\{OPERATOR\}\}/g, ctx.operator ?? '');
}

/**
 * Podstawia tokeny {{...}} i DOPIERO POTEM sanityzuje cały tekst pod ZPL (^CI28),
 * aby wartości w polach (np. ^XZ^XA) nigdy nie wstrzyknęły komend drukarki.
 */
export function substituteAndSanitizeZpl(
  templateText: string,
  ctx: LabelTokenContext,
  maxLen = 80,
): string {
  return sanitizeZplText(substituteRawText(templateText, ctx), maxLen);
}

export function getBuiltInPresetBlocks(
  templateType: PrintTemplateType,
  preset: ZebraLabelPreset,
): LabelBlock[] {
  const isSmall = preset === '50x30';
  const w = isSmall ? 44 : 90;
  const x = isSmall ? 3 : 5;
  const headerText =
    templateType === 'SZKODA_BLOKADA'
      ? 'SZKODA / BLOKADA · {{KURIER}}'
      : templateType === 'TESTOWA'
        ? 'ETYKIETA TESTOWA · KAPIKLUSKA'
        : templateType === 'T1_MRN'
          ? 'T1 / MRN · {{KURIER}}'
          : templateType === 'PACZKA'
            ? 'PACZKA · {{KURIER}} ({{SERIA}})'
            : 'PALETA CFS · {{KURIER}}';

  if (isSmall) {
    return [
      { id: 'b-hdr', kind: 'header', xMm: x, yMm: 2, text: headerText, fontPt: 9 },
      { id: 'b-div', kind: 'divider', xMm: x, yMm: 7, widthMm: w },
      { id: 'b-bar', kind: 'barcode', xMm: x, yMm: 9, text: '{{AWB}}', symbology: 'code128', heightMm: 10, moduleWidth: 2 },
      { id: 'b-kv', kind: 'keyValue', xMm: x, yMm: 23, label: 'Sektor', text: '{{SEKTOR}} · {{WAGA}}', fontPt: 8 },
    ];
  }

  return [
    { id: 'b-hdr', kind: 'header', xMm: x, yMm: 5, text: headerText, fontPt: 15 },
    { id: 'b-sub', kind: 'text', xMm: x, yMm: 13, text: 'Sektor: {{SEKTOR}}   Colli: {{COLLI}} ({{SERIA}})', fontPt: 11 },
    { id: 'b-div1', kind: 'divider', xMm: x, yMm: 20, widthMm: w },
    { id: 'b-bar', kind: 'barcode', xMm: x, yMm: 24, text: '{{AWB}}', symbology: 'code128', heightMm: 22, moduleWidth: 3 },
    { id: 'b-kv1', kind: 'keyValue', xMm: x, yMm: 54, label: 'Waga', text: '{{WAGA}}', fontPt: 11 },
    { id: 'b-kv2', kind: 'keyValue', xMm: x, yMm: 62, label: 'Uwagi', text: '{{UWAGI}}', fontPt: 10 },
    { id: 'b-2d', kind: 'barcode', xMm: 64, yMm: 54, text: '{{AWB}}', symbology: 'qrcode', heightMm: 22, moduleWidth: 3 },
    { id: 'b-foot', kind: 'text', xMm: x, yMm: preset === '100x100' ? 91 : 138, text: 'KapiKluska WMS · {{DATA}}', fontPt: 9 },
  ];
}

function compileSingleLabel(
  blocks: readonly LabelBlock[],
  ctx: LabelTokenContext,
  preset: ZebraLabelPreset,
  dpi: ZebraDpi,
  darkness: number,
  speed: number,
  copiesPerLabel: number,
): { ok: true; zpl: string } | { ok: false; error: string } {
  const dims = getPresetDimensionsMm(preset);
  const pw = mmToDpiDots(dims.widthMm, dpi);
  const ll = mmToDpiDots(dims.heightMm, dpi);
  const scaleFactor = dpi / 203;
  const byMod = Math.max(1, Math.round(3 * scaleFactor));

  const lines: string[] = [
    '^XA',
    '^CI28',
    `~SD${darkness}`,
    `^PR${speed}`,
    `^PW${pw}`,
    `^LL${ll}`,
    '^LH0,0',
  ];

  for (const b of blocks) {
    const xDots = mmToDpiDots(b.xMm, dpi);
    const yDots = mmToDpiDots(b.yMm, dpi);
    const fontDots = Math.max(12, Math.round((b.fontPt ?? 11) * 2.5 * scaleFactor));

    if (b.kind === 'divider') {
      const widthDots = Math.max(20, mmToDpiDots(b.widthMm ?? dims.widthMm - 10, dpi));
      const thickDots = Math.max(2, Math.round(3 * scaleFactor));
      lines.push(`^FO${xDots},${yDots}^GB${widthDots},${thickDots},${thickDots}^FS`);
      continue;
    }

    if (b.kind === 'header' || b.kind === 'text') {
      const txt = substituteAndSanitizeZpl(b.text ?? '', ctx, 96);
      if (!txt) continue;
      lines.push(`^FO${xDots},${yDots}^A0N,${fontDots},${fontDots}^FD${txt}^FS`);
      continue;
    }

    if (b.kind === 'keyValue') {
      const key = substituteAndSanitizeZpl(b.label ?? '', ctx, 24);
      const val = substituteAndSanitizeZpl(b.text ?? '', ctx, 72) || '—';
      const combined = key ? `${key}: ${val}` : val;
      lines.push(`^FO${xDots},${yDots}^A0N,${fontDots},${fontDots}^FD${combined}^FS`);
      continue;
    }

    if (b.kind === 'barcode') {
      const sym = b.symbology ?? 'code128';
      const rawPayload = substituteRawText(b.text ?? '{{AWB}}', ctx);
      const checked = validateBarcodePayload(sym, rawPayload);
      if (!checked.ok) {
        return { ok: false, error: checked.error ?? 'Nieprawidłowy kod kreskowy.' };
      }

      const hDots = Math.max(24, mmToDpiDots(b.heightMm ?? 18, dpi));
      const modDots = Math.max(1, Math.round((b.moduleWidth ?? 3) * scaleFactor));
      if (sym === 'code128') {
        lines.push(`^BY${modDots},3,${hDots}`);
        lines.push(`^FO${xDots},${yDots}^BCN,${hDots},Y,N,N^FD${checked.sanitized}^FS`);
      } else if (sym === 'code39') {
        lines.push(`^BY${modDots},3,${hDots}`);
        lines.push(`^FO${xDots},${yDots}^B3N,N,${hDots},Y,N^FD${checked.sanitized}^FS`);
      } else if (sym === 'ean13') {
        lines.push(`^BY${modDots},3,${hDots}`);
        lines.push(`^FO${xDots},${yDots}^BEN,${hDots},Y,N^FD${checked.sanitized}^FS`);
      } else if (sym === 'itf14') {
        lines.push(`^BY${modDots},3,${hDots}`);
        lines.push(`^FO${xDots},${yDots}^B2N,${hDots},Y,N,N^FD${checked.sanitized}^FS`);
      } else if (sym === 'qrcode') {
        const mag = Math.min(10, Math.max(2, Math.round((b.moduleWidth ?? 4) * scaleFactor)));
        lines.push(`^FO${xDots},${yDots}^BQN,2,${mag}^FDLA,${checked.sanitized}^FS`);
      } else if (sym === 'datamatrix') {
        const dmScale = Math.min(12, Math.max(2, Math.round((b.moduleWidth ?? 4) * scaleFactor)));
        lines.push(`^FO${xDots},${yDots}^BXN,${dmScale},200^FD${checked.sanitized}^FS`);
      } else if (sym === 'pdf417') {
        const rowH = Math.max(4, Math.round(6 * scaleFactor));
        lines.push(`^BY${Math.min(4, byMod)},3`);
        lines.push(`^FO${xDots},${yDots}^B7N,${rowH},3,4,10,N^FD${checked.sanitized}^FS`);
      }
    }
  }

  lines.push(`^PQ${copiesPerLabel},0,1,Y`);
  lines.push('^XZ');
  return { ok: true, zpl: lines.join('\n') };
}

export function compileBlocksToZpl(opts: CompileBlocksOptions): CompileBlocksResult {
  const darkness = clampDarkness(opts.darkness);
  const speed = clampSpeed(opts.speed);
  const copies = Math.max(1, Math.trunc(opts.copies ?? 1));
  const seriesTotal = opts.splitSeries ? Math.max(1, Math.trunc(opts.seriesTotal ?? 1)) : 1;
  const totalLabels = seriesTotal * copies;

  if (totalLabels > MAX_ZEBRA_BATCH_LABELS) {
    return {
      ok: false,
      zpl: '',
      labelCount: totalLabels,
      error: `Limit druku seryjnego to ${MAX_ZEBRA_BATCH_LABELS} etykiet na jedno zadanie (teraz: ${seriesTotal} × ${copies} = ${totalLabels}).`,
    };
  }

  const payloads: string[] = [];
  for (let i = 1; i <= seriesTotal; i++) {
    const labelCtx: LabelTokenContext = opts.splitSeries
      ? { ...opts.context, seria: `${i}/${seriesTotal}` }
      : opts.context;
    const single = compileSingleLabel(
      opts.blocks,
      labelCtx,
      opts.preset,
      opts.dpi,
      darkness,
      speed,
      copies,
    );
    if (!single.ok) {
      return { ok: false, zpl: '', labelCount: totalLabels, error: single.error };
    }
    payloads.push(single.zpl);
  }

  return { ok: true, zpl: payloads.join('\n'), labelCount: totalLabels };
}

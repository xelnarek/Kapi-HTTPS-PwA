import type { PrintTemplateType, ZebraDpi, ZebraLabelPreset } from '../../types/gate';

export interface ZplLabelInput {
  templateType: PrintTemplateType;
  code: string;
  title: string;
  subtitle?: string;
  metaLine?: string;
  weightText?: string;
  footerLine?: string;
  dpi: ZebraDpi;
  preset: ZebraLabelPreset;
  copies: number;
}

const MAX_TEXT_LEN = 64;
const MAX_CODE_LEN = 48;

/**
 * Usuwa znaki sterujące ZPL (^, ~, CR, LF, 0x00–0x1F, 0x7F) oraz przycina długość.
 * Zachowuje polskie znaki UTF-8 do użycia w polach tekstowych pod ^CI28 oraz kodach QR (^BQ).
 */
export function sanitizeZplText(input: string, maxLen = MAX_TEXT_LEN): string {
  let out = '';
  for (let i = 0; i < input.length && out.length < maxLen; i++) {
    const ch = input[i];
    const code = input.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || ch === '^' || ch === '~') {
      continue;
    }
    out += ch;
  }
  return out.trim();
}

/**
 * Sanityzacja dla kodów 1D Code 128 (^BC): wyłącznie drukowalne ASCII 0x20–0x7E bez ^ i ~.
 */
export function sanitizeZplBarcodeAscii(input: string, maxLen = MAX_CODE_LEN): string {
  let out = '';
  for (let i = 0; i < input.length && out.length < maxLen; i++) {
    const ch = input[i];
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e && ch !== '^' && ch !== '~') {
      out += ch;
    }
  }
  return out.trim().toUpperCase();
}

export function clampCopies(copies: number): number {
  if (!Number.isFinite(copies)) return 1;
  return Math.min(50, Math.max(1, Math.trunc(copies)));
}

function mmToDots(mm: number, dpi: ZebraDpi): number {
  const dotsPerMm = dpi === 600 ? 23.622 : dpi === 300 ? 11.811 : 8;
  return Math.round(mm * dotsPerMm);
}

interface PresetLayout {
  widthMm: number;
  heightMm: number;
  byModule: number;
  pad: number;
  titleFont: number;
  bodyFont: number;
  metaFont: number;
  barcodeHeight: number;
  qrMag: number;
  dividerY: number;
  titleY: number;
  subY: number;
  barcodeY: number;
  bottomY: number;
  qrX: number;
  qrY: number;
  footerY: number;
  compact: boolean;
}

function getLayout(preset: ZebraLabelPreset, dpi: ZebraDpi): PresetLayout {
  const s = (n: number) => Math.round(n * (dpi / 203));
  if (preset === '50x30') {
    return {
      widthMm: 50,
      heightMm: 30,
      byModule: dpi === 600 ? 6 : dpi === 300 ? 3 : 2,
      pad: s(14),
      titleFont: s(22),
      bodyFont: s(18),
      metaFont: s(15),
      barcodeHeight: s(58),
      qrMag: dpi === 600 ? 8 : dpi === 300 ? 4 : 3,
      titleY: s(12),
      subY: s(38),
      dividerY: s(60),
      barcodeY: s(68),
      bottomY: s(156),
      qrX: s(295),
      qrY: s(120),
      footerY: s(195),
      compact: true,
    };
  }
  if (preset === '100x100') {
    return {
      widthMm: 100,
      heightMm: 100,
      byModule: dpi === 600 ? 9 : dpi === 300 ? 4 : 3,
      pad: s(32),
      titleFont: s(38),
      bodyFont: s(28),
      metaFont: s(22),
      barcodeHeight: s(130),
      qrMag: dpi === 600 ? 12 : dpi === 300 ? 7 : 5,
      titleY: s(28),
      subY: s(82),
      dividerY: s(130),
      barcodeY: s(158),
      bottomY: s(380),
      qrX: s(560),
      qrY: s(390),
      footerY: s(710),
      compact: false,
    };
  }
  // 100x150 mm
  return {
    widthMm: 100,
    heightMm: 150,
    byModule: dpi === 600 ? 9 : dpi === 300 ? 4 : 3,
    pad: s(36),
    titleFont: s(44),
    bodyFont: s(32),
    metaFont: s(24),
    barcodeHeight: s(160),
    qrMag: dpi === 600 ? 14 : dpi === 300 ? 9 : 6,
    titleY: s(36),
    subY: s(100),
    dividerY: s(160),
    barcodeY: s(205),
    bottomY: s(470),
    qrX: s(530),
    qrY: s(495),
    footerY: s(1100),
    compact: false,
  };
}

const TEMPLATE_HEADINGS: Record<PrintTemplateType, string> = {
  PACZKA: 'PACZKA',
  PALETA: 'PALETA CFS',
  T1_MRN: 'T1 / MRN',
  SZKODA_BLOKADA: 'SZKODA / BLOKADA',
  TESTOWA: 'ETYKIETA TESTOWA',
};

/**
 * Generator czystego ZPL II: zawsze ^CI28 (UTF-8 PL), ^PQ1..50, 3 osobne layouty mm,
 * Code 128 ASCII-only oraz QR (^BQ) z UTF-8.
 */
export function generateZplLabel(input: ZplLabelInput): string {
  const layout = getLayout(input.preset, input.dpi);
  const pw = mmToDots(layout.widthMm, input.dpi);
  const ll = mmToDots(layout.heightMm, input.dpi);
  const copies = clampCopies(input.copies);

  const safeCode1D = sanitizeZplBarcodeAscii(input.code, layout.compact ? 24 : MAX_CODE_LEN) || 'BRAK';
  const safeQr = sanitizeZplText(input.code, 96) || safeCode1D;
  const heading = sanitizeZplText(TEMPLATE_HEADINGS[input.templateType], 24);
  const title = sanitizeZplText(input.title, layout.compact ? 22 : MAX_TEXT_LEN);
  const subtitle = sanitizeZplText(input.subtitle ?? '', layout.compact ? 24 : MAX_TEXT_LEN);
  const metaLine = sanitizeZplText(input.metaLine ?? '', MAX_TEXT_LEN);
  const weightText = sanitizeZplText(input.weightText ?? '—', 24);
  const footerLine = sanitizeZplText(input.footerLine ?? 'KapiKluska WMS', 40);

  const lines: string[] = [
    '^XA',
    '^CI28',
    `^PW${pw}`,
    `^LL${ll}`,
    '^LH0,0',
    `^FO${layout.pad},${layout.titleY}^A0N,${layout.titleFont},${layout.titleFont}^FD${heading}${title ? ` · ${title}` : ''}^FS`,
  ];

  if (subtitle) {
    lines.push(`^FO${layout.pad},${layout.subY}^A0N,${layout.bodyFont},${layout.bodyFont}^FD${subtitle}^FS`);
  }

  const ruleWidth = Math.max(40, pw - layout.pad * 2);
  lines.push(`^FO${layout.pad},${layout.dividerY}^GB${ruleWidth},3,3^FS`);

  lines.push(`^BY${layout.byModule},3,${layout.barcodeHeight}`);
  lines.push(`^FO${layout.pad},${layout.barcodeY}^BCN,${layout.barcodeHeight},Y,N,N^FD${safeCode1D}^FS`);

  if (layout.compact) {
    lines.push(`^FO${layout.pad},${layout.bottomY}^A0N,${layout.metaFont},${layout.metaFont}^FDWaga: ${weightText}^FS`);
    lines.push(`^FO${layout.pad},${layout.footerY}^A0N,${layout.metaFont},${layout.metaFont}^FD${footerLine}^FS`);
  } else {
    if (metaLine) {
      lines.push(`^FO${layout.pad},${layout.bottomY}^A0N,${layout.bodyFont},${layout.bodyFont}^FD${metaLine}^FS`);
    }
    lines.push(`^FO${layout.pad},${layout.bottomY + Math.round(layout.bodyFont * 1.6)}^A0N,${layout.bodyFont},${layout.bodyFont}^FDWaga: ${weightText}^FS`);
    lines.push(`^FO${layout.qrX},${layout.qrY}^BQN,2,${layout.qrMag}^FDLA,${safeQr}^FS`);
    lines.push(`^FO${layout.pad},${layout.footerY}^A0N,${layout.metaFont},${layout.metaFont}^FD${footerLine}^FS`);
  }

  lines.push(`^PQ${copies},0,1,Y`);
  lines.push('^XZ');
  return lines.join('\n');
}

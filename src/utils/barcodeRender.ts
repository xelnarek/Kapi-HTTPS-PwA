import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { validateBarcodePayload } from '../features/zebra/barcodeValidator';
import type { BarcodeSymbology } from '../types/gate';

export type Barcode2DFormat = 'qrcode' | 'datamatrix' | 'pdf417';

export function renderBarcode1D(canvas: HTMLCanvasElement, value: string): void {
  JsBarcode(canvas, value, {
    format: 'CODE128',
    displayValue: true,
    lineColor: '#0B0E12',
    background: '#FFFFFF',
    height: 54,
    margin: 8,
    fontSize: 12,
  });
}

export async function renderBarcode2D(
  canvas: HTMLCanvasElement,
  value: string,
  format: Barcode2DFormat = 'qrcode',
): Promise<'bwip-js' | 'qrcode'> {
  try {
    const mod = await import('bwip-js');
    const bwip = mod.default ?? mod;
    bwip.toCanvas(canvas, {
      bcid: format,
      text: value,
      scale: 3,
      includetext: false,
      backgroundcolor: 'FFFFFF',
    });
    return 'bwip-js';
  } catch {
    await QRCode.toCanvas(canvas, value, {
      width: 180,
      margin: 2,
      color: { dark: '#0B0E12', light: '#FFFFFF' },
    });
    return 'qrcode';
  }
}

export async function renderBarcodeCanvas(
  canvas: HTMLCanvasElement,
  value: string,
  symbology: BarcodeSymbology,
): Promise<{ ok: true; engine: string } | { ok: false; error: string }> {
  const checked = validateBarcodePayload(symbology, value);
  if (!checked.ok) {
    return { ok: false, error: checked.error ?? 'Nieprawidłowa wartość kodu.' };
  }

  const is1D = symbology === 'code128' || symbology === 'code39' || symbology === 'ean13' || symbology === 'itf14';
  try {
    const mod = await import('bwip-js');
    const bwip = mod.default ?? mod;
    bwip.toCanvas(canvas, {
      bcid: symbology,
      text: checked.sanitized,
      scale: is1D ? 2 : 3,
      height: is1D ? 11 : undefined,
      includetext: is1D,
      backgroundcolor: 'FFFFFF',
    });
    return { ok: true, engine: 'bwip-js' };
  } catch {
    if (symbology === 'qrcode') {
      await QRCode.toCanvas(canvas, checked.sanitized, {
        width: 140,
        margin: 1,
        color: { dark: '#0B0E12', light: '#FFFFFF' },
      });
      return { ok: true, engine: 'qrcode' };
    }
    if (symbology === 'code128' || symbology === 'code39' || symbology === 'ean13') {
      const fmt = symbology === 'code39' ? 'CODE39' : symbology === 'ean13' ? 'EAN13' : 'CODE128';
      JsBarcode(canvas, checked.sanitized, {
        format: fmt,
        displayValue: true,
        lineColor: '#0B0E12',
        background: '#FFFFFF',
        height: 46,
        margin: 6,
        fontSize: 11,
      });
      return { ok: true, engine: 'jsbarcode' };
    }
    return { ok: false, error: 'Nie udało się wyrenderować kodu kreskowego.' };
  }
}

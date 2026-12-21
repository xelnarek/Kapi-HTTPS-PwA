import { IMPORT_LIMITS } from '../../../config/constants';
import { decodeBytesUtf8OrWin1250 } from './csvDecoder';

function decodeQuotedPrintable(raw: string): Uint8Array {
  const unfolded = raw.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (unfolded[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unfolded.charCodeAt(i) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

function decodeBase64ToBytes(raw: string): Uint8Array {
  const clean = raw.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function stripHtmlSafely(html: string): string {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    // Remove script/style nodes before reading textContent.
    doc.querySelectorAll('script, style').forEach((el) => el.remove());
    return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
  }
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeMimePart(headers: string, body: string): { isHtml: boolean; text: string } {
  const isHtml = /content-type:\s*text\/html/i.test(headers);
  const isQp = /content-transfer-encoding:\s*quoted-printable/i.test(headers);
  const isB64 = /content-transfer-encoding:\s*base64/i.test(headers);

  let text = body;
  if (isQp) {
    text = decodeBytesUtf8OrWin1250(decodeQuotedPrintable(body)).text;
  } else if (isB64) {
    try {
      text = decodeBytesUtf8OrWin1250(decodeBase64ToBytes(body)).text;
    } catch {
      text = body;
    }
  }

  return { isHtml, text: isHtml ? stripHtmlSafely(text) : text.trim() };
}

export function parseEmlText(rawEml: string): { text: string; subject: string } {
  const headerEndIdx = rawEml.search(/\r?\n\r?\n/);
  const topHeaders = headerEndIdx >= 0 ? rawEml.slice(0, headerEndIdx) : '';
  const body = headerEndIdx >= 0 ? rawEml.slice(headerEndIdx).trim() : rawEml;

  const subjectMatch = topHeaders.match(/^subject:\s*(.+)$/im);
  const subject = subjectMatch ? subjectMatch[1].trim() : '';

  const boundaryMatch = topHeaders.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (boundaryMatch) {
    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const parts = body.split(`--${boundary}`);
    const plainTexts: string[] = [];
    const htmlTexts: string[] = [];

    for (const part of parts) {
      if (!part.trim() || part.trim() === '--') continue;
      const pEnd = part.search(/\r?\n\r?\n/);
      if (pEnd < 0) continue;
      const pHeaders = part.slice(0, pEnd);
      const pBody = part.slice(pEnd).trim();
      if (!/content-type:\s*text\/(plain|html)/i.test(pHeaders)) continue;
      const decoded = decodeMimePart(pHeaders, pBody);
      if (decoded.isHtml) htmlTexts.push(decoded.text);
      else plainTexts.push(decoded.text);
    }

    const chosen = plainTexts.length > 0 ? plainTexts.join('\n') : htmlTexts.join('\n');
    return { text: chosen.trim(), subject };
  }

  const decoded = decodeMimePart(topHeaders, body);
  return { text: decoded.text, subject };
}

export async function parseEmlFile(file: File): Promise<
  { ok: true; text: string; subject: string } | { ok: false; error: string }
> {
  if (file.size > IMPORT_LIMITS.EML_MAX_BYTES) {
    return { ok: false, error: 'Plik .eml przekracza limit 2 MB.' };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { text: raw } = decodeBytesUtf8OrWin1250(bytes);
  const parsed = parseEmlText(raw);
  return { ok: true, ...parsed };
}

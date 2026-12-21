import { IMPORT_LIMITS } from '../../../config/constants';
import { decodeBytesUtf8OrWin1250 } from './csvDecoder';
import { parseXlsxFileStreaming } from './xlsxStreamParser';

export interface EmlAttachment {
  filename: string;
  contentType: string;
  bytes: Uint8Array;
}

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

function decodePartBytes(headers: string, body: string): Uint8Array {
  if (/content-transfer-encoding:\s*quoted-printable/i.test(headers)) {
    return decodeQuotedPrintable(body);
  }
  if (/content-transfer-encoding:\s*base64/i.test(headers)) {
    try {
      return decodeBase64ToBytes(body);
    } catch {
      return new TextEncoder().encode(body);
    }
  }
  return new TextEncoder().encode(body);
}

function extractFilename(headers: string): string | null {
  const m1 = headers.match(/filename\*?=(?:UTF-8''|")?([^";\r\n]+)"?/i);
  if (m1?.[1]) return m1[1].trim();
  const m2 = headers.match(/name="?([^";\r\n]+)"?/i);
  return m2?.[1]?.trim() ?? null;
}

function decodeMimePart(headers: string, body: string): { isHtml: boolean; text: string } {
  const isHtml = /content-type:\s*text\/html/i.test(headers);
  const bytes = decodePartBytes(headers, body);
  const text = decodeBytesUtf8OrWin1250(bytes).text;
  return { isHtml, text: isHtml ? stripHtmlSafely(text) : text.trim() };
}

export function parseEmlText(rawEml: string): {
  text: string;
  subject: string;
  attachments: EmlAttachment[];
} {
  const headerEndIdx = rawEml.search(/\r?\n\r?\n/);
  const topHeaders = headerEndIdx >= 0 ? rawEml.slice(0, headerEndIdx) : '';
  const body = headerEndIdx >= 0 ? rawEml.slice(headerEndIdx).trim() : rawEml;

  const subjectMatch = topHeaders.match(/^subject:\s*(.+)$/im);
  const subject = subjectMatch ? subjectMatch[1].trim() : '';
  const attachments: EmlAttachment[] = [];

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
      const filename = extractFilename(pHeaders);
      const ctMatch = pHeaders.match(/content-type:\s*([^;\r\n]+)/i);
      const ct = ctMatch?.[1]?.trim().toLowerCase() ?? '';
      const isAttachment =
        /content-disposition:\s*attachment/i.test(pHeaders) ||
        Boolean(filename && /\.(csv|txt|xlsx)$/i.test(filename)) ||
        ct === 'text/csv' ||
        ct === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

      if (isAttachment && filename && /\.(csv|txt|xlsx)$/i.test(filename)) {
        attachments.push({
          filename,
          contentType: ct || 'application/octet-stream',
          bytes: decodePartBytes(pHeaders, pBody),
        });
        continue;
      }

      if (!/content-type:\s*text\/(plain|html)/i.test(pHeaders)) continue;
      const decoded = decodeMimePart(pHeaders, pBody);
      if (decoded.isHtml) htmlTexts.push(decoded.text);
      else plainTexts.push(decoded.text);
    }

    const chosen = plainTexts.length > 0 ? plainTexts.join('\n') : htmlTexts.join('\n');
    return { text: chosen.trim(), subject, attachments };
  }

  const decoded = decodeMimePart(topHeaders, body);
  return { text: decoded.text, subject, attachments };
}

export async function parseEmlFile(file: File): Promise<
  | { ok: true; text: string; subject: string; attachmentsCount: number }
  | { ok: false; error: string }
> {
  if (file.size > IMPORT_LIMITS.EML_MAX_BYTES) {
    return { ok: false, error: 'Plik .eml przekracza limit 2 MB.' };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { text: raw } = decodeBytesUtf8OrWin1250(bytes);
  const parsed = parseEmlText(raw);
  const extraParts: string[] = [];

  for (const att of parsed.attachments) {
    const lower = att.filename.toLowerCase();
    if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
      const decoded = decodeBytesUtf8OrWin1250(att.bytes).text.replace(/^\uFEFF/, '').trim();
      if (decoded) extraParts.push(decoded);
    } else if (lower.endsWith('.xlsx')) {
      const copy = new Uint8Array(att.bytes);
      const xlsxFile = new File([copy], att.filename, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const res = await parseXlsxFileStreaming(xlsxFile);
      if (res.ok) {
        extraParts.push(res.rows.map((r) => r.join(';')).join('\n'));
      }
    }
  }

  const combined = [parsed.text, ...extraParts].filter(Boolean).join('\n').trim();
  return {
    ok: true,
    text: combined,
    subject: parsed.subject,
    attachmentsCount: parsed.attachments.length,
  };
}

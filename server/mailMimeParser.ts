import { simpleParser } from 'mailparser';

export const MAX_RAW_MESSAGE_BYTES = 2 * 1024 * 1024;
const ALLOWED_TEXT_ATTACHMENT_RE = /\.(txt|csv|tsv|eml|log)$/i;

export interface ParsedMimeEmail {
  subject: string;
  from: string;
  combinedText: string;
  attachmentNames: string[];
  truncated: boolean;
}

export function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|div|tr|li|br|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export async function parseRawEmailBuffer(rawBuffer: Buffer): Promise<ParsedMimeEmail> {
  const truncated = rawBuffer.length > MAX_RAW_MESSAGE_BYTES;
  const bounded = truncated ? rawBuffer.subarray(0, MAX_RAW_MESSAGE_BYTES) : rawBuffer;

  const parsed = await simpleParser(bounded);
  const subject = typeof parsed.subject === 'string' ? parsed.subject.trim() : '';
  const from = parsed.from?.text?.trim() ?? '';

  const textParts: string[] = [];
  if (subject) textParts.push(subject);
  if (typeof parsed.text === 'string' && parsed.text.trim()) {
    textParts.push(parsed.text.trim());
  } else if (typeof parsed.html === 'string' && parsed.html.trim()) {
    textParts.push(stripHtmlToPlainText(parsed.html));
  }

  const attachmentNames: string[] = [];
  for (const att of parsed.attachments ?? []) {
    const filename = att.filename?.trim() || 'zalacznik';
    const isTextLike =
      ALLOWED_TEXT_ATTACHMENT_RE.test(filename) ||
      att.contentType.startsWith('text/') ||
      att.contentType === 'application/csv' ||
      att.contentType === 'message/rfc822';
    if (!isTextLike) continue;
    attachmentNames.push(filename);
    const attText = att.content.subarray(0, 256 * 1024).toString('utf8').trim();
    if (attText) textParts.push(attText);
  }

  return {
    subject,
    from,
    combinedText: textParts.join('\n').slice(0, 256_000),
    attachmentNames,
    truncated,
  };
}

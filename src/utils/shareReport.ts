/**
 * Bezpieczne udostępnianie raportów tekstowych przez Web Share API lub mailto:
 * (bez osadzania haseł SMTP ani surowych połączeń TCP 465 w przeglądarce).
 */
export function buildSafeMailtoUrl(subject: string, body: string, recipient = ''): string {
  const cleanRecipient = recipient.trim().replace(/[^\w.@+-]/g, '');
  const encSubject = encodeURIComponent(subject.slice(0, 180));
  const encBody = encodeURIComponent(body.slice(0, 6000));
  return `mailto:${cleanRecipient}?subject=${encSubject}&body=${encBody}`;
}

export function openReportMailto(subject: string, body: string): void {
  if (typeof window === 'undefined') return;
  const href = buildSafeMailtoUrl(subject, body);
  window.location.href = href;
}

export async function shareReportText(title: string, text: string): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({ title, text });
      return 'shared';
    }
  } catch {
    // Anulowanie lub brak wsparcia Share API — fallback na schowek
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return 'copied';
    }
  } catch {
    // ignore
  }
  return 'failed';
}

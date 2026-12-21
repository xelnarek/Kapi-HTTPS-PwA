import { Copy, ExternalLink, PackageSearch, X } from 'lucide-react';
import { cleanAwbToken } from '../../utils/ocrFuzzy';

interface TrackingModalProps {
  awb: string | null;
  onClose: () => void;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

const STRICT_TRACKING_AWB_RE = /^[A-Z0-9]+$/;

export function buildSafeTrackingUrls(rawAwb: string): {
  valid: boolean;
  cleanAwb: string;
  dhlUrl: string | null;
  fedexUrl: string | null;
  dpdUrl: string | null;
  glsUrl: string | null;
  inpostUrl: string | null;
  error?: string;
} {
  const cleanAwb = cleanAwbToken(rawAwb);
  if (!cleanAwb || cleanAwb.length < 6 || !STRICT_TRACKING_AWB_RE.test(cleanAwb)) {
    return {
      valid: false,
      cleanAwb,
      dhlUrl: null,
      fedexUrl: null,
      dpdUrl: null,
      glsUrl: null,
      inpostUrl: null,
      error: 'Numer AWB zawiera niedozwolone znaki lub jest za krótki (dozwolone: A-Z, 0-9).',
    };
  }
  const encoded = encodeURIComponent(cleanAwb);
  return {
    valid: true,
    cleanAwb,
    dhlUrl: `https://www.dhl.com/pl-pl/home/tracking.html?tracking-id=${encoded}`,
    fedexUrl: `https://www.fedex.com/fedextrack/?trknbr=${encoded}`,
    dpdUrl: `https://tracktrace.dpd.com.pl/parcelDetails?typ=1&p1=${encoded}`,
    glsUrl: `https://gls-group.com/PL/pl/sledzenie-paczek?match=${encoded}`,
    inpostUrl: `https://inpost.pl/sledzenie-przesylek?number=${encoded}`,
  };
}

export function TrackingModal({ awb, onClose, onNotify }: TrackingModalProps) {
  if (!awb) return null;

  const res = buildSafeTrackingUrls(awb);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(res.cleanAwb || awb);
      onNotify('ok', `Skopiowano AWB: ${res.cleanAwb || awb}`);
    } catch {
      onNotify('warn', 'Nie udało się skopiować numeru AWB.');
    }
  };

  const links = res.valid
    ? [
        { label: 'Śledź w DHL', url: res.dhlUrl },
        { label: 'Śledź w FedEx', url: res.fedexUrl },
        { label: 'Śledź w DPD', url: res.dpdUrl },
        { label: 'Śledź w GLS', url: res.glsUrl },
        { label: 'Śledź w InPost', url: res.inpostUrl },
      ].filter((l): l is { label: string; url: string } => Boolean(l.url))
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Śledzenie przesyłki u przewoźnika"
      data-hid-block="true"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 shadow-2xl space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PackageSearch className="w-5 h-5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <h2 className="text-[15px] font-semibold text-[#E3E8EF] truncate">
              Śledzenie przesyłki
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            aria-label="Zamknij śledzenie"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-xl bg-[#0F1318] border border-[#26303D] p-3 flex items-center justify-between gap-2">
          <span className="font-mono text-[14px] font-semibold text-[#E3E8EF] break-all tabular-nums">
            {res.cleanAwb || awb}
          </span>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#1B222C] border border-[#313E50] text-[#97A3B4] hover:text-[#E3E8EF] shrink-0"
            aria-label="Kopiuj numer AWB"
          >
            <Copy className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {!res.valid || links.length === 0 ? (
          <div className="rounded-xl bg-[#E06C6C]/10 border border-[#E06C6C]/40 p-3 text-[12px] text-[#E06C6C]">
            {res.error}
          </div>
        ) : (
          <div className="space-y-2">
            {links.map((item) => (
              <a
                key={item.label}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#141920] border border-[#313E50] hover:border-[#6B9EC8] text-[13px] font-semibold text-[#E3E8EF] flex items-center justify-between gap-2 transition-colors"
              >
                <span>{item.label}</span>
                <ExternalLink className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
              </a>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]"
        >
          Zamknij
        </button>
      </div>
    </div>
  );
}

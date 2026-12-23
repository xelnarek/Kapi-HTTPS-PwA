import { Server, X } from 'lucide-react';

export interface ImapMetaPrefs {
  preset: 'GMAIL' | 'OUTLOOK' | 'ONET_WP';
  host: string;
  port: string;
  login: string;
  subjectFilter: string;
  unseenOnly: boolean;
}

export const IMAP_PRESETS: Record<ImapMetaPrefs['preset'], { label: string; host: string; port: string }> = {
  GMAIL: { label: 'Gmail (993)', host: 'imap.gmail.com', port: '993' },
  OUTLOOK: { label: 'Outlook (993)', host: 'outlook.office365.com', port: '993' },
  ONET_WP: { label: 'Onet / WP', host: 'poczta.onet.pl', port: '993' },
};

interface ImapConfigModalProps {
  open: boolean;
  meta: ImapMetaPrefs;
  fetchingImap: boolean;
  onChangeMeta: (updater: (prev: ImapMetaPrefs) => ImapMetaPrefs) => void;
  onApplyPreset: (preset: ImapMetaPrefs['preset']) => void;
  onTestImap: () => void;
  onSave: () => void;
  onClose: () => void;
}

export function ImapConfigModal({
  open,
  meta,
  fetchingImap,
  onChangeMeta,
  onApplyPreset,
  onTestImap,
  onSave,
  onClose,
}: ImapConfigModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="imap-meta-title"
      data-hid-block="true"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 shadow-2xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            <h2 id="imap-meta-title" className="text-[15px] font-bold text-[#E3E8EF]">
              Konfiguracja poczty IMAP (szablon)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            aria-label="Zamknij"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {(Object.keys(IMAP_PRESETS) as Array<ImapMetaPrefs['preset']>).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => onApplyPreset(key)}
              className={`min-h-[36px] px-1.5 rounded-lg border text-[11px] font-semibold ${
                meta.preset === key
                  ? 'bg-[#6B9EC8]/20 border-[#6B9EC8] text-[#E3E8EF]'
                  : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
              }`}
            >
              {IMAP_PRESETS[key].label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <label className="col-span-2 space-y-1">
            <span className="block text-[11px] text-[#8896AA]">Serwer IMAP</span>
            <input
              value={meta.host}
              onChange={(e) => onChangeMeta((p) => ({ ...p, host: e.target.value }))}
              className="w-full min-h-[40px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2.5 text-[12px] text-[#E3E8EF]"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-[#8896AA]">Port</span>
            <input
              value={meta.port}
              onChange={(e) => onChangeMeta((p) => ({ ...p, port: e.target.value.replace(/[^\d]/g, '').slice(0, 5) }))}
              className="w-full min-h-[40px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2.5 font-mono text-[12px] text-[#E3E8EF]"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="block text-[11px] text-[#8896AA]">Login / e-mail (opisowo)</span>
          <input
            type="email"
            value={meta.login}
            placeholder="np. login skrzynki IMAP"
            onChange={(e) => onChangeMeta((p) => ({ ...p, login: e.target.value }))}
            className="w-full min-h-[40px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2.5 text-[12px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
          />
        </label>

        <label className="block space-y-1">
          <span className="block text-[11px] text-[#8896AA]">Filtr tematu / treści</span>
          <input
            value={meta.subjectFilter}
            placeholder="np. DTA numery paczek"
            onChange={(e) => onChangeMeta((p) => ({ ...p, subjectFilter: e.target.value }))}
            className="w-full min-h-[40px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2.5 text-[12px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
          />
        </label>

        <label className="flex items-center gap-2 text-[11px] text-[#97A3B4] cursor-pointer">
          <input
            type="checkbox"
            checked={meta.unseenOnly}
            onChange={(e) => onChangeMeta((p) => ({ ...p, unseenOnly: e.target.checked }))}
            className="w-3.5 h-3.5 accent-[#6B9EC8]"
          />
          <span>Pobieraj wyłącznie nieprzeczytane wiadomości (UNSEEN)</span>
        </label>

        <div className="rounded-lg bg-[#0F1318] border border-[#D6983A]/40 p-2.5 text-[11px] text-[#97A3B4] leading-snug">
          <strong className="text-[#D6983A]">Bezpieczeństwo PWA:</strong> aplikacja przeglądarkowa nie zapisuje hasła poczty w pamięci urządzenia. Poświadczenia IMAP/SMTP ustawia się po stronie serwera.
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl bg-[#232C38] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF]"
          >
            Anuluj
          </button>
          <button
            type="button"
            disabled={fetchingImap}
            onClick={onTestImap}
            className="min-h-[42px] rounded-xl bg-[#141920] border border-[#6B9EC8]/60 text-[12px] font-semibold text-[#6B9EC8] disabled:opacity-45"
          >
            Test IMAP
          </button>
          <button
            type="button"
            onClick={onSave}
            className="min-h-[42px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-bold"
          >
            Zapisz
          </button>
        </div>
      </div>
    </div>
  );
}

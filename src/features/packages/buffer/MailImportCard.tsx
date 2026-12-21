import { useEffect, useState } from 'react';
import { Clock, FlaskConical, Inbox, Mail, RefreshCw, Server, Settings2, X } from 'lucide-react';
import {
  fetchServerImapEmails,
  fetchServerMailStatus,
  testServerImapConnection,
  type ServerMailStatus,
} from '../../../services/ocrApiClient';
import { PackageStatus } from '../../../types/packages';
import { parseAwbInput, type ParsedAwbResult } from '../../../utils/awbValidator';

const MOCK_MAIL_SAMPLE = [
  'Temat: DTA awizacja przesyłek (MOCK)',
  'DHL Express: 1234567890;2;14.5kg;PATON',
  'DHL GS1: 00340434123456789012',
  'FedEx: 794644790132;1;4.2kg;B25',
].join('\n');

const IMAP_META_KEY = 'kapi_imap_meta_v1';

interface ImapMetaPrefs {
  preset: 'GMAIL' | 'OUTLOOK' | 'ONET_WP';
  host: string;
  port: string;
  login: string;
  subjectFilter: string;
  unseenOnly: boolean;
}

const PRESETS: Record<ImapMetaPrefs['preset'], { label: string; host: string; port: string }> = {
  GMAIL: { label: 'Gmail (993)', host: 'imap.gmail.com', port: '993' },
  OUTLOOK: { label: 'Outlook (993)', host: 'outlook.office365.com', port: '993' },
  ONET_WP: { label: 'Onet / WP', host: 'poczta.onet.pl', port: '993' },
};

function loadImapMeta(): ImapMetaPrefs {
  try {
    const raw = localStorage.getItem(IMAP_META_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<ImapMetaPrefs>;
      return {
        preset: p.preset === 'OUTLOOK' || p.preset === 'ONET_WP' ? p.preset : 'GMAIL',
        host: typeof p.host === 'string' && p.host.trim() ? p.host.trim() : 'imap.gmail.com',
        port: typeof p.port === 'string' && /^\d{1,5}$/.test(p.port) ? p.port : '993',
        login: typeof p.login === 'string' ? p.login.trim().slice(0, 120) : '',
        subjectFilter: typeof p.subjectFilter === 'string' ? p.subjectFilter.trim().slice(0, 120) : '',
        unseenOnly: Boolean(p.unseenOnly),
      };
    }
  } catch {
    // ignore
  }
  return {
    preset: 'GMAIL',
    host: 'imap.gmail.com',
    port: '993',
    login: '',
    subjectFilter: '',
    unseenOnly: false,
  };
}

interface MailImportCardProps {
  defaultStatus: PackageStatus;
  busy: boolean;
  onChangeStatus: (st: PackageStatus) => void;
  onPickEml: (target: 'BUFFER' | 'DB') => void;
  onServerMailAwbs?: (awbs: ParsedAwbResult[], target: 'BUFFER' | 'DB') => void;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export function MailImportCard({
  defaultStatus,
  busy,
  onChangeStatus,
  onPickEml,
  onServerMailAwbs,
  onNotify,
}: MailImportCardProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [meta, setMeta] = useState<ImapMetaPrefs>(() => loadImapMeta());
  const [serverStatus, setServerStatus] = useState<ServerMailStatus | null>(null);
  const [fetchingImap, setFetchingImap] = useState(false);

  useEffect(() => {
    void fetchServerMailStatus().then((st) => {
      if (st) setServerStatus(st);
    });
  }, []);

  const handleFetchServerImap = async () => {
    setFetchingImap(true);
    try {
      const res = await fetchServerImapEmails({
        subjectFilter: meta.subjectFilter,
        unseenOnly: meta.unseenOnly,
      });
      if (!res.ok) {
        onNotify('warn', res.error ?? 'Nie udało się pobrać wiadomości IMAP.');
        return;
      }
      if (res.awbs.length === 0) {
        onNotify('info', `Przeskanowano ${res.messagesCount} wiadomości IMAP — brak nowych AWB.`);
        return;
      }
      onServerMailAwbs?.(res.awbs, 'BUFFER');
    } finally {
      setFetchingImap(false);
    }
  };

  const handleTestServerImap = async () => {
    setFetchingImap(true);
    try {
      const res = await testServerImapConnection();
      if (!res.ok) {
        onNotify('err', res.error ?? 'Test połączenia IMAP nie powiódł się.');
        return;
      }
      onNotify('ok', `IMAP OK: skrzynka ${res.mailbox ?? 'INBOX'} (${res.totalMessages ?? 0} wiadomości).`);
    } finally {
      setFetchingImap(false);
    }
  };

  const handleMockMailImport = () => {
    const parsed = parseAwbInput(MOCK_MAIL_SAMPLE).filter((r) => r.valid);
    if (parsed.length === 0) {
      onNotify('warn', 'Brak poprawnych numerów AWB w wiadomości przykładowej.');
      return;
    }
    if (onServerMailAwbs) {
      onServerMailAwbs(parsed, 'BUFFER');
      onNotify('info', `Załadowano ${parsed.length} testowe AWB z maila (tryb MOCK — bez połączenia IMAP).`);
    } else {
      onNotify('warn', 'Brak podpiętego odbiornika dla wiadomości MOCK.');
    }
  };

  const handleSaveMeta = () => {
    try {
      localStorage.setItem(IMAP_META_KEY, JSON.stringify(meta));
    } catch {
      // ignore
    }
    setModalOpen(false);
    onNotify('info', 'Zapisano filtr skrzynki (bez haseł w przeglądarce — poświadczenia są po stronie serwera).');
  };

  const applyPreset = (preset: ImapMetaPrefs['preset']) => {
    setMeta((prev) => ({
      ...prev,
      preset,
      host: PRESETS[preset].host,
      port: PRESETS[preset].port,
    }));
  };

  return (
    <>
      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Mail className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF]">
              Import z poczty (.eml / IMAP)
            </h3>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={busy || fetchingImap}
              onClick={handleMockMailImport}
              title="Załaduj przykładowego maila z DHL i FedEx (tryb MOCK)"
              className="min-h-[34px] px-2 rounded-lg bg-[#1B222C] border border-[#D6983A]/50 text-[11px] font-semibold text-[#D6983A] hover:border-[#D6983A] flex items-center gap-1 disabled:opacity-45"
            >
              <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
              <span>MOCK</span>
            </button>
            <button
              type="button"
              disabled={busy || fetchingImap}
              onClick={() => void handleFetchServerImap()}
              className="min-h-[34px] px-2.5 rounded-lg bg-[#1B222C] border border-[#6B9EC8]/60 text-[11px] font-semibold text-[#E3E8EF] flex items-center gap-1 disabled:opacity-45"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#6B9EC8] ${fetchingImap ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>IMAP</span>
            </button>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="min-h-[34px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[11px] font-semibold text-[#97A3B4] hover:text-[#E3E8EF] flex items-center gap-1"
            >
              <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Serwer</span>
            </button>
          </div>
        </div>

        <p className="text-[11px] text-[#8896AA] leading-snug">
          {serverStatus?.imapConfigured
            ? `IMAP TLS 993 skonfigurowany na serwerze (${serverStatus.imapHost}).`
            : `${meta.host}:${meta.port} · Brak zmiennych IMAP_* na serwerze — użyj przycisku IMAP po ich ustawieniu lub wczytaj plik .eml.`}
        </p>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onChangeStatus(PackageStatus.OCZEKIWANIE)}
            aria-pressed={defaultStatus === PackageStatus.OCZEKIWANIE}
            className={`min-h-[38px] px-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 ${
              defaultStatus === PackageStatus.OCZEKIWANIE
                ? 'bg-[#D6983A]/15 border-[#D6983A] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>OCZEKIWANIE</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeStatus(PackageStatus.ZOSTAJE)}
            aria-pressed={defaultStatus === PackageStatus.ZOSTAJE}
            className={`min-h-[38px] px-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 ${
              defaultStatus === PackageStatus.ZOSTAJE
                ? 'bg-[#6B9EC8]/20 border-[#6B9EC8] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" aria-hidden="true" />
            <span>ZOSTAJE</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onPickEml('DB')}
            className="min-h-[42px] px-2 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-45 text-[#0B0E12] text-[12px] font-bold truncate"
          >
            {busy ? 'Czytam .eml…' : `.EML → BAZA (${defaultStatus === PackageStatus.ZOSTAJE ? 'ZOST.' : 'OCZ.'})`}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onPickEml('BUFFER')}
            className="min-h-[42px] px-2 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] disabled:opacity-45 text-[#E3E8EF] text-[12px] font-semibold truncate"
          >
            .EML → DO BUFORA
          </button>
        </div>
      </section>

      {modalOpen && (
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
                onClick={() => setModalOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
                aria-label="Zamknij"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(Object.keys(PRESETS) as Array<ImapMetaPrefs['preset']>).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyPreset(key)}
                  className={`min-h-[36px] px-1.5 rounded-lg border text-[11px] font-semibold ${
                    meta.preset === key
                      ? 'bg-[#6B9EC8]/20 border-[#6B9EC8] text-[#E3E8EF]'
                      : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
                  }`}
                >
                  {PRESETS[key].label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="col-span-2 space-y-1">
                <span className="block text-[11px] text-[#8896AA]">Serwer IMAP</span>
                <input
                  value={meta.host}
                  onChange={(e) => setMeta((p) => ({ ...p, host: e.target.value }))}
                  className="w-full min-h-[40px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2.5 text-[12px] text-[#E3E8EF]"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-[#8896AA]">Port</span>
                <input
                  value={meta.port}
                  onChange={(e) => setMeta((p) => ({ ...p, port: e.target.value.replace(/[^\d]/g, '').slice(0, 5) }))}
                  className="w-full min-h-[40px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2.5 font-mono text-[12px] text-[#E3E8EF]"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="block text-[11px] text-[#8896AA]">Login / e-mail (opcjonalnie, tylko opisowo)</span>
              <input
                type="email"
                value={meta.login}
                placeholder="np. login skrzynki IMAP"
                onChange={(e) => setMeta((p) => ({ ...p, login: e.target.value }))}
                className="w-full min-h-[40px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2.5 text-[12px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
              />
            </label>

            <label className="block space-y-1">
              <span className="block text-[11px] text-[#8896AA]">Filtr tematu / treści</span>
              <input
                value={meta.subjectFilter}
                placeholder="np. DTA numery paczek"
                onChange={(e) => setMeta((p) => ({ ...p, subjectFilter: e.target.value }))}
                className="w-full min-h-[40px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2.5 text-[12px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
              />
            </label>

            <label className="flex items-center gap-2 text-[11px] text-[#97A3B4] cursor-pointer">
              <input
                type="checkbox"
                checked={meta.unseenOnly}
                onChange={(e) => setMeta((p) => ({ ...p, unseenOnly: e.target.checked }))}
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
                onClick={() => setModalOpen(false)}
                className="min-h-[42px] rounded-xl bg-[#232C38] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF]"
              >
                Anuluj
              </button>
              <button
                type="button"
                disabled={fetchingImap}
                onClick={() => void handleTestServerImap()}
                className="min-h-[42px] rounded-xl bg-[#141920] border border-[#6B9EC8]/60 text-[12px] font-semibold text-[#6B9EC8] disabled:opacity-45"
              >
                Test IMAP
              </button>
              <button
                type="button"
                onClick={handleSaveMeta}
                className="min-h-[42px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-bold"
              >
                Zapisz
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

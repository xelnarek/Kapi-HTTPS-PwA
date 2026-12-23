import { useEffect, useState } from 'react';
import { Clock, Download, FlaskConical, Inbox, Mail, Settings2, SlidersHorizontal, Zap } from 'lucide-react';
import {
  fetchServerImapEmails,
  fetchServerMailStatus,
  testServerImapConnection,
  type ServerMailStatus,
} from '../../../services/ocrApiClient';
import { PackageStatus } from '../../../types/packages';
import { parseAwbInput, type ParsedAwbResult } from '../../../utils/awbValidator';
import { IMAP_PRESETS, ImapConfigModal, type ImapMetaPrefs } from './ImapConfigModal';

const MOCK_MAIL_SAMPLE = [
  'Temat: DTA awizacja przesyłek (MOCK)',
  'DHL Express: 1234567890;2;14.5kg;PATON',
  'DHL GS1: 00340434123456789012',
  'FedEx: 794644790132;1;4.2kg;B25',
].join('\n');

const IMAP_META_KEY = 'kapi_imap_meta_v1';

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
  return { preset: 'GMAIL', host: 'imap.gmail.com', port: '993', login: '', subjectFilter: '', unseenOnly: false };
}

interface MailImportCardProps {
  sectionStatus: PackageStatus;
  busy: boolean;
  onChangeStatus: (st: PackageStatus) => void;
  onPickEml: (target: 'BUFFER' | 'DB', status: PackageStatus) => void;
  onServerMailAwbs?: (awbs: ParsedAwbResult[], target: 'BUFFER' | 'DB', status: PackageStatus) => void;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export function MailImportCard({
  sectionStatus,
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

  const handleFetchServerImap = async (target: 'DB' | 'BUFFER') => {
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
      onServerMailAwbs?.(res.awbs, target, sectionStatus);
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
    onServerMailAwbs?.(parsed, 'BUFFER', sectionStatus);
    onNotify('info', `Załadowano ${parsed.length} testowe AWB z maila (tryb MOCK — bez połączenia IMAP).`);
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

  const statusLabel = sectionStatus === PackageStatus.ZOSTAJE ? 'ZOSTAJE' : 'OCZEKIWANIE';
  const statusShort = sectionStatus === PackageStatus.ZOSTAJE ? 'ZOST.' : 'OCZ.';
  const accountSummary = serverStatus?.imapConfigured
    ? `${meta.login ? `${meta.login} · ` : ''}${serverStatus.imapHost}`
    : `${meta.login ? `${meta.login} (${meta.host}:${meta.port})` : `${meta.host}:${meta.port}`} · Brak zmiennych IMAP_* na serwerze`;

  return (
    <>
      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#0F1318] border border-[#26303D] flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            </span>
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF] leading-tight">
              Automatyczny import z poczty (IMAP)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            aria-label="Ustawienia serwera IMAP"
            className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1B222C] border border-[#313E50] text-[#97A3B4] hover:text-[#E3E8EF] flex items-center justify-center shrink-0"
          >
            <Settings2 className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="text-[#E3E8EF]/90 truncate min-w-0">{accountSummary}</span>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="min-h-[30px] px-2 rounded-lg bg-[#0F1318] border border-[#26303D] hover:border-[#6B9EC8] text-[11px] font-semibold text-[#E3E8EF] flex items-center gap-1 shrink-0"
          >
            <SlidersHorizontal className="w-3 h-3 text-[#6B9EC8]" aria-hidden="true" />
            <span>SERWER / HASŁO</span>
          </button>
        </div>

        <p className="text-[11px] text-[#8896AA] leading-snug">
          Pobiera wiadomości i załączniki z awizacją bezpośrednio ze skrzynki pocztowej.
        </p>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onChangeStatus(PackageStatus.OCZEKIWANIE)}
            aria-pressed={sectionStatus === PackageStatus.OCZEKIWANIE}
            className={`min-h-[40px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              sectionStatus === PackageStatus.OCZEKIWANIE
                ? 'bg-[#D6983A]/15 border-[#D6983A] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>OCZEKIWANIE</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeStatus(PackageStatus.ZOSTAJE)}
            aria-pressed={sectionStatus === PackageStatus.ZOSTAJE}
            className={`min-h-[40px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              sectionStatus === PackageStatus.ZOSTAJE
                ? 'bg-[#6B9EC8]/20 border-[#6B9EC8] text-[#E3E8EF]'
                : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
            }`}
          >
            <Inbox className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>ZOSTAJE</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy || fetchingImap}
            onClick={() => void handleFetchServerImap('DB')}
            className="min-h-[42px] px-2 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-45 text-[#0B0E12] text-[12px] font-bold flex items-center justify-center gap-1.5 truncate"
          >
            <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {fetchingImap ? (
                'Pobieram…'
              ) : (
                <>
                  ODBIERZ (
                  <span className="sm:hidden">{statusShort}</span>
                  <span className="hidden sm:inline">{statusLabel}</span>
                  )
                </>
              )}
            </span>
          </button>
          <button
            type="button"
            disabled={busy || fetchingImap}
            onClick={() => void handleFetchServerImap('BUFFER')}
            className="min-h-[42px] px-2 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] disabled:opacity-45 text-[#E3E8EF] text-[12px] font-semibold flex items-center justify-center gap-1.5 truncate"
          >
            <Download className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <span className="truncate">DO BUFORA</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5 border-t border-[#26303D]/70">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => onPickEml('DB', sectionStatus)}
              className="min-h-[32px] px-2 rounded-lg bg-[#0F1318] border border-[#26303D] hover:border-[#6B9EC8] text-[11px] font-semibold text-[#97A3B4] hover:text-[#E3E8EF] disabled:opacity-45"
            >
              {busy ? 'Czytam .eml…' : `.EML → BAZA (${statusShort})`}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onPickEml('BUFFER', sectionStatus)}
              className="min-h-[32px] px-2 rounded-lg bg-[#0F1318] border border-[#26303D] hover:border-[#6B9EC8] text-[11px] font-semibold text-[#97A3B4] hover:text-[#E3E8EF] disabled:opacity-45"
            >
              .EML → BUFOR
            </button>
          </div>
          <button
            type="button"
            disabled={busy || fetchingImap}
            onClick={handleMockMailImport}
            title="Załaduj przykładowego maila z DHL i FedEx (tryb MOCK)"
            className="min-h-[32px] px-2 rounded-lg bg-[#0F1318] border border-[#D6983A]/45 text-[11px] font-semibold text-[#D6983A] hover:border-[#D6983A] flex items-center gap-1 disabled:opacity-45"
          >
            <FlaskConical className="w-3 h-3" aria-hidden="true" />
            <span>MOCK</span>
          </button>
        </div>
      </section>

      <ImapConfigModal
        open={modalOpen}
        meta={meta}
        fetchingImap={fetchingImap}
        onChangeMeta={setMeta}
        onApplyPreset={(preset) =>
          setMeta((prev) => ({
            ...prev,
            preset,
            host: IMAP_PRESETS[preset].host,
            port: IMAP_PRESETS[preset].port,
          }))
        }
        onTestImap={() => void handleTestServerImap()}
        onSave={handleSaveMeta}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
}

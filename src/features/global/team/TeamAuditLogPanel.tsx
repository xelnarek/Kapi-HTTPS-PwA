import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, RefreshCw, Search } from 'lucide-react';
import { UserRole } from '../../../config/roles';
import { buildSafeCsv, triggerCsvDownload } from '../../../utils/csvSafe';
import { WarehouseFormatters } from '../../../utils/formatters';
import { fetchLogStreamPage, getLogSourceLabel } from './logStreamLoader';
import {
  createInitialLogStreams,
  getStreamsToFetchNext,
  mergeLogStreamsWithWatermark,
  type LogSourceKey,
  type LogStreamsMap,
} from './logStreamWatermark';

const FILTER_OPTIONS: ReadonlyArray<{ id: 'ALL' | LogSourceKey; label: string }> = [
  { id: 'ALL', label: 'Wszystkie' },
  { id: 'PACZKI', label: 'Paczki' },
  { id: 'GATE', label: 'Gate' },
  { id: 'REOPEN', label: 'Otwarcia wydań' },
  { id: 'ADMIN', label: 'Administracja' },
];

const SOURCE_STYLE: Record<LogSourceKey, string> = {
  PACZKI: 'text-[#6B9EC8] bg-[#6B9EC8]/15',
  GATE: 'text-[#D6983A] bg-[#D6983A]/15',
  REOPEN: 'text-[#E06C6C] bg-[#E06C6C]/15',
  ADMIN: 'text-[#B49AE8] bg-[#B49AE8]/15',
};

interface TeamAuditLogPanelProps {
  repoMode: 'MOCK' | 'FIREBASE';
  userRole: UserRole;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function TeamAuditLogPanel({ repoMode, userRole, onToast }: TeamAuditLogPanelProps) {
  const [streams, setStreams] = useState<LogStreamsMap<unknown>>(() => createInitialLogStreams());
  const [filter, setFilter] = useState<'ALL' | LogSourceKey>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const canExport = userRole === UserRole.ADMIN || userRole === UserRole.MANAGER;
  const visibleFilterOptions = FILTER_OPTIONS.filter((option) => option.id !== 'ADMIN' || userRole === UserRole.ADMIN);

  const loadKeys = useCallback(
    async (keys: LogSourceKey[], baseStreams: LogStreamsMap<unknown>) => {
      if (keys.length === 0) return;
      setLoading(true);
      try {
        const results = await Promise.all(
          keys.map(async (key) => ({
            key,
            state: await fetchLogStreamPage(key, baseStreams[key], repoMode),
          })),
        );
        setStreams((prev) => {
          const next = { ...prev };
          for (const res of results) next[res.key] = res.state;
          return next;
        });
      } finally {
        setLoading(false);
      }
    },
    [repoMode],
  );

  useEffect(() => {
    const fresh = createInitialLogStreams();
    const keys: LogSourceKey[] = userRole === UserRole.ADMIN
      ? ['PACZKI', 'GATE', 'REOPEN', 'ADMIN']
      : ['PACZKI', 'GATE', 'REOPEN'];
    if (userRole !== UserRole.ADMIN) {
      fresh.ADMIN = { ...fresh.ADMIN, hasMore: false };
    }
    setStreams(fresh);
    void loadKeys(keys, fresh);
  }, [repoMode, loadKeys, userRole]);

  const merged = useMemo(
    () => mergeLogStreamsWithWatermark(streams, filter),
    [streams, filter],
  );

  const visibleEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return merged.entries;
    return merged.entries.filter((e) =>
      `${e.action} ${e.entityKey} ${e.summary}`.toLowerCase().includes(q),
    );
  }, [merged.entries, search]);

  const sourceKeys: LogSourceKey[] = userRole === UserRole.ADMIN ? ['PACZKI', 'GATE', 'REOPEN', 'ADMIN'] : ['PACZKI', 'GATE', 'REOPEN'];
  const erroredStreams = sourceKeys.filter(
    (k) => Boolean(streams[k].error),
  );

  const handleLoadMore = () => {
    const keys = getStreamsToFetchNext(streams, filter);
    void loadKeys(keys, streams);
  };

  const handleExportCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    const headers = ['ID', 'Źródło', 'Czas', 'Akcja', 'Obiekt', 'Opis', 'Wykonawca'];
    const rows = visibleEntries.map((e) => [
      e.id,
      getLogSourceLabel(e.source),
      WarehouseFormatters.formatDateTimeShort(e.timestampMs),
      e.action,
      e.entityKey,
      e.summary,
      e.actorLabel,
    ]);
    triggerCsvDownload(`log-operacji-${today}.csv`, buildSafeCsv(headers, rows));
    onToast(`Wyeksportowano ${visibleEntries.length} załadowanych wpisów.`, 'info');
  };

  return (
    <div className="space-y-3">
      {erroredStreams.map((k) => (
        <div
          key={k}
          className="rounded-xl bg-[#E06C6C]/15 border border-[#E06C6C]/45 px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px] text-[#E06C6C]"
        >
          <span className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{streams[k].error}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadKeys([k], streams)}
            className="min-h-[36px] px-2.5 rounded-lg bg-[#1B222C] border border-[#E06C6C]/50 text-[#E3E8EF] font-semibold flex items-center gap-1 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ponów</span>
          </button>
        </div>
      ))}

      <div className="relative">
        <Search className="w-4 h-4 text-[#8896AA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Szukaj po akcji lub ID obiektu..."
          className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[14px] text-[#E3E8EF]"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {visibleFilterOptions.map((opt) => {
          const active = filter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`min-h-[38px] px-3 rounded-lg border text-[12px] font-semibold transition-colors ${
                active
                  ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                  : 'bg-[#141920] border-[#26303D] text-[#97A3B4] hover:text-[#E3E8EF]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {canExport && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-[#141920] border border-[#26303D] px-3.5 py-2.5">
          <span className="text-[12px] text-[#97A3B4] tabular-nums">
            Eksportuje {visibleEntries.length} załadowanych wpisów (nie całe archiwum).
          </span>
          <button
            type="button"
            disabled={visibleEntries.length === 0}
            onClick={handleExportCsv}
            className="min-h-[38px] px-3 rounded-lg bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Eksport CSV</span>
          </button>
        </div>
      )}

      {visibleEntries.length === 0 ? (
        <div className="rounded-2xl bg-[#141920] border border-[#26303D] p-6 text-center text-[13px] text-[#8896AA]">
          {loading ? 'Ładowanie dziennika...' : 'Brak wpisów w dzienniku dla wybranych filtrów.'}
        </div>
      ) : (
        <div className="space-y-2">
          {visibleEntries.map((entry) => (
            <article
              key={`${entry.source}-${entry.id}`}
              className="rounded-2xl bg-[#141920] border border-[#26303D] p-3 space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${SOURCE_STYLE[entry.source]}`}>
                    {getLogSourceLabel(entry.source)}
                  </span>
                  <span className="font-mono text-[12px] font-semibold text-[#E3E8EF] truncate">
                    {entry.action}
                  </span>
                </div>
                <span className="text-[11px] text-[#8896AA] tabular-nums shrink-0">
                  {WarehouseFormatters.formatDateTimeShort(entry.timestampMs)}
                </span>
              </div>
              {entry.summary && <p className="text-[12px] text-[#97A3B4] leading-snug">{entry.summary}</p>}
              {entry.actorLabel && <p className="text-[10px] text-[#738296]">Wykonał: {entry.actorLabel}</p>}
              {entry.entityKey && (
                <div className="font-mono text-[11px] text-[#8896AA] truncate tabular-nums">
                  Obiekt: {entry.entityKey}
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {merged.hasMoreAny && (
        <button
          type="button"
          disabled={loading}
          onClick={handleLoadMore}
          className="w-full min-h-[44px] rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[13px] font-semibold text-[#E3E8EF] disabled:opacity-50"
        >
          {loading ? 'Ładowanie...' : 'Załaduj więcej'}
        </button>
      )}
    </div>
  );
}

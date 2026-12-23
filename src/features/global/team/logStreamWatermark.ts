export type LogSourceKey = 'PACZKI' | 'GATE' | 'REOPEN' | 'ADMIN';

export interface UnifiedLogEntry {
  id: string;
  source: LogSourceKey;
  action: string;
  entityKey: string;
  summary: string;
  timestampMs: number;
  actorLabel: string;
}

export interface LogStreamState<TCursor = unknown> {
  items: UnifiedLogEntry[];
  cursor: TCursor | null;
  hasMore: boolean;
  lastTimestampMs: number | null;
  error: string | null;
}

export type LogStreamsMap<TCursor = unknown> = Record<LogSourceKey, LogStreamState<TCursor>>;

export function createEmptyLogStream<TCursor = unknown>(): LogStreamState<TCursor> {
  return {
    items: [],
    cursor: null,
    hasMore: true,
    lastTimestampMs: null,
    error: null,
  };
}

export function createInitialLogStreams<TCursor = unknown>(): LogStreamsMap<TCursor> {
  return {
    PACZKI: createEmptyLogStream<TCursor>(),
    GATE: createEmptyLogStream<TCursor>(),
    REOPEN: createEmptyLogStream<TCursor>(),
    ADMIN: createEmptyLogStream<TCursor>(),
  };
}

export function compareLogEntriesDesc(a: UnifiedLogEntry, b: UnifiedLogEntry): number {
  if (b.timestampMs !== a.timestampMs) return b.timestampMs - a.timestampMs;
  if (a.id === b.id) return 0;
  return b.id > a.id ? 1 : -1;
}

/**
 * Wylicza watermark dla widoku "Wszystkie":
 * max(lastTimestampMs) ze strumieni mających hasMore === true.
 * Gdy żaden strumień nie ma hasMore === true -> -Infinity (wyświetl wszystko bez przycinania).
 */
export function computeLogWatermark<TCursor>(streams: LogStreamsMap<TCursor>): number {
  let maxTs = -Infinity;
  const keys: LogSourceKey[] = ['PACZKI', 'GATE', 'REOPEN', 'ADMIN'];
  for (const key of keys) {
    const st = streams[key];
    if (!st.hasMore) continue;
    if (st.lastTimestampMs === null) {
      // Pusty strumień z hasMore nie wstrzymuje, dopóki ma co pobierać
      continue;
    }
    if (st.lastTimestampMs > maxTs) {
      maxTs = st.lastTimestampMs;
    }
  }
  return maxTs;
}

/**
 * Scala 3 strumienie logów z gwarancją braku dziur czasowych i stabilnym sortowaniem (timestampMs desc, id desc).
 */
export function mergeLogStreamsWithWatermark<TCursor>(
  streams: LogStreamsMap<TCursor>,
  filter: 'ALL' | LogSourceKey,
): {
  entries: UnifiedLogEntry[];
  watermark: number;
  hasMoreAny: boolean;
} {
  if (filter !== 'ALL') {
    const st = streams[filter];
    return {
      entries: [...st.items].sort(compareLogEntriesDesc),
      watermark: -Infinity,
      hasMoreAny: st.hasMore,
    };
  }

  const watermark = computeLogWatermark(streams);
  const all = [...streams.PACZKI.items, ...streams.GATE.items, ...streams.REOPEN.items, ...streams.ADMIN.items];
  const visible = watermark === -Infinity
    ? all
    : all.filter((entry) => entry.timestampMs > watermark);

  visible.sort(compareLogEntriesDesc);

  const hasMoreAny = streams.PACZKI.hasMore || streams.GATE.hasMore || streams.REOPEN.hasMore || streams.ADMIN.hasMore;
  return {
    entries: visible,
    watermark,
    hasMoreAny,
  };
}

/**
 * Zwraca wyłącznie strumienie, które powinny pobrać kolejną stronę na klik "Załaduj więcej".
 */
export function getStreamsToFetchNext<TCursor>(
  streams: LogStreamsMap<TCursor>,
  filter: 'ALL' | LogSourceKey,
): LogSourceKey[] {
  if (filter !== 'ALL') {
    return streams[filter].hasMore ? [filter] : [];
  }
  const watermark = computeLogWatermark(streams);
  const keys: LogSourceKey[] = ['PACZKI', 'GATE', 'REOPEN', 'ADMIN'];
  return keys.filter((key) => {
    const st = streams[key];
    if (!st.hasMore) return false;
    if (st.items.length === 0 || st.lastTimestampMs === null) return true;
    return st.lastTimestampMs >= watermark;
  });
}

export function appendLogPage<TCursor>(
  prev: LogStreamState<TCursor>,
  incoming: UnifiedLogEntry[],
  nextCursor: TCursor | null,
  hasMore: boolean,
): LogStreamState<TCursor> {
  const byKey = new Map<string, UnifiedLogEntry>();
  for (const item of prev.items) byKey.set(`${item.source}:${item.id}`, item);
  for (const item of incoming) byKey.set(`${item.source}:${item.id}`, item);
  const merged = [...byKey.values()].sort(compareLogEntriesDesc);
  const lastTimestampMs = merged.length > 0 ? merged[merged.length - 1].timestampMs : prev.lastTimestampMs;
  return {
    items: merged,
    cursor: nextCursor,
    hasMore,
    lastTimestampMs,
    error: null,
  };
}

import { useEffect, useState } from 'react';
import { Radio, UserCheck, UserX } from 'lucide-react';
import { getRoleLabel, UserRole } from '../../../config/roles';
import type { ActivePresenceEntry } from '../../../services/activePresenceService';
import type { AccessRequestEntry } from './teamFirebaseService';

const ALL_ROLES: UserRole[] = [
  UserRole.ADMIN,
  UserRole.MANAGER,
  UserRole.OFFICE,
  UserRole.WAREHOUSE,
];
const LIVE_ONLINE_WINDOW_MS = 3 * 60_000;

function formatLastSeen(ts: number, nowMs: number): string {
  if (!ts) return '—';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'teraz';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min temu`;
  return new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

export function OnlineDevicesPanel({ entries }: { entries: ActivePresenceEntry[] }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const enriched = entries.map((e) => ({
    ...e,
    liveOnline: e.isOnline && nowMs - e.lastActiveAt <= LIVE_ONLINE_WINDOW_MS,
  }));
  const onlineCount = enriched.filter((e) => e.liveOnline).length;
  return (
    <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[#E3E8EF]">
          <Radio className="w-4 h-4 text-[#3BB273]" aria-hidden="true" />
          <span>Aktywne urządzenia na żywo</span>
        </div>
        <span className="px-2 py-0.5 rounded-md bg-[#3BB273]/15 text-[#3BB273] text-[11px] font-mono font-semibold tabular-nums">
          {onlineCount} online
        </span>
      </div>
      {enriched.length === 0 ? (
        <div className="text-[12px] text-[#8896AA]">Brak innych aktywnych sesji w tej chwili.</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {enriched.map((e) => (
            <div
              key={e.docId}
              className="rounded-lg bg-[#0F1318] border border-[#26303D] px-2.5 py-2 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-[#1B222C] border border-[#313E50] text-[11px] font-mono font-semibold text-[#E3E8EF] flex items-center justify-center shrink-0">
                  {e.initials}
                </span>
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-[#E3E8EF] truncate">
                    {e.deviceLabel}
                  </div>
                  <div className="text-[11px] text-[#8896AA] truncate">
                    {getRoleLabel((e.role as UserRole) || UserRole.WAREHOUSE)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`w-2 h-2 rounded-full ${e.liveOnline ? 'bg-[#3BB273]' : 'bg-[#8896AA]'}`}
                  aria-hidden="true"
                />
                <span className="text-[11px] text-[#97A3B4] tabular-nums">
                  {formatLastSeen(e.lastActiveAt, nowMs)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

interface PendingRequestsPanelProps {
  requests: AccessRequestEntry[];
  onApprove: (req: AccessRequestEntry, role: UserRole) => Promise<void>;
  onReject: (req: AccessRequestEntry) => Promise<void>;
}

export function PendingRequestsPanel({
  requests,
  onApprove,
  onReject,
}: PendingRequestsPanelProps) {
  const [roleChoices, setRoleChoices] = useState<Record<string, UserRole>>({});
  const [busyUid, setBusyUid] = useState<string | null>(null);

  if (requests.length === 0) return null;

  return (
    <section className="rounded-xl bg-[#D6983A]/10 border border-[#D6983A]/40 p-3.5 space-y-2.5">
      <div className="text-[13px] font-semibold text-[#E3E8EF]">
        Nowe prośby o dostęp: {requests.length}
      </div>
      <div className="space-y-2">
        {requests.map((req) => {
          const chosenRole = roleChoices[req.uid] ?? req.requestedRole ?? UserRole.WAREHOUSE;
          const busy = busyUid === req.uid;
          const isAnon = Boolean(req.isAnonymous || !req.email);
          return (
            <div
              key={req.uid}
              className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="text-[13px] font-semibold text-[#E3E8EF] truncate">
                    {req.displayName}
                  </div>
                  {isAnon && (
                    <span className="px-1.5 py-0.5 rounded bg-[#6B9EC8]/15 text-[#6B9EC8] text-[10px] font-semibold shrink-0">
                      Anonim
                    </span>
                  )}
                </div>
                <div className="text-[12px] text-[#97A3B4] break-all">
                  {isAnon ? `ID urządzenia: ${req.uid.slice(0, 12)}…` : req.email}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label={`Rola dla ${req.email || req.displayName}`}
                  value={chosenRole}
                  disabled={busy}
                  onChange={(e) =>
                    setRoleChoices((prev) => ({
                      ...prev,
                      [req.uid]: e.target.value as UserRole,
                    }))
                  }
                  className="min-h-[38px] px-2.5 rounded-lg bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] text-[12px] text-[#E3E8EF]"
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {getRoleLabel(r)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusyUid(req.uid);
                    try {
                      await onApprove(req, chosenRole);
                    } finally {
                      setBusyUid(null);
                    }
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-[#3BB273]/20 border border-[#3BB273]/50 text-[#3BB273] text-[12px] font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Zatwierdź</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusyUid(req.uid);
                    try {
                      await onReject(req);
                    } finally {
                      setBusyUid(null);
                    }
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-[#1B222C] border border-[#E06C6C]/45 text-[#E06C6C] text-[12px] font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Odrzuć</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

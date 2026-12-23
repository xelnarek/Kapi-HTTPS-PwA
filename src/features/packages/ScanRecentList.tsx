import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import {
  CARRIER_LABELS,
  SECTOR_LABELS,
  STATUS_LABELS,
  type PackageRecord,
} from '../../types/packages';
import type { FeedbackKind } from '../../utils/feedback';
import { WarehouseFormatters } from '../../utils/formatters';

export interface LastScanFeedbackState {
  seq: number;
  kind: FeedbackKind;
  awb: string;
  detail: string;
}

interface ScanFeedbackCardProps {
  feedback: LastScanFeedbackState | null;
}

export function ScanFeedbackCard({ feedback }: ScanFeedbackCardProps) {
  if (!feedback) return null;

  const isOk = feedback.kind === 'ok';
  const isWarn = feedback.kind === 'warn';
  const Icon = isOk ? CheckCircle2 : isWarn ? AlertTriangle : XCircle;
  const toneClasses = isOk
    ? 'bg-[#3BB273]/12 border-[#3BB273]/45 text-[#3BB273]'
    : isWarn
      ? 'bg-[#D6983A]/12 border-[#D6983A]/45 text-[#D6983A]'
      : 'bg-[#E06C6C]/12 border-[#E06C6C]/45 text-[#E06C6C]';

  return (
    <div
      key={feedback.seq}
      role="status"
      aria-live="polite"
      className={`scan-badge-pop rounded-xl border px-3 py-2 flex items-center gap-2.5 ${toneClasses}`}
    >
      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="font-mono text-[13px] font-bold text-[#E3E8EF] tabular-nums truncate">
          {feedback.awb}
        </div>
        <div className="text-[11px] text-[#97A3B4] truncate">{feedback.detail}</div>
      </div>
      <span className="text-[10px] font-mono font-bold uppercase tracking-wide shrink-0">
        {isOk ? 'OK' : isWarn ? 'UWAGA' : 'BŁĄD'}
      </span>
    </div>
  );
}

interface ScanRecentListProps {
  items: readonly PackageRecord[];
  highlightedId: string | null;
  highlightKind: FeedbackKind;
  highlightSeq: number;
}

export function ScanRecentList({
  items,
  highlightedId,
  highlightKind,
  highlightSeq,
}: ScanRecentListProps) {
  return (
    <section aria-label="Ostatnie operacje" className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <h2 className="text-[13px] font-semibold text-[#E3E8EF]">Ostatnie operacje</h2>
        <span className="text-[12px] text-[#8896AA] tabular-nums">
          {WarehouseFormatters.formatEntryCount(items.length)}
        </span>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-4 text-center text-[13px] text-[#8896AA]">
          0 wpisów — zeskanuj pierwszą paczkę powyżej.
        </div>
      ) : (
        <div className="divide-y divide-[#26303D] rounded-xl bg-[#141920] border border-[#26303D] overflow-hidden">
          {items.map((pkg) => {
            const isFresh = highlightedId !== null && (pkg.id === highlightedId || pkg.awb === highlightedId);
            const rowAnim = isFresh
              ? highlightKind === 'warn'
                ? 'scan-row-warn'
                : 'scan-row-ok'
              : 'transition-colors duration-200';
            return (
              <div
                key={isFresh ? `${pkg.id}-${highlightSeq}` : pkg.id}
                className={`px-3.5 py-2.5 flex items-center justify-between gap-3 ${rowAnim}`}
              >
                <div className="min-w-0">
                  <div className="font-mono text-[13px] font-semibold text-[#E3E8EF] tabular-nums truncate">
                    {pkg.awb}
                  </div>
                  <div className="text-[12px] text-[#8896AA] flex items-center gap-1.5 flex-wrap">
                    <span>{CARRIER_LABELS[pkg.carrier]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{SECTOR_LABELS[pkg.sector]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{STATUS_LABELS[pkg.status]}</span>
                  </div>
                </div>
                <span className="font-mono text-[12px] text-[#97A3B4] tabular-nums shrink-0">
                  {WarehouseFormatters.formatTimeShort(pkg.updatedAt)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

import type { GlobalDashboardSummary } from '../../types/gate';

interface AlertSummaryStripProps {
  summary: GlobalDashboardSummary;
}

interface KpiCell {
  label: string;
  value: number;
  tone: 'neutral' | 'warn' | 'danger';
}

export function AlertSummaryStrip({ summary }: AlertSummaryStripProps) {
  const cells: KpiCell[] = [
    { label: 'PRZES.', value: summary.shipments, tone: 'neutral' },
    { label: 'NA STANIE', value: summary.inStock, tone: 'neutral' },
    { label: 'TRANSPORTY', value: summary.transports, tone: 'neutral' },
    { label: 'ALERTY', value: summary.alerts, tone: summary.alerts > 0 ? 'warn' : 'neutral' },
    { label: 'ZABLOK.', value: summary.blocked, tone: summary.blocked > 0 ? 'danger' : 'neutral' },
    { label: 'ZAŁAD.', value: summary.loading, tone: 'neutral' },
  ];

  return (
    <div
      aria-label="Wskaźniki Global"
      className="grid grid-cols-3 sm:grid-cols-6 gap-2"
    >
      {cells.map((cell) => {
        const valueColor =
          cell.value === 0
            ? 'text-[#8896AA]'
            : cell.tone === 'warn'
              ? 'text-[#D6983A]'
              : cell.tone === 'danger'
                ? 'text-[#E06C6C]'
                : 'text-[#E3E8EF]';

        const dotColor =
          cell.value === 0
            ? ''
            : cell.tone === 'warn'
              ? 'bg-[#D6983A]'
              : cell.tone === 'danger'
                ? 'bg-[#E06C6C]'
                : '';

        return (
          <div
            key={cell.label}
            className="rounded-xl bg-[#141920] border border-[#26303D] px-2.5 py-2.5 flex flex-col justify-between min-w-0"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold tracking-wide text-[#8896AA] truncate">
                {cell.label}
              </span>
              {dotColor && (
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} aria-hidden="true" />
              )}
            </div>
            <div className={`mt-1 font-mono text-[20px] font-bold leading-none tabular-nums ${valueColor}`}>
              {cell.value}
            </div>
          </div>
        );
      })}
    </div>
  );
}

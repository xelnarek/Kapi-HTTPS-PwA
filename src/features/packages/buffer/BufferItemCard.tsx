import { Trash2 } from 'lucide-react';
import {
  ALL_SECTORS,
  CARRIER_LABELS,
  PACKAGE_CARRIERS,
  PACKAGE_STATUSES,
  PackageCarrier,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  STATUS_LABELS,
} from '../../../types/packages';
import type { BufferDuplicateAction, BufferItem, BufferItemKind } from '../../../types/t1AndBuffer';
import { WarehouseFormatters } from '../../../utils/formatters';

interface BufferItemCardProps {
  item: BufferItem;
  onUpdate: (id: string, patch: Partial<BufferItem>) => void;
  onRemove: (id: string) => void;
}

const BADGE_STYLE: Record<BufferItemKind, { label: string; cls: string }> = {
  OK: { label: 'OK / Nowy', cls: 'bg-[#3BB273]/12 border-[#3BB273]/40 text-[#3BB273]' },
  WARNING: { label: 'Uwaga', cls: 'bg-[#D6983A]/12 border-[#D6983A]/40 text-[#D6983A]' },
  DUPLICATE: { label: 'Duplikat', cls: 'bg-[#E06C6C]/12 border-[#E06C6C]/40 text-[#E06C6C]' },
  ERROR: { label: 'Błąd', cls: 'bg-[#E06C6C]/12 border-[#E06C6C]/40 text-[#E06C6C]' },
};

export function BufferItemCard({ item, onUpdate, onRemove }: BufferItemCardProps) {
  const badge = BADGE_STYLE[item.kind];

  return (
    <article className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${badge.cls}`}>
              {badge.label}
            </span>
            <span className="font-mono text-[13px] font-semibold text-[#E3E8EF] tabular-nums break-all">
              {item.awb || 'BRAK AWB'}
            </span>
          </div>
          {item.weightKg > 0 && (
            <p className="text-[11px] text-[#8896AA] tabular-nums">
              {WarehouseFormatters.formatWeightKg(item.weightKg)}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => onRemove(item.id)}
          className="min-h-[38px] min-w-[38px] shrink-0 flex items-center justify-center rounded-lg bg-[#1B222C] border border-[#26303D] text-[#8896AA] hover:text-[#E06C6C] hover:border-[#E06C6C]/40"
          aria-label={`Usuń wpis ${item.awb}`}
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {item.issues.length > 0 && (
        <ul className="space-y-1 text-[12px] text-[#97A3B4] bg-[#0F1318] border border-[#26303D] rounded-lg p-2">
          {item.issues.map((issue, i) => (
            <li key={i} className={item.kind === 'ERROR' || item.kind === 'DUPLICATE' ? 'text-[#E06C6C]' : 'text-[#D6983A]'}>
              {issue}
            </li>
          ))}
        </ul>
      )}

      {item.kind === 'ERROR' && (
        <label className="block space-y-1">
          <span className="text-[11px] text-[#8896AA]">Popraw numer AWB</span>
          <input
            type="text"
            value={item.awb}
            onChange={(e) => onUpdate(item.id, { awb: e.target.value.toUpperCase() })}
            className="w-full min-h-[38px] rounded-lg bg-[#0F1318] border border-[#E06C6C]/50 px-2.5 font-mono text-[13px] text-[#E3E8EF]"
          />
        </label>
      )}

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#8896AA]">Przewoźnik</span>
          <select
            value={item.carrier}
            onChange={(e) => onUpdate(item.id, { carrier: e.target.value as PackageCarrier })}
            className="w-full min-h-[38px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2 text-[12px] text-[#E3E8EF]"
          >
            {PACKAGE_CARRIERS.map((c) => (
              <option key={c} value={c}>{CARRIER_LABELS[c]}</option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="block text-[11px] text-[#8896AA]">Sektor</span>
          <select
            value={item.sector}
            onChange={(e) => onUpdate(item.id, { sector: e.target.value as PackageSector })}
            className="w-full min-h-[38px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2 text-[12px] text-[#E3E8EF]"
          >
            {ALL_SECTORS.map((s) => (
              <option key={s} value={s}>{SECTOR_LABELS[s]}</option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="block text-[11px] text-[#8896AA]">Liczba opakowań</span>
          <input
            type="number"
            min={1}
            max={999}
            step={1}
            value={item.colliTotal}
            onChange={(e) => onUpdate(item.id, { colliTotal: Math.max(0, Number(e.target.value) || 0) })}
            className="w-full min-h-[38px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2 font-mono text-[12px] text-[#E3E8EF] tabular-nums"
          />
        </label>

        <label className="space-y-1">
          <span className="block text-[11px] text-[#8896AA]">Waga (kg)</span>
          <input
            type="text"
            inputMode="decimal"
            value={item.weightKg <= 0 ? '' : String(item.weightKg).replace('.', ',')}
            placeholder="—"
            onChange={(e) => {
              const raw = e.target.value;
              if (!raw.trim()) {
                onUpdate(item.id, { weightKg: 0 });
                return;
              }
              const parsed = Number(raw.replace(',', '.'));
              if (Number.isFinite(parsed) && parsed >= 0) {
                onUpdate(item.id, { weightKg: Math.round(parsed * 100) / 100 });
              }
            }}
            className="w-full min-h-[38px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2 font-mono text-[12px] text-[#E3E8EF] tabular-nums placeholder:text-[#6E7D92]"
          />
        </label>
      </div>

      <label className="block space-y-1">
        <span className="block text-[11px] text-[#8896AA]">Status</span>
        <select
          value={item.status}
          onChange={(e) => onUpdate(item.id, { status: e.target.value as PackageStatus })}
          className="w-full min-h-[38px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2 text-[12px] text-[#E3E8EF]"
        >
          {PACKAGE_STATUSES.map((st) => (
            <option key={st} value={st}>{STATUS_LABELS[st]}</option>
          ))}
        </select>
      </label>

      {item.anomalyRequiresConfirm && item.kind !== 'ERROR' && (
        <label className="flex items-start gap-2.5 rounded-lg bg-[#D6983A]/10 border border-[#D6983A]/35 p-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={item.anomalyConfirmed}
            onChange={(e) => onUpdate(item.id, { anomalyConfirmed: e.target.checked })}
            className="mt-0.5 h-4 w-4 accent-[#6B9EC8]"
          />
          <span className="text-[12px] text-[#E3E8EF]">
            Potwierdzam ręcznie tę uwagę / anomalię (wpis może trafić do bazy).
          </span>
        </label>
      )}

      {item.kind === 'DUPLICATE' && (
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[11px] text-[#97A3B4]">
            Akcja dla duplikatu ({item.duplicateSource === 'DB' ? 'w bazie' : 'w buforze'}):
          </span>
          <div className="flex gap-1.5">
            {(['SKIP', 'UPDATE'] as BufferDuplicateAction[]).map((action) => (
              <button
                key={action}
                type="button"
                onClick={() => onUpdate(item.id, { duplicateAction: action })}
                className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-semibold ${
                  item.duplicateAction === action
                    ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#0F1318] border-[#26303D] text-[#8896AA]'
                }`}
              >
                {action === 'SKIP' ? 'Pomiń' : 'Aktualizuj'}
              </button>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

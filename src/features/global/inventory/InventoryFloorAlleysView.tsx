import { useState } from 'react';
import { Flame, History, MapPin, ShieldAlert } from 'lucide-react';
import { GATE_ALLEYS } from '../../../config/gateAlleys';
import { computeStagingAge } from '../../../services/gateSlaRules';
import type { GateDelivery, GateUnit } from '../../../types/gate';
import { WarehouseFormatters } from '../../../utils/formatters';

interface InventoryFloorAlleysViewProps {
  units: readonly GateUnit[];
  deliveries: readonly GateDelivery[];
  onSelectUnitTrace: (unit: GateUnit) => void;
  onSelectUnitEdit: (unit: GateUnit) => void;
}

export function InventoryFloorAlleysView({
  units,
  deliveries,
  onSelectUnitTrace,
  onSelectUnitEdit,
}: InventoryFloorAlleysViewProps) {
  const [selectedAlley, setSelectedAlley] = useState<string>('ALL');
  const [onlyAdr, setOnlyAdr] = useState(false);

  const deliveryMap = new Map(deliveries.map((d) => [d.id, d]));

  const filtered = units.filter((u) => {
    if (u.status === 'WYDANA' || u.isDemoOrTest) return false;
    const del = deliveryMap.get(u.deliveryId);
    if (onlyAdr && !del?.adrUn && u.location !== 'ADR-STREFA') return false;
    if (selectedAlley !== 'ALL' && (u.location || '').toUpperCase() !== selectedAlley) return false;
    return true;
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-[#97A3B4]">12 stref posadzkowych CFS</span>
        <label className="inline-flex items-center gap-2 text-[12px] text-[#D6983A] font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={onlyAdr}
            onChange={(e) => setOnlyAdr(e.target.checked)}
            className="w-4 h-4 accent-[#D6983A]"
          />
          <Flame className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Tylko ADR</span>
        </label>
      </div>

      {/* Siatka 12 alejek responsywna 360px */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => setSelectedAlley('ALL')}
          className={`min-h-[42px] px-2.5 py-1.5 rounded-xl border text-left text-[12px] ${
            selectedAlley === 'ALL'
              ? 'bg-[#6B9EC8]/15 border-[#6B9EC8] text-[#E3E8EF]'
              : 'bg-[#141920] border-[#26303D] text-[#97A3B4]'
          }`}
        >
          <div className="font-bold">Wszystkie strefy</div>
          <div className="text-[11px] text-[#8896AA] tabular-nums">{WarehouseFormatters.formatPalletCount(units.filter((u) => !u.isDemoOrTest && u.status !== 'WYDANA').length)}</div>
        </button>

        {GATE_ALLEYS.map((alley) => {
          const count = units.filter(
            (u) => !u.isDemoOrTest && u.status !== 'WYDANA' && (u.location || '').toUpperCase() === alley.code,
          ).length;
          const active = selectedAlley === alley.code;
          return (
            <button
              key={alley.code}
              type="button"
              onClick={() => setSelectedAlley(alley.code)}
              className={`min-h-[42px] px-2.5 py-1.5 rounded-xl border text-left text-[12px] ${
                active
                  ? 'bg-[#6B9EC8]/15 border-[#6B9EC8] text-[#E3E8EF]'
                  : alley.isAdrZone
                    ? 'bg-[#141920] border-[#D6983A]/40 text-[#D6983A]'
                    : 'bg-[#141920] border-[#26303D] text-[#E3E8EF]'
              }`}
            >
              <div className="font-mono font-bold truncate">{alley.code}</div>
              <div className="text-[11px] text-[#8896AA] tabular-nums">{WarehouseFormatters.formatPalletCount(count)}</div>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-5 text-center text-[12px] text-[#8896AA]">
          Brak palet w wybranej strefie posadzkowej.
        </div>
      ) : (
        <ul className="space-y-2">
          {filtered.map((u) => {
            const del = deliveryMap.get(u.deliveryId);
            const age = computeStagingAge({ createdAt: u.updatedAt, isDemoOrTest: u.isDemoOrTest });
            const hasDims = (u.lengthCm ?? 0) > 0 || (u.widthCm ?? 0) > 0 || (u.heightCm ?? 0) > 0;
            const dims = hasDims
              ? `${u.lengthCm && u.lengthCm > 0 ? u.lengthCm : '—'}×${u.widthCm && u.widthCm > 0 ? u.widthCm : '—'}×${u.heightCm && u.heightCm > 0 ? u.heightCm : '—'} cm`
              : '—';
            return (
              <li key={u.id} className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[14px] font-bold text-[#E3E8EF]">{u.unitCode}</span>
                      {del?.adrUn && (
                        <span className="px-1.5 py-0.5 rounded bg-[#D6983A]/15 text-[#D6983A] text-[10px] font-bold">
                          ADR UN {del.adrUn}
                        </span>
                      )}
                      {age.status !== 'NORMAL' && (
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          age.status === 'OVERDUE' ? 'bg-[#E06C6C]/15 text-[#E06C6C]' : 'bg-[#D6983A]/15 text-[#D6983A]'
                        }`}>
                          {age.label}
                        </span>
                      )}
                    </div>
                    <div className="text-[12px] text-[#8896AA] flex flex-wrap gap-x-2">
                      <span>{u.location || '—'}</span>
                      <span>{u.origin ?? 'PIERWOTNE'}</span>
                      <span className="tabular-nums">{WarehouseFormatters.formatWeightOrDash(u.weightKg)}</span>
                      <span className="tabular-nums">Wym.: {dims}</span>
                    </div>
                  </div>
                  {(u.status === 'ZABLOKOWANA' || u.isDamaged) && (
                    <ShieldAlert className="w-4 h-4 text-[#E06C6C] shrink-0" aria-hidden="true" />
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectUnitEdit(u)}
                    className="min-h-[36px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center gap-1"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
                    <span>Strefa / Wymiary</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectUnitTrace(u)}
                    className="min-h-[36px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#97A3B4] flex items-center gap-1"
                  >
                    <History className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Trace</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

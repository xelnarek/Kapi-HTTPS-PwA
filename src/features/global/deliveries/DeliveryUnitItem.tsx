import { History, Printer, SlidersHorizontal, Trash2 } from 'lucide-react';
import type { GateDelivery, GateUnit } from '../../../types/gate';
import { WarehouseFormatters } from '../../../utils/formatters';
import type { ZebraDraftTarget } from '../../zebra/useZebraState';
import { canDeleteUnit } from '../dispatchGuards';
import { formatGateUnitStatus } from '../gateLabels';

interface DeliveryUnitItemProps {
  unit: GateUnit;
  delivery: GateDelivery;
  isManager: boolean;
  onPrintUnit: (target: ZebraDraftTarget) => void;
  onEditUnit: (unit: GateUnit) => void;
  onTraceUnit: (unit: GateUnit) => void;
  onRequestDelete: (unit: GateUnit) => void;
}

export function DeliveryUnitItem({
  unit: u,
  delivery,
  isManager,
  onPrintUnit,
  onEditUnit,
  onTraceUnit,
  onRequestDelete,
}: DeliveryUnitItemProps) {
  const delGuard = canDeleteUnit(u);
  const statusTone =
    u.status === 'ZABLOKOWANA' || u.isDamaged
      ? 'text-[#E06C6C]'
      : u.status === 'ZALADUNEK'
        ? 'text-[#D6983A]'
        : u.status === 'WYDANA'
          ? 'text-[#8896AA]'
          : 'text-[#3BB273]';

  return (
    <li className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-mono text-[14px] font-bold text-[#E3E8EF] break-all">{u.unitCode}</div>
          <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-[#8896AA]">
            <span>{u.unitType ?? 'EUR'}</span>
            <span>{u.location || '—'}</span>
            <span className="whitespace-nowrap tabular-nums">{WarehouseFormatters.formatWeightOrDash(u.weightKg)}</span>
          </div>
        </div>
        <span className={`text-[12px] font-semibold shrink-0 ${statusTone}`}>
          {formatGateUnitStatus(u.status, u.isDamaged)}
        </span>
      </div>
      {u.damageNote && <p className="text-[12px] text-[#E06C6C]">{u.damageNote}</p>}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => onPrintUnit({
            templateType: 'PALETA',
            targetId: u.id,
            code: u.unitCode,
            title: delivery.reference,
            subtitle: `${u.unitType ?? 'EUR'} · ${u.location || delivery.ramp || 'Gate CFS'}`,
            metaLine: delivery.supplier,
            weightText: WarehouseFormatters.formatWeightOrDash(u.weightKg),
          })}
          className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#6B9EC8] flex items-center gap-1"
        >
          <Printer className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Etykieta palety</span>
        </button>
        <button
          type="button"
          onClick={() => onEditUnit(u)}
          className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center gap-1"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Alejka / Wym.</span>
        </button>
        <button
          type="button"
          onClick={() => onTraceUnit(u)}
          className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#97A3B4] flex items-center gap-1"
        >
          <History className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Trace</span>
        </button>
        <button
          type="button"
          disabled={!isManager || !delGuard.allowed}
          title={!isManager ? 'Usuwanie palet wymaga roli Kierownika lub Administratora' : delGuard.reason}
          onClick={() => onRequestDelete(u)}
          className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E06C6C] flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Usuń</span>
        </button>
      </div>
    </li>
  );
}

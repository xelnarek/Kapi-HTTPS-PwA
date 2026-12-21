import { useMemo } from 'react';
import { AlertTriangle, Clock, Truck } from 'lucide-react';
import { GATE_RAMPS, GATE_RAMP_SLOTS, normalizeRampName } from '../../../config/gateRamps';
import { checkRampSlotCollision, computeSlaStatus, type SlotInterval } from '../../../services/gateSlaRules';
import type { GateDelivery, GateDispatch, GateDriver } from '../../../types/gate';
import { WarehouseFormatters } from '../../../utils/formatters';
import { GATE_DISPATCH_STATUS_LABELS } from '../gateLabels';

interface InventoryRampScheduleViewProps {
  deliveries: readonly GateDelivery[];
  dispatches: readonly GateDispatch[];
  drivers: readonly GateDriver[];
}

export function InventoryRampScheduleView({
  deliveries,
  dispatches,
  drivers,
}: InventoryRampScheduleViewProps) {
  const slots = useMemo<SlotInterval[]>(() => {
    const out: SlotInterval[] = [];
    for (const del of deliveries) {
      if (del.isDemoOrTest) continue;
      const ramp = normalizeRampName(del.ramp);
      if (ramp && del.slotStart && del.slotEnd) {
        out.push({
          id: del.id,
          ramp,
          slotStart: del.slotStart,
          slotEnd: del.slotEnd,
          isCancelledOrClosed: del.stage === 'ARCHIWUM',
        });
      }
    }
    return out;
  }, [deliveries]);

  return (
    <div className="space-y-2.5">
      <div className="rounded-xl bg-[#141920] border border-[#26303D] p-3 text-[12px] text-[#97A3B4] space-y-2">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <span>Harmonogram ramp R-01..R-06 · Sloty 2h i bufor SLA 5 min</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {GATE_RAMP_SLOTS.map((slot) => (
            <span
              key={slot}
              className="px-2 py-0.5 rounded-md bg-[#0F1318] border border-[#26303D] font-mono text-[10px] font-semibold text-[#97A3B4] tabular-nums"
            >
              {slot}
            </span>
          ))}
        </div>
      </div>

      {GATE_RAMPS.map((rampCode) => {
        const rampDeliveries = deliveries.filter(
          (d) => !d.isDemoOrTest && (normalizeRampName(d.ramp) === rampCode || (d.slotStart && d.ramp === rampCode)),
        );
        const rampDispatches = dispatches.filter(
          (d) => !d.isDemoOrTest && normalizeRampName(d.ramp) === rampCode && d.status !== 'WYJECHAL',
        );
        const rampDrivers = drivers.filter(
          (dr) => !dr.isDemoOrTest && normalizeRampName(dr.dock) === rampCode && dr.status !== 'WYJECHAL',
        );

        return (
          <section key={rampCode} className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[14px] font-bold text-[#E3E8EF]">{rampCode}</span>
              <span className="text-[11px] text-[#8896AA] tabular-nums">
                Dostawy: {rampDeliveries.length} · Wydania: {rampDispatches.length} · Brama: {rampDrivers.length}
              </span>
            </div>

            {rampDispatches.map((disp) => (
              <div key={disp.id} className="rounded-lg bg-[#0F1318] border border-[#26303D] p-2 text-[12px] flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[#E3E8EF] font-mono">
                  <Truck className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
                  {disp.truckPlate} · {disp.carrierName}
                </span>
                <span className="text-[#D6983A] font-semibold">
                  {GATE_DISPATCH_STATUS_LABELS[disp.status] ?? disp.status}
                </span>
              </div>
            ))}

            {rampDeliveries.map((del) => {
              const linkedDrv = rampDrivers.find((dr) => dr.linkedDeliveryId === del.id);
              const sla = computeSlaStatus({
                slotStart: del.slotStart,
                slotEnd: del.slotEnd,
                actualArrivalAt: linkedDrv?.createdAt ?? null,
              });
              const collision =
                del.slotStart && del.slotEnd
                  ? checkRampSlotCollision(
                      { id: del.id, ramp: rampCode, slotStart: del.slotStart, slotEnd: del.slotEnd },
                      slots,
                    )
                  : { hasCollision: false };

              return (
                <div key={del.id} className="rounded-lg bg-[#0F1318] border border-[#26303D] p-2 text-[12px] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#E3E8EF]">{del.reference}</span>
                    <span
                      className={`font-semibold ${
                        sla.status === 'DELAYED' || sla.status === 'OVERDUE_WAITING'
                          ? 'text-[#E06C6C]'
                          : sla.status === 'ON_TIME'
                            ? 'text-[#3BB273]'
                            : 'text-[#8896AA]'
                      }`}
                    >
                      {sla.label}
                    </span>
                  </div>
                  {del.slotStart && del.slotEnd && (
                    <div className="text-[11px] text-[#8896AA] tabular-nums">
                      Slot 2h: {WarehouseFormatters.formatDateTimeShort(del.slotStart)} – {WarehouseFormatters.formatTimeShort(del.slotEnd)}
                    </div>
                  )}
                  {collision.hasCollision && (
                    <div className="text-[11px] text-[#E06C6C] flex items-center gap-1 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Kolizja slotu na rampie {rampCode}!</span>
                    </div>
                  )}
                </div>
              );
            })}

            {rampDeliveries.length === 0 && rampDispatches.length === 0 && rampDrivers.length === 0 && (
              <p className="text-[11px] text-[#6E7D92]">Rampa wolna</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

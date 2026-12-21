import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight, FileCheck2, Flame, Plus, Search } from 'lucide-react';
import { canManageDeliveries, type UserRole } from '../../../config/roles';
import type { GateDeliveryInput, GateUnitInput } from '../../../services/gateCrudHelper';
import { findDuplicateBookingDeliveries } from '../../../services/gateDossierActions';
import { isExportMissingReport } from '../../../services/gateSelectors';
import {
  GateStage,
  type GateAuditEntry,
  type GateDelivery,
  type GateDispatch,
  type GatePhoto,
  type GateUnit,
} from '../../../types/gate';
import type { LocalPhotoRecord } from '../../../types/t1AndBuffer';
import { WarehouseFormatters } from '../../../utils/formatters';
import type { ZebraDraftTarget } from '../../zebra/useZebraState';
import { DeliveryDetailDrawer } from './DeliveryDetailDrawer';
import { DeliveryFormModal } from './DeliveryFormModal';

type DeliveryFilter = 'ALL' | 'EXPORT' | 'IMPORT' | 'PRZYJECIE' | 'FORMOWANIE' | 'ZAMKNIETA' | 'BEZ_RAPORTU';

interface DeliveriesTabProps {
  deliveries: GateDelivery[];
  units: GateUnit[];
  dispatches?: GateDispatch[];
  photos?: GatePhoto[];
  localPhotos?: LocalPhotoRecord[];
  gateAudit?: GateAuditEntry[];
  mode?: 'MOCK' | 'FIREBASE';
  initialSelectedDeliveryId?: string | null;
  onClearInitialDelivery?: () => void;
  actorUid: string;
  userRole: UserRole;
  onRefresh?: () => Promise<void>;
  onSaveDelivery: (input: GateDeliveryInput) => Promise<{ ok: boolean; error?: string }>;
  onDeleteDelivery: (deliveryId: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveUnits: (inputs: GateUnitInput[]) => Promise<{ ok: boolean; error?: string }>;
  onDeleteUnit: (unitId: string) => Promise<{ ok: boolean; error?: string }>;
  onApproveReport: (deliveryId: string, ref: string) => Promise<{ ok: boolean; error?: string }>;
  onCloseForming: (deliveryId: string) => Promise<{ ok: boolean; error?: string }>;
  onLoadOlderDeliveries?: (afterUpdatedAt: number | null) => Promise<number>;
  onPrintUnit: (target: ZebraDraftTarget) => void;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

const FILTERS: Array<{ id: DeliveryFilter; label: string }> = [
  { id: 'ALL', label: 'Wszystkie' },
  { id: 'EXPORT', label: 'EXPORT (CFS)' },
  { id: 'IMPORT', label: 'IMPORT' },
  { id: 'PRZYJECIE', label: 'Przyjęcie' },
  { id: 'FORMOWANIE', label: 'Formowanie' },
  { id: 'ZAMKNIETA', label: 'Zamknięta' },
  { id: 'BEZ_RAPORTU', label: 'Bez raportu' },
];

export function DeliveriesTab(props: DeliveriesTabProps) {
  const { deliveries, units, initialSelectedDeliveryId, onClearInitialDelivery, userRole } = props;
  const canEditDeliveries = canManageDeliveries(userRole);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<DeliveryFilter>('ALL');
  const [hideTest, setHideTest] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<GateDelivery | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (initialSelectedDeliveryId) {
      setSelectedId(initialSelectedDeliveryId);
      onClearInitialDelivery?.();
    }
  }, [initialSelectedDeliveryId, onClearInitialDelivery]);

  const selectedDelivery = useMemo(
    () => (selectedId ? deliveries.find((d) => d.id === selectedId) ?? null : null),
    [deliveries, selectedId],
  );

  const duplicateBookingDeliveryIds = useMemo(() => {
    const dups = findDuplicateBookingDeliveries(deliveries);
    const ids = new Set<string>();
    for (const list of dups.values()) {
      for (const item of list) ids.add(item.id);
    }
    return ids;
  }, [deliveries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deliveries.filter((d) => {
      if (hideTest && d.isDemoOrTest) return false;
      if (
        q &&
        !d.reference.toLowerCase().includes(q) &&
        !d.supplier.toLowerCase().includes(q) &&
        !(d.bookingRef?.toLowerCase().includes(q) ?? false)
      ) {
        return false;
      }
      if (filter === 'EXPORT') return (d.direction ?? 'EXPORT') === 'EXPORT';
      if (filter === 'IMPORT') return d.direction === 'IMPORT';
      if (filter === 'PRZYJECIE') return d.stage === GateStage.PRZYJECIE;
      if (filter === 'FORMOWANIE') return !d.formingDone && d.stage !== GateStage.PRZYJECIE && d.stage !== GateStage.ARCHIWUM;
      if (filter === 'ZAMKNIETA') return d.formingDone;
      if (filter === 'BEZ_RAPORTU') return !d.hasExportReport;
      return true;
    });
  }, [deliveries, hideTest, search, filter]);

  return (
    <div className="px-3 py-3 space-y-3 pb-24">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-[18px] font-bold text-[#E3E8EF]">Dostawy</h1>
          <p className="text-[12px] text-[#8896AA]">{WarehouseFormatters.formatDeliveryCount(filtered.length)}</p>
        </div>
        <button
          type="button"
          disabled={!canEditDeliveries}
          title={canEditDeliveries ? 'Utwórz nową dostawę' : 'Wymaga roli Biura, Kierownika lub Administratora'}
          onClick={() => {
            if (!canEditDeliveries) {
              props.onToast('Tworzenie dostaw wymaga roli Biura, Kierownika lub Administratora.', 'warning');
              return;
            }
            setEditing(null);
            setFormOpen(true);
          }}
          className="min-h-[44px] px-3.5 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[13px] font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Nowa dostawa</span>
        </button>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-[#738296] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Szukaj po numerze, bookingu lub dostawcy…"
          className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#141920] border border-[#26303D] text-[13px] text-[#E3E8EF] placeholder:text-[#738296]"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`min-h-[38px] px-3 rounded-lg text-[12px] font-semibold border transition-colors ${
              filter === f.id
                ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]'
                : 'bg-[#141920] border-[#26303D] text-[#97A3B4]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <label className="flex items-center gap-2 text-[12px] text-[#97A3B4] min-h-[34px] cursor-pointer">
        <input type="checkbox" checked={hideTest} onChange={(e) => setHideTest(e.target.checked)} className="w-4 h-4 accent-[#6B9EC8]" />
        <span>Ukryj wpisy testowe</span>
      </label>

      {filtered.length === 0 ? (
        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-5 text-center text-[13px] text-[#8896AA]">
          Brak dostaw pasujących do wybranych filtrów.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {filtered.map((del) => {
            const delUnits = units.filter((u) => u.deliveryId === del.id);
            const missingReport = isExportMissingReport(del);
            const totalWeight = delUnits.reduce((sum, u) => sum + (u.weightKg > 0 ? u.weightKg : 0), 0);
            const isDupBooking = duplicateBookingDeliveryIds.has(del.id);
            return (
              <li key={del.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(del.id)}
                  className="w-full text-left rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#465870] p-3.5 space-y-2 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-mono text-[14px] font-bold text-[#E3E8EF]">{del.reference}</span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#1B222C] text-[#6B9EC8] border border-[#313E50]">
                          {del.direction ?? 'EXPORT'}
                        </span>
                        {del.adrUn && (
                          <span className="text-[10px] font-bold text-[#D6983A] flex items-center gap-0.5">
                            <Flame className="w-3 h-3" aria-hidden="true" />
                            ADR {del.adrUn}
                          </span>
                        )}
                        {isDupBooking && (
                          <span className="text-[10px] font-bold text-[#E06C6C]">DUPLIKAT BOOKINGU</span>
                        )}
                        {del.isDemoOrTest && <span className="text-[11px] font-semibold text-[#97A3B4]">[TEST]</span>}
                      </div>
                      <div className="text-[13px] text-[#97A3B4] truncate">
                        {del.supplier} {del.bookingRef ? `· ${del.bookingRef}` : ''}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#738296] shrink-0 mt-1" aria-hidden="true" />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]">
                    <span className="text-[#E3E8EF] tabular-nums">{WarehouseFormatters.formatPalletCount(delUnits.length)}</span>
                    <span className="text-[#8896AA] whitespace-nowrap tabular-nums">{WarehouseFormatters.formatWeightOrDash(totalWeight)}</span>
                    <span className="text-[#8896AA]">{del.ramp || '—'}</span>
                    {del.hasExportReport || del.reportSentAt ? (
                      <span className="text-[#3BB273] flex items-center gap-1">
                        <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Raport OK
                      </span>
                    ) : missingReport ? (
                      <span className="text-[#D6983A] flex items-center gap-1 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                        Brak raportu
                      </span>
                    ) : (
                      <span className="text-[#8896AA]">{del.formingDone ? 'Zamknięta' : 'W toku'}</span>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {props.onLoadOlderDeliveries && (
        <div className="pt-1 flex justify-center">
          <button
            type="button"
            onClick={() => {
              const nonDemo = deliveries.filter((d) => !d.isDemoOrTest);
              const oldest = nonDemo.length > 0 ? Math.min(...nonDemo.map((d) => d.updatedAt)) : null;
              void props.onLoadOlderDeliveries?.(oldest).then((cnt) => {
                props.onToast(cnt > 0 ? `Dociągnięto ${cnt} starszych dostaw.` : 'Brak starszych dostaw.', 'info');
              });
            }}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#141920] border border-[#313E50] text-[12px] font-semibold text-[#6B9EC8]"
          >
            Załaduj starsze dostawy
          </button>
        </div>
      )}

      <DeliveryDetailDrawer
        delivery={selectedDelivery}
        units={selectedDelivery ? units.filter((u) => u.deliveryId === selectedDelivery.id) : []}
        allUnits={units}
        dispatches={props.dispatches}
        photos={props.photos}
        localPhotos={props.localPhotos}
        gateAudit={props.gateAudit}
        mode={props.mode}
        actorUid={props.actorUid}
        userRole={props.userRole}
        onClose={() => setSelectedId(null)}
        onEdit={(d) => {
          setEditing(d);
          setFormOpen(true);
        }}
        onRefresh={props.onRefresh}
        onDeleteDelivery={props.onDeleteDelivery}
        onSaveUnits={props.onSaveUnits}
        onDeleteUnit={props.onDeleteUnit}
        onApproveReport={props.onApproveReport}
        onCloseForming={props.onCloseForming}
        onPrintUnit={props.onPrintUnit}
        onToast={props.onToast}
      />

      <DeliveryFormModal
        open={formOpen}
        initial={editing}
        actorUid={props.actorUid}
        onClose={() => setFormOpen(false)}
        onSave={props.onSaveDelivery}
      />
    </div>
  );
}

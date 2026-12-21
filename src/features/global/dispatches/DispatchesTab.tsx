import { useMemo, useState } from 'react';
import { ChevronRight, Plus, Search } from 'lucide-react';
import type { UserRole } from '../../../config/roles';
import type { GateDispatchInput } from '../../../services/gateCrudHelper';
import type {
  GateDelivery,
  GateDispatch,
  GateDispatchReopenEntry,
  GateDispatchUnit,
  GateUnit,
} from '../../../types/gate';
import { WarehouseFormatters } from '../../../utils/formatters';
import { canCloseDispatch } from '../dispatchGuards';
import { GATE_DISPATCH_STATUS_LABELS } from '../gateLabels';
import { DispatchDetailDrawer } from './DispatchDetailDrawer';
import { DispatchFormModal } from './DispatchFormModal';

type DispatchFilter = 'ALL' | 'PLANOWANY' | 'ZALADUNEK' | 'ZABLOKOWANE' | 'WYJECHAL' | 'ARCHIWUM';

interface DispatchesTabProps {
  dispatches: GateDispatch[];
  dispatchUnits: GateDispatchUnit[];
  units: GateUnit[];
  deliveries: GateDelivery[];
  reopenHistory: GateDispatchReopenEntry[];
  actorUid: string;
  userRole: UserRole;
  onSaveDispatch: (input: GateDispatchInput) => Promise<{ ok: boolean; error?: string }>;
  onAssignUnit: (dispatchId: string, unitId: string) => Promise<{ ok: boolean; error?: string }>;
  onUnassignUnit: (dispatchId: string, unitId: string) => Promise<{ ok: boolean; error?: string }>;
  onSetLoaded: (dispatchId: string, unitId: string, loaded: boolean) => Promise<{ ok: boolean; error?: string }>;
  onCloseDispatch: (dispatchId: string, overrideNote?: string) => Promise<{ ok: boolean; error?: string }>;
  onReopenDispatch: (dispatchId: string, reason: string) => Promise<{ ok: boolean; error?: string }>;
  onLoadArchived: (afterUpdatedAt: number | null) => Promise<GateDispatch[]>;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

const FILTERS: Array<{ id: DispatchFilter; label: string }> = [
  { id: 'ALL', label: 'Wszystkie' },
  { id: 'PLANOWANY', label: 'Planowane' },
  { id: 'ZALADUNEK', label: 'W załadunku' },
  { id: 'ZABLOKOWANE', label: 'Zablokowane' },
  { id: 'WYJECHAL', label: 'Wydane' },
  { id: 'ARCHIWUM', label: 'Archiwum' },
];

export function DispatchesTab(props: DispatchesTabProps) {
  const { dispatches, dispatchUnits, units, deliveries, reopenHistory, userRole } = props;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<DispatchFilter>('ALL');
  const [hideTest, setHideTest] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<GateDispatch | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadingArchive, setLoadingArchive] = useState(false);

  const selected = useMemo(
    () => (selectedId ? dispatches.find((d) => d.id === selectedId) ?? null : null),
    [dispatches, selectedId],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dispatches.filter((d) => {
      if (hideTest && d.isDemoOrTest) return false;
      if (q && !d.truckPlate.toLowerCase().includes(q) && !d.carrierName.toLowerCase().includes(q)) {
        return false;
      }
      if (filter === 'PLANOWANY') return d.status === 'PLANOWANY';
      if (filter === 'ZALADUNEK') return d.status === 'ZALADUNEK';
      if (filter === 'WYJECHAL') return d.status === 'WYJECHAL';
      if (filter === 'ARCHIWUM') return d.status === 'WYJECHAL' || Boolean(d.archived);
      if (filter === 'ZABLOKOWANE') {
        if (d.status === 'WYJECHAL') return false;
        return !canCloseDispatch({ dispatch: d, links: dispatchUnits, units, deliveries, userRole }).allowed;
      }
      return true;
    });
  }, [dispatches, dispatchUnits, units, deliveries, userRole, hideTest, search, filter]);

  const handleLoadMoreArchive = async () => {
    setLoadingArchive(true);
    try {
      const oldest = dispatches.length > 0 ? Math.min(...dispatches.map((d) => d.updatedAt)) : null;
      const loaded = await props.onLoadArchived(oldest);
      props.onToast(
        loaded.length > 0
          ? `Pobrano ${WarehouseFormatters.formatDispatchCount(loaded.length)} z archiwum.`
          : 'Brak starszych wydań w archiwum.',
        'info',
      );
    } finally {
      setLoadingArchive(false);
    }
  };

  return (
    <div className="px-3 py-3 space-y-3 pb-24">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-[18px] font-bold text-[#E3E8EF]">Wydania</h1>
          <p className="text-[12px] text-[#8896AA]">{WarehouseFormatters.formatDispatchCount(filtered.length)}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
          className="min-h-[44px] px-3.5 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[13px] font-bold flex items-center gap-1.5 shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Nowe wydanie</span>
        </button>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-[#738296] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Szukaj: rejestracja lub przewoźnik…"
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
          Brak wydań pasujących do wybranych filtrów.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {filtered.map((disp) => {
            const count = dispatchUnits.filter((l) => l.dispatchId === disp.id).length;
            const loaded = dispatchUnits.filter((l) => l.dispatchId === disp.id && l.loaded).length;
            return (
              <li key={disp.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(disp.id)}
                  className="w-full text-left rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#465870] p-3.5 space-y-1.5 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-[14px] font-bold text-[#E3E8EF]">{disp.truckPlate}</div>
                      <div className="text-[13px] text-[#97A3B4] truncate">{disp.carrierName}</div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#738296] shrink-0 mt-1" aria-hidden="true" />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]">
                    <span className={`font-semibold ${disp.status === 'WYJECHAL' ? 'text-[#3BB273]' : disp.status === 'ZALADUNEK' ? 'text-[#D6983A]' : 'text-[#97A3B4]'}`}>
                      {GATE_DISPATCH_STATUS_LABELS[disp.status]}
                    </span>
                    <span className="text-[#E3E8EF] tabular-nums">{loaded}/{count} palet</span>
                    <span className="text-[#8896AA]">{disp.ramp || '—'}</span>
                    <span className="text-[#8896AA] font-mono">{disp.sealNumber ? `Plomba: ${disp.sealNumber}` : 'Brak plomby'}</span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {filter === 'ARCHIWUM' && (
        <button
          type="button"
          disabled={loadingArchive}
          onClick={() => void handleLoadMoreArchive()}
          className="w-full min-h-[44px] rounded-xl bg-[#1B222C] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF] disabled:opacity-50"
        >
          {loadingArchive ? 'Pobieranie archiwum…' : 'Załaduj starsze z archiwum'}
        </button>
      )}

      <DispatchDetailDrawer
        dispatch={selected}
        allDispatches={dispatches}
        links={dispatchUnits}
        units={units}
        deliveries={deliveries}
        reopenHistory={reopenHistory}
        userRole={userRole}
        onClose={() => setSelectedId(null)}
        onEdit={(d) => {
          setEditing(d);
          setFormOpen(true);
        }}
        onAssignUnit={props.onAssignUnit}
        onUnassignUnit={props.onUnassignUnit}
        onSetLoaded={props.onSetLoaded}
        onCloseDispatch={props.onCloseDispatch}
        onReopenDispatch={props.onReopenDispatch}
        onToast={props.onToast}
      />

      <DispatchFormModal
        open={formOpen}
        initial={editing}
        actorUid={props.actorUid}
        onClose={() => setFormOpen(false)}
        onSave={props.onSaveDispatch}
      />
    </div>
  );
}

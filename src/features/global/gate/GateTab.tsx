import { useMemo, useState } from 'react';
import {
  Download,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { UserRole } from '../../../config/roles';
import type { GateDriverInput } from '../../../services/gateDriverRepoHelper';
import type { GateDelivery, GateDispatch, GateDriver } from '../../../types/gate';
import { buildSafeCsv, triggerCsvDownload } from '../../../utils/csvSafe';
import { WarehouseFormatters } from '../../../utils/formatters';
import { GateDriverCard } from './GateDriverCard';
import {
  GATE_DRIVER_STATUS_LABELS,
  isDriverManagerOrAdmin,
  isDriverRetentionExpired,
} from './gateDriverGuards';
import { GateDriverActionModal } from './GateDriverActionModal';
import { GateDriverFormModal } from './GateDriverFormModal';

type GateFilterId = 'ALL' | 'OPEN_YARD' | 'NA_RAMPIE' | 'WYJECHAL' | 'EXPIRED';

const FILTER_OPTIONS: ReadonlyArray<{ id: GateFilterId; label: string }> = [
  { id: 'ALL', label: 'Wszystkie' },
  { id: 'OPEN_YARD', label: 'Na bramie i placu' },
  { id: 'NA_RAMPIE', label: 'Na rampie' },
  { id: 'WYJECHAL', label: 'Wyjechały' },
  { id: 'EXPIRED', label: 'Po retencji' },
];

interface GateTabProps {
  drivers: GateDriver[];
  deliveries: GateDelivery[];
  dispatches: GateDispatch[];
  actorUid: string;
  userRole: UserRole;
  mode?: 'MOCK' | 'FIREBASE';
  onRefresh?: () => Promise<void>;
  onSaveDriver: (input: GateDriverInput) => Promise<{ ok: boolean; error?: string }>;
  onCheckout: (driverId: string) => Promise<{ ok: boolean; error?: string }>;
  onUndoCheckout: (driverId: string) => Promise<{ ok: boolean; error?: string }>;
  onAnonymizeExpired: () => Promise<{ ok: boolean; data?: number; error?: string }>;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function GateTab({
  drivers,
  deliveries,
  dispatches,
  actorUid,
  userRole,
  mode = 'MOCK',
  onRefresh,
  onSaveDriver,
  onCheckout,
  onUndoCheckout,
  onAnonymizeExpired,
  onToast,
}: GateTabProps) {
  const [filter, setFilter] = useState<GateFilterId>('ALL');
  const [search, setSearch] = useState('');
  const [hideDemo, setHideDemo] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<GateDriver | null>(null);
  const [actionTarget, setActionTarget] = useState<GateDriver | null>(null);
  const [checkoutTarget, setCheckoutTarget] = useState<GateDriver | null>(null);
  const [undoTarget, setUndoTarget] = useState<GateDriver | null>(null);
  const [anonymizeConfirmOpen, setAnonymizeConfirmOpen] = useState(false);
  const [csvConfirmOpen, setCsvConfirmOpen] = useState(false);

  const canManage = isDriverManagerOrAdmin(userRole);
  const now = Date.now();

  const expiredCount = useMemo(
    () => drivers.filter((d) => (!hideDemo || !d.isDemoOrTest) && isDriverRetentionExpired(d, now)).length,
    [drivers, hideDemo, now],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drivers.filter((d) => {
      if (hideDemo && d.isDemoOrTest) return false;
      if (filter === 'OPEN_YARD' && d.status !== 'OCZEKUJE' && d.status !== 'NA_PLACU') return false;
      if (filter === 'NA_RAMPIE' && d.status !== 'NA_RAMPIE') return false;
      if (filter === 'WYJECHAL' && d.status !== 'WYJECHAL') return false;
      if (filter === 'EXPIRED' && !isDriverRetentionExpired(d, now)) return false;
      if (!q) return true;
      const hay = `${d.tractorPlate} ${d.trailerPlate} ${d.carrier} ${d.driverName} ${d.bookingRef} ${d.dock}`.toLowerCase();
      return hay.includes(q);
    });
  }, [drivers, hideDemo, filter, search, now]);

  const handleExportCsv = () => {
    setCsvConfirmOpen(false);
    const today = new Date().toISOString().slice(0, 10);
    const headers = ['ID', 'Ciągnik', 'Naczepa', 'Przewoźnik', 'Kierowca', 'Awizacja', 'Rampa', 'Status', 'Wjazd', 'Wyjazd', 'Retencja do', 'Zanonimizowano'];
    const rows = filtered.map((d) => [
      d.id,
      d.tractorPlate,
      d.trailerPlate,
      d.carrier,
      d.driverName,
      d.bookingRef,
      d.dock,
      GATE_DRIVER_STATUS_LABELS[d.status],
      WarehouseFormatters.formatDateTimeShort(d.createdAt),
      d.checkedOutAt ? WarehouseFormatters.formatDateTimeShort(d.checkedOutAt) : '',
      d.retentionExpiresAt ? WarehouseFormatters.formatDateTimeShort(d.retentionExpiresAt) : '',
      d.anonymizedAt ? WarehouseFormatters.formatDateTimeShort(d.anonymizedAt) : '',
    ]);
    triggerCsvDownload(`brama-${today}.csv`, buildSafeCsv(headers, rows));
    onToast(`Wyeksportowano ${filtered.length} wpisów do pliku brama-${today}.csv.`, 'info');
  };

  const deliveryRefMap = useMemo(() => new Map(deliveries.map((d) => [d.id, d.reference])), [deliveries]);
  const dispatchPlateMap = useMemo(() => new Map(dispatches.map((d) => [d.id, d.truckPlate])), [dispatches]);

  return (
    <div className="space-y-3.5 pb-4">
      {/* Jedyne główne CTA ekranu + akcje managerskie */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
          className="min-h-[46px] px-4 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[14px] font-semibold hover:bg-[#82B0D6] flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Zarejestruj wjazd</span>
        </button>

        {canManage && (
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            <button
              type="button"
              onClick={() => setCsvConfirmOpen(true)}
              className="min-h-[42px] px-3 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[12px] font-semibold text-[#E3E8EF] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#97A3B4]" aria-hidden="true" />
              <span>Eksport CSV</span>
            </button>
            <button
              type="button"
              disabled={expiredCount === 0}
              onClick={() => setAnonymizeConfirmOpen(true)}
              className="min-h-[42px] px-3 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#D6983A] text-[12px] font-semibold text-[#D6983A] disabled:opacity-45 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Anonimizuj przeterminowane ({expiredCount})</span>
            </button>
          </div>
        )}
      </div>

      {/* Nota RODO / TTL */}
      <div className="rounded-xl bg-[#141920] border border-[#26303D] px-3.5 py-2.5 flex items-start gap-2.5 text-[12px] text-[#97A3B4] leading-snug">
        <ShieldCheck className="w-4 h-4 text-[#6B9EC8] shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          Otwarte wjazdy nie mają terminu usunięcia. Retencja 90 dni liczy się dopiero po wyjeździe.
          Lokalna anonimizacja nie zastępuje serwerowej polityki wygasania danych.
        </span>
      </div>

      {/* Szukajka + filtry flex-wrap */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-[#8896AA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Szukaj po tablicy, przewoźniku, awizacji..."
            className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[14px] text-[#E3E8EF]"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`min-h-[38px] px-3 rounded-lg border text-[12px] font-semibold transition-colors ${
                  active
                    ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#141920] border-[#26303D] text-[#97A3B4] hover:text-[#E3E8EF]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <label className="inline-flex items-center gap-2 text-[12px] text-[#97A3B4] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={hideDemo}
            onChange={(e) => setHideDemo(e.target.checked)}
            className="w-4 h-4 accent-[#6B9EC8] rounded"
          />
          <span>Ukryj wpisy testowe</span>
        </label>
      </div>

      {/* Lista kart 360px */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#141920] border border-[#26303D] p-6 text-center text-[13px] text-[#8896AA]">
          Brak wpisów spełniających kryteria wyszukiwania.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((drv) => (
            <GateDriverCard
              key={drv.id}
              driver={drv}
              now={now}
              canManage={canManage}
              deliveryRef={drv.linkedDeliveryId ? deliveryRefMap.get(drv.linkedDeliveryId) : undefined}
              dispatchPlate={drv.linkedDispatchId ? dispatchPlateMap.get(drv.linkedDispatchId) : undefined}
              onEdit={(target) => {
                setEditing(target);
                setModalOpen(true);
              }}
              onOpenActions={setActionTarget}
              onCheckout={setCheckoutTarget}
              onUndoCheckout={setUndoTarget}
            />
          ))}
        </div>
      )}

      <GateDriverFormModal
        open={modalOpen}
        editing={editing}
        deliveries={deliveries}
        dispatches={dispatches}
        actorUid={actorUid}
        onSave={onSaveDriver}
        onClose={() => setModalOpen(false)}
      />

      <GateDriverActionModal
        driver={actionTarget}
        deliveries={deliveries}
        dispatches={dispatches}
        actorUid={actorUid}
        userRole={userRole}
        mode={mode}
        onClose={() => setActionTarget(null)}
        onRefresh={onRefresh ?? (async () => {})}
        onToast={onToast}
      />

      <ConfirmDialog
        open={checkoutTarget !== null}
        title="Potwierdź wyjazd pojazdu"
        description={
          checkoutTarget
            ? `Pojazd ${checkoutTarget.tractorPlate} opuści plac. Od tej chwili zacznie się 90-dniowy okres retencji danych.`
            : ''
        }
        confirmLabel="Potwierdź wyjazd"
        onCancel={() => setCheckoutTarget(null)}
        onConfirm={() => {
          const target = checkoutTarget;
          setCheckoutTarget(null);
          if (!target) return;
          void onCheckout(target.id).then((res) => {
            onToast(res.ok ? `Zarejestrowano wyjazd ${target.tractorPlate}.` : (res.error ?? 'Błąd wyjazdu.'), res.ok ? 'info' : 'danger');
          });
        }}
      />

      <ConfirmDialog
        open={undoTarget !== null}
        title="Cofnąć wyjazd pojazdu?"
        description={
          undoTarget
            ? `Pojazd ${undoTarget.tractorPlate} wróci do statusu Na placu, a termin retencji zostanie wyczyszczony.`
            : ''
        }
        confirmLabel="Cofnij wyjazd"
        onCancel={() => setUndoTarget(null)}
        onConfirm={() => {
          const target = undoTarget;
          setUndoTarget(null);
          if (!target) return;
          void onUndoCheckout(target.id).then((res) => {
            onToast(res.ok ? `Cofnięto wyjazd ${target.tractorPlate}.` : (res.error ?? 'Błąd cofania.'), res.ok ? 'warning' : 'danger');
          });
        }}
      />

      <ConfirmDialog
        open={anonymizeConfirmOpen}
        title="Anonimizacja przeterminowanych wpisów"
        description={`Czy zanonimizować ${expiredCount} przeterminowanych wpisów po wyjeździe (>90 dni)? Imiona, uwagi i tablice zostaną trwale usunięte.`}
        confirmLabel="Anonimizuj"
        destructive
        onCancel={() => setAnonymizeConfirmOpen(false)}
        onConfirm={() => {
          setAnonymizeConfirmOpen(false);
          void onAnonymizeExpired().then((res) => {
            onToast(
              res.ok ? `Zanonimizowano wpisów: ${res.data ?? 0}.` : (res.error ?? 'Błąd anonimizacji.'),
              res.ok ? 'warning' : 'danger',
            );
          });
        }}
      />

      <ConfirmDialog
        open={csvConfirmOpen}
        title="Eksport danych osobowych (CSV)"
        description={`Plik brama-${new Date().toISOString().slice(0, 10)}.csv może zawierać dane kierowców i numery rejestracyjne. Upewnij się, że eksportujesz je wyłącznie na uprawnione urządzenie.`}
        confirmLabel="Pobierz CSV"
        onCancel={() => setCsvConfirmOpen(false)}
        onConfirm={handleExportCsv}
      />
    </div>
  );
}

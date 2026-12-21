import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Download,
  History,
  Lock,
  MapPin,
  Printer,
  Search,
  Unlock,
} from 'lucide-react';
import type { UserRole } from '../../../config/roles';
import { buildGateCfsCompleteCsv } from '../../../services/gateCsvExporter';
import { computeGlobalDashboardSummary, isExportMissingReport } from '../../../services/gateSelectors';
import type {
  GateAuditEntry,
  GateDelivery,
  GateDispatch,
  GateDispatchReopenEntry,
  GateDispatchUnit,
  GateDriver,
  GatePhoto,
  GateUnit,
  GateUnitStatus,
} from '../../../types/gate';
import type { LocalPhotoRecord } from '../../../types/t1AndBuffer';
import { triggerCsvDownload } from '../../../utils/csvSafe';
import { WarehouseFormatters } from '../../../utils/formatters';
import type { ZebraDraftTarget } from '../../zebra/useZebraState';
import { isManagerOrAdminRole } from '../dispatchGuards';
import { formatGateUnitStatus } from '../gateLabels';
import { InventoryFloorAlleysView } from './InventoryFloorAlleysView';
import { InventoryModals } from './InventoryModals';
import { InventoryRampScheduleView } from './InventoryRampScheduleView';

type InventoryViewTab = 'ALLEYS' | 'SCHEDULE' | 'REGISTRY';
type InventoryFilter = 'ALL' | 'NA_STANIE' | 'ZALADUNEK' | 'ZABLOKOWANA' | 'USZKODZONA' | 'BEZ_RAPORTU';

interface InventoryTabProps {
  deliveries: GateDelivery[];
  units: GateUnit[];
  dispatches: GateDispatch[];
  dispatchUnits?: GateDispatchUnit[];
  reopenHistory?: GateDispatchReopenEntry[];
  drivers?: GateDriver[];
  photos: GatePhoto[];
  localPhotos?: LocalPhotoRecord[];
  gateAudit?: GateAuditEntry[];
  actorUid?: string;
  mode?: 'MOCK' | 'FIREBASE';
  userRole: UserRole;
  onRefresh?: () => Promise<void>;
  onUpdateUnit: (input: {
    unitId: string;
    patch: { location?: string; status?: GateUnitStatus; isDamaged?: boolean; damageNote?: string; blockReason?: string };
    reason?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onLoadOlderUnits?: (afterUpdatedAt: number | null) => Promise<number>;
  onPrintUnit: (target: ZebraDraftTarget) => void;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

const VIEW_TABS: Array<{ id: InventoryViewTab; label: string }> = [
  { id: 'ALLEYS', label: 'Stany posadzkowe' },
  { id: 'SCHEDULE', label: 'Harmonogram ruchów' },
  { id: 'REGISTRY', label: 'Kartoteka E-Bramy' },
];

const FILTERS: Array<{ id: InventoryFilter; label: string }> = [
  { id: 'ALL', label: 'Wszystkie' },
  { id: 'NA_STANIE', label: 'Dostępne' },
  { id: 'ZALADUNEK', label: 'W załadunku' },
  { id: 'ZABLOKOWANA', label: 'Zablokowane' },
  { id: 'USZKODZONA', label: 'Uszkodzone' },
  { id: 'BEZ_RAPORTU', label: 'Bez raportu' },
];

export function InventoryTab(props: InventoryTabProps) {
  const { deliveries, units, dispatches, photos, userRole } = props;
  const [viewTab, setViewTab] = useState<InventoryViewTab>('ALLEYS');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<InventoryFilter>('ALL');
  const [hideTest, setHideTest] = useState(true);
  const [blockTarget, setBlockTarget] = useState<GateUnit | null>(null);
  const [unblockTarget, setUnblockTarget] = useState<GateUnit | null>(null);
  const [damageTarget, setDamageTarget] = useState<GateUnit | null>(null);
  const [locationTarget, setLocationTarget] = useState<GateUnit | null>(null);
  const [editingUnit, setEditingUnit] = useState<GateUnit | null>(null);
  const [tracingUnit, setTracingUnit] = useState<GateUnit | null>(null);
  const [operationalPrintOpen, setOperationalPrintOpen] = useState(false);
  const [cirPrintOpen, setCirPrintOpen] = useState(false);
  const [csv6ConfirmOpen, setCsv6ConfirmOpen] = useState(false);

  const summary = useMemo(
    () => computeGlobalDashboardSummary({ deliveries, units, dispatches, photos }),
    [deliveries, units, dispatches, photos],
  );

  const visibleUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return units.filter((u) => {
      if (hideTest && u.isDemoOrTest) return false;
      if (u.status === 'WYDANA') return false;
      const del = deliveries.find((d) => d.id === u.deliveryId);
      if (
        q &&
        !u.unitCode.toLowerCase().includes(q) &&
        !(del?.reference.toLowerCase().includes(q) ?? false) &&
        !(u.location?.toLowerCase().includes(q) ?? false)
      ) {
        return false;
      }
      if (filter === 'NA_STANIE') return u.status === 'NA_STANIE';
      if (filter === 'ZALADUNEK') return u.status === 'ZALADUNEK';
      if (filter === 'ZABLOKOWANA') return u.status === 'ZABLOKOWANA';
      if (filter === 'USZKODZONA') return Boolean(u.isDamaged);
      if (filter === 'BEZ_RAPORTU') return del ? isExportMissingReport(del) : true;
      return true;
    });
  }, [units, deliveries, hideTest, search, filter]);

  const totalWeight = visibleUnits.reduce((sum, u) => sum + (u.weightKg > 0 ? u.weightKg : 0), 0);
  const blockedOrDamagedCount = visibleUnits.filter((u) => u.status === 'ZABLOKOWANA' || u.isDamaged).length;
  const isManager = isManagerOrAdminRole(userRole);

  const exportDataset = useMemo(
    () => ({
      deliveries: hideTest ? deliveries.filter((d) => !d.isDemoOrTest) : deliveries,
      units: hideTest ? units.filter((u) => !u.isDemoOrTest) : units,
      dispatchUnits: props.dispatchUnits ?? [],
      dispatches: hideTest ? dispatches.filter((d) => !d.isDemoOrTest) : dispatches,
      drivers: hideTest ? (props.drivers ?? []).filter((d) => !d.isDemoOrTest) : (props.drivers ?? []),
      reopenHistory: props.reopenHistory ?? [],
      includeDrivers: isManager,
    }),
    [hideTest, deliveries, units, props.dispatchUnits, dispatches, props.drivers, props.reopenHistory, isManager],
  );

  const handleConfirmCsv6 = () => {
    setCsv6ConfirmOpen(false);
    const csv = buildGateCfsCompleteCsv(exportDataset);
    triggerCsvDownload(`gate-cfs-6sekcji-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    props.onToast('Wyeksportowano pełny raport CSV (6 sekcji).', 'info');
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      props.onToast(`Skopiowano kod ${code}.`, 'info');
    } catch {
      props.onToast('Nie udało się skopiować kodu.', 'warning');
    }
  };

  return (
    <div className="px-3 py-3 space-y-3 pb-24">
      <div className="no-print space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[18px] font-bold text-[#E3E8EF]">Stany CFS</h1>
            <p className="text-[12px] text-[#8896AA]">{WarehouseFormatters.formatPalletCount(visibleUnits.length)}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => (isManager ? setCsv6ConfirmOpen(true) : handleConfirmCsv6())}
              className="min-h-[40px] px-2.5 rounded-xl bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
              <span>CSV (6)</span>
            </button>
            <button
              type="button"
              onClick={() => setOperationalPrintOpen(true)}
              className="min-h-[40px] px-2.5 rounded-xl bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center gap-1"
            >
              <Printer className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
              <span>Raport A4</span>
            </button>
            {blockedOrDamagedCount > 0 && (
              <button
                type="button"
                onClick={() => setCirPrintOpen(true)}
                className="min-h-[40px] px-2.5 rounded-xl bg-[#E06C6C]/15 border border-[#E06C6C]/50 text-[12px] font-semibold text-[#E06C6C] flex items-center gap-1"
              >
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Protokół C.I.R.</span>
              </button>
            )}
          </div>
        </div>

        {/* 3 widoki CFS: Stany posadzkowe / Harmonogram ruchów / Kartoteka E-Bramy */}
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Widoki stanów CFS">
          {VIEW_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={viewTab === t.id}
              onClick={() => setViewTab(t.id)}
              className={`min-h-[38px] px-3 rounded-xl text-[12px] font-semibold border transition-colors ${
                viewTab === t.id
                  ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]'
                  : 'bg-[#141920] border-[#26303D] text-[#97A3B4]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5">
            <div className="text-[11px] text-[#8896AA]">Dostępne / Waga akt.</div>
            <div className="text-[15px] font-bold text-[#E3E8EF] tabular-nums">
              {summary.inStock} · {WarehouseFormatters.formatWeightOrDash(totalWeight)}
            </div>
          </div>
          <div className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5">
            <div className="text-[11px] text-[#8896AA]">Blokady / Bez raportu</div>
            <div className="text-[15px] font-bold tabular-nums text-[#E06C6C]">
              {blockedOrDamagedCount} <span className="text-[#D6983A]">/ {summary.missingExportReports}</span>
            </div>
          </div>
        </div>

        {viewTab === 'ALLEYS' && (
          <InventoryFloorAlleysView
            units={units}
            deliveries={deliveries}
            onSelectUnitEdit={setEditingUnit}
            onSelectUnitTrace={setTracingUnit}
          />
        )}

        {viewTab === 'SCHEDULE' && (
          <InventoryRampScheduleView
            deliveries={deliveries}
            dispatches={dispatches}
            drivers={props.drivers ?? []}
          />
        )}

        {viewTab === 'REGISTRY' && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#738296] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Szukaj: kod palety, dostawa, alejka…" className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#141920] border border-[#26303D] text-[13px] text-[#E3E8EF] placeholder:text-[#738296]" />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => (
                <button key={f.id} type="button" onClick={() => setFilter(f.id)} className={`min-h-[36px] px-2.5 rounded-lg text-[12px] font-semibold border ${filter === f.id ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]' : 'bg-[#141920] border-[#26303D] text-[#97A3B4]'}`}>
                  {f.label}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 text-[12px] text-[#97A3B4] min-h-[32px] cursor-pointer">
              <input type="checkbox" checked={hideTest} onChange={(e) => setHideTest(e.target.checked)} className="w-4 h-4 accent-[#6B9EC8]" />
              <span>Ukryj wpisy testowe</span>
            </label>

            {visibleUnits.length === 0 ? (
              <div className="rounded-xl bg-[#141920] border border-[#26303D] p-5 text-center text-[13px] text-[#8896AA]">Brak palet spełniających kryteria.</div>
            ) : (
              <ul className="space-y-2.5">
                {visibleUnits.map((u) => {
                  const del = deliveries.find((d) => d.id === u.deliveryId);
                  const missingReport = del ? isExportMissingReport(del) : true;
                  return (
                    <li key={u.id} className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-[14px] font-bold text-[#E3E8EF] break-all">{u.unitCode}</div>
                          <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-[#8896AA]">
                            <span>{del?.reference ?? '—'}</span>
                            <span>{u.unitType ?? 'EUR'}</span>
                            <span>{u.location || '—'}</span>
                            <span className="whitespace-nowrap tabular-nums">{WarehouseFormatters.formatWeightOrDash(u.weightKg)}</span>
                          </div>
                        </div>
                        <span className={`text-[12px] font-semibold shrink-0 ${u.status === 'ZABLOKOWANA' || u.isDamaged ? 'text-[#E06C6C]' : u.status === 'ZALADUNEK' ? 'text-[#D6983A]' : 'text-[#3BB273]'}`}>
                          {formatGateUnitStatus(u.status, u.isDamaged)}
                        </span>
                      </div>
                      {(u.blockReason || u.damageNote || missingReport) && (
                        <div className="flex flex-wrap gap-x-2 text-[12px]">
                          {missingReport && <span className="text-[#D6983A] flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />Brak raportu</span>}
                          {u.blockReason && <span className="text-[#E06C6C]">Blokada: {u.blockReason}</span>}
                          {u.damageNote && <span className="text-[#E06C6C]">Szkoda: {u.damageNote}</span>}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" onClick={() => setLocationTarget(u)} className="min-h-[36px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" aria-hidden="true" /><span>Miejsce</span>
                        </button>
                        <button type="button" onClick={() => setTracingUnit(u)} className="min-h-[36px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#97A3B4] flex items-center gap-1">
                          <History className="w-3.5 h-3.5" aria-hidden="true" /><span>Trace</span>
                        </button>
                        {u.status === 'ZABLOKOWANA' ? (
                          <button type="button" disabled={!isManager} onClick={() => setUnblockTarget(u)} className="min-h-[36px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#3BB273] flex items-center gap-1 disabled:opacity-40">
                            <Unlock className="w-3.5 h-3.5" aria-hidden="true" /><span>Odblokuj</span>
                          </button>
                        ) : (
                          <button type="button" onClick={() => setBlockTarget(u)} className="min-h-[36px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E06C6C] flex items-center gap-1">
                            <Lock className="w-3.5 h-3.5" aria-hidden="true" /><span>Zablokuj</span>
                          </button>
                        )}
                        <button type="button" onClick={() => setDamageTarget(u)} className="min-h-[36px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#D6983A]">Szkoda</button>
                        <button type="button" onClick={() => void copyCode(u.unitCode)} className="min-h-[36px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#97A3B4] flex items-center gap-1">
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" /><span>Kopiuj</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => props.onPrintUnit({
                            templateType: 'PALETA',
                            targetId: u.id,
                            code: u.unitCode,
                            title: del?.reference ?? 'Gate CFS',
                            subtitle: `${u.unitType ?? 'EUR'} · ${u.location || '—'}`,
                            metaLine: del?.supplier,
                            weightText: WarehouseFormatters.formatWeightOrDash(u.weightKg),
                          })}
                          className="min-h-[36px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#6B9EC8] flex items-center gap-1"
                        >
                          <Printer className="w-3.5 h-3.5" aria-hidden="true" /><span>Etykieta</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {props.onLoadOlderUnits && (
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    const nonDemo = units.filter((u) => !u.isDemoOrTest);
                    const oldest = nonDemo.length > 0 ? Math.min(...nonDemo.map((u) => u.updatedAt)) : null;
                    void props.onLoadOlderUnits?.(oldest).then((cnt) => {
                      props.onToast(cnt > 0 ? `Dociągnięto ${cnt} starszych palet.` : 'Brak starszych palet.', 'info');
                    });
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#141920] border border-[#313E50] text-[12px] font-semibold text-[#6B9EC8]"
                >
                  Załaduj starsze palety
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <InventoryModals
        deliveries={deliveries}
        units={units}
        dispatches={dispatches}
        photos={photos}
        localPhotos={props.localPhotos ?? []}
        gateAudit={props.gateAudit ?? []}
        exportDataset={exportDataset}
        actorUid={props.actorUid ?? 'system'}
        mode={props.mode ?? 'MOCK'}
        blockTarget={blockTarget}
        unblockTarget={unblockTarget}
        damageTarget={damageTarget}
        locationTarget={locationTarget}
        editingUnit={editingUnit}
        tracingUnit={tracingUnit}
        operationalPrintOpen={operationalPrintOpen}
        cirPrintOpen={cirPrintOpen}
        csv6ConfirmOpen={csv6ConfirmOpen}
        onCloseBlock={() => setBlockTarget(null)}
        onCloseUnblock={() => setUnblockTarget(null)}
        onCloseDamage={() => setDamageTarget(null)}
        onCloseLocation={() => setLocationTarget(null)}
        onCloseEditingUnit={() => setEditingUnit(null)}
        onCloseTracingUnit={() => setTracingUnit(null)}
        onCloseOperationalPrint={() => setOperationalPrintOpen(false)}
        onCloseCirPrint={() => setCirPrintOpen(false)}
        onCloseCsv6Confirm={() => setCsv6ConfirmOpen(false)}
        onConfirmCsv6={handleConfirmCsv6}
        onUpdateUnit={props.onUpdateUnit}
        onRefresh={props.onRefresh ?? (async () => {})}
        onToast={props.onToast}
      />
    </div>
  );
}

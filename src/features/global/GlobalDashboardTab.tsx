import {
  AlertTriangle,
  Box,
  Camera,
  ChevronRight,
  CopyCheck,
  DoorOpen,
  FileSpreadsheet,
  Flame,
  LayoutGrid,
  PackagePlus,
  Truck,
  Users,
  Wifi,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { findDuplicateBookingDeliveries } from '../../services/gateDossierActions';
import { isExportMissingReport } from '../../services/gateSelectors';
import type { GlobalTab } from '../../types/auth';
import { GateStage, type GateDelivery, type GateScopeFilter, type GlobalDashboardSummary } from '../../types/gate';
import type { ConnectionState } from '../../types/sync';
import { AlertSummaryStrip } from './AlertSummaryStrip';

interface ModuleTile {
  index: string;
  id: GlobalTab;
  label: string;
  scope: Exclude<GateScopeFilter, 'WSZYSTKO'> | 'OBA';
  icon: typeof LayoutGrid;
}

const MODULE_TILES: readonly ModuleTile[] = [
  { index: '01', id: 'PULPIT', label: 'Pulpit', scope: 'OBA', icon: LayoutGrid },
  { index: '02', id: 'DOSTAWY', label: 'Dostawy', scope: 'MAGAZYN', icon: PackagePlus },
  { index: '03', id: 'WYDANIA', label: 'Wydania', scope: 'BIURO', icon: Truck },
  { index: '04', id: 'STANY', label: 'Stany', scope: 'MAGAZYN', icon: Box },
  { index: '05', id: 'BRAMA', label: 'Brama', scope: 'MAGAZYN', icon: DoorOpen },
  { index: '06', id: 'ZESPOL', label: 'Zespół i log', scope: 'BIURO', icon: Users },
];

const SCOPES: readonly { id: GateScopeFilter; label: string }[] = [
  { id: 'WSZYSTKO', label: 'WSZYSTKO' },
  { id: 'BIURO', label: 'BIURO' },
  { id: 'MAGAZYN', label: 'MAGAZYN' },
];

interface GlobalDashboardTabProps {
  activeTab: GlobalTab;
  scope: GateScopeFilter;
  summary: GlobalDashboardSummary;
  connection: ConnectionState;
  pendingCount: number;
  repoMode: 'MOCK' | 'FIREBASE';
  authProvider?: 'LOCAL_PASS' | 'FIREBASE' | 'MOCK';
  deliveries: readonly GateDelivery[];
  onChangeScope: (scope: GateScopeFilter) => void;
  onNavigate: (tab: GlobalTab) => void;
  onOpenDelivery: (deliveryId: string) => void;
  onOpenShiftHandover?: () => void;
}

export function GlobalDashboardTab({
  activeTab,
  scope,
  summary,
  connection,
  pendingCount,
  repoMode,
  authProvider,
  deliveries,
  onChangeScope,
  onNavigate,
  onOpenDelivery,
  onOpenShiftHandover,
}: GlobalDashboardTabProps) {
  const visibleTiles = MODULE_TILES.filter((t) =>
    scope === 'WSZYSTKO' ? true : t.scope === 'OBA' || t.scope === scope,
  );

  const realActiveDeliveries = deliveries.filter((d) => !d.isDemoOrTest && d.stage !== GateStage.ARCHIWUM);
  const missingReportDeliveries = realActiveDeliveries.filter(isExportMissingReport);
  const adrDeliveries = realActiveDeliveries.filter((d) => Boolean(d.adrUn));
  const duplicateBookings = Array.from(findDuplicateBookingDeliveries(deliveries).entries());

  const connectionLabel =
    connection === 'LIVE'
      ? 'Połączenie aktywne — zmiany zapisywane na bieżąco.'
      : connection === 'SYNC'
        ? `Trwa wysyłanie oczekujących zmian (${pendingCount}).`
        : 'Praca bez sieci — zmiany zapisywane lokalnie w telefonie.';

  const ConnectionIcon =
    connection === 'LIVE' ? Wifi : connection === 'SYNC' ? RefreshCw : WifiOff;

  const connColor =
    connection === 'LIVE'
      ? 'text-[#3BB273]'
      : connection === 'SYNC'
        ? 'text-[#D6983A]'
        : 'text-[#E06C6C]';

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div
          className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-xl bg-[#0F1318] border border-[#26303D]"
          role="tablist"
          aria-label="Filtr stanowiska Global"
        >
          {SCOPES.map((s) => {
            const active = scope === s.id;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeScope(s.id)}
                className={`min-h-[40px] px-2.5 sm:px-3 rounded-lg text-[12px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#1B222C] border border-[#6B9EC8] text-[#E3E8EF]'
                    : 'text-[#8896AA] hover:text-[#E3E8EF] border border-transparent'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenShiftHandover && (
            <button
              type="button"
              onClick={onOpenShiftHandover}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#141920] border border-[#6B9EC8]/55 hover:border-[#6B9EC8] flex items-center gap-2 text-[13px] font-semibold text-[#E3E8EF] transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
              <span>Raport zmiany</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('KARTOTEKA')}
            className="min-h-[44px] flex-1 sm:flex-initial px-3.5 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] flex items-center justify-between sm:justify-start gap-2 text-[13px] font-semibold text-[#E3E8EF] transition-colors whitespace-nowrap"
          >
            <span className="flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
              <span>Kartoteka</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="font-mono text-[12px] tabular-nums text-[#6B9EC8] bg-[#6B9EC81F] px-1.5 py-0.5 rounded-md">
                {summary.photoCount}
              </span>
              <ChevronRight className="w-4 h-4 text-[#8896AA]" aria-hidden="true" />
            </span>
          </button>
        </div>
      </div>

      <AlertSummaryStrip summary={summary} />

      <section aria-label="Moduły działu Global">
        <div className="grid grid-cols-1 min-[340px]:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {visibleTiles.map((tile) => {
            const Icon = tile.icon;
            const active = activeTab === tile.id;
            return (
              <button
                key={tile.id}
                type="button"
                onClick={() => onNavigate(tile.id)}
                className={`min-h-[84px] p-4 rounded-2xl border text-left transition-colors flex flex-col justify-between ${
                  active
                    ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#141920] border-[#26303D] hover:border-[#465870] text-[#97A3B4]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className={`font-mono text-[12px] font-semibold tabular-nums ${active ? 'text-[#6B9EC8]' : 'text-[#8896AA]'}`}>
                    {tile.index}
                  </span>
                  <Icon className={`w-[18px] h-[18px] ${active ? 'text-[#6B9EC8]' : 'text-[#8896AA]'}`} aria-hidden="true" />
                </div>
                <div className="text-[15px] font-semibold text-[#E3E8EF] mt-2">{tile.label}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Klikalne alerty CFS: duplikaty bookingu, brakujące raporty 100%, ADR */}
      {(duplicateBookings.length > 0 || missingReportDeliveries.length > 0 || adrDeliveries.length > 0) && (
        <section aria-label="Alerty operacyjne CFS" className="space-y-2">
          {duplicateBookings.map(([normBooking, dups]) => (
            <button
              key={`dup-${normBooking}`}
              type="button"
              onClick={() => onOpenDelivery(dups[0].id)}
              className="w-full text-left rounded-xl bg-[#141920] border border-[#E06C6C]/50 hover:border-[#E06C6C] px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors"
            >
              <div className="min-w-0 flex items-start gap-2.5">
                <CopyCheck className="w-4 h-4 text-[#E06C6C] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#E06C6C]">
                    Duplikat bookingu EXPORT: <span className="font-mono">{dups[0].bookingRef || normBooking}</span>
                  </div>
                  <div className="text-[12px] text-[#97A3B4] truncate">
                    Dotyczy: {dups.map((d) => d.reference).join(', ')}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#E06C6C] shrink-0" aria-hidden="true" />
            </button>
          ))}

          {missingReportDeliveries.map((del) => (
            <button
              key={`rep-${del.id}`}
              type="button"
              onClick={() => onOpenDelivery(del.id)}
              className="w-full text-left rounded-xl bg-[#141920] border border-[#D6983A]/45 hover:border-[#D6983A] px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors"
            >
              <div className="min-w-0 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#D6983A] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#D6983A]">
                    Brak raportu 100%: <span className="font-mono">{del.reference}</span>
                  </div>
                  <div className="text-[12px] text-[#97A3B4] truncate">
                    {del.supplier} · Kliknij, aby uzupełnić raport i zdjąć blokadę wydania
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#D6983A] shrink-0" aria-hidden="true" />
            </button>
          ))}

          {adrDeliveries.map((del) => (
            <button
              key={`adr-${del.id}`}
              type="button"
              onClick={() => onOpenDelivery(del.id)}
              className="w-full text-left rounded-xl bg-[#141920] border border-[#D6983A]/35 hover:border-[#D6983A] px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors"
            >
              <div className="min-w-0 flex items-start gap-2.5">
                <Flame className="w-4 h-4 text-[#D6983A] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#E3E8EF]">
                    Przesyłka ADR <span className="font-mono text-[#D6983A]">UN {del.adrUn}</span> · {del.reference}
                  </div>
                  <div className="text-[12px] text-[#97A3B4] truncate">
                    Klasa {del.adrClass || '—'} · Strefa: {del.ramp || 'ADR-STREFA'}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#8896AA] shrink-0" aria-hidden="true" />
            </button>
          ))}
        </section>
      )}

      <div className="rounded-xl bg-[#141920] border border-[#26303D] px-4 py-3.5 flex items-center gap-3">
        <span className="w-9 h-9 rounded-lg bg-[#1B222C] flex items-center justify-center shrink-0">
          <ConnectionIcon className={`w-4 h-4 ${connColor}`} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-[#E3E8EF]">{connectionLabel}</div>
          <div className="text-[12px] text-[#8896AA] mt-0.5 tabular-nums">
            {repoMode === 'FIREBASE'
              ? 'Połączono z chmurą magazynu.'
              : authProvider === 'LOCAL_PASS'
                ? 'Tryb lokalny (login i hasło) — dane zapisywane w pamięci tego urządzenia.'
                : 'Tryb podglądu lokalnego z danymi przykładowymi.'}
            {summary.demoRecordsExcluded > 0 ? ` · Odfiltrowano rekordy testowe: ${summary.demoRecordsExcluded}` : ''}
          </div>
        </div>
      </div>
    </div>
  );
}

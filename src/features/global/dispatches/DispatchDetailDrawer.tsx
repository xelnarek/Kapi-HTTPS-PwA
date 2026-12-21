import { useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle, Camera, CheckCircle2, Edit3, History,
  Plus, Printer, RotateCcw, Truck, Unlink, X,
} from 'lucide-react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { UserRole } from '../../../config/roles';
import { useHidConsumer } from '../../../hooks/useHidScanner';
import type {
  GateDelivery,
  GateDispatch,
  GateDispatchReopenEntry,
  GateDispatchUnit,
  GateUnit,
} from '../../../types/gate';
import type { ParsedAwbResult } from '../../../utils/awbValidator';
import { WarehouseFormatters } from '../../../utils/formatters';
import { CameraModal } from '../../packages/CameraModal';
import { canCloseDispatch, isManagerOrAdminRole } from '../dispatchGuards';
import { GATE_DISPATCH_STATUS_LABELS } from '../gateLabels';
import { GatePrintView } from '../GatePrintView';
import { ReasonDialog } from '../ReasonDialog';
import { DispatchScanPanel } from './DispatchScanPanel';

interface DispatchDetailDrawerProps {
  dispatch: GateDispatch | null;
  allDispatches?: GateDispatch[];
  links: GateDispatchUnit[];
  units: GateUnit[];
  deliveries: GateDelivery[];
  reopenHistory: GateDispatchReopenEntry[];
  userRole: UserRole;
  onClose: () => void;
  onEdit: (dispatch: GateDispatch) => void;
  onAssignUnit: (dispatchId: string, unitId: string) => Promise<{ ok: boolean; error?: string }>;
  onUnassignUnit: (dispatchId: string, unitId: string) => Promise<{ ok: boolean; error?: string }>;
  onSetLoaded: (dispatchId: string, unitId: string, loaded: boolean) => Promise<{ ok: boolean; error?: string }>;
  onCloseDispatch: (dispatchId: string, overrideNote?: string) => Promise<{ ok: boolean; error?: string }>;
  onReopenDispatch: (dispatchId: string, reason: string) => Promise<{ ok: boolean; error?: string }>;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function DispatchDetailDrawer(props: DispatchDetailDrawerProps) {
  const { dispatch, links, units, deliveries, reopenHistory, userRole, onClose } = props;
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(2);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [overrideDialogOpen, setOverrideDialogOpen] = useState(false);
  const [reopenDialogOpen, setReopenDialogOpen] = useState(false);

  const assignedLinks = useMemo(
    () => (dispatch ? links.filter((l) => l.dispatchId === dispatch.id) : []),
    [dispatch, links],
  );
  const availableUnits = useMemo(
    () =>
      units.filter(
        (u) =>
          u.status === 'NA_STANIE' &&
          !u.activeDispatchId &&
          !u.isDemoOrTest &&
          !assignedLinks.some((l) => l.unitId === u.id),
      ),
    [units, assignedLinks],
  );
  const dispatchReopens = useMemo(
    () => (dispatch ? reopenHistory.filter((r) => r.dispatchId === dispatch.id) : []),
    [dispatch, reopenHistory],
  );

  const handleHidLoadScan = useCallback(
    (code: string) => {
      if (!dispatch || dispatch.status === 'WYJECHAL') return;
      const scanned = code.trim().toUpperCase();
      const match = assignedLinks.find((l) => l.unitCode.trim().toUpperCase() === scanned);
      if (!match) {
        props.onToast(`Paleta ${scanned} nie jest przypisana do tego wydania.`, 'warning');
        return;
      }
      void props.onSetLoaded(dispatch.id, match.unitId, true).then((res) => {
        if (!res.ok) props.onToast(res.error ?? 'Błąd oznaczania załadunku.', 'danger');
        else props.onToast(`HID: załadowano paletę ${match.unitCode}.`, 'info');
      });
    },
    [dispatch, assignedLinks, props],
  );

  useHidConsumer(Boolean(dispatch && dispatch.status !== 'WYJECHAL' && !cameraOpen), 100, handleHidLoadScan);

  if (!dispatch) return null;

  const isClosed = dispatch.status === 'WYJECHAL';
  const isManager = isManagerOrAdminRole(userRole);
  const closeGuard = canCloseDispatch({ dispatch, links, units, deliveries, userRole });
  const hasBlockedOrDamaged = assignedLinks.some((l) => {
    const u = units.find((it) => it.id === l.unitId);
    return u && (u.status === 'ZABLOKOWANA' || u.isDamaged);
  });

  const handleScanToLoad = (parsed: ParsedAwbResult) => {
    const scanned = (parsed.raw || parsed.awb).trim().toUpperCase();
    setCameraOpen(false);
    handleHidLoadScan(scanned);
  };

  const printRows = assignedLinks.map((l, idx) => {
    const u = units.find((it) => it.id === l.unitId);
    const del = deliveries.find((d) => d.id === l.deliveryId);
    return [
      String(idx + 1),
      l.unitCode,
      del?.reference ?? '—',
      WarehouseFormatters.formatWeightOrDash(u?.weightKg),
      l.loaded ? 'TAK' : 'NIE',
    ];
  });

  return (
    <div className="fixed inset-0 z-50 bg-[#0B0E12] flex flex-col pt-safe pb-safe" role="dialog" aria-modal="true" aria-label={`Szczegóły wydania ${dispatch.truckPlate}`}>
      <div className="no-print h-[58px] px-3 flex items-center justify-between bg-[#0F1318] border-b border-[#26303D] shrink-0">
        <div className="min-w-0">
          <div className="text-[15px] font-bold text-[#E3E8EF] font-mono truncate">{dispatch.truckPlate}</div>
          <div className="text-[12px] text-[#8896AA] truncate">{dispatch.carrierName}</div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" onClick={() => window.print()} className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF]" aria-label="Drukuj specyfikację">
            <Printer className="w-4 h-4" aria-hidden="true" />
          </button>
          {!isClosed && (
            <button type="button" onClick={() => props.onEdit(dispatch)} className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF]" aria-label="Edytuj wydanie">
              <Edit3 className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <button type="button" onClick={onClose} className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF]" aria-label="Zamknij szczegóły">
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="no-print flex-1 overflow-y-auto px-3 py-3 space-y-4">
        <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2">
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-[#97A3B4]">
            <span>Status: <strong className={isClosed ? 'text-[#3BB273]' : 'text-[#D6983A]'}>{GATE_DISPATCH_STATUS_LABELS[dispatch.status]}</strong></span>
            <span>Rampa: <strong className="text-[#E3E8EF]">{dispatch.ramp || '—'}</strong></span>
            <span>Plomba: <strong className="font-mono text-[#E3E8EF]">{dispatch.sealNumber || 'BRAK'}</strong></span>
            <span>Kierunek: <strong className="text-[#E3E8EF]">{dispatch.destination || '—'}</strong></span>
          </div>

          {!isClosed && !closeGuard.allowed && (
            <div className="rounded-lg bg-[#D6983A]/10 border border-[#D6983A]/40 p-2.5 text-[12px] text-[#D6983A] flex gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{closeGuard.reason}</span>
            </div>
          )}

          {!isClosed ? (
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={!closeGuard.allowed}
                onClick={() => setConfirmCloseOpen(true)}
                className="w-full min-h-[46px] rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[13px] font-bold flex items-center justify-center gap-2 disabled:opacity-40"
              >
                <Truck className="w-4 h-4" aria-hidden="true" />
                <span>Wydaj transport (WYJECHAŁ)</span>
              </button>
              {isManager && hasBlockedOrDamaged && (
                <button
                  type="button"
                  onClick={() => setOverrideDialogOpen(true)}
                  className="w-full min-h-[42px] rounded-xl bg-[#1B222C] border border-[#D6983A]/60 text-[12px] font-semibold text-[#D6983A]"
                >
                  Wymuś wyjazd z odstępstwem (powód)
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2 pt-1">
              <div className="text-[12px] text-[#3BB273] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>Wydanie zamknięte. Przypisanie palet pozostaje zablokowane.</span>
              </div>
              {isManager && (
                <button
                  type="button"
                  onClick={() => setReopenDialogOpen(true)}
                  className="w-full min-h-[42px] rounded-xl bg-[#1B222C] border border-[#D6983A]/60 text-[12px] font-semibold text-[#D6983A] flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>Otwórz ponownie wydanie (Kierownik / Admin)</span>
                </button>
              )}
            </div>
          )}
        </section>

        <DispatchScanPanel
          dispatch={dispatch}
          assignedLinks={assignedLinks}
          allLinks={links}
          units={units}
          dispatches={props.allDispatches ?? [dispatch]}
          deliveries={deliveries}
          isClosed={isClosed}
          onSetLoaded={props.onSetLoaded}
          onToast={props.onToast}
        />

        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-[#E3E8EF]">
              Załadunek ({assignedLinks.filter((l) => l.loaded).length}/{assignedLinks.length})
            </h3>
            {!isClosed && (
              <button type="button" onClick={() => setCameraOpen(true)} className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#6B9EC8] flex items-center gap-1.5">
                <Camera className="w-4 h-4" aria-hidden="true" />
                <span>Skanuj na auto</span>
              </button>
            )}
          </div>

          {assignedLinks.length === 0 ? (
            <p className="text-[12px] text-[#8896AA]">Brak przypisanych palet.</p>
          ) : (
            <ul className="space-y-2">
              {assignedLinks.map((l) => {
                const u = units.find((it) => it.id === l.unitId);
                const del = deliveries.find((d) => d.id === l.deliveryId);
                return (
                  <li key={l.id} className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-[14px] font-bold text-[#E3E8EF]">{l.unitCode}</div>
                        <div className="flex flex-wrap gap-x-2 text-[12px] text-[#8896AA]">
                          <span>{del?.reference ?? 'Brak dostawy'}</span>
                          <span className="whitespace-nowrap tabular-nums">{WarehouseFormatters.formatWeightOrDash(u?.weightKg)}</span>
                          {!del?.hasExportReport && <span className="text-[#D6983A] font-semibold">Brak raportu</span>}
                          {(u?.isDamaged || u?.status === 'ZABLOKOWANA') && <span className="text-[#E06C6C] font-semibold">Uwaga/Blokada</span>}
                        </div>
                      </div>
                      <span className={`text-[12px] font-semibold shrink-0 ${l.loaded ? 'text-[#3BB273]' : 'text-[#D6983A]'}`}>
                        {l.loaded ? 'ZAŁADOWANA' : 'OCZEKUJE'}
                      </span>
                    </div>
                    {!isClosed && (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => void props.onSetLoaded(dispatch.id, l.unitId, !l.loaded)}
                          className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF]"
                        >
                          {l.loaded ? 'Cofnij załadunek' : 'Oznacz załadowaną'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void props.onUnassignUnit(dispatch.id, l.unitId).then((res) => {
                            if (!res.ok) props.onToast(res.error ?? 'Nie udało się odpiąć.', 'danger');
                          })}
                          className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E06C6C] flex items-center gap-1"
                        >
                          <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Odepnij</span>
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {!isClosed && (
          <section className="space-y-2">
            <h3 className="text-[13px] font-semibold text-[#E3E8EF]">Dostępne palety na stanie ({availableUnits.length})</h3>
            {availableUnits.length === 0 ? (
              <p className="text-[12px] text-[#8896AA]">Brak wolnych palet do przypisania.</p>
            ) : (
              <ul className="space-y-1.5">
                {availableUnits.map((u) => (
                  <li key={u.id} className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-[13px] font-bold text-[#E3E8EF]">{u.unitCode}</div>
                      <div className="text-[12px] text-[#8896AA] whitespace-nowrap tabular-nums">
                        {WarehouseFormatters.formatWeightOrDash(u.weightKg)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void props.onAssignUnit(dispatch.id, u.id).then((res) => {
                        if (!res.ok) props.onToast(res.error ?? 'Nie udało się przypisać palety.', 'danger');
                        else props.onToast(`Przypisano ${u.unitCode}.`, 'info');
                      })}
                      className="min-h-[38px] px-3 rounded-lg bg-[#1B222C] border border-[#6B9EC8]/60 text-[12px] font-semibold text-[#6B9EC8] flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Przypisz</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {dispatchReopens.length > 0 && (
          <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2">
            <h3 className="text-[13px] font-semibold text-[#E3E8EF] flex items-center gap-1.5">
              <History className="w-4 h-4 text-[#D6983A]" aria-hidden="true" />
              <span>Historia ponownych otwarć ({dispatchReopens.length})</span>
            </h3>
            <ul className="space-y-1.5">
              {dispatchReopens.map((r) => (
                <li key={r.id} className="text-[12px] border-t border-[#26303D] pt-1.5 first:border-t-0 first:pt-0">
                  <div className="text-[#E3E8EF]">{r.reason}</div>
                  <div className="text-[#8896AA]">{WarehouseFormatters.formatDateTimeShort(r.createdAt)}</div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <GatePrintView
        title={`Specyfikacja wydania · ${dispatch.truckPlate}`}
        subtitle={`Przewoźnik: ${dispatch.carrierName} · Plomba: ${dispatch.sealNumber || '—'}`}
        columns={[
          { label: 'Lp.', widthPercent: 8 },
          { label: 'Kod palety', widthPercent: 32 },
          { label: 'Dostawa', widthPercent: 28 },
          { label: 'Waga', widthPercent: 18 },
          { label: 'Załad.', widthPercent: 14 },
        ]}
        rows={printRows}
      />

      <CameraModal open={cameraOpen} cooldownSec={cooldownSec} onChangeCooldownSec={setCooldownSec} onClose={() => setCameraOpen(false)} onScanCode={handleScanToLoad} />
      <ConfirmDialog
        open={confirmCloseOpen}
        title="Zamknąć wydanie?"
        description={`Transport ${dispatch.truckPlate} (${WarehouseFormatters.formatPalletCount(assignedLinks.length)}, plomba ${dispatch.sealNumber}) zostanie oznaczony jako WYJECHAŁ.`}
        confirmLabel="Zamknij wydanie"
        onCancel={() => setConfirmCloseOpen(false)}
        onConfirm={() => {
          setConfirmCloseOpen(false);
          void props.onCloseDispatch(dispatch.id).then((res) => {
            if (!res.ok) props.onToast(res.error ?? 'Nie udało się zamknąć wydania.', 'danger');
            else props.onToast('Wydanie zostało zamknięte (WYJECHAŁ).', 'info');
          });
        }}
      />
      <ReasonDialog
        open={overrideDialogOpen}
        title="Odstępstwo przy wyjeździe"
        description="Wydanie zawiera paletę uszkodzoną lub zablokowaną. Podaj powód decyzji Kierownika/Administratora."
        confirmLabel="Wydaj z odstępstwem"
        destructive
        onCancel={() => setOverrideDialogOpen(false)}
        onConfirm={(reason) => {
          setOverrideDialogOpen(false);
          void props.onCloseDispatch(dispatch.id, reason).then((res) => {
            if (!res.ok) props.onToast(res.error ?? 'Nie udało się zamknąć wydania.', 'danger');
            else props.onToast('Wydanie zamknięte z odstępstwem.', 'warning');
          });
        }}
      />
      <ReasonDialog
        open={reopenDialogOpen}
        title="Ponowne otwarcie wydania"
        description="Operacja zostanie zapisana w niezmiennej historii otwarć i przywróci palety do załadunku."
        placeholder="Wpisz powód (min. 8 znaków)…"
        confirmLabel="Otwórz ponownie"
        minLength={8}
        onCancel={() => setReopenDialogOpen(false)}
        onConfirm={(reason) => {
          setReopenDialogOpen(false);
          void props.onReopenDispatch(dispatch.id, reason).then((res) => {
            if (!res.ok) props.onToast(res.error ?? 'Nie udało się otworzyć wydania.', 'danger');
            else props.onToast('Wydanie zostało ponownie otwarte.', 'info');
          });
        }}
      />
    </div>
  );
}

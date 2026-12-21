import { useCallback, useState } from 'react';
import {
  AlertTriangle, Camera, CheckCircle2, Edit3, FileCheck2,
  History, Plus, Printer, SlidersHorizontal, Trash2, X,
} from 'lucide-react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { UserRole } from '../../../config/roles';
import { useHidConsumer } from '../../../hooks/useHidScanner';
import type { GateUnitInput } from '../../../services/gateCrudHelper';
import type { GateAuditEntry, GateDelivery, GateDispatch, GatePhoto, GateUnit, GateUnitType } from '../../../types/gate';
import type { LocalPhotoRecord } from '../../../types/t1AndBuffer';
import type { ParsedAwbResult } from '../../../utils/awbValidator';
import { parseDecimalInput, WarehouseFormatters } from '../../../utils/formatters';
import { CameraModal } from '../../packages/CameraModal';
import type { ZebraDraftTarget } from '../../zebra/useZebraState';
import { canCloseDelivery, canDeleteUnit, generateNextPalletCodes, isManagerOrAdminRole } from '../dispatchGuards';
import { formatGateUnitStatus } from '../gateLabels';
import { DeliveryCfsToolbar } from './DeliveryCfsToolbar';

interface DeliveryDetailDrawerProps {
  delivery: GateDelivery | null;
  units: GateUnit[];
  allUnits: GateUnit[];
  dispatches?: GateDispatch[];
  photos?: GatePhoto[];
  localPhotos?: LocalPhotoRecord[];
  gateAudit?: GateAuditEntry[];
  mode?: 'MOCK' | 'FIREBASE';
  actorUid: string;
  userRole: UserRole;
  onClose: () => void;
  onEdit: (delivery: GateDelivery) => void;
  onRefresh?: () => Promise<void>;
  onDeleteDelivery: (deliveryId: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveUnits: (inputs: GateUnitInput[]) => Promise<{ ok: boolean; error?: string }>;
  onDeleteUnit: (unitId: string) => Promise<{ ok: boolean; error?: string }>;
  onApproveReport: (deliveryId: string, ref: string) => Promise<{ ok: boolean; error?: string }>;
  onCloseForming: (deliveryId: string) => Promise<{ ok: boolean; error?: string }>;
  onPrintUnit: (target: ZebraDraftTarget) => void;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

const UNIT_TYPES: GateUnitType[] = ['EUR', 'EPAL', 'BOX', 'INNE'];

export function DeliveryDetailDrawer(props: DeliveryDetailDrawerProps) {
  const { delivery, units, allUnits, actorUid, userRole, onClose } = props;
  const [unitCode, setUnitCode] = useState('');
  const [batchCount, setBatchCount] = useState('1');
  const [batchPrefix, setBatchPrefix] = useState('PAL');
  const [unitType, setUnitType] = useState<GateUnitType>('EUR');
  const [location, setLocation] = useState('');
  const [weightRaw, setWeightRaw] = useState('');
  const [isDamaged, setIsDamaged] = useState(false);
  const [damageNote, setDamageNote] = useState('');
  const [reportRef, setReportRef] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(2);
  const [pendingDeleteUnit, setPendingDeleteUnit] = useState<GateUnit | null>(null);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [confirmDeleteDelivery, setConfirmDeleteDelivery] = useState(false);
  const [editingUnit, setEditingUnit] = useState<GateUnit | null>(null);
  const [tracingUnit, setTracingUnit] = useState<GateUnit | null>(null);

  const handleHidUnitCode = useCallback((code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    setUnitCode(clean);
    setBatchCount('1');
    props.onToast(`HID zeskanował kod palety: ${clean}`, 'info');
  }, [props]);

  useHidConsumer(Boolean(delivery) && !cameraOpen, 100, handleHidUnitCode);

  if (!delivery) return null;

  const closeGuard = canCloseDelivery(delivery, allUnits);
  const isManager = isManagerOrAdminRole(userRole);

  const handleAddUnits = async () => {
    const count = Math.min(200, Math.max(1, Math.trunc(Number(batchCount) || 1)));
    const weightKg = parseDecimalInput(weightRaw) ?? 0;
    const targetLocation = location.trim() || delivery.ramp || '';
    const existingCodes = allUnits.map((u) => u.unitCode);

    let codes: string[];
    if (count === 1 && unitCode.trim()) {
      codes = [unitCode.trim().toUpperCase()];
    } else {
      codes = generateNextPalletCodes(existingCodes, batchPrefix || 'PAL', count);
    }

    const inputs: GateUnitInput[] = codes.map((code) => ({
      deliveryId: delivery.id,
      unitCode: code,
      unitType,
      location: targetLocation,
      weightKg,
      isDamaged,
      damageNote: isDamaged ? damageNote.trim() : '',
      isDemoOrTest: delivery.isDemoOrTest,
      actorUid,
    }));

    const res = await props.onSaveUnits(inputs);
    if (!res.ok) {
      props.onToast(res.error ?? 'Nie udało się dodać palet.', 'danger');
      return;
    }
    setUnitCode('');
    setWeightRaw('');
    setIsDamaged(false);
    setDamageNote('');
    props.onToast(`Dodano ${WarehouseFormatters.formatPalletCount(codes.length)}.`, 'info');
  };

  const handleCameraScan = (parsed: ParsedAwbResult) => {
    const scanned = (parsed.raw || parsed.awb).trim().toUpperCase();
    setCameraOpen(false);
    if (!scanned) {
      props.onToast('Nie odczytano kodu palety.', 'warning');
      return;
    }
    setUnitCode(scanned);
    setBatchCount('1');
    props.onToast(`Zeskanowano kod: ${scanned}`, 'info');
  };

  const handleApproveReport = async () => {
    const res = await props.onApproveReport(delivery.id, reportRef);
    if (!res.ok) {
      props.onToast(res.error ?? 'Nie udało się zatwierdzić raportu.', 'danger');
      return;
    }
    setReportRef('');
    props.onToast('Zatwierdzono raport wywozowy — alert zniknął z Pulpitu.', 'info');
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0B0E12] flex flex-col pt-safe pb-safe" role="dialog" aria-modal="true" aria-label={`Szczegóły dostawy ${delivery.reference}`}>
      <div className="h-[58px] px-3 flex items-center justify-between bg-[#0F1318] border-b border-[#26303D] shrink-0">
        <div className="min-w-0">
          <div className="text-[15px] font-bold text-[#E3E8EF] font-mono truncate">{delivery.reference}</div>
          <div className="text-[12px] text-[#8896AA] truncate">{delivery.supplier}</div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" onClick={() => props.onEdit(delivery)} className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF]" aria-label="Edytuj dostawę">
            <Edit3 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button type="button" onClick={onClose} className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF]" aria-label="Zamknij szczegóły">
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <span className="text-[#97A3B4]">
              Rampa: <strong className="text-[#E3E8EF]">{delivery.ramp || '—'}</strong>
            </span>
            <span className="text-[#97A3B4] tabular-nums">
              Palety: <strong className="text-[#E3E8EF]">{units.length}/{delivery.expectedUnits || '—'}</strong>
            </span>
          </div>
          {delivery.hasExportReport ? (
            <div className="flex items-center gap-2 rounded-lg bg-[#3BB273]/10 border border-[#3BB273]/40 px-2.5 py-2 text-[12px] text-[#3BB273]">
              <FileCheck2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Raport wywozowy: <strong>{delivery.exportReportRef || 'Zatwierdzony'}</strong></span>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-[12px] text-[#D6983A] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Brak raportu wywozowego</span>
              </div>
              <div className="flex gap-2">
                <input
                  value={reportRef}
                  onChange={(e) => setReportRef(e.target.value)}
                  placeholder="Numer raportu (np. EXP-2026-88)"
                  className="flex-1 min-w-0 min-h-[42px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] font-mono uppercase placeholder:normal-case placeholder:text-[#6E7D92]"
                />
                <button type="button" onClick={() => void handleApproveReport()} className="min-h-[42px] px-3 rounded-lg bg-[#1B222C] border border-[#3BB273]/60 text-[12px] font-semibold text-[#3BB273] shrink-0">
                  Zatwierdź
                </button>
              </div>
            </div>
          )}

          {!delivery.formingDone ? (
            <button
              type="button"
              disabled={!closeGuard.allowed}
              onClick={() => setConfirmCloseOpen(true)}
              className="w-full min-h-[44px] rounded-xl bg-[#1B222C] border border-[#6B9EC8]/60 text-[13px] font-semibold text-[#6B9EC8] flex items-center justify-center gap-2 disabled:opacity-45"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>Zamknij formowanie dostawy</span>
            </button>
          ) : (
            <div className="text-[12px] text-[#3BB273] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>Formowanie zakończone</span>
            </div>
          )}
          {!delivery.formingDone && !closeGuard.allowed && closeGuard.reason && (
            <p className="text-[12px] text-[#8896AA]">{closeGuard.reason}</p>
          )}
        </section>

        <DeliveryCfsToolbar
          delivery={delivery}
          units={units}
          dispatches={props.dispatches ?? []}
          photos={props.photos ?? []}
          localPhotos={props.localPhotos ?? []}
          gateAudit={props.gateAudit ?? []}
          actorUid={actorUid}
          mode={props.mode ?? 'MOCK'}
          editingUnit={editingUnit}
          tracingUnit={tracingUnit}
          onCloseUnitEdit={() => setEditingUnit(null)}
          onCloseUnitTrace={() => setTracingUnit(null)}
          onRefresh={props.onRefresh ?? (async () => {})}
          onToast={props.onToast}
        />

        <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-[#E3E8EF]">Dodaj paletę / serię (max 200)</h3>
            <button type="button" onClick={() => setCameraOpen(true)} className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#6B9EC8] flex items-center gap-1.5">
              <Camera className="w-4 h-4" aria-hidden="true" />
              <span>Skanuj</span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input value={unitCode} onChange={(e) => setUnitCode(e.target.value)} placeholder="Kod (opcj. dla serii)" className="min-h-[42px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] font-mono uppercase placeholder:normal-case placeholder:text-[#6E7D92]" />
            <input value={batchPrefix} onChange={(e) => setBatchPrefix(e.target.value)} placeholder="Prefiks serii (PAL)" className="min-h-[42px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] font-mono uppercase placeholder:normal-case placeholder:text-[#6E7D92]" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input type="text" inputMode="numeric" value={batchCount} onChange={(e) => setBatchCount(e.target.value.replace(/[^\d]/g, ''))} placeholder="Liczba" className="min-h-[42px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] tabular-nums" />
            <select value={unitType} onChange={(e) => setUnitType(e.target.value as GateUnitType)} className="min-h-[42px] px-2 rounded-lg bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF]">
              {UNIT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <input type="text" inputMode="decimal" value={weightRaw} onChange={(e) => setWeightRaw(e.target.value)} placeholder="Waga —" className="min-h-[42px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] tabular-nums placeholder:text-[#6E7D92]" />
          </div>
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder={`Lokalizacja (domyślnie: ${delivery.ramp || 'Rampa'})`} className="w-full min-h-[42px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]" />
          <label className="flex items-center gap-2 text-[12px] text-[#97A3B4] min-h-[36px] cursor-pointer">
            <input type="checkbox" checked={isDamaged} onChange={(e) => setIsDamaged(e.target.checked)} className="w-4 h-4 accent-[#E06C6C]" />
            <span>Zgłoś uszkodzenie palety</span>
          </label>
          {isDamaged && (
            <input value={damageNote} onChange={(e) => setDamageNote(e.target.value)} placeholder="Opis uszkodzenia" className="w-full min-h-[42px] px-2.5 rounded-lg bg-[#0F1318] border border-[#E06C6C]/60 text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]" />
          )}
          <button type="button" onClick={() => void handleAddUnits()} className="w-full min-h-[44px] rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[13px] font-bold flex items-center justify-center gap-1.5">
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Dodaj {Number(batchCount) > 1 ? `serię (${Math.min(200, Number(batchCount))})` : 'paletę'}</span>
          </button>
        </section>

        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold text-[#E3E8EF]">
            Palety w dostawie ({WarehouseFormatters.formatPalletCount(units.length)})
          </h3>
          {units.length === 0 ? (
            <p className="text-[12px] text-[#8896AA]">Brak dodanych palet.</p>
          ) : (
            <ul className="space-y-2">
              {units.map((u) => {
                const delGuard = canDeleteUnit(u);
                return (
                  <li key={u.id} className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-[14px] font-bold text-[#E3E8EF] break-all">{u.unitCode}</div>
                        <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-[#8896AA]">
                          <span>{u.unitType ?? 'EUR'}</span>
                          <span>{u.location || '—'}</span>
                          <span className="whitespace-nowrap tabular-nums">{WarehouseFormatters.formatWeightOrDash(u.weightKg)}</span>
                        </div>
                      </div>
                      <span className={`text-[12px] font-semibold shrink-0 ${u.status === 'ZABLOKOWANA' || u.isDamaged ? 'text-[#E06C6C]' : u.status === 'ZALADUNEK' ? 'text-[#D6983A]' : u.status === 'WYDANA' ? 'text-[#8896AA]' : 'text-[#3BB273]'}`}>
                        {formatGateUnitStatus(u.status, u.isDamaged)}
                      </span>
                    </div>
                    {u.damageNote && <p className="text-[12px] text-[#E06C6C]">{u.damageNote}</p>}
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => props.onPrintUnit({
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
                        onClick={() => setEditingUnit(u)}
                        className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center gap-1"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Alejka / Wym.</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTracingUnit(u)}
                        className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#97A3B4] flex items-center gap-1"
                      >
                        <History className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Trace</span>
                      </button>
                      <button
                        type="button"
                        disabled={!isManager || !delGuard.allowed}
                        title={
                          !isManager
                            ? 'Usuwanie palet wymaga roli Kierownika lub Administratora'
                            : delGuard.reason
                        }
                        onClick={() => setPendingDeleteUnit(u)}
                        className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E06C6C] flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Usuń</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {isManager && (
          <button type="button" onClick={() => setConfirmDeleteDelivery(true)} className="w-full min-h-[42px] rounded-xl bg-[#141920] border border-[#E06C6C]/40 text-[12px] font-semibold text-[#E06C6C]">
            Usuń dostawę (Kierownik / Admin)
          </button>
        )}
      </div>

      <CameraModal open={cameraOpen} cooldownSec={cooldownSec} onChangeCooldownSec={setCooldownSec} onClose={() => setCameraOpen(false)} onScanCode={handleCameraScan} />
      <ConfirmDialog
        open={Boolean(pendingDeleteUnit)}
        title="Usunąć paletę?"
        description={`Paleta ${pendingDeleteUnit?.unitCode ?? ''} zostanie trwale usunięta z dostawy.`}
        confirmLabel="Usuń"
        destructive
        onCancel={() => setPendingDeleteUnit(null)}
        onConfirm={() => {
          const target = pendingDeleteUnit;
          setPendingDeleteUnit(null);
          if (!target) return;
          void props.onDeleteUnit(target.id).then((res) => {
            if (!res.ok) props.onToast(res.error ?? 'Nie udało się usunąć palety.', 'danger');
          });
        }}
      />
      <ConfirmDialog
        open={confirmCloseOpen}
        title="Zamknąć formowanie dostawy?"
        description={closeGuard.warningMissingReport ? 'Uwaga: dostawa nie ma jeszcze raportu wywozowego. Po zamknięciu pojawi się alert na Pulpicie.' : 'Dostawa zostanie oznaczona jako uformowana.'}
        confirmLabel="Zamknij formowanie"
        onCancel={() => setConfirmCloseOpen(false)}
        onConfirm={() => {
          setConfirmCloseOpen(false);
          void props.onCloseForming(delivery.id).then((res) => {
            if (!res.ok) props.onToast(res.error ?? 'Nie udało się zamknąć formowania.', 'danger');
            else props.onToast('Zamknięto formowanie dostawy.', 'info');
          });
        }}
      />
      <ConfirmDialog
        open={confirmDeleteDelivery}
        title="Usunąć całą dostawę?"
        description={`Dostawa ${delivery.reference} i jej nieprzypisane palety zostaną usunięte.`}
        confirmLabel="Usuń dostawę"
        destructive
        onCancel={() => setConfirmDeleteDelivery(false)}
        onConfirm={() => {
          setConfirmDeleteDelivery(false);
          void props.onDeleteDelivery(delivery.id).then((res) => {
            if (!res.ok) props.onToast(res.error ?? 'Nie udało się usunąć dostawy.', 'danger');
            else onClose();
          });
        }}
      />
    </div>
  );
}

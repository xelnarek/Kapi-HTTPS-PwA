import { useState } from 'react';
import { AlertTriangle, FileCheck2, Flame, MapPin, Printer } from 'lucide-react';
import { GATE_ALLEYS } from '../../../config/gateAlleys';
import {
  relocateDeliveryAlley,
  updateDeliveryCfsDetailsOp,
  updateUnitCfsDetailsOp,
} from '../../../services/gateDossierActions';
import type { GateAuditEntry, GateDelivery, GateDispatch, GatePhoto, GateUnit } from '../../../types/gate';
import type { LocalPhotoRecord } from '../../../types/t1AndBuffer';
import { GateStage } from '../../../types/gate';
import { DamageProtocolPrintView } from '../DamageProtocolPrintView';
import { GateAdminReportDialog } from '../dialogs/GateAdminReportDialog';
import { GateAdrDialog } from '../dialogs/GateAdrDialog';
import { GateCirReportDialog } from '../dialogs/GateCirReportDialog';
import { GateUnitSealDialog } from '../dialogs/GateUnitSealDialog';
import { GateUnitTraceDialog } from '../dialogs/GateUnitTraceDialog';

interface DeliveryCfsToolbarProps {
  delivery: GateDelivery;
  units: GateUnit[];
  dispatches: GateDispatch[];
  photos: GatePhoto[];
  localPhotos: LocalPhotoRecord[];
  gateAudit: GateAuditEntry[];
  actorUid: string;
  mode: 'MOCK' | 'FIREBASE';
  editingUnit: GateUnit | null;
  tracingUnit: GateUnit | null;
  onCloseUnitEdit: () => void;
  onCloseUnitTrace: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function DeliveryCfsToolbar(props: DeliveryCfsToolbarProps) {
  const { delivery, units, actorUid, mode } = props;
  const [targetAlley, setTargetAlley] = useState(delivery.ramp || 'ML-10');
  const [cirOpen, setCirOpen] = useState(false);
  const [adrOpen, setAdrOpen] = useState(false);
  const [report100Open, setReport100Open] = useState(false);
  const [damagePrintOpen, setDamagePrintOpen] = useState(false);
  const [relocating, setRelocating] = useState(false);

  const damagedUnits = units.filter((u) => u.isDamaged || u.status === 'ZABLOKOWANA');
  const canPrintCir = delivery.cirStatus === 'DISCREPANCY' || damagedUnits.length > 0;

  const handleRelocate = async () => {
    setRelocating(true);
    try {
      const res = await relocateDeliveryAlley({
        deliveryId: delivery.id,
        targetAlley,
        actorUid,
        mode,
      });
      if (!res.ok) {
        props.onToast(res.error ?? 'Nie udało się relokować alejki.', 'danger');
        return;
      }
      await props.onRefresh();
      props.onToast(`Przeniesiono dostawę i ${res.affectedUnitsCount} palet do strefy ${res.targetAlley}.`, 'info');
    } finally {
      setRelocating(false);
    }
  };

  return (
    <>
      <div className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <span className="font-semibold text-[#E3E8EF]">
            Operacje CFS · {delivery.direction ?? 'EXPORT'}
          </span>
          {delivery.bookingRef && (
            <span className="font-mono text-[#6B9EC8]">Booking: {delivery.bookingRef}</span>
          )}
        </div>

        <div className="flex gap-2">
          <select
            value={targetAlley}
            onChange={(e) => setTargetAlley(e.target.value)}
            aria-label="Alejka docelowa relokacji"
            className="flex-1 min-w-0 min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF]"
          >
            {GATE_ALLEYS.map((a) => (
              <option key={a.code} value={a.code}>{a.label}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={relocating}
            onClick={() => void handleRelocate()}
            className="min-h-[40px] px-3 rounded-lg bg-[#1B222C] border border-[#6B9EC8]/60 text-[12px] font-semibold text-[#6B9EC8] flex items-center gap-1 shrink-0 disabled:opacity-50"
          >
            <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Relokuj alejkę</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCirOpen(true)}
            className={`min-h-[38px] px-2.5 rounded-lg border text-[12px] font-semibold flex items-center gap-1 ${
              delivery.cirStatus === 'DISCREPANCY'
                ? 'bg-[#E06C6C]/15 border-[#E06C6C]/50 text-[#E06C6C]'
                : 'bg-[#1B222C] border-[#313E50] text-[#E3E8EF]'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>C.I.R. {delivery.cirStatus === 'DISCREPANCY' ? '(Niezgodność)' : delivery.cirStatus === 'OK' ? '(OK)' : ''}</span>
          </button>

          <button
            type="button"
            onClick={() => setAdrOpen(true)}
            className={`min-h-[38px] px-2.5 rounded-lg border text-[12px] font-semibold flex items-center gap-1 ${
              delivery.adrUn
                ? 'bg-[#D6983A]/15 border-[#D6983A]/50 text-[#D6983A]'
                : 'bg-[#1B222C] border-[#313E50] text-[#E3E8EF]'
            }`}
          >
            <Flame className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{delivery.adrUn ? `ADR UN ${delivery.adrUn}` : 'ADR'}</span>
          </button>

          <button
            type="button"
            onClick={() => setReport100Open(true)}
            className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#3BB273]/50 text-[12px] font-semibold text-[#3BB273] flex items-center gap-1"
          >
            <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Raport 100%</span>
          </button>

          {canPrintCir && (
            <button
              type="button"
              onClick={() => setDamagePrintOpen(true)}
              className="min-h-[38px] px-2.5 rounded-lg bg-[#E06C6C]/15 border border-[#E06C6C]/50 text-[12px] font-semibold text-[#E06C6C] flex items-center gap-1"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Protokół C.I.R.</span>
            </button>
          )}
        </div>
      </div>

      {/* Dialogi z-[60] / z-[70] renderowane po szufladzie */}
      <GateCirReportDialog
        isOpen={cirOpen}
        onClose={() => setCirOpen(false)}
        delivery={delivery}
        onSave={async (status, notes) => {
          await updateDeliveryCfsDetailsOp({
            deliveryId: delivery.id,
            patch: { cirStatus: status, cirNotes: notes ?? '' },
            auditAction: 'UPDATE_CIR',
            auditSummary: `C.I.R. dla ${delivery.reference}: ${status}`,
            actorUid,
            mode,
          });
          await props.onRefresh();
          props.onToast(`Zapisano status C.I.R.: ${status === 'OK' ? 'OK • BEZ UWAG' : 'NIEZGODNOŚĆ'}.`, 'info');
        }}
      />

      <GateAdrDialog
        isOpen={adrOpen}
        onClose={() => setAdrOpen(false)}
        delivery={delivery}
        onSave={async (adr) => {
          await updateDeliveryCfsDetailsOp({
            deliveryId: delivery.id,
            patch: adr,
            auditAction: 'UPDATE_ADR',
            auditSummary: `ADR dla ${delivery.reference}: ${adr.adrUn ? `UN ${adr.adrUn}` : 'wyczyszczono'}`,
            actorUid,
            mode,
          });
          await props.onRefresh();
          props.onToast('Zapisano klasyfikację ADR.', 'info');
        }}
      />

      <GateAdminReportDialog
        isOpen={report100Open}
        onClose={() => setReport100Open(false)}
        delivery={delivery}
        units={units}
        onConfirmReport={async (ref) => {
          const now = Date.now();
          await updateDeliveryCfsDetailsOp({
            deliveryId: delivery.id,
            patch: {
              hasExportReport: true,
              exportReportRef: ref,
              reportSentAt: now,
              stage: delivery.formingDone ? GateStage.RAPORT_100 : delivery.stage,
            },
            auditAction: 'APPROVE_REPORT_100',
            auditSummary: `Zatwierdzono Raport 100% (${ref}) dla ${delivery.reference}`,
            actorUid,
            mode,
          });
          await props.onRefresh();
          props.onToast(`Raport 100% (${ref}) zatwierdzony.`, 'info');
        }}
      />

      <GateUnitSealDialog
        isOpen={Boolean(props.editingUnit)}
        onClose={props.onCloseUnitEdit}
        unit={props.editingUnit}
        onSave={async (data) => {
          await updateUnitCfsDetailsOp({
            unitId: data.unitId,
            patch: {
              location: data.location,
              origin: data.origin,
              weightKg: data.weightKg,
              lengthCm: data.lengthCm,
              widthCm: data.widthCm,
              heightCm: data.heightCm,
            },
            sealToAdd: data.sealToAdd,
            actorUid,
            mode,
          });
          await props.onRefresh();
          props.onToast('Zapisano parametry palety.', 'info');
        }}
      />

      <GateUnitTraceDialog
        isOpen={Boolean(props.tracingUnit)}
        onClose={props.onCloseUnitTrace}
        unit={props.tracingUnit}
        delivery={delivery}
        dispatch={props.tracingUnit?.activeDispatchId ? props.dispatches.find((d) => d.id === props.tracingUnit?.activeDispatchId) : undefined}
        photos={props.photos}
        localPhotos={props.localPhotos}
        auditEntries={props.gateAudit}
      />

      <DamageProtocolPrintView
        open={damagePrintOpen}
        onClose={() => setDamagePrintOpen(false)}
        delivery={delivery}
        damagedUnits={damagedUnits}
        localPhotos={props.localPhotos}
        actorUid={actorUid}
        mode={mode}
      />
    </>
  );
}

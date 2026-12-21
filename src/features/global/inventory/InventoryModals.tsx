import { useState } from 'react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { GateExportDataset } from '../../../services/gateCsvExporter';
import { updateUnitCfsDetailsOp } from '../../../services/gateDossierActions';
import type {
  GateAuditEntry,
  GateDelivery,
  GateDispatch,
  GatePhoto,
  GateUnit,
  GateUnitStatus,
} from '../../../types/gate';
import type { LocalPhotoRecord } from '../../../types/t1AndBuffer';
import { DamageProtocolPrintView } from '../DamageProtocolPrintView';
import { GateOperationalPrintView } from '../GateOperationalPrintView';
import { ReasonDialog } from '../ReasonDialog';
import { GateUnitSealDialog } from '../dialogs/GateUnitSealDialog';
import { GateUnitTraceDialog } from '../dialogs/GateUnitTraceDialog';

const QUARANTINE_PRESETS = [
  'Uszkodzenie opakowania',
  'Niezgodność wagi',
  'Brak dokumentów',
  'Inne',
] as const;

interface InventoryModalsProps {
  deliveries: readonly GateDelivery[];
  units: readonly GateUnit[];
  dispatches: readonly GateDispatch[];
  photos: readonly GatePhoto[];
  localPhotos: readonly LocalPhotoRecord[];
  gateAudit: readonly GateAuditEntry[];
  exportDataset: GateExportDataset;
  actorUid: string;
  mode: 'MOCK' | 'FIREBASE';
  blockTarget: GateUnit | null;
  unblockTarget: GateUnit | null;
  damageTarget: GateUnit | null;
  locationTarget: GateUnit | null;
  editingUnit: GateUnit | null;
  tracingUnit: GateUnit | null;
  operationalPrintOpen: boolean;
  cirPrintOpen: boolean;
  csv6ConfirmOpen: boolean;
  onCloseBlock: () => void;
  onCloseUnblock: () => void;
  onCloseDamage: () => void;
  onCloseLocation: () => void;
  onCloseEditingUnit: () => void;
  onCloseTracingUnit: () => void;
  onCloseOperationalPrint: () => void;
  onCloseCirPrint: () => void;
  onCloseCsv6Confirm: () => void;
  onConfirmCsv6: () => void;
  onUpdateUnit: (input: {
    unitId: string;
    patch: { location?: string; status?: GateUnitStatus; isDamaged?: boolean; damageNote?: string; blockReason?: string };
    reason?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function InventoryModals(props: InventoryModalsProps) {
  const [locationInput, setLocationInput] = useState(props.locationTarget?.location ?? '');
  const [blockReasonDraft, setBlockReasonDraft] = useState('');

  const damagedOrBlocked = props.units.filter((u) => !u.isDemoOrTest && (u.isDamaged || u.status === 'ZABLOKOWANA'));

  return (
    <>
      {props.blockTarget && (
        <div
          className="no-print fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Zablokuj paletę (Kwarantanna)"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 space-y-3">
            <h2 className="text-[15px] font-bold text-[#E3E8EF]">
              Zablokuj paletę · {props.blockTarget.unitCode}
            </h2>
            <p className="text-[12px] text-[#97A3B4]">Wybierz powód kwarantanny lub wpisz własny (min. 5 znaków):</p>
            <div className="flex flex-wrap gap-1.5">
              {QUARANTINE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setBlockReasonDraft(preset === 'Inne' ? '' : preset)}
                  className="px-2.5 py-1 rounded-lg bg-[#141920] border border-[#26303D] hover:border-[#E06C6C] text-[11px] font-semibold text-[#E3E8EF]"
                >
                  {preset}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              value={blockReasonDraft}
              onChange={(e) => setBlockReasonDraft(e.target.value)}
              placeholder="Powód blokady (min. 5 znaków)…"
              className="w-full rounded-xl bg-[#0F1318] border border-[#313E50] p-2.5 text-[13px] text-[#E3E8EF]"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setBlockReasonDraft('');
                  props.onCloseBlock();
                }}
                className="min-h-[42px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]"
              >
                Anuluj
              </button>
              <button
                type="button"
                disabled={blockReasonDraft.trim().length < 5}
                onClick={() => {
                  const target = props.blockTarget;
                  const reason = blockReasonDraft.trim();
                  setBlockReasonDraft('');
                  props.onCloseBlock();
                  if (!target) return;
                  void props.onUpdateUnit({
                    unitId: target.id,
                    patch: { status: 'ZABLOKOWANA', blockReason: reason },
                    reason,
                  });
                }}
                className="min-h-[42px] rounded-xl bg-[#E06C6C] text-[#0B0E12] text-[13px] font-bold disabled:opacity-40"
              >
                Zablokuj
              </button>
            </div>
          </div>
        </div>
      )}

      <ReasonDialog
        open={Boolean(props.unblockTarget)}
        title="Odblokuj paletę"
        description={`Przywrócenie palety ${props.unblockTarget?.unitCode ?? ''} do stanu dostępnego.`}
        confirmLabel="Odblokuj"
        onCancel={props.onCloseUnblock}
        onConfirm={(reason) => {
          const target = props.unblockTarget;
          props.onCloseUnblock();
          if (!target) return;
          void props.onUpdateUnit({ unitId: target.id, patch: { status: 'NA_STANIE', blockReason: '' }, reason });
        }}
      />

      <ReasonDialog
        open={Boolean(props.damageTarget)}
        title="Zgłoś uszkodzenie"
        description={`Opisz uszkodzenie palety ${props.damageTarget?.unitCode ?? ''}.`}
        confirmLabel="Zapisz szkodę"
        destructive
        onCancel={props.onCloseDamage}
        onConfirm={(reason) => {
          const target = props.damageTarget;
          props.onCloseDamage();
          if (!target) return;
          void props.onUpdateUnit({ unitId: target.id, patch: { isDamaged: true, damageNote: reason }, reason });
        }}
      />

      {props.locationTarget && (
        <div className="no-print fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#0B0E12]/80" role="dialog" aria-modal="true" aria-label="Zmień lokalizację palety">
          <div className="w-full max-w-sm rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 space-y-3">
            <h2 className="text-[15px] font-bold text-[#E3E8EF]">Lokalizacja · {props.locationTarget.unitCode}</h2>
            <input
              value={locationInput || props.locationTarget.location || ''}
              onChange={(e) => setLocationInput(e.target.value)}
              placeholder="np. ML-10 / AL-01"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF]"
            />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={props.onCloseLocation} className="min-h-[42px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]">Anuluj</button>
              <button
                type="button"
                onClick={() => {
                  const target = props.locationTarget;
                  const nextLoc = locationInput || target?.location || '';
                  setLocationInput('');
                  props.onCloseLocation();
                  if (!target) return;
                  void props.onUpdateUnit({ unitId: target.id, patch: { location: nextLoc } });
                }}
                className="min-h-[42px] rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[13px] font-bold"
              >
                Zapisz
              </button>
            </div>
          </div>
        </div>
      )}

      <GateUnitSealDialog
        isOpen={Boolean(props.editingUnit)}
        onClose={props.onCloseEditingUnit}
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
            actorUid: props.actorUid,
            mode: props.mode,
          });
          await props.onRefresh();
          props.onToast('Zaktualizowano parametry palety.', 'info');
        }}
      />

      <GateUnitTraceDialog
        isOpen={Boolean(props.tracingUnit)}
        onClose={props.onCloseTracingUnit}
        unit={props.tracingUnit}
        delivery={props.tracingUnit ? props.deliveries.find((d) => d.id === props.tracingUnit?.deliveryId) : undefined}
        dispatch={props.tracingUnit?.activeDispatchId ? props.dispatches.find((d) => d.id === props.tracingUnit?.activeDispatchId) : undefined}
        photos={props.photos}
        localPhotos={props.localPhotos}
        auditEntries={props.gateAudit}
      />

      <GateOperationalPrintView
        open={props.operationalPrintOpen}
        onClose={props.onCloseOperationalPrint}
        dataset={props.exportDataset}
      />

      <DamageProtocolPrintView
        open={props.cirPrintOpen}
        onClose={props.onCloseCirPrint}
        damagedUnits={damagedOrBlocked}
        localPhotos={props.localPhotos}
        actorUid={props.actorUid}
        mode={props.mode}
      />

      <ConfirmDialog
        open={props.csv6ConfirmOpen}
        title="Eksport pełny Gate CFS (6 sekcji CSV)"
        description="Plik zawiera 6 sekcji oddzielonych średnikiem (;) w UTF-8 BOM. Sekcja transportu podlega ochronie RODO."
        confirmLabel="Pobierz 6 sekcji CSV"
        onCancel={props.onCloseCsv6Confirm}
        onConfirm={props.onConfirmCsv6}
      />
    </>
  );
}

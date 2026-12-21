import { useEffect, useState } from 'react';
import { Link2, Lock, Unlock, X } from 'lucide-react';
import { GATE_RAMPS, normalizeRampName } from '../../../config/gateRamps';
import type { UserRole } from '../../../config/roles';
import { updateDriverGateActionOp } from '../../../services/gateDossierActions';
import type { GateDelivery, GateDispatch, GateDriver } from '../../../types/gate';
import { isManagerOrAdminRole } from '../dispatchGuards';

interface GateDriverActionModalProps {
  driver: GateDriver | null;
  deliveries: readonly GateDelivery[];
  dispatches: readonly GateDispatch[];
  actorUid: string;
  userRole: UserRole;
  mode: 'MOCK' | 'FIREBASE';
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function GateDriverActionModal(props: GateDriverActionModalProps) {
  const { driver, deliveries, dispatches, actorUid, userRole, mode, onClose } = props;
  const [linkedDeliveryId, setLinkedDeliveryId] = useState('');
  const [linkedDispatchId, setLinkedDispatchId] = useState('');
  const [dock, setDock] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (driver) {
      setLinkedDeliveryId(driver.linkedDeliveryId ?? '');
      setLinkedDispatchId(driver.linkedDispatchId ?? '');
      setDock(normalizeRampName(driver.dock) || '');
      setBlockReason(driver.blockReason ?? '');
    }
  }, [driver]);

  if (!driver) return null;

  const isManager = isManagerOrAdminRole(userRole);

  const handleSaveLinksAndRamp = async () => {
    setSaving(true);
    try {
      const res = await updateDriverGateActionOp({
        driverId: driver.id,
        actorUid,
        userRole,
        linkedDeliveryId: linkedDeliveryId || null,
        linkedDispatchId: linkedDispatchId || null,
        dock,
        mode,
      });
      if (!res.ok) {
        props.onToast(res.error ?? 'Błąd zapisu akcji bramy.', 'danger');
        return;
      }
      await props.onRefresh();
      props.onToast(`Zaktualizowano powiązania i rampę dla ${driver.tractorPlate}.`, 'info');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBlock = async (block: boolean) => {
    setSaving(true);
    try {
      const res = await updateDriverGateActionOp({
        driverId: driver.id,
        actorUid,
        userRole,
        isBlocked: block,
        blockReason: block ? blockReason : '',
        mode,
      });
      if (!res.ok) {
        props.onToast(res.error ?? 'Nie udało się zmienić blokady pojazdu.', 'danger');
        return;
      }
      await props.onRefresh();
      props.onToast(block ? 'Zablokowano pojazd na bramie.' : 'Odblokowano pojazd.', block ? 'warning' : 'info');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Akcje CFS pojazdu"
      className="no-print fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 shadow-2xl text-[#E3E8EF] space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#26303D]">
          <div className="flex items-center gap-2">
            <Link2 className="w-5 h-5 text-[#6B9EC8]" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-bold text-[#E3E8EF]">Akcje Bramy · {driver.tractorPlate}</h2>
              <p className="text-[12px] text-[#8896AA]">{driver.carrier || 'Przewoźnik niepodany'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij akcje bramy"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Przypisz rampę R-01..R-06</span>
            <select
              value={dock}
              onChange={(e) => setDock(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF]"
            >
              <option value="">Brak przypisanej rampy</option>
              {GATE_RAMPS.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Powiąż dostawę CFS</span>
            <select
              value={linkedDeliveryId}
              onChange={(e) => setLinkedDeliveryId(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF]"
            >
              <option value="">Brak powiązania</option>
              {deliveries.filter((d) => !d.isDemoOrTest).map((d) => (
                <option key={d.id} value={d.id}>{d.reference} · {d.supplier}</option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[#97A3B4]">Powiąż wydanie transportowe</span>
            <select
              value={linkedDispatchId}
              onChange={(e) => setLinkedDispatchId(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF]"
            >
              <option value="">Brak powiązania</option>
              {dispatches.filter((d) => !d.isDemoOrTest).map((d) => (
                <option key={d.id} value={d.id}>{d.truckPlate} · {d.carrierName}</option>
              ))}
            </select>
          </label>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveLinksAndRamp()}
            className="w-full min-h-[42px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[13px] font-bold disabled:opacity-50"
          >
            Zapisz powiązania i rampę
          </button>
        </div>

        {isManager && (
          <div className="pt-3 border-t border-[#26303D] space-y-2">
            <div className="text-[12px] font-semibold text-[#E06C6C]">Blokada pojazdu (Kierownik / Admin)</div>
            <input
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              placeholder="Powód blokady (min. 5 znaków)…"
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
            />
            {driver.isBlocked ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleToggleBlock(false)}
                className="w-full min-h-[40px] rounded-xl bg-[#141920] border border-[#3BB273]/60 text-[12px] font-semibold text-[#3BB273] flex items-center justify-center gap-1.5"
              >
                <Unlock className="w-4 h-4" aria-hidden="true" />
                <span>Odblokuj pojazd</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleToggleBlock(true)}
                className="w-full min-h-[40px] rounded-xl bg-[#141920] border border-[#E06C6C]/60 text-[12px] font-semibold text-[#E06C6C] flex items-center justify-center gap-1.5"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
                <span>Zablokuj pojazd</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

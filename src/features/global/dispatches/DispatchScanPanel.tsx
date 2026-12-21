import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ScanLine, ShieldAlert } from 'lucide-react';
import type { GateDelivery, GateDispatch, GateDispatchUnit, GateUnit } from '../../../types/gate';
import { triggerScanFeedback } from '../../../utils/feedback';
import { WarehouseFormatters } from '../../../utils/formatters';
import { verifyDispatchScan, type DispatchScanResult } from './verifyDispatchScan';

interface DispatchScanPanelProps {
  dispatch: GateDispatch;
  assignedLinks: readonly GateDispatchUnit[];
  allLinks: readonly GateDispatchUnit[];
  units: readonly GateUnit[];
  dispatches: readonly GateDispatch[];
  deliveries: readonly GateDelivery[];
  isClosed: boolean;
  onSetLoaded: (dispatchId: string, unitId: string, loaded: boolean) => Promise<{ ok: boolean; error?: string }>;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

const VERDICT_LABELS: Record<DispatchScanResult['verdict'], { title: string; style: string }> = {
  LOADED_OK: { title: 'ZAŁADOWANA OK', style: 'text-[#3BB273] bg-[#3BB273]/15 border-[#3BB273]/40' },
  BLOCKED: { title: 'BLOKADA / SZKODA', style: 'text-[#E06C6C] bg-[#E06C6C]/15 border-[#E06C6C]/40' },
  DUPLICATE_LOADED: { title: 'DUPLIKAT SKANU', style: 'text-[#D6983A] bg-[#D6983A]/15 border-[#D6983A]/40' },
  WRONG_DISPATCH: { title: 'OBCE WYDANIE', style: 'text-[#E06C6C] bg-[#E06C6C]/15 border-[#E06C6C]/40' },
  UNASSIGNED_IN_STAGING: { title: 'WOLNA NA POSADZCE', style: 'text-[#D6983A] bg-[#D6983A]/15 border-[#D6983A]/40' },
  UNKNOWN_CODE: { title: 'NIEZNANY KOD', style: 'text-[#E06C6C] bg-[#E06C6C]/15 border-[#E06C6C]/40' },
};

export function DispatchScanPanel(props: DispatchScanPanelProps) {
  const { dispatch, assignedLinks, allLinks, units, dispatches, deliveries, isClosed } = props;
  const [scanInput, setScanInput] = useState('');
  const [lastResult, setLastResult] = useState<DispatchScanResult | null>(null);

  const loadedCount = assignedLinks.filter((l) => l.loaded).length;
  const totalCount = assignedLinks.length;
  const pct = totalCount > 0 ? Math.round((loadedCount / totalCount) * 100) : 0;

  const assignedWeight = assignedLinks.reduce((sum, l) => {
    const u = units.find((it) => it.id === l.unitId);
    return sum + (u?.weightKg && u.weightKg > 0 ? u.weightKg : 0);
  }, 0);
  const loadedWeight = assignedLinks
    .filter((l) => l.loaded)
    .reduce((sum, l) => {
      const u = units.find((it) => it.id === l.unitId);
      return sum + (u?.weightKg && u.weightKg > 0 ? u.weightKg : 0);
    }, 0);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = verifyDispatchScan({
      scannedCode: scanInput,
      targetDispatchId: dispatch.id,
      units,
      dispatchUnits: allLinks,
      dispatches,
      deliveries,
    });
    setLastResult(res);

    if (res.verdict === 'LOADED_OK' && res.unit) {
      triggerScanFeedback('ok');
      const opRes = await props.onSetLoaded(dispatch.id, res.unit.id, true);
      if (!opRes.ok) {
        props.onToast(opRes.error ?? 'Błąd oznaczania załadunku.', 'danger');
      } else {
        setScanInput('');
        props.onToast(res.message, 'info');
      }
      return;
    }

    if (res.verdict === 'DUPLICATE_LOADED' || res.verdict === 'UNASSIGNED_IN_STAGING') {
      triggerScanFeedback('warn');
      props.onToast(res.message, 'warning');
      return;
    }

    triggerScanFeedback('err');
    props.onToast(res.message, 'danger');
  };

  const radius = 20;
  const circ = 2 * Math.PI * radius;
  const strokeOffset = circ - (pct / 100) * circ;

  return (
    <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <svg width="52" height="52" viewBox="0 0 52 52" aria-label={`Postęp załadunku ${pct}%`}>
            <circle cx="26" cy="26" r={radius} fill="none" stroke="#26303D" strokeWidth="5" />
            <circle
              cx="26"
              cy="26"
              r={radius}
              fill="none"
              stroke={pct === 100 && totalCount > 0 ? '#3BB273' : '#6B9EC8'}
              strokeWidth="5"
              strokeDasharray={circ}
              strokeDashoffset={strokeOffset}
              strokeLinecap="round"
              transform="rotate(-90 26 26)"
            />
            <text x="26" y="30" textAnchor="middle" fill="#E3E8EF" fontSize="12" fontWeight="700">
              {pct}%
            </text>
          </svg>
          <div>
            <div className="text-[13px] font-bold text-[#E3E8EF] tabular-nums">
              Postęp E-Brama: {loadedCount}/{totalCount} szt.
            </div>
            <div className="text-[12px] text-[#8896AA] tabular-nums">
              Waga: {WarehouseFormatters.formatWeightOrDash(loadedWeight)} / {WarehouseFormatters.formatWeightOrDash(assignedWeight)}
            </div>
          </div>
        </div>
      </div>

      {!isClosed && (
        <form onSubmit={(e) => void handleVerify(e)} className="flex gap-2">
          <input
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder="Wpisz lub zeskanuj kod palety (np. PLT-414-02)"
            aria-label="Skan weryfikacji załadunku"
            className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] font-mono uppercase text-[#E3E8EF] placeholder:normal-case placeholder:text-[#6E7D92]"
          />
          <button
            type="submit"
            className="min-h-[42px] px-3.5 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[12px] font-bold flex items-center gap-1.5 shrink-0"
          >
            <ScanLine className="w-4 h-4" aria-hidden="true" />
            <span>Weryfikuj</span>
          </button>
        </form>
      )}

      {lastResult && (
        <div className={`rounded-xl border p-2.5 text-[12px] space-y-1 ${VERDICT_LABELS[lastResult.verdict].style}`}>
          <div className="flex items-center gap-1.5 font-bold">
            {lastResult.verdict === 'LOADED_OK' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : lastResult.verdict === 'BLOCKED' ? (
              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{VERDICT_LABELS[lastResult.verdict].title}</span>
          </div>
          <p className="text-[#E3E8EF]">{lastResult.message}</p>
        </div>
      )}
    </section>
  );
}

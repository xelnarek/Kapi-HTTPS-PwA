import React from 'react';
import { Printer, X } from 'lucide-react';
import type { GateExportDataset } from '../../services/gateCsvExporter';
import { computeGlobalDashboardSummary } from '../../services/gateSelectors';
import { WarehouseFormatters } from '../../utils/formatters';

interface GateOperationalPrintViewProps {
  open: boolean;
  onClose: () => void;
  dataset: GateExportDataset;
}

export const GateOperationalPrintView: React.FC<GateOperationalPrintViewProps> = ({
  open,
  onClose,
  dataset,
}) => {
  if (!open) return null;

  const summary = computeGlobalDashboardSummary({
    deliveries: dataset.deliveries,
    units: dataset.units,
    dispatches: dataset.dispatches,
    photos: [],
  });

  const nowStr = new Intl.DateTimeFormat('pl-PL', {
    timeZone: 'Europe/Warsaw',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date());

  return (
    <>
      {/* Podgląd ekranowy (Obsidian Steel, ukryty podczas druku) */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Podgląd raportu operacyjnego A4"
        className="no-print fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#0B0E12]/85 backdrop-blur-sm"
      >
        <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-[#1B222C] border border-[#313E50] shadow-2xl text-[#E3E8EF]">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#26303D]">
            <div>
              <h2 className="text-[15px] font-bold text-[#E3E8EF]">Zbiorczy Raport Operacyjny Gate CFS (A4)</h2>
              <p className="text-[12px] text-[#8896AA]">6 sekcji bez danych osobowych · {nowStr}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Zamknij podgląd wydruku"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 text-[12px]">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5">
                <div className="text-[#8896AA]">Dostawy aktywne</div>
                <div className="text-[16px] font-bold tabular-nums">{summary.shipments}</div>
              </div>
              <div className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5">
                <div className="text-[#8896AA]">Palety na stanie</div>
                <div className="text-[16px] font-bold tabular-nums">{summary.inStock}</div>
              </div>
              <div className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5">
                <div className="text-[#8896AA]">Wydania / Blokady</div>
                <div className="text-[16px] font-bold tabular-nums">{summary.transports} / {summary.blocked}</div>
              </div>
            </div>

            <div className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-1">
              <div className="font-semibold text-[#E3E8EF]">Zakres wydruku A4:</div>
              <ul className="list-disc pl-4 text-[#97A3B4] space-y-0.5">
                <li>1. Dostawy CFS ({dataset.deliveries.length})</li>
                <li>2. Palety E-Brama ({dataset.units.length})</li>
                <li>3. Przypisane wysyłki ({dataset.dispatchUnits.length})</li>
                <li>4. Wydania transportowe ({dataset.dispatches.length})</li>
                <li>5. Ruch pojazdów (bez danych osobowych RODO) ({dataset.drivers.length})</li>
                <li>6. Historia reotwarć ({dataset.reopenHistory.length})</li>
              </ul>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 p-4 border-t border-[#26303D]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]"
            >
              Zamknij
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[13px] font-bold flex items-center justify-center gap-1.5"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>Drukuj A4 / PDF</span>
            </button>
          </div>
        </div>
      </div>

      {/* Wersja drukowana @media print */}
      <div className="print-only space-y-4">
        <div className="border-b border-slate-300 pb-2">
          <h1 style={{ fontSize: '15pt', fontWeight: 700 }}>
            KapiKluska WMS · Zbiorczy Raport Operacyjny Gate CFS
          </h1>
          <p style={{ fontSize: '9pt' }}>
            Wygenerowano: {nowStr} · Dostawy: {summary.shipments} · Na stanie: {summary.inStock} · Wydania: {summary.transports} · Blokady: {summary.blocked}
          </p>
        </div>

        <section style={{ breakInside: 'avoid' }}>
          <h2 style={{ fontSize: '11pt', fontWeight: 700, marginBottom: '4pt' }}>1. Dostawy CFS ({dataset.deliveries.length})</h2>
          <table className="print-table">
            <thead>
              <tr><th>Referencja</th><th>Kierunek</th><th>Zleceniodawca / Dostawca</th><th>Booking</th><th>Strefa</th><th>Etap</th><th>C.I.R.</th></tr>
            </thead>
            <tbody>
              {dataset.deliveries.map((d) => (
                <tr key={d.id}>
                  <td>{d.reference}</td>
                  <td>{d.direction ?? 'EXPORT'}</td>
                  <td>{d.principal || d.supplier}</td>
                  <td>{d.bookingRef || '—'}</td>
                  <td>{d.ramp || '—'}</td>
                  <td>{d.stage}</td>
                  <td>{d.cirStatus || 'OK'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section style={{ breakInside: 'avoid' }}>
          <h2 style={{ fontSize: '11pt', fontWeight: 700, marginBottom: '4pt' }}>2. Palety E-Brama ({dataset.units.length})</h2>
          <table className="print-table">
            <thead>
              <tr><th>Kod palety</th><th>Typ / Pochodzenie</th><th>Alejka</th><th>Waga</th><th>Status</th><th>Uwagi</th></tr>
            </thead>
            <tbody>
              {dataset.units.map((u) => (
                <tr key={u.id}>
                  <td>{u.unitCode}</td>
                  <td>{u.unitType ?? 'EUR'} / {u.origin ?? 'PIERWOTNE'}</td>
                  <td>{u.location || '—'}</td>
                  <td>{WarehouseFormatters.formatWeightOrDash(u.weightKg)}</td>
                  <td>{u.status}</td>
                  <td>{u.damageNote || u.blockReason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section style={{ breakInside: 'avoid' }}>
          <h2 style={{ fontSize: '11pt', fontWeight: 700, marginBottom: '4pt' }}>3. Przypisane wysyłki ({dataset.dispatchUnits.length})</h2>
          <table className="print-table">
            <thead><tr><th>Wydanie ID</th><th>Kod palety</th><th>Załadowana</th></tr></thead>
            <tbody>
              {dataset.dispatchUnits.map((l) => (
                <tr key={l.id}><td>{l.dispatchId}</td><td>{l.unitCode}</td><td>{l.loaded ? 'TAK' : 'NIE'}</td></tr>
              ))}
            </tbody>
          </table>
        </section>

        <section style={{ breakInside: 'avoid' }}>
          <h2 style={{ fontSize: '11pt', fontWeight: 700, marginBottom: '4pt' }}>4. Wydania ({dataset.dispatches.length})</h2>
          <table className="print-table">
            <thead><tr><th>Ciągnik</th><th>Przewoźnik</th><th>Rampa</th><th>Plomba</th><th>Status</th><th>Palet</th></tr></thead>
            <tbody>
              {dataset.dispatches.map((d) => (
                <tr key={d.id}><td>{d.truckPlate}</td><td>{d.carrierName}</td><td>{d.ramp || '—'}</td><td>{d.sealNumber || '—'}</td><td>{d.status}</td><td>{d.unitCount}</td></tr>
              ))}
            </tbody>
          </table>
        </section>

        <section style={{ breakInside: 'avoid' }}>
          <h2 style={{ fontSize: '11pt', fontWeight: 700, marginBottom: '4pt' }}>5. Rejestr Bramy (anonimowy RODO) ({dataset.drivers.length})</h2>
          <table className="print-table">
            <thead><tr><th>ID</th><th>Przewoźnik</th><th>Rampa</th><th>Status</th><th>Blokada</th></tr></thead>
            <tbody>
              {dataset.drivers.map((dr) => (
                <tr key={dr.id}><td>{dr.id}</td><td>{dr.carrier || '—'}</td><td>{dr.dock || '—'}</td><td>{dr.status}</td><td>{dr.isBlocked ? 'TAK' : 'NIE'}</td></tr>
              ))}
            </tbody>
          </table>
        </section>

        <section style={{ breakInside: 'avoid' }}>
          <h2 style={{ fontSize: '11pt', fontWeight: 700, marginBottom: '4pt' }}>6. Reotwarcia wydań ({dataset.reopenHistory.length})</h2>
          <table className="print-table">
            <thead><tr><th>Wydanie</th><th>Powód</th><th>Data</th></tr></thead>
            <tbody>
              {dataset.reopenHistory.map((r) => (
                <tr key={r.id}><td>{r.dispatchId}</td><td>{r.reason}</td><td>{WarehouseFormatters.formatDateTimeShort(r.createdAt)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
};

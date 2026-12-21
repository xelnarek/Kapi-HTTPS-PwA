import { useMemo } from 'react';
import { Copy, FileSpreadsheet, Mail, Printer, Share2, X } from 'lucide-react';
import type {
  GateDelivery,
  GateDispatch,
  GateDriver,
  GateUnit,
} from '../../../types/gate';
import type { AtypicalRecord, PackageRecord } from '../../../types/packages';
import type { LocalPhotoRecord } from '../../../types/t1AndBuffer';
import {
  computeShiftHandoverSummary,
  formatShiftHandoverText,
} from '../../../utils/shiftHandoverReport';
import { openReportMailto, shareReportText } from '../../../utils/shareReport';

interface ShiftHandoverModalProps {
  open: boolean;
  onClose: () => void;
  packages: readonly PackageRecord[];
  atypicalRecords: readonly AtypicalRecord[];
  deliveries: readonly GateDelivery[];
  units: readonly GateUnit[];
  dispatches: readonly GateDispatch[];
  drivers: readonly GateDriver[];
  localPhotos: readonly LocalPhotoRecord[];
  pendingOutboxCount: number;
  deadLetterCount: number;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function ShiftHandoverModal({
  open,
  onClose,
  packages,
  atypicalRecords,
  deliveries,
  units,
  dispatches,
  drivers,
  localPhotos,
  pendingOutboxCount,
  deadLetterCount,
  onToast,
}: ShiftHandoverModalProps) {
  const summary = useMemo(
    () =>
      computeShiftHandoverSummary({
        packages,
        atypicalRecords,
        deliveries,
        units,
        dispatches,
        drivers,
        localPhotos,
        pendingOutboxCount,
        deadLetterCount,
      }),
    [packages, atypicalRecords, deliveries, units, dispatches, drivers, localPhotos, pendingOutboxCount, deadLetterCount],
  );

  if (!open) return null;

  const dateStr = new Date(summary.now).toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatShiftHandoverText(summary));
      onToast('Skopiowano skrót zmiany (tekst bez danych osobowych).', 'info');
    } catch {
      onToast('Nie udało się skopiować skrótu do schowka.', 'warning');
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleMailto = () => {
    const text = formatShiftHandoverText(summary);
    openReportMailto(`KapiKluska WMS — Raport zmiany (${dateStr})`, text);
    onToast('Otwarto klienta poczty z gotowym raportem zmiany.', 'info');
  };

  const handleShare = async () => {
    const text = formatShiftHandoverText(summary);
    const result = await shareReportText(`Raport zmiany ${dateStr}`, text);
    if (result === 'shared') {
      onToast('Udostępniono raport zmiany.', 'info');
    } else if (result === 'copied') {
      onToast('Skopiowano raport zmiany do schowka (brak Web Share).', 'info');
    } else {
      onToast('Nie udało się udostępnić raportu zmiany.', 'warning');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/80 backdrop-blur-sm print:static print:inset-auto print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-label="Raport przekazania zmiany"
      data-hid-block="true"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#0F1318] border border-[#26303D] shadow-2xl flex flex-col max-h-[94vh] overflow-hidden print:max-w-none print:max-h-none print:rounded-none print:border-0 print:shadow-none print:bg-white print:text-black">
        <div className="px-4 py-3.5 border-b border-[#26303D] flex items-center justify-between shrink-0 bg-[#141920] print:bg-white print:border-black/20">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-[#6B9EC8] print:text-black" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-bold text-[#E3E8EF] print:text-black">Raport przekazania zmiany</h2>
              <p className="text-[11px] text-[#8896AA] print:text-black/70">Zbiorcze zestawienie stanu magazynu i systemu (bez PII)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="no-print min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF] hover:bg-[#1B222C]"
            aria-label="Zamknij raport zmiany"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3.5 text-[12px] print:overflow-visible">
          <div className="flex items-center justify-between text-[#8896AA] print:text-black/70 text-[11px] pb-1 border-b border-[#26303D] print:border-black/20">
            <span>STAN NA: <strong className="text-[#E3E8EF] print:text-black">{dateStr}</strong></span>
            <span>Bez rekordów testowych</span>
          </div>

          <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2 print:bg-white print:border-black/25">
            <h3 className="font-semibold text-[#6B9EC8] print:text-black uppercase tracking-wide text-[11px]">Paczki kurierskie ({summary.pkgTotal})</h3>
            <div className="grid grid-cols-2 gap-2 text-[12px] tabular-nums">
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Oczekiwanie:</span> <strong className="text-[#E3E8EF] print:text-black">{summary.pkgWaiting}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Zostaje:</span> <strong className="text-[#D6983A] print:text-black">{summary.pkgStay}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Wydane:</span> <strong className="text-[#3BB273] print:text-black">{summary.pkgIssued}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Bez sektora / WC:</span> <strong className="text-[#E06C6C] print:text-black">{summary.pkgNoSector}</strong></div>
            </div>
          </section>

          <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2 print:bg-white print:border-black/25">
            <h3 className="font-semibold text-[#6B9EC8] print:text-black uppercase tracking-wide text-[11px]">Odprawy celne T1 / MRN ({summary.t1Total})</h3>
            <div className="grid grid-cols-2 gap-2 text-[12px] tabular-nums">
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">W odprawie:</span> <strong className="text-[#E3E8EF] print:text-black">{summary.t1InClearance}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Nowe / Wstrzym.:</span> <strong className="text-[#D6983A] print:text-black">{summary.t1New} / {summary.t1Held}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Pilne (do 24h):</span> <strong className="text-[#D6983A] print:text-black">{summary.t1Urgent24h}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Po terminie:</span> <strong className="text-[#E06C6C] print:text-black">{summary.t1Overdue}</strong></div>
            </div>
          </section>

          <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2 print:bg-white print:border-black/25">
            <h3 className="font-semibold text-[#6B9EC8] print:text-black uppercase tracking-wide text-[11px]">Brama i magazyn Gate CFS</h3>
            <div className="grid grid-cols-2 gap-2 text-[12px] tabular-nums">
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Otwarte dostawy:</span> <strong className="text-[#E3E8EF] print:text-black">{summary.openDeliveriesCount}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Bez raportu 100%:</span> <strong className="text-[#D6983A] print:text-black">{summary.noReportDeliveriesCount}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Otwarte wjazdy:</span> <strong className="text-[#E3E8EF] print:text-black">{summary.activeDriversCount}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Wjazdy &gt;7d/&gt;90d:</span> <strong className="text-[#D6983A] print:text-black">{summary.driversOver7d} / {summary.driversOver90d}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Palety na stanie:</span> <strong className="text-[#E3E8EF] print:text-black">{summary.unitsOnStock}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Kwarantanna:</span> <strong className="text-[#E06C6C] print:text-black">{summary.unitsBlocked}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Palety &gt;7d/&gt;90d:</span> <strong className="text-[#D6983A] print:text-black">{summary.unitsOver7d} / {summary.unitsOver90d}</strong></div>
              <div className="flex justify-between"><span className="text-[#8896AA] print:text-black/70">Wydania w toku:</span> <strong className="text-[#E3E8EF] print:text-black">{summary.activeDispatches}</strong></div>
            </div>
          </section>

          <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2 print:bg-white print:border-black/25">
            <h3 className="font-semibold text-[#6B9EC8] print:text-black uppercase tracking-wide text-[11px]">Stan techniczny i synchronizacja</h3>
            <div className="grid grid-cols-3 gap-2 text-[12px] text-center">
              <div className="p-2 rounded-lg bg-[#0F1318] border border-[#26303D] print:bg-white print:border-black/20">
                <p className="text-[#8896AA] print:text-black/70 text-[10px]">Outbox</p>
                <p className="text-[#E3E8EF] print:text-black font-bold text-[14px] font-mono tabular-nums">{summary.pendingOutboxCount}</p>
              </div>
              <div className="p-2 rounded-lg bg-[#0F1318] border border-[#26303D] print:bg-white print:border-black/20">
                <p className="text-[#8896AA] print:text-black/70 text-[10px]">DEAD_LETTER</p>
                <p className={`font-bold text-[14px] font-mono tabular-nums print:text-black ${summary.deadLetterCount > 0 ? 'text-[#E06C6C]' : 'text-[#3BB273]'}`}>
                  {summary.deadLetterCount}
                </p>
              </div>
              <div className="p-2 rounded-lg bg-[#0F1318] border border-[#26303D] print:bg-white print:border-black/20">
                <p className="text-[#8896AA] print:text-black/70 text-[10px]">Błędy zdjęć</p>
                <p className={`font-bold text-[14px] font-mono tabular-nums print:text-black ${summary.photoErrors > 0 ? 'text-[#E06C6C]' : 'text-[#3BB273]'}`}>
                  {summary.photoErrors}
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="no-print p-3 bg-[#141920] border-t border-[#26303D] shrink-0 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="min-h-[44px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[#E3E8EF] font-semibold text-[12px] flex items-center justify-center gap-2"
          >
            <Copy className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            <span>Kopiuj skrót</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="min-h-[44px] px-3 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] font-bold text-[12px] flex items-center justify-center gap-2"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            <span>Drukuj / PDF</span>
          </button>
          <button
            type="button"
            onClick={handleMailto}
            className="min-h-[40px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[#E3E8EF] font-semibold text-[12px] flex items-center justify-center gap-2"
          >
            <Mail className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            <span>Wyślij e-mail</span>
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            className="min-h-[40px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[#E3E8EF] font-semibold text-[12px] flex items-center justify-center gap-2"
          >
            <Share2 className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            <span>Udostępnij</span>
          </button>
        </div>
      </div>
    </div>
  );
}

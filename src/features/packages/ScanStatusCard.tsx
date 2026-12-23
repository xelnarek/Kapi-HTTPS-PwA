import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Copy,
  Printer,
  ScanBarcode,
  Undo2,
  XCircle,
} from 'lucide-react';
import {
  ACTIVE_SECTORS,
  PackageCarrier,
  PackageSector,
  STATUS_LABELS,
  type PackageRecord,
} from '../../types/packages';
import { WarehouseFormatters } from '../../utils/formatters';
import type { ScanFeedbackPayload } from './scanHandler';

export interface ScanStatusState extends ScanFeedbackPayload {
  seq: number;
}

interface ScanStatusCardProps {
  feedback: ScanStatusState | null;
  activeRecord: PackageRecord | null;
  onUndoLast: () => void;
  onCopyAwb: (awb: string) => void;
  onPrintLabel: (record: PackageRecord) => void;
  onQuickIssueSector: (record: PackageRecord, sector: PackageSector) => void;
  onCompleteMultiPack: (record: PackageRecord) => void;
  onPickAmbiguous?: (awb: string) => void;
}

const SECTOR_ACCENT: Record<PackageSector, string> = {
  [PackageSector.PATON]: 'border-[#3BB273]/55 text-[#3BB273] hover:bg-[#3BB273]/12',
  [PackageSector.B25]: 'border-[#6B9EC8]/55 text-[#6B9EC8] hover:bg-[#6B9EC8]/12',
  [PackageSector.B10]: 'border-[#9E8EE8]/55 text-[#9E8EE8] hover:bg-[#9E8EE8]/12',
  [PackageSector.WC]: 'border-[#E06C6C]/55 text-[#E06C6C] hover:bg-[#E06C6C]/12',
  [PackageSector.BRAK]: 'border-[#313E50] text-[#97A3B4]',
};

export function ScanStatusCard({
  feedback,
  activeRecord,
  onUndoLast,
  onCopyAwb,
  onPrintLabel,
  onQuickIssueSector,
  onCompleteMultiPack,
  onPickAmbiguous,
}: ScanStatusCardProps) {
  const rec = activeRecord ?? feedback?.record ?? null;
  const isOk = feedback?.kind === 'ok';
  const isWarn = feedback?.kind === 'warn';
  const isErr = feedback?.kind === 'err';
  const Icon = !feedback ? ScanBarcode : isOk ? CheckCircle2 : isWarn ? AlertTriangle : XCircle;

  const borderTone = !feedback
    ? 'border-[#26303D] bg-[#0F1318]'
    : isOk
      ? 'border-[#3BB273]/60 bg-[#0D1512]'
      : isWarn
        ? 'border-[#D6983A]/60 bg-[#17130D]'
        : 'border-[#E06C6C]/60 bg-[#180F11]';

  const carrierPillTone =
    (rec?.carrier ?? feedback?.carrier) === PackageCarrier.FEDEX
      ? 'bg-[#9E8EE8]/15 border-[#9E8EE8]/50 text-[#B9ACF2]'
      : (rec?.carrier ?? feedback?.carrier) === PackageCarrier.DHL
        ? 'bg-[#D6983A]/15 border-[#D6983A]/50 text-[#E8B86B]'
        : 'bg-[#1B222C] border-[#313E50] text-[#E3E8EF]';

  const curStatus = rec?.status ?? feedback?.status;
  const statusPillTone =
    curStatus === 'WYDANE'
      ? 'bg-[#6B9EC8]/15 border-[#6B9EC8]/55 text-[#8BC0EC]'
      : curStatus === 'ZOSTAJE'
        ? 'bg-[#3BB273]/15 border-[#3BB273]/55 text-[#5BD08E]'
        : 'bg-[#D6983A]/15 border-[#D6983A]/55 text-[#E8B86B]';

  const colliScanned = rec ? rec.colliScanned : (feedback?.colliScanned ?? 0);
  const colliTotal = rec ? rec.colliTotal : (feedback?.colliTotal ?? 1);
  const isMultiIncomplete = colliTotal > 1 && colliScanned < colliTotal;
  const pct = colliTotal > 0 ? Math.min(100, Math.round((colliScanned / colliTotal) * 100)) : 100;

  return (
    <div
      key={feedback ? feedback.seq : 'idle'}
      role="status"
      aria-live="polite"
      className={`rounded-2xl border p-3.5 space-y-3 ${feedback ? 'scan-badge-pop' : ''} ${borderTone}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#8896AA]">
          <Icon className="w-4 h-4 shrink-0 text-[#6B9EC8]" aria-hidden="true" />
          <span>
            STATUS SKANU
            {feedback ? ` • ${WarehouseFormatters.formatTimeShort(feedback.timestamp)}` : ''}
          </span>
        </div>
        <button
          type="button"
          onClick={onUndoLast}
          className="min-h-[30px] px-2.5 rounded-lg bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[11px] font-semibold text-[#97A3B4] hover:text-[#E3E8EF] flex items-center gap-1"
        >
          <Undo2 className="w-3 h-3" aria-hidden="true" />
          <span>COFNIJ</span>
        </button>
      </div>

      {!feedback ? (
        <div className="py-2 text-center space-y-1">
          <div className="text-[16px] font-bold tracking-wide text-[#E3E8EF]">CZEKAM NA SKAN</div>
          <div className="text-[12px] text-[#8896AA]">
            Zeskanuj numer AWB z bazy (nowe paczki dodaj przez WKLEJ lub BUFOR).
          </div>
        </div>
      ) : (
        <div className="space-y-3 text-center">
          <div className="space-y-1">
            <div
              className={`text-[18px] font-bold tracking-wide ${
                isErr ? 'text-[#E06C6C]' : isWarn ? 'text-[#E8B86B]' : 'text-[#E3E8EF]'
              }`}
            >
              {feedback.headline}
            </div>
            <p className="text-[12px] leading-snug text-[#97A3B4] break-words">{feedback.subtitle}</p>
          </div>

          {feedback.isAmbiguous && feedback.ambiguousCandidates && feedback.ambiguousCandidates.length > 0 && (
            <div className="rounded-xl bg-[#141920] border border-[#E06C6C]/40 p-2.5 space-y-2">
              <div className="text-[11px] font-semibold text-[#E3E8EF]">
                Wybierz właściwy numer AWB:
              </div>
              <div className="flex flex-wrap justify-center gap-1.5">
                {feedback.ambiguousCandidates.map((cand) => (
                  <button
                    key={cand}
                    type="button"
                    onClick={() => onPickAmbiguous?.(cand)}
                    className="min-h-[36px] px-3 rounded-lg bg-[#1B222C] border border-[#6B9EC8] font-mono text-[12px] font-bold text-[#E3E8EF]"
                  >
                    {cand}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!isErr && rec && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onCopyAwb(rec.awb)}
                  className="min-h-[40px] px-2.5 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[11px] font-bold text-[#E3E8EF] flex items-center justify-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
                  <span>KOPIUJ AWB</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPrintLabel(rec)}
                  className="min-h-[40px] px-2.5 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[11px] font-bold text-[#E3E8EF] flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5 text-[#6B9EC8] shrink-0" aria-hidden="true" />
                  <span>DRUKUJ ETYKIETĘ</span>
                </button>
              </div>

              <div className="flex items-center justify-center gap-2 flex-wrap">
                <span className={`px-3 py-1 rounded-xl border text-[11px] font-bold uppercase ${carrierPillTone}`}>
                  {feedback.serviceLabel}
                </span>
                {curStatus && (
                  <span className={`px-3 py-1 rounded-xl border text-[11px] font-bold uppercase ${statusPillTone}`}>
                    STAN: {STATUS_LABELS[curStatus].toUpperCase()}
                  </span>
                )}
              </div>

              {curStatus === 'WYDANE' ? (
                <div className="rounded-xl bg-[#6B9EC8]/10 border border-[#6B9EC8]/35 px-3 py-2 text-[12px] text-[#8BC0EC]">
                  Wydano do sektora: <strong className="text-[#E3E8EF]">{rec.sector}</strong>
                </div>
              ) : (
                <div className="space-y-1.5 pt-0.5">
                  <div className="text-[11px] text-[#97A3B4]">Szybkie wydanie do sektora:</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {ACTIVE_SECTORS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onQuickIssueSector(rec, sec)}
                        className={`min-h-[40px] rounded-xl bg-[#141920] border text-[12px] font-bold transition-colors active:scale-95 ${SECTOR_ACCENT[sec]}`}
                      >
                        {sec}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {isMultiIncomplete ? (
                <div className="rounded-xl bg-[#141920] border border-[#26303D] p-3 text-left space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[12px] font-bold text-[#E3E8EF] tabular-nums">
                      <Archive className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
                      <span>WIELOPACZKA: {colliScanned} z {colliTotal} szt.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onCompleteMultiPack(rec)}
                      className="min-h-[30px] px-2.5 rounded-lg bg-[#1B222C] border border-[#6B9EC8]/60 hover:bg-[#6B9EC8] hover:text-[#0B0E12] text-[11px] font-bold text-[#E3E8EF] transition-colors"
                    >
                      Całość OK?
                    </button>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#0B0E12] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#6B9EC8] transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-[#8896AA]">
                    Zjazd na stan ({STATUS_LABELS[rec.status].toUpperCase()}). Skanuj kolejną sztukę lub zatwierdź całość.
                  </div>
                </div>
              ) : (
                <div className="font-mono text-[12px] font-bold text-[#6B9EC8] tabular-nums">
                  COLLI: {colliScanned}/{colliTotal} szt.
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

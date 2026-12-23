import { Camera, ClipboardPaste, Keyboard, Layers, ScanBarcode } from 'lucide-react';
import type { CarrierScanMode } from '../../types/packages';

interface ScanInputPanelProps {
  waitingCount: number;
  stayCount: number;
  issuedCount: number;
  carrierMode: CarrierScanMode;
  multiEnabled: boolean;
  multiTotal: number;
  awbInput: string;
  pulseClass: string;
  onChangeCarrierMode: (mode: CarrierScanMode) => void;
  onToggleMulti: () => void;
  onChangeMultiTotal: (next: number) => void;
  onChangeAwbInput: (val: string) => void;
  onSubmitScan: () => void;
  onOpenCamera: () => void;
  onOpenPaste: () => void;
  onOpenHid: () => void;
}

const CARRIER_MODE_OPTIONS: ReadonlyArray<{ id: CarrierScanMode; label: string; dot?: string }> = [
  { id: 'ALL', label: 'WSZYSTKIE' },
  { id: 'DHL', label: 'DHL', dot: 'bg-[#D6983A]' },
  { id: 'FEDEX', label: 'FEDEX', dot: 'bg-[#9E8EE8]' },
];

export function ScanInputPanel({
  waitingCount,
  stayCount,
  issuedCount,
  carrierMode,
  multiEnabled,
  multiTotal,
  awbInput,
  pulseClass,
  onChangeCarrierMode,
  onToggleMulti,
  onChangeMultiTotal,
  onChangeAwbInput,
  onSubmitScan,
  onOpenCamera,
  onOpenPaste,
  onOpenHid,
}: ScanInputPanelProps) {
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-[#141920] border border-[#D6983A]/45 p-2.5 sm:p-3 text-center">
          <div className="text-[10px] font-bold tracking-wide text-[#D6983A] truncate">• OCZEKUJE</div>
          <div key={`w-${waitingCount}`} className="scan-badge-pop mt-1 font-mono text-[22px] font-bold leading-none text-[#E3E8EF] tabular-nums">{waitingCount}</div>
        </div>
        <div className="rounded-xl bg-[#141920] border border-[#3BB273]/45 p-2.5 sm:p-3 text-center">
          <div className="text-[10px] font-bold tracking-wide text-[#3BB273] truncate">• ZOSTAJE</div>
          <div key={`s-${stayCount}`} className="scan-badge-pop mt-1 font-mono text-[22px] font-bold leading-none text-[#E3E8EF] tabular-nums">{stayCount}</div>
        </div>
        <div className="rounded-xl bg-[#141920] border border-[#6B9EC8]/45 p-2.5 sm:p-3 text-center">
          <div className="text-[10px] font-bold tracking-wide text-[#6B9EC8] truncate">• WYDANE</div>
          <div key={`i-${issuedCount}`} className="scan-badge-pop mt-1 font-mono text-[22px] font-bold leading-none text-[#E3E8EF] tabular-nums">{issuedCount}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Tryb skanera i wielopaczek">
        {CARRIER_MODE_OPTIONS.map((opt) => {
          const active = carrierMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeCarrierMode(opt.id)}
              aria-pressed={active}
              className={`min-h-[40px] px-2.5 sm:px-3 rounded-xl border text-[11px] sm:text-[12px] font-bold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
                active
                  ? 'bg-[#141920] border-[#3BB273] text-[#E3E8EF]'
                  : 'bg-[#141920] border-[#26303D] text-[#97A3B4] hover:text-[#E3E8EF]'
              }`}
            >
              {opt.dot && <span className={`w-2 h-2 rounded-full ${opt.dot}`} aria-hidden="true" />}
              <span>{opt.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onToggleMulti}
          aria-pressed={multiEnabled}
          className={`min-h-[40px] px-2.5 sm:px-3 rounded-xl border text-[11px] sm:text-[12px] font-bold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
            multiEnabled
              ? 'bg-[#3BB273]/15 border-[#3BB273] text-[#E3E8EF]'
              : 'bg-[#141920] border-[#26303D] text-[#E3E8EF]'
          }`}
        >
          <Layers className="w-3.5 h-3.5 text-[#3BB273] shrink-0" aria-hidden="true" />
          <span className="tabular-nums">
            {multiEnabled ? `WIELOPACZKI: 1/${multiTotal}` : '1 SKAN = CAŁOŚĆ'}
          </span>
        </button>
      </div>

      <section className={`rounded-2xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5 ${pulseClass}`}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          {multiEnabled ? (
            <div className="scan-fade-in flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#97A3B4]">Liczba pod-paczek (N):</span>
              <button type="button" onClick={() => onChangeMultiTotal(Math.max(2, multiTotal - 1))} className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1B222C] border border-[#313E50] text-[#E3E8EF] font-bold active:scale-95" aria-label="Zmniejsz liczbę pod-paczek">-</button>
              <span className="px-2 font-mono text-[13px] font-bold text-[#E3E8EF] tabular-nums">{multiTotal} szt.</span>
              <button type="button" onClick={() => onChangeMultiTotal(Math.min(99, multiTotal + 1))} className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1B222C] border border-[#313E50] text-[#E3E8EF] font-bold active:scale-95" aria-label="Zwiększ liczbę pod-paczek">+</button>
            </div>
          ) : (
            <span className="text-[11px] text-[#8896AA]">
              Tryb walidatora: <strong className="text-[#E3E8EF]">{carrierMode === 'ALL' ? 'AUTO (DHL/FedEx/Inne)' : carrierMode}</strong>
            </span>
          )}
          <button
            type="button"
            onClick={onOpenHid}
            className="min-h-[36px] px-2.5 rounded-lg border bg-[#0F1318] border-[#26303D] hover:border-[#6B9EC8] text-[11px] font-semibold text-[#97A3B4] hover:text-[#E3E8EF] flex items-center gap-1"
          >
            <Keyboard className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
            <span>HID / Prefiksy</span>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitScan();
          }}
          className="space-y-2.5"
        >
          <label htmlFor="scan-awb-input" className="sr-only">Wpisz lub zeskanuj AWB</label>
          <input
            id="scan-awb-input"
            type="text"
            value={awbInput}
            onChange={(e) => onChangeAwbInput(e.target.value)}
            placeholder="Wpisz lub zeskanuj AWB..."
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#0F1318] border border-[#313E50] focus:border-[#6B9EC8] text-[15px] font-mono text-[#E3E8EF] placeholder:text-[#6E7D92] tabular-nums"
          />

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onOpenCamera}
              className="min-h-[46px] px-2 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#465870] text-[12px] font-bold text-[#E3E8EF] flex items-center justify-center gap-1.5 transition-all active:scale-[0.97]"
            >
              <Camera className="w-4 h-4 text-[#3BB273] shrink-0" aria-hidden="true" />
              <span>APARAT</span>
            </button>
            <button
              type="button"
              onClick={onOpenPaste}
              className="min-h-[46px] px-2 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#465870] text-[12px] font-bold text-[#E3E8EF] flex items-center justify-center gap-1.5 transition-all active:scale-[0.97]"
            >
              <ClipboardPaste className="w-4 h-4 text-[#9E8EE8] shrink-0" aria-hidden="true" />
              <span>WKLEJ</span>
            </button>
            <button
              type="submit"
              className="min-h-[46px] px-2 rounded-xl bg-[#82B0D6] hover:bg-[#95BEE0] text-[#0B0E12] text-[12px] font-bold flex items-center justify-center gap-1.5 transition-all active:scale-[0.97]"
            >
              <ScanBarcode className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>SKANUJ</span>
            </button>
          </div>
        </form>
      </section>
    </>
  );
}

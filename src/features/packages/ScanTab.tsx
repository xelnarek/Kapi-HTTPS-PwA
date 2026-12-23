import { useCallback, useEffect, useState } from 'react';
import { Camera, ClipboardPaste, Keyboard, Layers, ScanBarcode, Undo2 } from 'lucide-react';
import { DRAFT_KEYS } from '../../config/constants';
import { loadDevicePrefs, saveDevicePrefs, subscribeDevicePrefs } from '../../config/devicePrefs';
import { clearDraft, loadDraft, saveDraft } from '../../db/kapiDb';
import { useHidConsumer } from '../../hooks/useHidScanner';
import {
  CARRIER_LABELS,
  PACKAGE_CARRIERS,
  PackageCarrier,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  type PackageRecord,
} from '../../types/packages';
import { parseAwbInput, type ParsedAwbResult } from '../../utils/awbValidator';
import { getScanFeedbackSpec, resumeAudioContext, type FeedbackKind } from '../../utils/feedback';
import { BulkPasteModal } from './BulkPasteModal';
import { CameraModal } from './CameraModal';
import { HidSettingsModal } from './HidSettingsModal';
import { LabelPreviewModal } from './LabelPreviewModal';
import { ScanFeedbackCard, ScanRecentList, type LastScanFeedbackState } from './ScanRecentList';
import { ScanTargetBar } from './ScanTargetBar';
import { SectorProgressGrid } from './SectorProgressGrid';

interface ScanTabProps {
  packages: readonly PackageRecord[];
  onScanSubmit: (
    items: ParsedAwbResult[],
    opts: { sector: PackageSector; multiEnabled: boolean; multiTotal: number; carrierOverride: PackageCarrier | 'ALL'; defaultStatus?: PackageStatus },
  ) => Promise<FeedbackKind>;
  onUndoLast: () => Promise<void>;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export function ScanTab({ packages, onScanSubmit, onUndoLast, onNotify }: ScanTabProps) {
  const [awbInput, setAwbInput] = useState('');
  const [carrierFilter, setCarrierFilter] = useState<PackageCarrier | 'ALL'>('ALL');
  const [sector, setSector] = useState<PackageSector>(PackageSector.PATON);
  const [multiEnabled, setMultiEnabled] = useState(false);
  const [multiTotal, setMultiTotal] = useState(2);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [hidModalOpen, setHidModalOpen] = useState(false);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [targetStatus, setTargetStatus] = useState<PackageStatus>(PackageStatus.OCZEKIWANIE);
  const [bulkStatus, setBulkStatus] = useState<PackageStatus>(PackageStatus.OCZEKIWANIE);
  const [printPreviewRecord, setPrintPreviewRecord] = useState<PackageRecord | null>(null);
  const [cooldownSec, setCooldownSec] = useState(() => loadDevicePrefs().scannerCooldownSec);
  const [pulseClass, setPulseClass] = useState('');
  const [lastFeedback, setLastFeedback] = useState<LastScanFeedbackState | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [highlightKind, setHighlightKind] = useState<FeedbackKind>('ok');
  const [highlightSeq, setHighlightSeq] = useState(0);

  useEffect(() => subscribeDevicePrefs((p) => setCooldownSec(p.scannerCooldownSec)), []);

  useEffect(() => {
    void loadDraft(DRAFT_KEYS.SCAN_INPUT).then((val) => {
      if (val) setAwbInput(val);
    });
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void saveDraft(DRAFT_KEYS.SCAN_INPUT, awbInput);
    }, 250);
    return () => clearTimeout(t);
  }, [awbInput]);

  const realPackages = packages.filter((p) => !p.isDemoOrTest);
  const waitingCount = realPackages.filter((p) => p.status === PackageStatus.OCZEKIWANIE).length;
  const stayCount = realPackages.filter((p) => p.status === PackageStatus.ZOSTAJE).length;
  const issuedCount = realPackages.filter((p) => p.status === PackageStatus.WYDANE).length;

  const recentOps = realPackages
    .filter((p) => (carrierFilter === 'ALL' ? true : p.carrier === carrierFilter))
    .slice(0, 6);

  const triggerPulse = (kind: FeedbackKind, awb?: string, detail?: string) => {
    const cls = getScanFeedbackSpec(kind).pulseClass;
    setPulseClass('');
    requestAnimationFrame(() => {
      setPulseClass(cls);
      setTimeout(() => setPulseClass(''), 820);
    });
    if (awb) {
      setHighlightSeq((prev) => {
        const next = prev + 1;
        setLastFeedback({ seq: next, kind, awb, detail: detail ?? SECTOR_LABELS[sector] });
        if (kind !== 'err') {
          setHighlightedId(awb);
          setHighlightKind(kind);
        }
        return next;
      });
    }
  };

  const handleManualSubmit = async () => {
    void resumeAudioContext();
    const parsed = parseAwbInput(awbInput);
    if (parsed.length === 0) {
      triggerPulse('err', awbInput.trim() || 'Brak kodu', 'Wpisz poprawny numer AWB (min. 6 znaków)');
      onNotify('err', 'Wpisz lub zeskanuj poprawny numer AWB (min. 6 znaków).');
      return;
    }
    const feedback = await onScanSubmit(parsed, {
      sector,
      multiEnabled,
      multiTotal,
      carrierOverride: carrierFilter,
      defaultStatus: targetStatus,
    });
    const label = parsed.length === 1 ? parsed[0].awb : `${parsed.length} paczek`;
    triggerPulse(
      feedback,
      label,
      feedback === 'err' ? 'Nieprawidłowy numer kodu' : `${SECTOR_LABELS[sector]} · ${feedback === 'warn' ? 'Sprawdź lub duplikat' : 'Odczyt potwierdzony'}`,
    );
    if (feedback !== 'err') {
      setAwbInput('');
      void clearDraft(DRAFT_KEYS.SCAN_INPUT);
    }
  };

  const handleBulkPaste = async () => {
    void resumeAudioContext();
    const parsed = parseAwbInput(pasteText);
    if (parsed.length === 0) {
      onNotify('warn', 'Nie znaleziono żadnych numerów AWB w wklejonym tekście.');
      return;
    }
    const feedback = await onScanSubmit(parsed, {
      sector,
      multiEnabled,
      multiTotal,
      carrierOverride: carrierFilter,
      defaultStatus: bulkStatus,
    });
    triggerPulse(feedback, `${parsed.length} z listy`, `${SECTOR_LABELS[sector]} · Import zbiorczy`);
    setPasteModalOpen(false);
    setPasteText('');
  };

  const handleCameraDetect = async (res: ParsedAwbResult) => {
    const feedback = await onScanSubmit([res], {
      sector,
      multiEnabled,
      multiTotal,
      carrierOverride: carrierFilter,
      defaultStatus: targetStatus,
    });
    triggerPulse(
      feedback,
      res.awb,
      `${CARRIER_LABELS[res.carrier]} · ${SECTOR_LABELS[sector]} · Aparat`,
    );
  };

  const handleHidScan = useCallback(
    (code: string) => {
      void resumeAudioContext();
      const parsed = parseAwbInput(code);
      if (parsed.length === 0) {
        triggerPulse('err', code.trim() || 'HID', 'Nie rozpoznano numeru AWB');
        onNotify('err', 'Czytnik HID: nie rozpoznano numeru AWB.');
        return;
      }
      void onScanSubmit(parsed, {
        sector,
        multiEnabled,
        multiTotal,
        carrierOverride: carrierFilter,
        defaultStatus: targetStatus,
      }).then((fb) =>
        triggerPulse(fb, parsed[0].awb, `${SECTOR_LABELS[sector]} · Czytnik HID`),
      );
    },
    [sector, multiEnabled, multiTotal, carrierFilter, targetStatus, onScanSubmit, onNotify],
  );

  useHidConsumer(!cameraOpen && !pasteModalOpen, 20, handleHidScan);

  return (
    <div className="space-y-3.5 pb-6">
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5 sm:p-3 transition-colors">
          <div className="text-[10px] min-[390px]:text-[11px] font-semibold tracking-normal min-[390px]:tracking-wide text-[#8896AA] truncate">OCZEKIWANIE</div>
          <div key={`w-${waitingCount}`} className="scan-badge-pop mt-1 font-mono text-[22px] font-bold leading-none text-[#E3E8EF] tabular-nums">{waitingCount}</div>
        </div>
        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5 sm:p-3 transition-colors">
          <div className="text-[10px] min-[390px]:text-[11px] font-semibold tracking-normal min-[390px]:tracking-wide text-[#8896AA] truncate">ZOSTAJE</div>
          <div key={`s-${stayCount}`} className="scan-badge-pop mt-1 font-mono text-[22px] font-bold leading-none text-[#D6983A] tabular-nums">{stayCount}</div>
        </div>
        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5 sm:p-3 transition-colors">
          <div className="text-[10px] min-[390px]:text-[11px] font-semibold tracking-normal min-[390px]:tracking-wide text-[#8896AA] truncate">WYDANE</div>
          <div key={`i-${issuedCount}`} className="scan-badge-pop mt-1 font-mono text-[22px] font-bold leading-none text-[#3BB273] tabular-nums">{issuedCount}</div>
        </div>
      </div>

      {/* Filtry przewoźników APK v10 (WSZYSTKIE / DHL / FEDEX / INNE + AUTO) */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Filtr przewoźników">
        <button
          type="button"
          onClick={() => setCarrierFilter('ALL')}
          aria-pressed={carrierFilter === 'ALL'}
          className={`min-h-[40px] px-3 rounded-lg border text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
            carrierFilter === 'ALL'
              ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
              : 'bg-[#141920] border-[#26303D] text-[#8896AA] hover:text-[#E3E8EF]'
          }`}
        >
          WSZYSTKIE (AUTO)
        </button>
        {PACKAGE_CARRIERS.map((c) => {
          const active = carrierFilter === c;
          return (
            <button
              key={c}
              type="button"
              onClick={() => setCarrierFilter(c)}
              aria-pressed={active}
              className={`min-h-[40px] px-3 rounded-lg border text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                  : 'bg-[#141920] border-[#26303D] text-[#8896AA] hover:text-[#E3E8EF]'
              }`}
            >
              {CARRIER_LABELS[c].toUpperCase()}
            </button>
          );
        })}
      </div>

      <ScanTargetBar
        targetStatus={targetStatus}
        selectedSector={sector}
        canPrint={recentOps.length > 0}
        onSelectStatus={setTargetStatus}
        onSelectSector={(s) => {
          setSector(s);
          onNotify('info', `Aktywny sektor: ${SECTOR_LABELS[s]}`);
        }}
        onPrintLabel={() => setPrintPreviewRecord(recentOps[0] ?? null)}
      />

      {/* Pole skanowania */}
      <section className={`rounded-2xl bg-[#141920] border border-[#26303D] p-3.5 space-y-3 ${pulseClass}`}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setMultiEnabled((v) => !v)}
              aria-pressed={multiEnabled}
              className={`min-h-[42px] px-3 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 transition-colors ${
                multiEnabled
                  ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                  : 'bg-[#0F1318] border-[#26303D] text-[#97A3B4]'
              }`}
            >
              <Layers className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
              <span className="tabular-nums">WIELOPACZKI: {multiEnabled ? `1/${multiTotal}` : 'WYŁ.'}</span>
            </button>
            <button
              type="button"
              onClick={() => setHidModalOpen(true)}
              className="min-h-[42px] px-2.5 rounded-lg border bg-[#0F1318] border-[#26303D] hover:border-[#6B9EC8] text-[12px] font-semibold text-[#97A3B4] hover:text-[#E3E8EF] flex items-center gap-1"
            >
              <Keyboard className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
              <span>HID</span>
            </button>
          </div>
          {multiEnabled && (
            <div className="scan-fade-in flex items-center gap-1">
              <button type="button" onClick={() => setMultiTotal((n) => Math.max(2, n - 1))} className="min-h-[40px] min-w-[40px] rounded-lg bg-[#1B222C] border border-[#313E50] text-[#E3E8EF] font-bold transition-transform active:scale-95" aria-label="Zmniejsz liczbę opakowań">-</button>
              <span className="px-2 font-mono text-[13px] text-[#E3E8EF] tabular-nums">{multiTotal} szt.</span>
              <button type="button" onClick={() => setMultiTotal((n) => Math.min(99, n + 1))} className="min-h-[40px] min-w-[40px] rounded-lg bg-[#1B222C] border border-[#313E50] text-[#E3E8EF] font-bold transition-transform active:scale-95" aria-label="Zwiększ liczbę opakowań">+</button>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleManualSubmit();
          }}
          className="space-y-2.5"
        >
          <label htmlFor="scan-awb-input" className="sr-only">
            Numer AWB
          </label>
          <input
            id="scan-awb-input"
            type="text"
            value={awbInput}
            onChange={(e) => setAwbInput(e.target.value)}
            placeholder="Wpisz lub zeskanuj numer AWB…"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#0F1318] border border-[#313E50] focus:border-[#6B9EC8] text-[15px] font-mono text-[#E3E8EF] placeholder:text-[#6E7D92] tabular-nums"
          />

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                void resumeAudioContext();
                setCameraOpen(true);
              }}
              className="min-h-[46px] px-2 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#465870] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.97]"
            >
              <Camera className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
              <span className="truncate">APARAT</span>
            </button>
            <button
              type="button"
              onClick={() => setPasteModalOpen(true)}
              className="min-h-[46px] px-2 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#465870] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.97]"
            >
              <ClipboardPaste className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
              <span className="truncate">WKLEJ</span>
            </button>
            <button
              type="button"
              onClick={() => void onUndoLast()}
              className="min-h-[46px] px-2 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#465870] text-[12px] font-semibold text-[#97A3B4] hover:text-[#E3E8EF] flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.97]"
            >
              <Undo2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">COFNIJ</span>
            </button>
          </div>

          <button
            type="submit"
            className="w-full min-h-[50px] px-4 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[15px] font-bold flex items-center justify-center gap-2 transition-all duration-150 active:scale-[0.98]"
          >
            <ScanBarcode className="w-5 h-5" aria-hidden="true" />
            <span>SKANUJ</span>
          </button>
        </form>
        <ScanFeedbackCard feedback={lastFeedback} />
      </section>

      <SectorProgressGrid
        packages={packages}
        selectedSector={sector}
        onSelectSector={(s) => {
          setSector(s);
          onNotify('info', `Aktywny sektor dla kolejnych skanów: ${SECTOR_LABELS[s]}`);
        }}
      />

      <ScanRecentList
        items={recentOps}
        highlightedId={highlightedId}
        highlightKind={highlightKind}
        highlightSeq={highlightSeq}
      />

      <CameraModal
        open={cameraOpen}
        cooldownSec={cooldownSec}
        onChangeCooldownSec={(sec) => {
          setCooldownSec(sec);
          saveDevicePrefs({ scannerCooldownSec: sec });
        }}
        onClose={() => setCameraOpen(false)}
        onScanCode={(res) => void handleCameraDetect(res)}
      />

      <LabelPreviewModal
        record={printPreviewRecord}
        onClose={() => setPrintPreviewRecord(null)}
      />

      <BulkPasteModal
        open={pasteModalOpen}
        value={pasteText}
        sector={sector}
        status={bulkStatus}
        onChangeValue={setPasteText}
        onChangeSector={setSector}
        onChangeStatus={setBulkStatus}
        onSubmit={() => void handleBulkPaste()}
        onClose={() => setPasteModalOpen(false)}
      />
      <HidSettingsModal open={hidModalOpen} onClose={() => setHidModalOpen(false)} onNotify={onNotify} />
    </div>
  );
}

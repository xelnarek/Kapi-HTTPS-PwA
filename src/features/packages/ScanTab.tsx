import { useCallback, useEffect, useMemo, useState } from 'react';
import { DRAFT_KEYS } from '../../config/constants';
import { loadDevicePrefs, saveDevicePrefs, subscribeDevicePrefs } from '../../config/devicePrefs';
import { clearDraft, loadDraft, saveDraft } from '../../db/kapiDb';
import { useHidConsumer } from '../../hooks/useHidScanner';
import {
  CARRIER_LABELS,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  type CarrierScanMode,
  type PackageRecord,
} from '../../types/packages';
import { parseAwbInput, type ParsedAwbResult } from '../../utils/awbValidator';
import { getScanFeedbackSpec, resumeAudioContext, type FeedbackKind } from '../../utils/feedback';
import { BulkPasteModal } from './BulkPasteModal';
import { CameraModal } from './CameraModal';
import { HidSettingsModal } from './HidSettingsModal';
import { LabelPreviewModal } from './LabelPreviewModal';
import { ScanInputPanel } from './ScanInputPanel';
import { ScanRecentList } from './ScanRecentList';
import { ScanStatusCard, type ScanStatusState } from './ScanStatusCard';
import { ScanTargetBar } from './ScanTargetBar';
import { SectorProgressGrid } from './SectorProgressGrid';
import type { ProcessScanOutcome } from './scanHandler';

interface ScanTabProps {
  packages: readonly PackageRecord[];
  onScanSubmit: (
    items: ParsedAwbResult[],
    opts: {
      sector: PackageSector;
      multiEnabled: boolean;
      multiTotal: number;
      carrierOverride: CarrierScanMode;
      defaultStatus?: PackageStatus;
    },
  ) => Promise<ProcessScanOutcome>;
  onQuickIssueSector: (pkg: PackageRecord, targetSector: PackageSector) => Promise<PackageRecord | null>;
  onCompleteMultiPack: (pkg: PackageRecord) => Promise<PackageRecord | null>;
  onUndoLast: () => Promise<void>;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export function ScanTab({
  packages,
  onScanSubmit,
  onQuickIssueSector,
  onCompleteMultiPack,
  onUndoLast,
  onNotify,
}: ScanTabProps) {
  const [awbInput, setAwbInput] = useState('');
  const [carrierMode, setCarrierMode] = useState<CarrierScanMode>('ALL');
  const [sector, setSector] = useState<PackageSector>(PackageSector.BRAK);
  const [multiEnabled, setMultiEnabled] = useState(false);
  const [multiTotal, setMultiTotal] = useState(5);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [hidModalOpen, setHidModalOpen] = useState(false);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [targetStatus, setTargetStatus] = useState<PackageStatus>(PackageStatus.ZOSTAJE);
  const [bulkStatus, setBulkStatus] = useState<PackageStatus>(PackageStatus.OCZEKIWANIE);
  const [printPreviewRecord, setPrintPreviewRecord] = useState<PackageRecord | null>(null);
  const [cooldownSec, setCooldownSec] = useState(() => loadDevicePrefs().scannerCooldownSec);
  const [pulseClass, setPulseClass] = useState('');
  const [lastFeedback, setLastFeedback] = useState<ScanStatusState | null>(null);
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

  const realPackages = useMemo(() => packages.filter((p) => !p.isDemoOrTest), [packages]);
  const waitingCount = realPackages.filter((p) => p.status === PackageStatus.OCZEKIWANIE).length;
  const stayCount = realPackages.filter((p) => p.status === PackageStatus.ZOSTAJE).length;
  const issuedCount = realPackages.filter((p) => p.status === PackageStatus.WYDANE).length;

  const recentOps = useMemo(
    () => realPackages.filter((p) => (carrierMode === 'ALL' ? true : p.carrier === carrierMode)).slice(0, 6),
    [realPackages, carrierMode],
  );

  const activeFeedbackRecord = useMemo(() => {
    if (!lastFeedback) return null;
    if (lastFeedback.packageId) {
      const byId = realPackages.find((p) => p.id === lastFeedback.packageId);
      if (byId) return byId;
    }
    if (lastFeedback.awb) {
      const byAwb = realPackages.find((p) => p.awb === lastFeedback.awb);
      if (byAwb) return byAwb;
    }
    return lastFeedback.record ?? null;
  }, [lastFeedback, realPackages]);

  const applyOutcome = useCallback((outcome: ProcessScanOutcome) => {
    const cls = getScanFeedbackSpec(outcome.feedback).pulseClass;
    setPulseClass('');
    requestAnimationFrame(() => {
      setPulseClass(cls);
      setTimeout(() => setPulseClass(''), 820);
    });
    setHighlightSeq((prev) => {
      const next = prev + 1;
      setLastFeedback({ ...outcome.detail, seq: next });
      if (outcome.feedback !== 'err' && outcome.detail.awb) {
        setHighlightedId(outcome.detail.awb);
        setHighlightKind(outcome.feedback);
      }
      return next;
    });
  }, []);

  const submitSingleText = useCallback(
    async (rawText: string, clearInputOnSuccess: boolean) => {
      void resumeAudioContext();
      const parsed = parseAwbInput(rawText, { carrierMode, singleScan: true });
      if (parsed.length === 0) {
        applyOutcome({
          feedback: 'err',
          detail: {
            kind: 'err',
            timestamp: Date.now(),
            headline: 'BRAK NUMERU AWB',
            subtitle: 'Wpisz lub zeskanuj poprawny numer AWB (min. 6 znaków).',
            awb: rawText.trim() || '—',
            carrier: 'INNE' as PackageRecord['carrier'],
            serviceLabel: 'ODRZUCONO',
            status: targetStatus,
            sector,
            colliScanned: 0,
            colliTotal: 1,
            isComplete: false,
          },
        });
        onNotify('err', 'Wpisz lub zeskanuj poprawny numer AWB (min. 6 znaków).');
        return;
      }
      const outcome = await onScanSubmit(parsed, {
        sector,
        multiEnabled,
        multiTotal,
        carrierOverride: carrierMode,
        defaultStatus: targetStatus,
      });
      applyOutcome(outcome);
      if (clearInputOnSuccess && outcome.feedback !== 'err') {
        setAwbInput('');
        void clearDraft(DRAFT_KEYS.SCAN_INPUT);
      }
    },
    [carrierMode, targetStatus, sector, multiEnabled, multiTotal, onScanSubmit, applyOutcome, onNotify],
  );

  const handleBulkPaste = async () => {
    void resumeAudioContext();
    const parsed = parseAwbInput(pasteText, { carrierMode });
    if (parsed.length === 0) {
      onNotify('warn', `Nie znaleziono żadnych pasujących numerów AWB (tryb: ${carrierMode}).`);
      return;
    }
    const outcome = await onScanSubmit(parsed, {
      sector,
      multiEnabled,
      multiTotal,
      carrierOverride: carrierMode,
      defaultStatus: bulkStatus,
    });
    applyOutcome(outcome);
    setPasteModalOpen(false);
    setPasteText('');
  };

  const handleCameraDetect = useCallback(
    async (res: ParsedAwbResult) => {
      const outcome = await onScanSubmit([res], {
        sector,
        multiEnabled,
        multiTotal,
        carrierOverride: carrierMode,
        defaultStatus: targetStatus,
      });
      applyOutcome(outcome);
    },
    [sector, multiEnabled, multiTotal, carrierMode, targetStatus, onScanSubmit, applyOutcome],
  );

  const handleHidScan = useCallback(
    (code: string) => {
      void resumeAudioContext();
      const parsed = parseAwbInput(code, { carrierMode, singleScan: true });
      if (parsed.length === 0) {
        onNotify('err', 'Czytnik HID: nie rozpoznano numeru AWB.');
        return;
      }
      void onScanSubmit(parsed, {
        sector,
        multiEnabled,
        multiTotal,
        carrierOverride: carrierMode,
        defaultStatus: targetStatus,
      }).then((outcome) => applyOutcome(outcome));
    },
    [carrierMode, sector, multiEnabled, multiTotal, targetStatus, onScanSubmit, applyOutcome, onNotify],
  );

  useHidConsumer(!cameraOpen && !pasteModalOpen, 20, handleHidScan);

  const handleQuickIssue = async (pkg: PackageRecord, targetSec: PackageSector) => {
    const updated = await onQuickIssueSector(pkg, targetSec);
    if (!updated) return;
    setHighlightSeq((prev) => {
      const next = prev + 1;
      setLastFeedback((cur) => ({
        seq: next,
        kind: 'ok',
        timestamp: Date.now(),
        headline: 'WYDANO PACZKĘ',
        subtitle: `AWB: ${updated.awb} • Wydano do sektora ${SECTOR_LABELS[targetSec]}.`,
        awb: updated.awb,
        carrier: updated.carrier,
        serviceLabel: cur?.serviceLabel ?? CARRIER_LABELS[updated.carrier].toUpperCase(),
        status: updated.status,
        sector: updated.sector,
        colliScanned: updated.colliScanned,
        colliTotal: updated.colliTotal,
        packageId: updated.id,
        record: updated,
        isComplete: true,
      }));
      return next;
    });
  };

  const handleCompleteMulti = async (pkg: PackageRecord) => {
    const updated = await onCompleteMultiPack(pkg);
    if (!updated) return;
    setHighlightSeq((prev) => {
      const next = prev + 1;
      setLastFeedback((cur) => ({
        seq: next,
        kind: 'ok',
        timestamp: Date.now(),
        headline: `ZJAZD PACZKI: ${updated.status}`,
        subtitle: `AWB: ${updated.awb} • Zatwierdzono całość (${updated.colliTotal}/${updated.colliTotal} szt.).`,
        awb: updated.awb,
        carrier: updated.carrier,
        serviceLabel: cur?.serviceLabel ?? CARRIER_LABELS[updated.carrier].toUpperCase(),
        status: updated.status,
        sector: updated.sector,
        colliScanned: updated.colliScanned,
        colliTotal: updated.colliTotal,
        packageId: updated.id,
        record: updated,
        isComplete: true,
      }));
      return next;
    });
  };

  const handleCopyAwb = async (awb: string) => {
    try {
      await navigator.clipboard.writeText(awb);
      onNotify('ok', `Skopiowano AWB: ${awb}`);
    } catch {
      onNotify('warn', 'Nie udało się skopiować AWB.');
    }
  };

  return (
    <div className="space-y-3 pb-6">
      <ScanInputPanel
        waitingCount={waitingCount}
        stayCount={stayCount}
        issuedCount={issuedCount}
        carrierMode={carrierMode}
        multiEnabled={multiEnabled}
        multiTotal={multiTotal}
        awbInput={awbInput}
        pulseClass={pulseClass}
        onChangeCarrierMode={setCarrierMode}
        onToggleMulti={() => setMultiEnabled((v) => !v)}
        onChangeMultiTotal={setMultiTotal}
        onChangeAwbInput={setAwbInput}
        onSubmitScan={() => void submitSingleText(awbInput, true)}
        onOpenCamera={() => {
          void resumeAudioContext();
          setCameraOpen(true);
        }}
        onOpenPaste={() => setPasteModalOpen(true)}
        onOpenHid={() => setHidModalOpen(true)}
      />

      <ScanStatusCard
        feedback={lastFeedback}
        activeRecord={activeFeedbackRecord}
        onUndoLast={() => void onUndoLast()}
        onCopyAwb={(awb) => void handleCopyAwb(awb)}
        onPrintLabel={(rec) => setPrintPreviewRecord(rec)}
        onQuickIssueSector={(rec, sec) => void handleQuickIssue(rec, sec)}
        onCompleteMultiPack={(rec) => void handleCompleteMulti(rec)}
        onPickAmbiguous={(picked) => {
          setAwbInput(picked);
          void submitSingleText(picked, true);
        }}
      />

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

      <SectorProgressGrid
        packages={packages}
        selectedSector={sector}
        onSelectSector={(s) => {
          setSector(s);
          onNotify('info', `Aktywny sektor dla kolejnych skanów: ${SECTOR_LABELS[s]}`);
        }}
      />

      <ScanRecentList
        packages={realPackages}
        highlightedId={highlightedId}
        highlightKind={highlightKind}
        highlightSeq={highlightSeq}
      />

      <CameraModal
        open={cameraOpen}
        carrierMode={carrierMode}
        cooldownSec={cooldownSec}
        onChangeCooldownSec={(sec) => {
          setCooldownSec(sec);
          saveDevicePrefs({ scannerCooldownSec: sec });
        }}
        onClose={() => setCameraOpen(false)}
        onScanCode={(res) => void handleCameraDetect(res)}
      />

      <LabelPreviewModal record={printPreviewRecord} onClose={() => setPrintPreviewRecord(null)} />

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

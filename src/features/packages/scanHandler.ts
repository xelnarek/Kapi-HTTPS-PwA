import type { WmsRepository } from '../../services/repository';
import {
  PackageCarrier,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  STATUS_LABELS,
  type CarrierScanMode,
  type PackageRecord,
} from '../../types/packages';
import type { ParsedAwbResult } from '../../utils/awbValidator';
import { triggerScanFeedback, type FeedbackKind } from '../../utils/feedback';

export interface ScanFeedbackPayload {
  kind: FeedbackKind;
  timestamp: number;
  headline: string;
  subtitle: string;
  awb: string;
  carrier: PackageCarrier;
  serviceLabel: string;
  status: PackageStatus;
  sector: PackageSector;
  colliScanned: number;
  colliTotal: number;
  packageId?: string;
  record?: PackageRecord;
  isComplete: boolean;
  wasAlreadyIssued?: boolean;
  isAmbiguous?: boolean;
  ambiguousCandidates?: string[];
}

export interface ProcessScanOptions {
  items: ParsedAwbResult[];
  sector: PackageSector;
  multiEnabled: boolean;
  multiTotal: number;
  carrierOverride: CarrierScanMode;
  defaultStatus?: PackageStatus;
  packages: readonly PackageRecord[];
  repo: WmsRepository;
  uid: string;
  operatorName: string;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export interface ProcessScanOutcome {
  feedback: FeedbackKind;
  detail: ScanFeedbackPayload;
}

// Serializacja operacji magazynowych (ochrona przed race-condition przy szybkim skanowaniu HID/kamery)
let scanOperationQueue: Promise<unknown> = Promise.resolve();
const inFlightPackageCache = new Map<string, PackageRecord>();

export function enqueueScanOperation<T>(task: () => Promise<T>): Promise<T> {
  const next = scanOperationQueue.then(task, task);
  scanOperationQueue = next.catch(() => undefined);
  return next;
}

export function clearScanOverlayCache(): void {
  inFlightPackageCache.clear();
}

function resolveServiceLabel(carrier: PackageCarrier, awb: string, fallback?: string): string {
  if (fallback && fallback !== 'NIEPRAWIDŁOWY') return fallback;
  if (carrier === PackageCarrier.FEDEX) {
    return [11, 15, 20, 22].includes(awb.length) ? 'FEDEX GROUND' : 'FEDEX EXPRESS';
  }
  if (carrier === PackageCarrier.DHL) {
    return awb.startsWith('00') || awb.startsWith('01') ? 'DHL GS1 / SSCC' : 'DHL EXPRESS';
  }
  return carrier;
}

function findLatestExisting(
  awb: string,
  packages: readonly PackageRecord[],
): PackageRecord | undefined {
  const cached = inFlightPackageCache.get(awb);
  const fromList = packages.find((p) => !p.isDemoOrTest && p.awb === awb);
  if (cached && (!fromList || cached.updatedAt >= fromList.updatedAt)) {
    return cached;
  }
  return fromList;
}

export async function processScanBatch(opts: ProcessScanOptions): Promise<ProcessScanOutcome> {
  return enqueueScanOperation(async () => {
    const targetStatus = opts.defaultStatus ?? PackageStatus.ZOSTAJE;
    let warnCount = 0;
    let duplicateCount = 0;
    let savedCount = 0;
    let lastSavedRecord: PackageRecord | undefined;
    let lastServiceLabel = 'AUTO';
    let lastWasAlreadyIssued = false;

    for (const item of opts.items) {
      if (!item.valid) {
        const isAmb = Boolean(item.isAmbiguous && item.ambiguousCandidates?.length);
        triggerScanFeedback('err', isAmb ? 'Niejednoznaczny kod' : 'Błędny numer');
        opts.onNotify('err', item.error ?? `Nieprawidłowy kod: ${item.awb}`);
        return {
          feedback: 'err',
          detail: {
            kind: 'err',
            timestamp: Date.now(),
            headline: isAmb ? 'NIEJEDNOZNACZNY KOD' : 'BŁĘDNY NUMER AWB',
            subtitle: item.error ?? 'Kod nie spełnia reguł aktywnego walidatora.',
            awb: item.awb || item.raw,
            carrier: item.carrier,
            serviceLabel: isAmb ? 'WYBIERZ KOD' : 'ODRZUCONO',
            status: targetStatus,
            sector: opts.sector,
            colliScanned: 0,
            colliTotal: 1,
            isComplete: false,
            isAmbiguous: isAmb,
            ambiguousCandidates: item.ambiguousCandidates,
          },
        };
      }

      const existing = findLatestExisting(item.awb, opts.packages);
      const carrier = item.carrier;
      lastServiceLabel = resolveServiceLabel(carrier, item.awb, item.serviceLabel);

      if (existing) {
        if (existing.status === PackageStatus.WYDANE && targetStatus !== PackageStatus.WYDANE) {
          lastWasAlreadyIssued = true;
          warnCount += 1;
          lastSavedRecord = existing;
          continue;
        }

        const requestedMultiTotal = opts.multiEnabled ? Math.max(2, opts.multiTotal) : 1;
        const nextTotal = Math.max(existing.colliTotal, item.colliTotal ?? 1, requestedMultiTotal);
        let nextScanned: number;

        if (!opts.multiEnabled) {
          nextScanned = nextTotal;
        } else if (existing.colliScanned >= nextTotal) {
          duplicateCount += 1;
          nextScanned = nextTotal;
        } else {
          nextScanned = Math.min(nextTotal, existing.colliScanned + 1);
        }

        const nextSector =
          opts.sector !== PackageSector.BRAK ? opts.sector : existing.sector;

        const saved = await opts.repo.upsertPackage({
          id: existing.id,
          awb: existing.awb,
          carrier: existing.carrier,
          sector: nextSector,
          status: targetStatus,
          colliTotal: nextTotal,
          colliScanned: nextScanned,
          weightKg: item.weightKg ?? existing.weightKg,
          isMulti: nextTotal > 1 || opts.multiEnabled || existing.isMulti,
          notes: existing.notes,
          createdByUid: existing.createdByUid,
          updatedByUid: opts.uid,
          operatorName: opts.operatorName,
        });
        inFlightPackageCache.set(saved.awb, saved);
        lastSavedRecord = saved;
        savedCount++;
        continue;
      }

      if (
        item.warning ||
        item.validationStatus === 'NEEDS_CONFIRMATION' ||
        item.validationStatus === 'UNRECOGNIZED_CARRIER'
      ) {
        warnCount++;
      }

      const colliTotal = opts.multiEnabled
        ? Math.max(2, item.colliTotal ?? opts.multiTotal)
        : Math.max(1, item.colliTotal ?? 1);
      const colliScanned = opts.multiEnabled ? 1 : colliTotal;

      const saved = await opts.repo.upsertPackage({
        awb: item.awb,
        carrier,
        sector: opts.sector,
        status: targetStatus,
        colliTotal,
        colliScanned,
        weightKg: item.weightKg ?? 0,
        isMulti: opts.multiEnabled || colliTotal > 1,
        notes: item.warning ?? '',
        createdByUid: opts.uid,
        updatedByUid: opts.uid,
        operatorName: opts.operatorName,
      });
      inFlightPackageCache.set(saved.awb, saved);
      lastSavedRecord = saved;
      savedCount++;
    }

    const rec = lastSavedRecord;
    const isComplete = rec ? rec.colliScanned >= rec.colliTotal : true;

    if (lastWasAlreadyIssued && rec) {
      triggerScanFeedback('warn', `Już wydane ${SECTOR_LABELS[rec.sector]}`);
      opts.onNotify(
        'warn',
        `Uwaga: ${rec.awb} ma już status WYDANE (${SECTOR_LABELS[rec.sector]}).`,
      );
      return {
        feedback: 'warn',
        detail: {
          kind: 'warn',
          timestamp: Date.now(),
          headline: 'PACZKA JUŻ WYDANA',
          subtitle: `AWB: ${rec.awb} • Wydano wcześniej do sektora ${SECTOR_LABELS[rec.sector]}.`,
          awb: rec.awb,
          carrier: rec.carrier,
          serviceLabel: lastServiceLabel,
          status: rec.status,
          sector: rec.sector,
          colliScanned: rec.colliScanned,
          colliTotal: rec.colliTotal,
          packageId: rec.id,
          record: rec,
          isComplete: true,
          wasAlreadyIssued: true,
        },
      };
    }

    if (duplicateCount > 0 && opts.items.length === 1 && rec) {
      triggerScanFeedback('warn', `Komplet ${rec.colliScanned}/${rec.colliTotal}`);
      opts.onNotify(
        'warn',
        `Duplikat (${rec.awb}): wszystkie sztuki (${rec.colliScanned}/${rec.colliTotal}) już zeskanowane.`,
      );
      return {
        feedback: 'warn',
        detail: {
          kind: 'warn',
          timestamp: Date.now(),
          headline: `DUPLIKAT (${rec.colliScanned}/${rec.colliTotal})`,
          subtitle: `AWB: ${rec.awb} • Komplet sztuk już potwierdzony.`,
          awb: rec.awb,
          carrier: rec.carrier,
          serviceLabel: lastServiceLabel,
          status: rec.status,
          sector: rec.sector,
          colliScanned: rec.colliScanned,
          colliTotal: rec.colliTotal,
          packageId: rec.id,
          record: rec,
          isComplete: true,
        },
      };
    }

    const fbKind: FeedbackKind = warnCount > 0 ? 'warn' : 'ok';
    if (rec && opts.items.length === 1) {
      const headline = !isComplete
        ? targetStatus === PackageStatus.WYDANE
          ? `SKAN WYDANIA (${rec.colliScanned}/${rec.colliTotal})`
          : `SKAN ZJAZDU (${rec.colliScanned}/${rec.colliTotal})`
        : rec.status === PackageStatus.WYDANE
          ? 'WYDANO PACZKĘ'
          : rec.status === PackageStatus.ZOSTAJE
            ? 'ZJAZD PACZKI: ZOSTAJE'
            : 'DODANO DO OCZEKIWANIA';

      const subtitle = !isComplete
        ? `AWB: ${rec.awb} • Zeskanowano ${rec.colliScanned} z ${rec.colliTotal} pod-paczek (W toku ${rec.status === PackageStatus.WYDANE ? 'wydania' : 'zjazdu'})`
        : rec.status === PackageStatus.WYDANE
          ? `AWB: ${rec.awb} • Wydano do sektora ${SECTOR_LABELS[rec.sector]}.`
          : `AWB: ${rec.awb} • Przyjęto na stan magazynowy (${STATUS_LABELS[rec.status].toUpperCase()}).`;

      triggerScanFeedback(
        fbKind,
        !isComplete ? `${rec.colliScanned} z ${rec.colliTotal}` : SECTOR_LABELS[rec.sector],
      );
      opts.onNotify(fbKind, subtitle);

      return {
        feedback: fbKind,
        detail: {
          kind: fbKind,
          timestamp: Date.now(),
          headline,
          subtitle,
          awb: rec.awb,
          carrier: rec.carrier,
          serviceLabel: lastServiceLabel,
          status: rec.status,
          sector: rec.sector,
          colliScanned: rec.colliScanned,
          colliTotal: rec.colliTotal,
          packageId: rec.id,
          record: rec,
          isComplete,
        },
      };
    }

    triggerScanFeedback(fbKind, `Zapisano ${savedCount}`);
    opts.onNotify(fbKind, `Zapisano ${savedCount} paczek (${STATUS_LABELS[targetStatus]}).`);
    return {
      feedback: fbKind,
      detail: {
        kind: fbKind,
        timestamp: Date.now(),
        headline: `ZAPISANO (${savedCount})`,
        subtitle: `Import zbiorczy -> ${SECTOR_LABELS[opts.sector]} (${STATUS_LABELS[targetStatus]}).`,
        awb: rec?.awb ?? `${savedCount} paczek`,
        carrier: rec?.carrier ?? PackageCarrier.INNE,
        serviceLabel: lastServiceLabel,
        status: targetStatus,
        sector: opts.sector,
        colliScanned: savedCount,
        colliTotal: savedCount,
        packageId: rec?.id,
        record: rec,
        isComplete: true,
      },
    };
  });
}

import type { WmsRepository } from '../../services/repository';
import {
  PackageCarrier,
  PackageSector,
  PackageStatus,
  SECTOR_LABELS,
  type PackageRecord,
} from '../../types/packages';
import type { ParsedAwbResult } from '../../utils/awbValidator';
import { triggerScanFeedback, type FeedbackKind } from '../../utils/feedback';

export interface ProcessScanOptions {
  items: ParsedAwbResult[];
  sector: PackageSector;
  multiEnabled: boolean;
  multiTotal: number;
  carrierOverride: PackageCarrier | 'ALL';
  defaultStatus?: PackageStatus;
  packages: readonly PackageRecord[];
  repo: WmsRepository;
  uid: string;
  operatorName: string;
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export async function processScanBatch(opts: ProcessScanOptions): Promise<FeedbackKind> {
  let warnCount = 0;
  let duplicateCount = 0;
  let savedCount = 0;

  for (const item of opts.items) {
    if (!item.valid) {
      triggerScanFeedback('err', 'Błędny numer');
      opts.onNotify('err', item.error ?? `Nieprawidłowy kod: ${item.awb}`);
      return 'err';
    }

    const existing = opts.packages.find((p) => !p.isDemoOrTest && p.awb === item.awb);
    const carrier =
      opts.carrierOverride !== 'ALL' && item.carrier === PackageCarrier.INNE
        ? opts.carrierOverride
        : item.carrier;

    if (existing) {
      duplicateCount++;
      const nextScanned = opts.multiEnabled
        ? Math.min(Math.max(existing.colliTotal, opts.multiTotal), existing.colliScanned + 1)
        : existing.colliScanned;
      await opts.repo.upsertPackage({
        id: existing.id,
        awb: existing.awb,
        carrier: existing.carrier,
        sector: opts.sector,
        status: opts.defaultStatus ?? existing.status,
        colliTotal: Math.max(existing.colliTotal, opts.multiEnabled ? opts.multiTotal : 1),
        colliScanned: nextScanned,
        weightKg: item.weightKg ?? existing.weightKg,
        isMulti: opts.multiEnabled || existing.isMulti,
        notes: existing.notes,
        createdByUid: existing.createdByUid,
        updatedByUid: opts.uid,
        operatorName: opts.operatorName,
      });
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
    const colliTotal = item.colliTotal ?? (opts.multiEnabled ? opts.multiTotal : 1);
    await opts.repo.upsertPackage({
      awb: item.awb,
      carrier,
      sector: opts.sector,
      status: opts.defaultStatus ?? PackageStatus.OCZEKIWANIE,
      colliTotal,
      colliScanned: 1,
      weightKg: item.weightKg ?? 0,
      isMulti: opts.multiEnabled || colliTotal > 1,
      notes: item.warning ?? '',
      createdByUid: opts.uid,
      updatedByUid: opts.uid,
      operatorName: opts.operatorName,
    });
    savedCount++;
  }

  if (duplicateCount > 0 && opts.items.length === 1) {
    triggerScanFeedback('warn', `Duplikat ${SECTOR_LABELS[opts.sector]}`);
    opts.onNotify(
      'warn',
      `Duplikat zaktualizowany (${opts.items[0].awb} -> ${SECTOR_LABELS[opts.sector]}).`,
    );
    return 'warn';
  }
  if (warnCount > 0) {
    triggerScanFeedback('warn', 'Sprawdź etykietę');
    opts.onNotify('warn', `Zapisano (${savedCount}), sprawdź etykietę / potwierdź kod.`);
    return 'warn';
  }
  triggerScanFeedback(
    'ok',
    savedCount > 1 ? `Zapisano ${savedCount}` : SECTOR_LABELS[opts.sector],
  );
  opts.onNotify(
    'ok',
    `Zapisano ${savedCount === 1 ? opts.items[0].awb : `${savedCount} paczek`} -> ${SECTOR_LABELS[opts.sector]}.`,
  );
  return 'ok';
}

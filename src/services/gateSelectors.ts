import {
  GateStage,
  type GateDelivery,
  type GateDispatch,
  type GatePhoto,
  type GateUnit,
  type GlobalDashboardSummary,
} from '../types/gate';

export function isDemoOrTest(record: { isDemoOrTest?: boolean }): boolean {
  return Boolean(record.isDemoOrTest);
}

export function isFormingDone(delivery: GateDelivery): boolean {
  return Boolean(delivery.formingDone);
}

export function hasExportReport(delivery: GateDelivery): boolean {
  return Boolean(delivery.hasExportReport || delivery.reportSentAt || delivery.exportReportRef);
}

/**
 * Jedyna reguła wykrywania brakującego raportu wywozowego.
 * Izoluje rekordy demo/testowe z alertów operacyjnych.
 */
export function isExportMissingReport(delivery: GateDelivery): boolean {
  return !isDemoOrTest(delivery) && isFormingDone(delivery) && !hasExportReport(delivery);
}

/**
 * Oblicza 6 wskaźników KPI oraz licznik zdjęć/alertów na Pulpit Global.
 * Rekordy z isDemoOrTest === true są zawsze wykluczone ze statystyk operacyjnych.
 */
export function computeGlobalDashboardSummary(input: {
  deliveries: readonly GateDelivery[];
  units: readonly GateUnit[];
  dispatches: readonly GateDispatch[];
  photos: readonly GatePhoto[];
  localPhotos?: ReadonlyArray<{ id: string; isDemoOrTest?: boolean }>;
}): GlobalDashboardSummary {
  const realDeliveries = input.deliveries.filter((d) => !isDemoOrTest(d));
  const realUnits = input.units.filter((u) => !isDemoOrTest(u));
  const realDispatches = input.dispatches.filter((d) => !isDemoOrTest(d));
  const realPhotos = input.photos.filter((p) => !isDemoOrTest(p));
  const realLocalPhotos = (input.localPhotos ?? []).filter((p) => !isDemoOrTest(p));

  const uniquePhotoIds = new Set<string>();
  for (const p of realPhotos) uniquePhotoIds.add(p.id);
  for (const lp of realLocalPhotos) uniquePhotoIds.add(lp.id);

  const demoRecordsExcluded =
    input.deliveries.length -
    realDeliveries.length +
    (input.units.length - realUnits.length) +
    (input.dispatches.length - realDispatches.length) +
    (input.photos.length - realPhotos.length) +
    ((input.localPhotos?.length ?? 0) - realLocalPhotos.length);

  const activeDeliveries = realDeliveries.filter((d) => d.stage !== GateStage.ARCHIWUM);
  const missingExportReports = activeDeliveries.filter(isExportMissingReport).length;
  const blockedDeliveries = activeDeliveries.filter((d) => d.isBlocked).length;
  const blockedUnits = realUnits.filter((u) => u.status === 'ZABLOKOWANA').length;

  return {
    shipments: activeDeliveries.length,
    inStock: realUnits.filter((u) => u.status === 'NA_STANIE').length,
    transports: realDispatches.filter((d) => d.status !== 'WYJECHAL').length,
    alerts: missingExportReports,
    blocked: blockedDeliveries + blockedUnits,
    loading: realUnits.filter((u) => u.status === 'ZALADUNEK').length,
    missingExportReports,
    photoCount: uniquePhotoIds.size,
    demoRecordsExcluded,
  };
}

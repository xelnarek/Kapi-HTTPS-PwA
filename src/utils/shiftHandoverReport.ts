import type {
  GateDelivery,
  GateDispatch,
  GateDriver,
  GateUnit,
} from '../types/gate';
import {
  PackageSector,
  PackageStatus,
  type AtypicalRecord,
  type PackageRecord,
} from '../types/packages';
import type { LocalPhotoRecord } from '../types/t1AndBuffer';

export interface ShiftHandoverInput {
  packages: readonly PackageRecord[];
  atypicalRecords: readonly AtypicalRecord[];
  deliveries: readonly GateDelivery[];
  units: readonly GateUnit[];
  dispatches: readonly GateDispatch[];
  drivers: readonly GateDriver[];
  localPhotos: readonly LocalPhotoRecord[];
  pendingOutboxCount: number;
  deadLetterCount: number;
  now?: number;
}

export interface ShiftHandoverSummary {
  now: number;
  pkgTotal: number;
  pkgWaiting: number;
  pkgStay: number;
  pkgIssued: number;
  pkgNoSector: number;
  t1Total: number;
  t1New: number;
  t1InClearance: number;
  t1Released: number;
  t1Held: number;
  t1Overdue: number;
  t1Urgent24h: number;
  openDeliveriesCount: number;
  noReportDeliveriesCount: number;
  activeDriversCount: number;
  driversOver7d: number;
  driversOver90d: number;
  unitsOnStock: number;
  unitsLoading: number;
  unitsBlocked: number;
  unitsIssued: number;
  unitsOver7d: number;
  unitsOver90d: number;
  activeDispatches: number;
  pendingOutboxCount: number;
  deadLetterCount: number;
  photoErrors: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Pure aggregator for the Shift Handover Report.
 * Strictly excludes records marked with `isDemoOrTest`.
 */
export function computeShiftHandoverSummary(input: ShiftHandoverInput): ShiftHandoverSummary {
  const now = input.now ?? Date.now();

  const realPkgs = input.packages.filter((p) => !p.isDemoOrTest);
  const pkgWaiting = realPkgs.filter((p) => p.status === PackageStatus.OCZEKIWANIE).length;
  const pkgStay = realPkgs.filter((p) => p.status === PackageStatus.ZOSTAJE).length;
  const pkgIssued = realPkgs.filter((p) => p.status === PackageStatus.WYDANE).length;
  const pkgNoSector = realPkgs.filter(
    (p) => p.sector === PackageSector.BRAK || p.sector === PackageSector.WC,
  ).length;

  const realT1 = input.atypicalRecords.filter((r) => !r.isDemoOrTest);
  const t1New = realT1.filter((r) => r.status === 'NOWE').length;
  const t1InClearance = realT1.filter((r) => r.status === 'W_ODPRAWIE').length;
  const t1Released = realT1.filter((r) => r.status === 'ZWOLNIONE').length;
  const t1Held = realT1.filter((r) => r.status === 'WSTRZYMANE').length;
  const t1Overdue = realT1.filter(
    (r) => r.deadlineAt !== null && r.deadlineAt < now && r.status !== 'ZWOLNIONE',
  ).length;
  const t1Urgent24h = realT1.filter(
    (r) =>
      r.deadlineAt !== null &&
      r.deadlineAt >= now &&
      r.deadlineAt <= now + DAY_MS &&
      r.status !== 'ZWOLNIONE',
  ).length;

  const realDeliveries = input.deliveries.filter((d) => !d.isDemoOrTest);
  const openDeliveries = realDeliveries.filter((d) => d.stage !== 'ARCHIWUM');
  const noReportDeliveries = openDeliveries.filter(
    (d) => d.stage !== 'RAPORT_100' && d.stage !== 'WYDANIE_TIR',
  );

  const realDrivers = input.drivers.filter((d) => !d.isDemoOrTest);
  const activeDrivers = realDrivers.filter((d) => d.status !== 'WYJECHAL');
  const driversOver7d = activeDrivers.filter((d) => now - d.createdAt > 7 * DAY_MS).length;
  const driversOver90d = activeDrivers.filter((d) => now - d.createdAt > 90 * DAY_MS).length;

  const deliveryCreatedAt = new Map<string, number>();
  for (const d of realDeliveries) {
    deliveryCreatedAt.set(d.id, d.createdAt);
  }
  const realUnits = input.units.filter((u) => !u.isDemoOrTest);
  const unitsOnStock = realUnits.filter((u) => u.status === 'NA_STANIE').length;
  const unitsLoading = realUnits.filter((u) => u.status === 'ZALADUNEK').length;
  const unitsBlocked = realUnits.filter((u) => u.status === 'ZABLOKOWANA').length;
  const unitsIssued = realUnits.filter((u) => u.status === 'WYDANA').length;
  const unitsOver7d = realUnits.filter((u) => {
    const baseTs = deliveryCreatedAt.get(u.deliveryId) ?? u.updatedAt;
    return u.status === 'NA_STANIE' && now - baseTs > 7 * DAY_MS;
  }).length;
  const unitsOver90d = realUnits.filter((u) => {
    const baseTs = deliveryCreatedAt.get(u.deliveryId) ?? u.updatedAt;
    return u.status === 'NA_STANIE' && now - baseTs > 90 * DAY_MS;
  }).length;

  const realDispatches = input.dispatches.filter((d) => !d.isDemoOrTest);
  const activeDispatches = realDispatches.filter((d) => d.status !== 'WYJECHAL').length;

  const realPhotos = input.localPhotos.filter((p) => !p.isDemoOrTest);
  const photoErrors = realPhotos.filter((p) => p.syncStatus === 'ERROR').length;

  return {
    now,
    pkgTotal: realPkgs.length,
    pkgWaiting,
    pkgStay,
    pkgIssued,
    pkgNoSector,
    t1Total: realT1.length,
    t1New,
    t1InClearance,
    t1Released,
    t1Held,
    t1Overdue,
    t1Urgent24h,
    openDeliveriesCount: openDeliveries.length,
    noReportDeliveriesCount: noReportDeliveries.length,
    activeDriversCount: activeDrivers.length,
    driversOver7d,
    driversOver90d,
    unitsOnStock,
    unitsLoading,
    unitsBlocked,
    unitsIssued,
    unitsOver7d,
    unitsOver90d,
    activeDispatches,
    pendingOutboxCount: input.pendingOutboxCount,
    deadLetterCount: input.deadLetterCount,
    photoErrors,
  };
}

/**
 * Formats a pure Polish shift handover summary text with ZERO PII
 * (no names, license plates, emails, UIDs, or free-text notes).
 */
export function formatShiftHandoverText(summary: ShiftHandoverSummary): string {
  const dateStr = new Date(summary.now).toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return [
    '=== KAPIKLUSKA WMS — RAPORT PRZEKAZANIA ZMIANY ===',
    `Data sporządzenia: ${dateStr}`,
    '',
    '[PACZKI KURIERSKIE]',
    `• Razem zarejestrowanych: ${summary.pkgTotal}`,
    `• Oczekiwanie: ${summary.pkgWaiting} | Zostaje: ${summary.pkgStay} | Wydane: ${summary.pkgIssued}`,
    `• Bez przypisanego sektora / WC: ${summary.pkgNoSector}`,
    '',
    '[DOKUMENTY CELNE T1 / MRN]',
    `• Łącznie w toku: ${summary.t1Total}`,
    `• Nowe: ${summary.t1New} | W odprawie: ${summary.t1InClearance} | Zwolnione: ${summary.t1Released} | Wstrzymane: ${summary.t1Held}`,
    `• Pilne (termin <= 24h): ${summary.t1Urgent24h} | Przeterminowane: ${summary.t1Overdue}`,
    '',
    '[BRAMA I MAGAZYN GATE CFS]',
    `• Otwarte dostawy w toku: ${summary.openDeliveriesCount} (bez pełnego raportu 100%: ${summary.noReportDeliveriesCount})`,
    `• Otwarte wjazdy (Brama): ${summary.activeDriversCount} (> 7 dni: ${summary.driversOver7d} | > 90 dni: ${summary.driversOver90d})`,
    `• Jednostki towarowe: Na stanie: ${summary.unitsOnStock} | W załadunku: ${summary.unitsLoading} | Kwarantanna / Blokada: ${summary.unitsBlocked} | Wydane: ${summary.unitsIssued}`,
    `• Alerty czasu składowania palet: > 7 dni: ${summary.unitsOver7d} | Krytyczne (> 90 dni): ${summary.unitsOver90d}`,
    `• Wydania TIR w realizacji: ${summary.activeDispatches}`,
    '',
    '[STAN TECHNICZNY I SYNCHRONIZACJA]',
    `• Kolejka bufora syncOutbox: ${summary.pendingOutboxCount} oczekujących`,
    `• Zadania odrzucone (DEAD_LETTER): ${summary.deadLetterCount}`,
    `• Błędy lokalnych zdjęć: ${summary.photoErrors}`,
    '==================================================',
  ].join('\n');
}

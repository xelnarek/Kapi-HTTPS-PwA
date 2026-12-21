import type {
  GateDelivery,
  GateDispatch,
  GateDispatchReopenEntry,
  GateDispatchUnit,
  GateDriver,
  GateUnit,
} from '../types/gate';
import { buildSafeCsv } from '../utils/csvSafe';

export interface GateExportDataset {
  deliveries: readonly GateDelivery[];
  units: readonly GateUnit[];
  dispatchUnits: readonly GateDispatchUnit[];
  dispatches: readonly GateDispatch[];
  drivers: readonly GateDriver[];
  reopenHistory: readonly GateDispatchReopenEntry[];
  includeDrivers?: boolean;
}

function formatDate(ts?: number | null): string {
  if (!ts) return '—';
  try {
    return new Intl.DateTimeFormat('pl-PL', {
      timeZone: 'Europe/Warsaw',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString();
  }
}

function formatDims(u: GateUnit): string {
  const hasDims = (u.lengthCm ?? 0) > 0 || (u.widthCm ?? 0) > 0 || (u.heightCm ?? 0) > 0;
  if (!hasDims) return '—';
  return `${u.lengthCm && u.lengthCm > 0 ? u.lengthCm : '—'}x${u.widthCm && u.widthCm > 0 ? u.widthCm : '—'}x${u.heightCm && u.heightCm > 0 ? u.heightCm : '—'} cm`;
}

export function buildGateCfsCompleteCsv(dataset: GateExportDataset): string {
  const delimiter = ';';
  const sections: string[] = [];

  // 1. Dostawy
  const delHeaders = [
    'ID', 'Numer referencyjny', 'Kierunek', 'Zleceniodawca', 'Agencja celna',
    'Booking', 'File/HBL', 'Nadawca', 'Odbiorca', 'ETD', 'Etap',
    'Plan szt.', 'Waga dekl. kg', 'Waga fakt. kg', 'Strefa/Rampa', 'ADR', 'C.I.R.',
    'Raport 100%', 'Blokada', 'Powód blokady',
  ];
  const delRows = dataset.deliveries.map((d) => [
    d.id,
    d.reference,
    d.direction ?? 'EXPORT',
    d.principal || '—',
    d.customsBroker || '—',
    d.bookingRef || '—',
    d.fileHbl || '—',
    d.sender || '—',
    d.consignee || '—',
    formatDate(d.etd),
    d.stage,
    d.expectedUnits,
    d.declaredWeightKg ?? '—',
    d.actualWeightKg ?? '—',
    d.ramp || '—',
    d.adrUn ? `UN ${d.adrUn} kl.${d.adrClass || '—'}` : 'BRAK',
    d.cirStatus || 'OK',
    d.reportSentAt || d.hasExportReport ? 'TAK' : 'NIE',
    d.isBlocked ? 'TAK' : 'NIE',
    d.blockReason || '—',
  ]);
  sections.push(`=== SEKCJA 1: DOSTAWY ===\r\n${buildSafeCsv(delHeaders, delRows, delimiter).replace(/^\uFEFF/, '')}`);

  // 2. Palety E-Brama
  const unitHeaders = [
    'ID', 'Kod palety', 'Dostawa ID', 'Typ', 'Pochodzenie',
    'Wymiary', 'Waga kg', 'Alejka', 'Status', 'Uszkodzona', 'Opis', 'Wydanie ID',
  ];
  const unitRows = dataset.units.map((u) => [
    u.id,
    u.unitCode,
    u.deliveryId,
    u.unitType ?? 'EUR',
    u.origin ?? 'PIERWOTNE',
    formatDims(u),
    u.weightKg > 0 ? u.weightKg : '—',
    u.location || '—',
    u.status,
    u.isDamaged ? 'TAK' : 'NIE',
    u.damageNote || u.blockReason || '—',
    u.activeDispatchId || '—',
  ]);
  sections.push(`=== SEKCJA 2: PALETY E-BRAMA ===\r\n${buildSafeCsv(unitHeaders, unitRows, delimiter).replace(/^\uFEFF/, '')}`);

  // 3. Baza Przypisanych Wysyłek
  const linkHeaders = ['ID', 'Wydanie ID', 'Kod palety', 'Dostawa ID', 'Załadowana', 'Czas załadunku'];
  const linkRows = dataset.dispatchUnits.map((l) => [
    l.id,
    l.dispatchId,
    l.unitCode,
    l.deliveryId,
    l.loaded ? 'TAK' : 'NIE',
    formatDate(l.loadedAt),
  ]);
  sections.push(`=== SEKCJA 3: BAZA PRZYPISANYCH WYSYŁEK ===\r\n${buildSafeCsv(linkHeaders, linkRows, delimiter).replace(/^\uFEFF/, '')}`);

  // 4. Wydania
  const dispHeaders = ['ID', 'Ciągnik', 'Naczepa', 'Przewoźnik', 'Rampa', 'Kierunek', 'Plomba', 'Status', 'Palet', 'Wyjazd'];
  const dispRows = dataset.dispatches.map((d) => [
    d.id,
    d.truckPlate,
    d.trailerPlate || '—',
    d.carrierName,
    d.ramp || '—',
    d.destination || '—',
    d.sealNumber || '—',
    d.status,
    d.unitCount,
    formatDate(d.closedAt),
  ]);
  sections.push(`=== SEKCJA 4: WYDANIA ===\r\n${buildSafeCsv(dispHeaders, dispRows, delimiter).replace(/^\uFEFF/, '')}`);

  // 5. Rejestr Transportu (RODO: brak driverName i notes w raporcie)
  if (dataset.includeDrivers) {
    const drvHeaders = ['ID', 'Ciągnik', 'Naczepa', 'Przewoźnik', 'Status RODO', 'Awizacja', 'Rampa', 'Status', 'Blokada', 'Wjazd', 'Wyjazd'];
    const drvRows = dataset.drivers.map((dr) => [
      dr.id,
      dr.tractorPlate,
      dr.trailerPlate || '—',
      dr.carrier || '—',
      dr.anonymizedAt ? '[ZANONIMIZOWANO]' : 'AKTYWNY',
      dr.bookingRef || '—',
      dr.dock || '—',
      dr.status,
      dr.isBlocked ? `TAK: ${dr.blockReason || ''}` : 'NIE',
      formatDate(dr.createdAt),
      formatDate(dr.checkedOutAt),
    ]);
    sections.push(`=== SEKCJA 5: REJESTR TRANSPORTU (RODO) ===\r\n${buildSafeCsv(drvHeaders, drvRows, delimiter).replace(/^\uFEFF/, '')}`);
  } else {
    sections.push('=== SEKCJA 5: REJESTR TRANSPORTU ===\r\n"Zastrzeżone dla Kierownika lub Administratora"');
  }

  // 6. Reotwarcia Wydań
  const reopenHeaders = ['ID', 'Wydanie ID', 'Powód', 'Autor UID', 'Data'];
  const reopenRows = dataset.reopenHistory.map((r) => [
    r.id,
    r.dispatchId,
    r.reason,
    r.actorUid,
    formatDate(r.createdAt),
  ]);
  sections.push(`=== SEKCJA 6: REOTWARCIA WYDAŃ ===\r\n${buildSafeCsv(reopenHeaders, reopenRows, delimiter).replace(/^\uFEFF/, '')}`);

  return `\uFEFF${sections.join('\r\n\r\n')}`;
}

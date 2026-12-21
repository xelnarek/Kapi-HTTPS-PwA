import { UserRole } from '../../config/roles';
import {
  GateStage,
  type GateDelivery,
  type GateDispatch,
  type GateDispatchUnit,
  type GateUnit,
} from '../../types/gate';

export interface GuardResult {
  allowed: boolean;
  reason?: string;
}

export function isManagerOrAdminRole(role: UserRole): boolean {
  return role === UserRole.ADMIN || role === UserRole.MANAGER;
}

/**
 * Automatyczna numeracja serii palet (max 200) od największego istniejącego numeru.
 */
export function generateNextPalletCodes(
  existingCodes: readonly string[],
  prefix: string,
  count: number,
): string[] {
  const safeCount = Math.min(200, Math.max(0, Math.trunc(count)));
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') || 'PAL';
  const normalizedPrefix = cleanPrefix.endsWith('-') ? cleanPrefix : `${cleanPrefix}-`;

  let maxNum = 0;
  const existingSet = new Set(existingCodes.map((c) => c.trim().toUpperCase()));
  const tailRe = new RegExp(`^${normalizedPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)$`);

  for (const code of existingSet) {
    const m = code.match(tailRe);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }

  const out: string[] = [];
  let cursor = maxNum + 1;
  while (out.length < safeCount) {
    const candidate = `${normalizedPrefix}${String(cursor).padStart(3, '0')}`;
    cursor += 1;
    if (!existingSet.has(candidate)) {
      existingSet.add(candidate);
      out.push(candidate);
    }
  }
  return out;
}

export function canAssignUnitToDispatch(
  unit: GateUnit,
  dispatch: GateDispatch,
  activeDispatches: readonly GateDispatch[],
): GuardResult {
  if (dispatch.status === 'WYJECHAL') {
    return { allowed: false, reason: 'Wydanie zostało już zamknięte — nie można dopisywać palet.' };
  }
  if (unit.status === 'WYDANA') {
    return { allowed: false, reason: `Paleta ${unit.unitCode} została już wydana.` };
  }
  if (unit.activeDispatchId && unit.activeDispatchId !== dispatch.id) {
    const owner = activeDispatches.find((d) => d.id === unit.activeDispatchId);
    const label = owner ? owner.truckPlate : unit.activeDispatchId;
    return { allowed: false, reason: `Paleta ${unit.unitCode} jest już przypisana do wydania ${label}.` };
  }
  if (unit.status === 'ZABLOKOWANA') {
    return { allowed: false, reason: `Paleta ${unit.unitCode} jest zablokowana — odblokuj przed przypisaniem.` };
  }
  return { allowed: true };
}

export function canDeleteUnit(unit: GateUnit): GuardResult {
  if (unit.activeDispatchId) {
    return { allowed: false, reason: 'Nie można usunąć palety przypisanej do wydania.' };
  }
  if (unit.status === 'ZALADUNEK' || unit.status === 'WYDANA') {
    return { allowed: false, reason: 'Nie można usunąć palety w załadunku lub wydanej.' };
  }
  return { allowed: true };
}

export function canCloseDelivery(
  delivery: GateDelivery,
  units: readonly GateUnit[],
): { allowed: boolean; reason?: string; warningMissingReport?: boolean } {
  const deliveryUnits = units.filter((u) => u.deliveryId === delivery.id);
  if (deliveryUnits.length === 0) {
    return { allowed: false, reason: 'Dodaj co najmniej jedną aktywną paletę przed zamknięciem formowania.' };
  }
  if (delivery.stage === GateStage.ARCHIWUM) {
    return { allowed: false, reason: 'Dostawa jest już w archiwum.' };
  }
  return {
    allowed: true,
    warningMissingReport: !delivery.hasExportReport,
  };
}

/**
 * Blokuje zamknięcie wydania (WYJECHAL) gdy:
 * - 0 przypisanych palet
 * - brak plomby
 * - jakakolwiek paleta niezaładowana
 * - jakakolwiek paleta zablokowana lub uszkodzona (override wyłącznie ADMIN/MANAGER z powodem min. 5 znaków)
 * - jakakolwiek powiązana dostawa ma brak raportu wywozowego LUB brakuje jej dokumentu w pamięci (fail-safe!).
 */
export function canCloseDispatch(input: {
  dispatch: GateDispatch;
  links: readonly GateDispatchUnit[];
  units: readonly GateUnit[];
  deliveries: readonly GateDelivery[];
  userRole: UserRole;
  overrideNote?: string;
}): GuardResult {
  const { dispatch, links, units, deliveries, userRole, overrideNote } = input;
  const assignedLinks = links.filter((l) => l.dispatchId === dispatch.id);
  if (assignedLinks.length === 0) {
    return { allowed: false, reason: 'Wydanie nie ma przypisanych żadnych palet.' };
  }
  if (!dispatch.sealNumber || !dispatch.sealNumber.trim()) {
    return { allowed: false, reason: 'Uzupełnij numer plomby przed wydaniem transportu.' };
  }

  const notLoaded = assignedLinks.find((l) => !l.loaded);
  if (notLoaded) {
    return { allowed: false, reason: `Paleta ${notLoaded.unitCode} nie została oznaczona jako załadowana.` };
  }

  const assignedUnits = assignedLinks
    .map((l) => units.find((u) => u.id === l.unitId))
    .filter((u): u is GateUnit => Boolean(u));

  const missingUnit = assignedLinks.find((l) => !units.some((u) => u.id === l.unitId));
  if (missingUnit) {
    return {
      allowed: false,
      reason: `Brak danych palety ${missingUnit.unitCode} — sprawdź stan magazynu przed zamknięciem.`,
    };
  }

  const hasBlockedOrDamaged = assignedUnits.some((u) => u.status === 'ZABLOKOWANA' || u.isDamaged);
  if (hasBlockedOrDamaged) {
    const canOverride =
      isManagerOrAdminRole(userRole) && (overrideNote?.trim().length ?? 0) >= 5;
    if (!canOverride) {
      return {
        allowed: false,
        reason: isManagerOrAdminRole(userRole)
          ? 'Paleta jest zablokowana lub uszkodzona — podaj powód odstępstwa (min. 5 znaków).'
          : 'Paleta jest zablokowana lub uszkodzona — zamknięcie wymaga decyzji Kierownika lub Administratora.',
      };
    }
  }

  // Fail-safe check across ALL linked deliveries (.some).
  const deliveryIds = Array.from(new Set(assignedLinks.map((l) => l.deliveryId)));
  const missingReportOrDoc = deliveryIds.some((delId) => {
    const del = deliveries.find((d) => d.id === delId);
    if (!del) return true; // Fail-safe: brak dokumentu dostawy blokuje wydanie!
    return !del.hasExportReport;
  });

  if (missingReportOrDoc) {
    const problemId = deliveryIds.find((delId) => {
      const del = deliveries.find((d) => d.id === delId);
      return !del || !del.hasExportReport;
    });
    const problemDel = problemId ? deliveries.find((d) => d.id === problemId) : undefined;
    return {
      allowed: false,
      reason: problemDel
        ? `Brak raportu wywozowego dla powiązanej dostawy ${problemDel.reference}.`
        : 'Brak dokumentu powiązanej dostawy w pamięci — zamknięcie zablokowane (bezpieczna blokada).',
    };
  }

  return { allowed: true };
}

export function canReopenDispatch(userRole: UserRole, reason: string): GuardResult {
  if (!isManagerOrAdminRole(userRole)) {
    return {
      allowed: false,
      reason: 'Ponowne otwarcie wydania wymaga uprawnień Kierownika lub Administratora.',
    };
  }
  if (reason.trim().length < 8) {
    return {
      allowed: false,
      reason: 'Podaj powód ponownego otwarcia (min. 8 znaków).',
    };
  }
  return { allowed: true };
}

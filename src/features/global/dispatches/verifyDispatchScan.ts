import type { GateDelivery, GateDispatch, GateDispatchUnit, GateUnit } from '../../../types/gate';

export type DispatchScanVerdictType =
  | 'UNKNOWN_CODE'
  | 'BLOCKED'
  | 'DUPLICATE_LOADED'
  | 'WRONG_DISPATCH'
  | 'UNASSIGNED_IN_STAGING'
  | 'LOADED_OK';

export interface DispatchScanResult {
  verdict: DispatchScanVerdictType;
  message: string;
  unit?: GateUnit;
  conflictingDispatch?: {
    id: string;
    truckPlate: string;
    isClosed?: boolean;
  };
  blockReason?: string;
}

export function verifyDispatchScan(input: {
  scannedCode: string;
  targetDispatchId: string;
  units: readonly GateUnit[];
  dispatchUnits: readonly GateDispatchUnit[];
  dispatches: readonly GateDispatch[];
  deliveries?: readonly GateDelivery[];
}): DispatchScanResult {
  const cleanCode = input.scannedCode.trim().toUpperCase();
  if (!cleanCode) {
    return {
      verdict: 'UNKNOWN_CODE',
      message: 'Brak kodu do weryfikacji.',
    };
  }

  // 1. UNKNOWN_CODE: brak w bazie palet
  const unit = input.units.find((u) => u.unitCode.trim().toUpperCase() === cleanCode);
  if (!unit) {
    return {
      verdict: 'UNKNOWN_CODE',
      message: `Nie znaleziono palety "${cleanCode}" w rejestrze magazynu.`,
    };
  }

  // 2. BLOCKED: kwarantanna / szkoda / blokada dostawy — blokuje nawet przypisaną!
  const parentDelivery = input.deliveries?.find((d) => d.id === unit.deliveryId);
  const isBlocked =
    unit.status === 'ZABLOKOWANA' ||
    Boolean(unit.isDamaged) ||
    Boolean(parentDelivery?.isBlocked);

  if (isBlocked) {
    const reason =
      unit.blockReason ||
      unit.damageNote ||
      (parentDelivery?.isBlocked
        ? `Blokada dostawy ${parentDelivery.reference}: ${parentDelivery.blockReason || 'wstrzymana'}`
        : '') ||
      'Kwarantanna / uszkodzenie palety';
    return {
      verdict: 'BLOCKED',
      unit,
      blockReason: reason,
      message: `Paleta ${unit.unitCode} zablokowana: ${reason}`,
    };
  }

  const currentLink = input.dispatchUnits.find(
    (l) => l.dispatchId === input.targetDispatchId && (l.unitId === unit.id || l.unitCode.trim().toUpperCase() === cleanCode),
  );

  // 3. DUPLICATE_LOADED: już oznaczona jako LOADED w tym wydaniu
  if (currentLink && currentLink.loaded) {
    return {
      verdict: 'DUPLICATE_LOADED',
      unit,
      message: `Paleta ${unit.unitCode} została już wcześniej załadowana do tego wydania.`,
    };
  }

  // 4. WRONG_DISPATCH: przypisana do innego wydania (otwartego lub zamkniętego z activeDispatchId)
  let otherDispatchId: string | null = null;
  if (unit.activeDispatchId && unit.activeDispatchId !== input.targetDispatchId) {
    otherDispatchId = unit.activeDispatchId;
  } else {
    const otherLink = input.dispatchUnits.find(
      (l) => l.dispatchId !== input.targetDispatchId && (l.unitId === unit.id || l.unitCode.trim().toUpperCase() === cleanCode),
    );
    if (otherLink) {
      otherDispatchId = otherLink.dispatchId;
    }
  }

  if (otherDispatchId) {
    const conflicting = input.dispatches.find((d) => d.id === otherDispatchId);
    const truckLabel = conflicting ? conflicting.truckPlate : otherDispatchId;
    const isClosed = conflicting ? conflicting.status === 'WYJECHAL' : false;
    return {
      verdict: 'WRONG_DISPATCH',
      unit,
      conflictingDispatch: {
        id: otherDispatchId,
        truckPlate: truckLabel,
        isClosed,
      },
      message: `BŁĄD: Paleta ${unit.unitCode} należy do innego wydania (${truckLabel}${isClosed ? ' · ZAMKNIĘTE' : ''}).`,
    };
  }

  // 5. UNASSIGNED_IN_STAGING: wolna na posadzce, bez przypisania
  if (!currentLink) {
    return {
      verdict: 'UNASSIGNED_IN_STAGING',
      unit,
      message: `Paleta ${unit.unitCode} leży na posadzce (${unit.location || 'brak strefy'}), bez przypisania do tego wydania.`,
    };
  }

  // 6. LOADED_OK: przypisana do tego wydania i gotowa
  return {
    verdict: 'LOADED_OK',
    unit,
    message: `Zgodność załadunku: ${unit.unitCode} (${unit.weightKg > 0 ? `${unit.weightKg} kg` : 'waga —'}) gotowa.`,
  };
}

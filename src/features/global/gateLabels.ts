import type { GateDispatchStatus, GateUnitStatus } from '../../types/gate';

export const GATE_UNIT_STATUS_LABELS: Record<GateUnitStatus, string> = {
  NA_STANIE: 'Na stanie',
  ZALADUNEK: 'W załadunku',
  ZABLOKOWANA: 'Zablokowana',
  WYDANA: 'Wydana',
};

export const GATE_DISPATCH_STATUS_LABELS: Record<GateDispatchStatus, string> = {
  PLANOWANY: 'Planowane',
  ZALADUNEK: 'W załadunku',
  WYJECHAL: 'Wyjechał',
};

export function formatGateUnitStatus(status: GateUnitStatus, isDamaged?: boolean): string {
  if (isDamaged) return 'Uszkodzona';
  return GATE_UNIT_STATUS_LABELS[status] ?? status;
}

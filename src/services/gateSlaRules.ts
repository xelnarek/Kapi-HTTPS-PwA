export type SlaStatus = 'NO_SCHEDULE' | 'ON_TIME' | 'DELAYED' | 'OVERDUE_WAITING';

export interface SlaCalculation {
  status: SlaStatus;
  delayMinutes: number;
  label: string;
}

export const SLA_GRACE_MINUTES = 5;

export function computeSlaStatus(input: {
  slotStart?: number | null;
  slotEnd?: number | null;
  actualArrivalAt?: number | null;
  now?: number;
}): SlaCalculation {
  const { slotStart, slotEnd, actualArrivalAt } = input;
  const now = input.now ?? Date.now();
  const plannedTime = slotStart ?? slotEnd;

  if (!plannedTime) {
    return { status: 'NO_SCHEDULE', delayMinutes: 0, label: 'Brak slotu' };
  }

  const graceMs = SLA_GRACE_MINUTES * 60 * 1000;

  if (actualArrivalAt) {
    const rawDiffMs = actualArrivalAt - plannedTime;
    const rawDiffMinutes = Math.round(rawDiffMs / (60 * 1000));

    if (rawDiffMs <= graceMs) {
      return { status: 'ON_TIME', delayMinutes: 0, label: 'Na czas' };
    }
    return {
      status: 'DELAYED',
      delayMinutes: rawDiffMinutes,
      label: `Opóźniony (+${rawDiffMinutes} min)`,
    };
  }

  if (now > plannedTime + graceMs) {
    const overdueMinutes = Math.round((now - plannedTime) / (60 * 1000));
    return {
      status: 'OVERDUE_WAITING',
      delayMinutes: overdueMinutes,
      label: `Brak przyjazdu (+${overdueMinutes} min)`,
    };
  }

  return { status: 'ON_TIME', delayMinutes: 0, label: 'W oknie SLA' };
}

export type StagingAgeStatus = 'NORMAL' | 'WARNING' | 'OVERDUE';

export interface StagingAgeResult {
  status: StagingAgeStatus;
  ageDays: number;
  label: string;
}

function getWarsawDateParts(timestamp: number): { year: number; month: number; day: number; weekday: number; ymd: string } {
  const d = new Date(timestamp);
  const formatter = new Intl.DateTimeFormat('pl-PL', {
    timeZone: 'Europe/Warsaw',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(d);
  let year = 2026;
  let month = 1;
  let day = 1;

  for (const p of parts) {
    if (p.type === 'year') year = parseInt(p.value, 10);
    if (p.type === 'month') month = parseInt(p.value, 10);
    if (p.type === 'day') day = parseInt(p.value, 10);
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const jsDay = utcDate.getUTCDay();
  const weekday = jsDay === 0 ? 7 : jsDay;
  const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  return { year, month, day, weekday, ymd };
}

export function getWarsawWeekMondayYmd(timestamp: number): string {
  const { year, month, day, weekday } = getWarsawDateParts(timestamp);
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() - (weekday - 1));
  const mYear = utc.getUTCFullYear();
  const mMonth = utc.getUTCMonth() + 1;
  const mDay = utc.getUTCDate();
  return `${mYear}-${String(mMonth).padStart(2, '0')}-${String(mDay).padStart(2, '0')}`;
}

export function computeStagingAge(input: {
  createdAt: number;
  now?: number;
  isDemoOrTest?: boolean;
}): StagingAgeResult {
  if (input.isDemoOrTest) {
    return { status: 'NORMAL', ageDays: 0, label: 'Test' };
  }

  const now = input.now ?? Date.now();
  const ageMs = Math.max(0, now - input.createdAt);
  const ageDays = Math.floor(ageMs / (24 * 60 * 60 * 1000));

  const createdMonday = getWarsawWeekMondayYmd(input.createdAt);
  const nowMonday = getWarsawWeekMondayYmd(now);

  if (nowMonday > createdMonday) {
    return {
      status: 'OVERDUE',
      ageDays,
      label: `Nowy tydzień (+${ageDays} d)`,
    };
  }

  if (ageDays >= 5) {
    return {
      status: 'OVERDUE',
      ageDays,
      label: `Przetrzymana (${ageDays} d)`,
    };
  }

  if (ageDays >= 3) {
    return {
      status: 'WARNING',
      ageDays,
      label: `Uwaga (${ageDays} d)`,
    };
  }

  return {
    status: 'NORMAL',
    ageDays,
    label: `${ageDays} d`,
  };
}

export interface SlotInterval {
  id: string;
  ramp: string;
  slotStart: number;
  slotEnd: number;
  isCancelledOrClosed?: boolean;
}

export function checkRampSlotCollision(
  candidate: { id?: string; ramp: string; slotStart: number; slotEnd: number },
  existingSlots: readonly SlotInterval[],
): { hasCollision: boolean; conflictingSlot?: SlotInterval } {
  if (candidate.slotStart >= candidate.slotEnd) {
    return { hasCollision: false };
  }

  const candidateParts = getWarsawDateParts(candidate.slotStart);

  for (const slot of existingSlots) {
    if (candidate.id && slot.id === candidate.id) continue;
    if (slot.isCancelledOrClosed) continue;
    if (slot.ramp.trim().toUpperCase() !== candidate.ramp.trim().toUpperCase()) continue;

    const existingParts = getWarsawDateParts(slot.slotStart);
    if (candidateParts.ymd !== existingParts.ymd) continue;

    if (candidate.slotStart < slot.slotEnd && slot.slotStart < candidate.slotEnd) {
      return { hasCollision: true, conflictingSlot: slot };
    }
  }

  return { hasCollision: false };
}

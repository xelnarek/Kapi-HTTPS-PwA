export const GATE_RAMPS = ['R-01', 'R-02', 'R-03', 'R-04', 'R-05', 'R-06'] as const;
export type GateRampCode = (typeof GATE_RAMPS)[number];

export const GATE_RAMP_SLOTS = ['06-08', '08-10', '10-12', '12-14', '14-16', '16-18', '18-20'] as const;
export type GateRampSlotCode = (typeof GATE_RAMP_SLOTS)[number];

export function normalizeRampName(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) return '';

  const m = trimmed.match(/^(?:R|RAMPA|BRAMA)[\s-_]*0?([1-6])$/i);
  if (m) {
    return `R-0${m[1]}`;
  }

  if (GATE_RAMPS.includes(trimmed as GateRampCode)) {
    return trimmed;
  }

  return trimmed;
}

export function isValidGateRamp(raw?: string | null): boolean {
  const norm = normalizeRampName(raw);
  return GATE_RAMPS.includes(norm as GateRampCode);
}

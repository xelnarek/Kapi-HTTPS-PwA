export interface GateAlleyDefinition {
  id: string;
  code: string;
  label: string;
  description: string;
  isAdrZone?: boolean;
  isExportZone?: boolean;
}

export const GATE_ALLEYS: readonly GateAlleyDefinition[] = [
  { id: 'ML-10', code: 'ML-10', label: 'ML-10 • Bufor CFS 10', description: 'Strefa posadzkowa odkładcza CFS 10' },
  { id: 'ML-11', code: 'ML-11', label: 'ML-11 • Bufor CFS 11', description: 'Strefa posadzkowa odkładcza CFS 11' },
  { id: 'ML-12', code: 'ML-12', label: 'ML-12 • Bufor CFS 12', description: 'Strefa posadzkowa odkładcza CFS 12' },
  { id: 'ML-13', code: 'ML-13', label: 'ML-13 • Bufor CFS 13', description: 'Strefa posadzkowa odkładcza CFS 13' },
  { id: 'AL-01', code: 'AL-01', label: 'AL-01 • Posadzka 1', description: 'Alejka załadunkowa posadzkowa 01' },
  { id: 'AL-02', code: 'AL-02', label: 'AL-02 • Posadzka 2', description: 'Alejka załadunkowa posadzkowa 02' },
  { id: 'AL-03', code: 'AL-03', label: 'AL-03 • Posadzka 3', description: 'Alejka załadunkowa posadzkowa 03' },
  { id: 'AL-04', code: 'AL-04', label: 'AL-04 • Posadzka 4', description: 'Alejka załadunkowa posadzkowa 04' },
  { id: 'EXP-KONTENER-A', code: 'EXP-KONTENER-A', label: 'EXP-A • Kontenery', description: 'Strefa konsolidacji kontenerowej Eksport A', isExportZone: true },
  { id: 'EXP-KONTENER-B', code: 'EXP-KONTENER-B', label: 'EXP-B • Kontenery', description: 'Strefa konsolidacji kontenerowej Eksport B', isExportZone: true },
  { id: 'BUF-RAMPA', code: 'BUF-RAMPA', label: 'BUF-RAMPA • Przyrampie', description: 'Bufor bezpośredni przy rampach załadunkowych' },
  { id: 'ADR-STREFA', code: 'ADR-STREFA', label: 'ADR • Strefa Niebezpieczna', description: 'Wydzielona strefa składowania towarów ADR', isAdrZone: true },
] as const;

export const GATE_ALLEY_CODES: readonly string[] = GATE_ALLEYS.map((a) => a.code);

export function isValidGateAlley(code: string | null | undefined): boolean {
  if (!code) return false;
  return GATE_ALLEY_CODES.includes(code.trim().toUpperCase());
}

export function formatGateAlley(code?: string | null): string {
  if (!code) return '—';
  const clean = code.trim().toUpperCase();
  const found = GATE_ALLEYS.find((a) => a.code === clean);
  return found ? found.label : clean;
}

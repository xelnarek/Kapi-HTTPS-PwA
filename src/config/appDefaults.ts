import type { GlobalTab, PaczkiTab, PrinterBridgeStatus, ShiftOperator } from '../types/auth';
import type { SyncSnapshot } from '../types/sync';

export const INITIAL_OPERATORS: ShiftOperator[] = [
  { id: 'op-1', name: 'Marek K.', roleLabel: 'Magazyn', failedAttempts: 0, lockedUntil: null },
  { id: 'op-2', name: 'Anna W.', roleLabel: 'Biuro', failedAttempts: 0, lockedUntil: null },
  { id: 'op-3', name: 'Piotr Z.', roleLabel: 'Kierownik', failedAttempts: 0, lockedUntil: null },
];

export const INITIAL_SYNC: SyncSnapshot = {
  connection: 'LIVE',
  pendingCount: 0,
  deadLetterCount: 0,
  conflictCount: 0,
  pausedForAuth: false,
  quotaExceeded: false,
  lastSyncAt: null,
  deadLetters: [],
  conflicts: [],
};

export const INITIAL_PRINTER_STATUS: PrinterBridgeStatus = {
  mode: 'PDF_FALLBACK',
  connected: false,
  label: 'Tryb bezpieczny PDF — mostek drukarki LAN zostanie podpięty w Kroku 2.',
};

export function togglePrinterBridge(prev: PrinterBridgeStatus): PrinterBridgeStatus {
  if (prev.mode === 'LAN_BRIDGE') return INITIAL_PRINTER_STATUS;
  return {
    mode: 'LAN_BRIDGE',
    connected: false,
    label: 'Mostek LAN Zebra (oczekuje na konfigurację lokalnego agenta w Kroku 2).',
  };
}

export const TITLES_PACZKI: Record<PaczkiTab, string> = {
  SKANUJ: 'SKANUJ',
  BUFOR: 'BUFOR',
  T1_MRN: 'T1/MRN',
  BAZA: 'BAZA',
  RAPORT: 'RAPORT',
};

export const TITLES_GLOBAL: Record<GlobalTab, string> = {
  PULPIT: 'PULPIT',
  DOSTAWY: 'DOSTAWY',
  WYDANIA: 'WYDANIA',
  STANY: 'STANY',
  BRAMA: 'BRAMA',
  KARTOTEKA: 'KARTOTEKA',
  ZESPOL: 'ZESPÓŁ I LOG',
};

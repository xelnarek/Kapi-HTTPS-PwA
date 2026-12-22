import { UserRole } from '../config/roles';

export type Department = 'PACZKI' | 'GLOBAL';

export type PaczkiTab = 'SKANUJ' | 'BUFOR' | 'T1_MRN' | 'BAZA' | 'RAPORT';

export type GlobalTab =
  | 'PULPIT'
  | 'DOSTAWY'
  | 'WYDANIA'
  | 'STANY'
  | 'BRAMA'
  | 'KARTOTEKA'
  | 'ZESPOL';

export type AuthProviderKind = 'LOCAL_PASS' | 'FIREBASE' | 'MOCK';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  isMock: boolean;
  emailVerified: boolean;
  authProvider?: AuthProviderKind;
  login?: string;
}

export interface ShiftOperator {
  id: string;
  name: string;
  roleLabel: string;
  pinHash?: string;
  pinSalt?: string;
  failedAttempts: number;
  lockedUntil: number | null;
}

export interface PrinterBridgeStatus {
  mode: 'LAN_BRIDGE' | 'PDF_FALLBACK';
  connected: boolean;
  label: string;
}

export enum UserRole {
  ADMIN = 'ADMIN',
  MANAGER = 'MANAGER',
  OFFICE = 'OFFICE',
  WAREHOUSE = 'WAREHOUSE',
}

export interface RoleMeta {
  code: UserRole;
  label: string;
  description: string;
  canManageUsers: boolean;
  canDeleteRecords: boolean;
  canApproveExports: boolean;
  canViewDrivers: boolean;
  canScanAndEdit: boolean;
}

export const ROLE_META: Record<UserRole, RoleMeta> = {
  [UserRole.ADMIN]: {
    code: UserRole.ADMIN,
    label: 'Administrator',
    description: 'Pełny dostęp do konfiguracji, ról, audytu i operacji.',
    canManageUsers: true,
    canDeleteRecords: true,
    canApproveExports: true,
    canViewDrivers: true,
    canScanAndEdit: true,
  },
  [UserRole.MANAGER]: {
    code: UserRole.MANAGER,
    label: 'Kierownik',
    description: 'Zarządzanie zmianą, usuwanie błędów, raporty i audyt.',
    canManageUsers: false,
    canDeleteRecords: true,
    canApproveExports: true,
    canViewDrivers: true,
    canScanAndEdit: true,
  },
  [UserRole.OFFICE]: {
    code: UserRole.OFFICE,
    label: 'Biuro',
    description: 'Rejestry T1/MRN, raporty wywozowe, kartoteka i kierowcy.',
    canManageUsers: false,
    canDeleteRecords: false,
    canApproveExports: true,
    canViewDrivers: true,
    canScanAndEdit: true,
  },
  [UserRole.WAREHOUSE]: {
    code: UserRole.WAREHOUSE,
    label: 'Magazyn',
    description: 'Skanowanie paczek, paletyzacja, zdjęcia i operacje na rampie.',
    canManageUsers: false,
    canDeleteRecords: false,
    canApproveExports: false,
    canViewDrivers: false,
    canScanAndEdit: true,
  },
};

export function getRoleLabel(role: UserRole): string {
  return ROLE_META[role]?.label ?? 'Magazyn';
}

export function canRoleDelete(role: UserRole): boolean {
  return ROLE_META[role]?.canDeleteRecords ?? false;
}

export function canManageDeliveries(role: UserRole): boolean {
  return ROLE_META[role]?.canApproveExports ?? false;
}

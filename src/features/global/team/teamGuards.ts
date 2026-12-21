import { UserRole } from '../../../config/roles';

export interface TeamMember {
  uid: string;
  displayName: string;
  role: UserRole;
  enabled: boolean;
  updatedAt: number;
  updatedByUid: string;
  isMockSeed?: boolean;
}

export interface RoleChangeGuardInput {
  actorUid: string;
  actorRole: UserRole;
  target: TeamMember;
  nextRole: UserRole;
  nextEnabled: boolean;
  members: readonly TeamMember[];
}

export function isTeamAdmin(role: UserRole): boolean {
  return role === UserRole.ADMIN;
}

export function getInitials(displayName: string): string {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'OP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function countActiveAdmins(members: readonly TeamMember[]): number {
  return members.filter((m) => m.enabled && m.role === UserRole.ADMIN).length;
}

/**
 * Chroni przed edycją roli przez nie-ADMINa, self-lockoutem oraz zdjęciem roli
 * / dezaktywacją ostatniego aktywnego Administratora.
 */
export function canUpdateTeamMember(
  input: RoleChangeGuardInput,
): { allowed: boolean; reason?: string } {
  if (!isTeamAdmin(input.actorRole)) {
    return { allowed: false, reason: 'Zmiana ról i dostępu wymaga uprawnień Administratora.' };
  }

  const isSelf = input.actorUid === input.target.uid;
  const roleChanged = input.nextRole !== input.target.role;
  const disabling = input.target.enabled && !input.nextEnabled;

  if (isSelf && disabling) {
    return { allowed: false, reason: 'Nie możesz dezaktywować własnego konta (ochrona przed blokadą dostępu).' };
  }
  if (isSelf && roleChanged) {
    return { allowed: false, reason: 'Nie możesz zmienić własnej roli (ochrona przed blokadą dostępu).' };
  }

  const isTargetActiveAdmin = input.target.enabled && input.target.role === UserRole.ADMIN;
  const losesAdmin = isTargetActiveAdmin && (!input.nextEnabled || input.nextRole !== UserRole.ADMIN);
  if (losesAdmin && countActiveAdmins(input.members) <= 1) {
    return {
      allowed: false,
      reason: 'Nie można odebrać uprawnień ostatniemu aktywnemu Administratorowi.',
    };
  }

  return { allowed: true };
}

/**
 * Syntetyczne dane podglądu (brak prawdziwych maili i telefonów).
 */
export function createMockTeamSeed(now: number = Date.now()): TeamMember[] {
  return [
    {
      uid: 'mock-operator-1',
      displayName: 'Operator zmiany',
      role: UserRole.ADMIN,
      enabled: true,
      updatedAt: now - 30 * 60_000,
      updatedByUid: 'mock-system',
      isMockSeed: true,
    },
    {
      uid: 'mock-manager-1',
      displayName: 'Kierownik A.',
      role: UserRole.MANAGER,
      enabled: true,
      updatedAt: now - 4 * 3_600_000,
      updatedByUid: 'mock-operator-1',
      isMockSeed: true,
    },
    {
      uid: 'mock-office-1',
      displayName: 'Dyspozytor B.',
      role: UserRole.OFFICE,
      enabled: true,
      updatedAt: now - 12 * 3_600_000,
      updatedByUid: 'mock-operator-1',
      isMockSeed: true,
    },
    {
      uid: 'mock-warehouse-1',
      displayName: 'Magazynier C.',
      role: UserRole.WAREHOUSE,
      enabled: true,
      updatedAt: now - 24 * 3_600_000,
      updatedByUid: 'mock-operator-1',
      isMockSeed: true,
    },
  ];
}

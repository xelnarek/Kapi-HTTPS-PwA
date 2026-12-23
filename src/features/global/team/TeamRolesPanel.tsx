import { useEffect, useState } from 'react';
import { Shield, ShieldAlert, UserCheck, UserX } from 'lucide-react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { getRoleLabel, UserRole } from '../../../config/roles';
import {
  subscribeActiveUsersFirebase,
  type ActivePresenceEntry,
} from '../../../services/activePresenceService';
import {
  approveAccessRequestAtomic,
  rejectAccessRequest,
  subscribeAccessRequestsFirebase,
  subscribeTeamMembersFirebase,
  updateTeamMemberFirebaseAtomic,
  type AccessRequestEntry,
} from './teamFirebaseService';
import { OnlineDevicesPanel, PendingRequestsPanel } from './TeamLiveSections';
import {
  canUpdateTeamMember,
  createMockTeamSeed,
  getInitials,
  isTeamAdmin,
  type TeamMember,
} from './teamGuards';

const ALL_ROLES: UserRole[] = [
  UserRole.ADMIN,
  UserRole.MANAGER,
  UserRole.OFFICE,
  UserRole.WAREHOUSE,
];

const ROLE_BADGE: Record<UserRole, string> = {
  [UserRole.ADMIN]: 'text-[#6B9EC8] bg-[#6B9EC8]/15',
  [UserRole.MANAGER]: 'text-[#D6983A] bg-[#D6983A]/15',
  [UserRole.OFFICE]: 'text-[#97A3B4] bg-[#97A3B4]/15',
  [UserRole.WAREHOUSE]: 'text-[#3BB273] bg-[#3BB273]/15',
};

interface TeamRolesPanelProps {
  repoMode: 'MOCK' | 'FIREBASE';
  actorUid: string;
  userRole: UserRole;
  onSwitchMockRole?: (role: UserRole) => void;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function TeamRolesPanel({
  repoMode,
  actorUid,
  userRole,
  onSwitchMockRole,
  onToast,
}: TeamRolesPanelProps) {
  const [members, setMembers] = useState<TeamMember[]>(() =>
    repoMode === 'MOCK' ? createMockTeamSeed() : [],
  );
  const [accessRequests, setAccessRequests] = useState<AccessRequestEntry[]>([]);
  const [onlineDevices, setOnlineDevices] = useState<ActivePresenceEntry[]>([]);
  const [loading, setLoading] = useState(repoMode === 'FIREBASE');
  const [error, setError] = useState<string | null>(null);
  const [pendingChange, setPendingChange] = useState<{
    target: TeamMember;
    nextRole: UserRole;
    nextEnabled: boolean;
  } | null>(null);

  const canManage = isTeamAdmin(userRole);

  useEffect(() => {
    if (repoMode === 'MOCK') {
      setMembers(createMockTeamSeed());
      setAccessRequests([]);
      setOnlineDevices([]);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    const unsubs: Array<() => void> = [];

    unsubs.push(
      subscribeActiveUsersFirebase((entries) => {
        setOnlineDevices(entries);
      }),
    );

    if (canManage) {
      unsubs.push(
        subscribeTeamMembersFirebase(
          (list) => {
            setMembers(list);
            setError(null);
            setLoading(false);
          },
          () => {
            setError('Brak uprawnień do listy zespołu lub błąd połączenia (wymagana rola Administratora).');
            setLoading(false);
          },
        ),
      );
      unsubs.push(
        subscribeAccessRequestsFirebase((reqs) => {
          setAccessRequests(reqs);
        }),
      );
    } else {
      setMembers([]);
      setAccessRequests([]);
      setLoading(false);
      setError(null);
    }

    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [canManage, repoMode]);

  const handleApproveRequest = async (req: AccessRequestEntry, role: UserRole) => {
    try {
      await approveAccessRequestAtomic(req, role);
      onToast(`Zatwierdzono dostęp: ${req.displayName} → ${getRoleLabel(role)}.`, 'info');
    } catch {
      onToast('Nie udało się zatwierdzić prośby o dostęp.', 'danger');
    }
  };

  const handleRejectRequest = async (req: AccessRequestEntry) => {
    try {
      await rejectAccessRequest(req.uid);
      onToast(`Odrzucono prośbę: ${req.displayName}.`, 'warning');
    } catch {
      onToast('Nie udało się odrzucić prośby o dostęp.', 'danger');
    }
  };

  const requestUpdate = (target: TeamMember, nextRole: UserRole, nextEnabled: boolean) => {
    const check = canUpdateTeamMember({
      actorUid,
      actorRole: userRole,
      target,
      nextRole,
      nextEnabled,
      members,
    });
    if (!check.allowed) {
      onToast(check.reason ?? 'Zmiana uprawnień zablokowana.', 'warning');
      return;
    }
    setPendingChange({ target, nextRole, nextEnabled });
  };

  const applyPendingUpdate = async () => {
    const req = pendingChange;
    setPendingChange(null);
    if (!req) return;
    const { target, nextRole, nextEnabled } = req;

    if (repoMode === 'MOCK') {
      setMembers((prev) =>
        prev.map((m) =>
          m.uid === target.uid
            ? { ...m, role: nextRole, enabled: nextEnabled, updatedAt: Date.now(), updatedByUid: actorUid }
            : m,
        ),
      );
      onToast(`Zaktualizowano wpis podglądu: ${target.displayName} → ${getRoleLabel(nextRole)}.`, 'info');
      return;
    }

    try {
      const updated = await updateTeamMemberFirebaseAtomic({
        target,
        nextRole,
        nextEnabled,
        actorUid,
      });
      setMembers((prev) => prev.map((m) => (m.uid === updated.uid ? updated : m)));
      onToast(
        nextEnabled
          ? `Zapisano atomowo rolę ${getRoleLabel(nextRole)} dla ${target.displayName}.`
          : `Dezaktywowano konto ${target.displayName}. Pamiętaj o odświeżeniu tokenu / revokeRefreshTokens na backendzie.`,
        nextEnabled ? 'info' : 'warning',
      );
    } catch {
      onToast('Nie udało się zapisać zmiany uprawnień (błąd reguł lub sieci).', 'danger');
    }
  };

  return (
    <div className="space-y-3">
      {repoMode === 'MOCK' && (
        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[#E3E8EF]">
              <Shield className="w-4 h-4 text-[#8896AA]" aria-hidden="true" />
              <span>Dane podglądu</span>
            </div>
            <span className="px-2 py-0.5 rounded-md bg-[#97A3B4]/15 text-[#97A3B4] text-[11px] font-semibold">
              Tryb lokalny
            </span>
          </div>
          {onSwitchMockRole && (
            <div className="space-y-1.5">
              <div className="text-[12px] text-[#8896AA]">
                Rola testowa (współdzielona z panelem operatora / Zebra):
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {ALL_ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => onSwitchMockRole(r)}
                    className={`min-h-[38px] px-2 rounded-lg text-[12px] font-semibold border transition-colors ${
                      userRole === r
                        ? 'bg-[#6B9EC81F] border-[#6B9EC8] text-[#E3E8EF]'
                        : 'bg-[#0F1318] border-[#26303D] text-[#97A3B4]'
                    }`}
                  >
                    {getRoleLabel(r)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {repoMode === 'FIREBASE' && (
        <OnlineDevicesPanel entries={onlineDevices} />
      )}

      {repoMode === 'FIREBASE' && canManage && (
        <PendingRequestsPanel
          requests={accessRequests}
          onApprove={handleApproveRequest}
          onReject={handleRejectRequest}
        />
      )}

      <div className="rounded-xl bg-[#141920] border border-[#26303D] px-3.5 py-2.5 flex items-start gap-2.5 text-[12px] text-[#97A3B4] leading-snug">
        <ShieldAlert className="w-4 h-4 text-[#D6983A] shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          Pełną gwarancję zachowania ostatniego Administratora zapewnia backend lub konsola (reguły
          bazy nie wykonują zliczania count). Po odebraniu dostępu zaleca się odświeżenie tokenu lub
          revokeRefreshTokens w konsoli/SDK.
        </span>
      </div>

      {error && (
        <div className="rounded-xl bg-[#E06C6C]/15 border border-[#E06C6C]/45 px-3.5 py-2.5 text-[12px] text-[#E06C6C]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl bg-[#141920] border border-[#26303D] p-6 text-center text-[13px] text-[#8896AA]">
          Ładowanie listy operatorów...
        </div>
      ) : repoMode === 'FIREBASE' && !canManage ? (
        <div className="rounded-2xl bg-[#141920] border border-[#26303D] p-4 text-[13px] text-[#97A3B4] leading-snug">
          Pełna lista operatorów oraz kolejka próśb o dostęp są widoczne wyłącznie dla Administratora. Aktywne sesje urządzeń powyżej aktualizują się na żywo.
        </div>
      ) : (
        <div className="space-y-2.5">
          {members.map((m) => {
            const isSelf = m.uid === actorUid;
            const effectiveRole = repoMode === 'MOCK' && isSelf ? userRole : m.role;
            return (
              <article
                key={m.uid}
                className="rounded-2xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-10 h-10 rounded-xl bg-[#1B222C] border border-[#313E50] text-[#E3E8EF] font-mono text-[13px] font-semibold flex items-center justify-center shrink-0"
                      aria-hidden="true"
                    >
                      {getInitials(m.displayName)}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-[#E3E8EF] truncate">
                        {m.displayName} {isSelf ? '(Ty)' : ''}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${ROLE_BADGE[effectiveRole]}`}>
                          {getRoleLabel(effectiveRole)}
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${m.enabled ? 'text-[#3BB273]' : 'text-[#E06C6C]'}`}
                        >
                          {m.enabled ? 'Aktywne' : 'Dezaktywowane'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {canManage && (
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    <select
                      aria-label={`Rola dla ${m.displayName}`}
                      value={effectiveRole}
                      disabled={isSelf}
                      onChange={(e) => requestUpdate(m, e.target.value as UserRole, m.enabled)}
                      className="min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] text-[12px] text-[#E3E8EF] disabled:opacity-50"
                    >
                      {ALL_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {getRoleLabel(r)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={isSelf}
                      onClick={() => requestUpdate(m, m.role, !m.enabled)}
                      className={`min-h-[40px] px-3 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 disabled:opacity-50 ${
                        m.enabled
                          ? 'bg-[#1B222C] border-[#E06C6C]/45 text-[#E06C6C]'
                          : 'bg-[#1B222C] border-[#3BB273]/45 text-[#3BB273]'
                      }`}
                    >
                      {m.enabled ? (
                        <>
                          <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Dezaktywuj</span>
                        </>
                      ) : (
                        <>
                          <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Aktywuj</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={pendingChange !== null}
        title={pendingChange?.nextEnabled === false ? 'Dezaktywować konto?' : 'Potwierdzić zmianę roli?'}
        description={
          pendingChange
            ? `${pendingChange.target.displayName}: ${getRoleLabel(pendingChange.nextRole)}, status: ${pendingChange.nextEnabled ? 'Aktywne' : 'Dezaktywowane'}. Zmiana zapisywana jest jednocześnie w rolach i liście uprawnionych.`
            : ''
        }
        confirmLabel={pendingChange?.nextEnabled === false ? 'Dezaktywuj' : 'Zapisz'}
        destructive={pendingChange?.nextEnabled === false}
        onCancel={() => setPendingChange(null)}
        onConfirm={() => void applyPendingUpdate()}
      />
    </div>
  );
}

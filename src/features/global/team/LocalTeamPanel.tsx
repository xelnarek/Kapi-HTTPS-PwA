import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { KeyRound, RefreshCw, Shield, Trash2, UserCheck, UserPlus, UserX } from 'lucide-react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { getRoleLabel, UserRole } from '../../../config/roles';
import {
  createLocalUserByAdmin,
  deleteLocalUserByAdmin,
  listLocalUsers,
  resetLocalUserPassword,
  updateLocalUserAccess,
  type LocalUserRecord,
} from '../../auth/localAuthClient';
import { getInitials, isTeamAdmin } from './teamGuards';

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

interface LocalTeamPanelProps {
  actorUid: string;
  userRole: UserRole;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function LocalTeamPanel({ actorUid, userRole, onToast }: LocalTeamPanelProps) {
  const canManage = isTeamAdmin(userRole);
  const [users, setUsers] = useState<LocalUserRecord[]>([]);
  const [loading, setLoading] = useState(canManage);
  const [error, setError] = useState<string | null>(null);

  const [newLogin, setNewLogin] = useState('');
  const [newName, setNewName] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newRole, setNewRole] = useState<UserRole>(UserRole.WAREHOUSE);
  const [creating, setCreating] = useState(false);

  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPass, setResetPass] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<LocalUserRecord | null>(null);

  const loadUsers = useCallback(async () => {
    if (!canManage) return;
    setLoading(true);
    const res = await listLocalUsers();
    if (res.ok) {
      setUsers(res.data.users);
      setError(null);
    } else {
      setError(res.error);
    }
    setLoading(false);
  }, [canManage]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!newLogin.trim() || newPass.length < 4) {
      onToast('Podaj login (min. 2 znaki) i hasło (min. 4 znaki).', 'warning');
      return;
    }
    setCreating(true);
    try {
      const res = await createLocalUserByAdmin({
        login: newLogin.trim(),
        displayName: newName.trim() || undefined,
        password: newPass,
        role: newRole,
        enabled: true,
      });
      if (!res.ok) {
        onToast(res.error, 'danger');
        return;
      }
      setUsers((prev) => [...prev, res.data.user]);
      setNewLogin('');
      setNewName('');
      setNewPass('');
      onToast(`Dodano konto operatora: ${res.data.user.login}.`, 'info');
    } finally {
      setCreating(false);
    }
  };

  const handleAccessChange = async (target: LocalUserRecord, nextRole: UserRole, nextEnabled: boolean) => {
    const res = await updateLocalUserAccess({ id: target.id, role: nextRole, enabled: nextEnabled });
    if (!res.ok) {
      onToast(res.error, 'warning');
      return;
    }
    setUsers((prev) => prev.map((u) => (u.id === target.id ? res.data.user : u)));
    onToast(
      nextEnabled
        ? `Dostęp aktywny: ${target.login} (${getRoleLabel(nextRole)}).`
        : `Zablokowano konto: ${target.login}.`,
      nextEnabled ? 'info' : 'warning',
    );
  };

  const handlePasswordReset = async (targetId: string) => {
    if (resetPass.length < 4) {
      onToast('Nowe hasło musi mieć co najmniej 4 znaki.', 'warning');
      return;
    }
    const res = await resetLocalUserPassword({ id: targetId, newPassword: resetPass });
    if (!res.ok) {
      onToast(res.error, 'danger');
      return;
    }
    setResetTargetId(null);
    setResetPass('');
    onToast('Hasło operatora zostało zaktualizowane.', 'info');
  };

  const handleConfirmDelete = async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    const res = await deleteLocalUserByAdmin(target.id);
    if (!res.ok) {
      onToast(res.error, 'danger');
      return;
    }
    setUsers((prev) => prev.filter((u) => u.id !== target.id));
    onToast(`Usunięto konto: ${target.login}.`, 'info');
  };

  if (!canManage) {
    return (
      <div className="rounded-xl bg-[#141920] border border-[#26303D] p-4 flex items-start gap-2.5 text-[13px] text-[#97A3B4]">
        <Shield className="w-4 h-4 text-[#6B9EC8] shrink-0 mt-0.5" aria-hidden="true" />
        <span>Tylko Administrator może zatwierdzać nowe konta i zmieniać role dostępu.</span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <form
        onSubmit={(e) => void handleCreate(e)}
        className="rounded-2xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[#E3E8EF]">
            <UserPlus className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
            <span>Dodaj konto pracownika</span>
          </div>
          <button
            type="button"
            onClick={() => void loadUsers()}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#1B222C] border border-[#26303D] text-[11px] font-semibold text-[#97A3B4] hover:text-[#E3E8EF] flex items-center gap-1"
            aria-label="Odśwież listę kont"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Odśwież</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            value={newLogin}
            onChange={(e) => setNewLogin(e.target.value)}
            placeholder="Login (min. 2 znaki)"
            aria-label="Login nowego pracownika"
            className="min-h-[42px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] outline-none focus:border-[#6B9EC8]"
          />
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Podpis / imię (opcjonalnie)"
            aria-label="Imię lub podpis nowego pracownika"
            className="min-h-[42px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] outline-none focus:border-[#6B9EC8]"
          />
          <input
            type="password"
            value={newPass}
            onChange={(e) => setNewPass(e.target.value)}
            placeholder="Hasło (min. 4 znaki)"
            aria-label="Hasło nowego pracownika"
            className="min-h-[42px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] outline-none focus:border-[#6B9EC8]"
          />
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
            aria-label="Rola nowego pracownika"
            className="min-h-[42px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] outline-none focus:border-[#6B9EC8]"
          >
            {ALL_ROLES.map((r) => (
              <option key={r} value={r}>
                {getRoleLabel(r)}
              </option>
            ))}
          </select>
        </div>

        <button
          type="submit"
          disabled={creating}
          className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-60 text-[#0B0E12] text-[13px] font-bold"
        >
          {creating ? 'Dodawanie...' : 'Utwórz i aktywuj konto'}
        </button>
      </form>

      {error && (
        <div className="rounded-xl bg-[#E06C6C]/15 border border-[#E06C6C]/45 px-3.5 py-2.5 text-[12px] text-[#E06C6C]">
          {error}
        </div>
      )}

      {users.some((u) => !u.enabled) && (
        <div
          role="status"
          className="rounded-xl bg-[#D6983A]/12 border border-[#D6983A]/45 px-3.5 py-2.5 text-[12px] text-[#F2D399]"
        >
          Oczekuje na zatwierdzenie / zablokowane konta:{' '}
          <strong className="font-mono tabular-nums">{users.filter((u) => !u.enabled).length}</strong>. Kliknij{' '}
          <strong className="text-[#E3E8EF]">Zatwierdź</strong>, aby nadać dostęp.
        </div>
      )}

      <div className="space-y-2.5">
        {users.map((u) => {
          const isSelf = u.id === actorUid;
          const isEnv = Boolean(u.fromEnv);
          const isResetting = resetTargetId === u.id;
          return (
            <article key={u.id} className="rounded-2xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#1B222C] border border-[#313E50] text-[#E3E8EF] font-mono text-[13px] font-semibold flex items-center justify-center shrink-0">
                    {getInitials(u.displayName)}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold text-[#E3E8EF] truncate">
                      {u.displayName} <span className="font-mono text-[12px] text-[#8896AA]">({u.login})</span>{' '}
                      {isSelf ? '(Ty)' : ''}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${ROLE_BADGE[u.role]}`}>
                        {getRoleLabel(u.role)}
                      </span>
                      <span className={`text-[11px] font-semibold ${u.enabled ? 'text-[#3BB273]' : 'text-[#D6983A]'}`}>
                        {u.enabled ? 'Aktywne' : 'Oczekuje / Zablokowane'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {!isEnv && (
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label={`Rola dla ${u.login}`}
                    value={u.role}
                    disabled={isSelf}
                    onChange={(e) => void handleAccessChange(u, e.target.value as UserRole, u.enabled)}
                    className="min-h-[38px] px-2.5 rounded-lg bg-[#0F1318] border border-[#26303D] text-[12px] text-[#E3E8EF] disabled:opacity-50"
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
                    onClick={() => void handleAccessChange(u, u.role, !u.enabled)}
                    className={`min-h-[38px] px-3 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 disabled:opacity-50 ${
                      u.enabled
                        ? 'bg-[#1B222C] border-[#E06C6C]/45 text-[#E06C6C]'
                        : 'bg-[#1B222C] border-[#3BB273]/45 text-[#3BB273]'
                    }`}
                  >
                    {u.enabled ? <UserX className="w-3.5 h-3.5" aria-hidden="true" /> : <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />}
                    <span>{u.enabled ? 'Zablokuj' : 'Zatwierdź'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setResetTargetId(isResetting ? null : u.id);
                      setResetPass('');
                    }}
                    className="min-h-[38px] px-3 rounded-lg bg-[#1B222C] border border-[#26303D] text-[12px] font-semibold text-[#E3E8EF] flex items-center gap-1.5"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
                    <span>Reset hasła</span>
                  </button>

                  {!isSelf && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(u)}
                      className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#26303D] text-[#E06C6C] flex items-center justify-center"
                      aria-label={`Usuń konto ${u.login}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}

              {isResetting && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handlePasswordReset(u.id);
                  }}
                  className="flex flex-wrap gap-2 pt-2 border-t border-[#26303D]"
                >
                  <input
                    type="password"
                    autoComplete="new-password"
                    aria-label={`Nowe hasło dla ${u.login}`}
                    value={resetPass}
                    onChange={(e) => setResetPass(e.target.value)}
                    placeholder="Nowe hasło (min. 4 znaki)"
                    className="flex-1 min-w-[180px] min-h-[38px] px-3 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF] focus:border-[#6B9EC8] outline-none"
                  />
                  <button
                    type="submit"
                    className="min-h-[38px] px-3 rounded-lg bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-bold"
                  >
                    Zapisz hasło
                  </button>
                </form>
              )}
            </article>
          );
        })}
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Usunąć konto operatora?"
        description={deleteTarget ? `Konto ${deleteTarget.login} zostanie trwale usunięte i straci dostęp do aplikacji.` : ''}
        confirmLabel="Usuń"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}

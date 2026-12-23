import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { KeyRound, Plus, RefreshCw, Trash2, UserCheck, UserX } from 'lucide-react';
import { getFirebaseEnv } from '../../../config/env';
import { getFirebaseBundle } from '../../../config/firebase';
import { COLLECTIONS } from '../../../config/constants';
import { getRoleLabel, UserRole } from '../../../config/roles';

interface WmsAccount {
  uid: string;
  username: string;
  displayName: string;
  role: UserRole;
  enabled: boolean;
  deleted: boolean;
}
const ROLE_OPTIONS = [UserRole.ADMIN, UserRole.MANAGER, UserRole.OFFICE, UserRole.WAREHOUSE];
const EMPTY_FORM = { username: '', displayName: '', password: '', role: UserRole.WAREHOUSE };

async function callAdmin<T>(name: string, payload: Record<string, unknown>): Promise<T> {
  const bundle = getFirebaseBundle();
  if (!bundle?.auth.currentUser) throw new Error('Brak aktywnej sesji Firebase.');
  const functions = getFunctions(bundle.app, getFirebaseEnv().functionsRegion);
  const callable = httpsCallable<Record<string, unknown>, T>(functions, name);
  return (await callable(payload)).data;
}

interface Props {
  actorUid: string;
  userRole: UserRole;
  onToast: (message: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function FirebaseWmsAccountsPanel({ actorUid, userRole, onToast }: Props) {
  const [accounts, setAccounts] = useState<WmsAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [passwordTarget, setPasswordTarget] = useState<WmsAccount | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<WmsAccount | null>(null);
  const canManage = userRole === UserRole.ADMIN;

  const reload = useCallback(async () => {
    const bundle = getFirebaseBundle();
    if (!bundle?.auth.currentUser) {
      setError('Brak aktywnej sesji Firebase.');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [authSnap, roleSnap] = await Promise.all([
        getDocs(collection(bundle.db, COLLECTIONS.AUTHORIZED_USERS)),
        getDocs(collection(bundle.db, COLLECTIONS.GATE_USER_ROLES)),
      ]);
      const roles = new Map(roleSnap.docs.map((item) => [item.id, item.data()]));
      const next = authSnap.docs.map((item): WmsAccount => {
        const data = item.data();
        const roleData = roles.get(item.id);
        const rawRole = roleData?.role ?? data.role;
        const role = ROLE_OPTIONS.includes(rawRole as UserRole) ? rawRole as UserRole : UserRole.WAREHOUSE;
        const deleted = Boolean(data.deletedAt || roleData?.deletedAt);
        return {
          uid: item.id,
          username: String(data.username ?? data.email?.split('@')[0] ?? ''),
          displayName: String(data.displayName ?? data.username ?? 'Operator'),
          role,
          enabled: data.enabled !== false && roleData?.enabled !== false && !deleted,
          deleted,
        };
      }).sort((a, b) => a.displayName.localeCompare(b.displayName, 'pl'));
      setAccounts(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się odczytać kont WMS.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const createAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage) return;
    setBusyUid('CREATE');
    try {
      const created = await callAdmin<{ username: string; role: UserRole }>('createWmsUser', form);
      onToast('Utworzono konto @' + created.username + ' (' + getRoleLabel(created.role) + ').', 'info');
      setForm(EMPTY_FORM);
      setCreateOpen(false);
      await reload();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Nie udało się utworzyć konta. Sprawdź wdrożenie Firebase Functions.', 'danger');
    } finally {
      setBusyUid(null);
    }
  };

  const setAccess = async (account: WmsAccount, enabled: boolean) => {
    if (!canManage || account.uid === actorUid || account.deleted) return;
    setBusyUid(account.uid);
    try {
      await callAdmin('setWmsUserRole', { targetUid: account.uid, role: account.role, enabled });
      onToast(enabled ? 'Odblokowano @' + account.username + '.' : 'Zablokowano @' + account.username + '.', enabled ? 'info' : 'warning');
      await reload();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Nie udało się zmienić dostępu.', 'danger');
    } finally {
      setBusyUid(null);
    }
  };

  const setRole = async (account: WmsAccount, role: UserRole) => {
    if (!canManage || account.uid === actorUid || account.deleted || role === account.role) return;
    setBusyUid(account.uid);
    try {
      await callAdmin('setWmsUserRole', { targetUid: account.uid, role, enabled: account.enabled });
      onToast('Zmieniono rolę @' + account.username + ' na ' + getRoleLabel(role) + '. Sesja wymaga ponownego logowania.', 'warning');
      await reload();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Nie udało się zmienić roli.', 'danger');
    } finally {
      setBusyUid(null);
    }
  };

  const resetPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!passwordTarget || newPassword.length < 10 || newPassword.length > 128) return;
    setBusyUid(passwordTarget.uid);
    try {
      await callAdmin('setWmsUserPassword', { targetUid: passwordTarget.uid, password: newPassword });
      onToast('Zmieniono hasło @' + passwordTarget.username + '; poprzednie sesje wymagają ponownego logowania.', 'warning');
      setPasswordTarget(null);
      setNewPassword('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Nie udało się zmienić hasła.', 'danger');
    } finally {
      setBusyUid(null);
    }
  };

  const deleteAccount = async () => {
    if (!deleteTarget || deleteTarget.uid === actorUid) return;
    setBusyUid(deleteTarget.uid);
    try {
      await callAdmin('deleteWmsUser', { targetUid: deleteTarget.uid });
      onToast('Usunięto dostęp @' + deleteTarget.username + '. Historia operacji została zachowana.', 'warning');
      setDeleteTarget(null);
      await reload();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Nie udało się usunąć konta.', 'danger');
    } finally {
      setBusyUid(null);
    }
  };

  if (!canManage) return <div className="rounded-xl bg-[#141920] border border-[#26303D] p-4 text-[12px] text-[#97A3B4]">Zarządzanie kontami jest dostępne wyłącznie dla Administratora.</div>;

  return (
    <div className="space-y-3">
      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[14px] font-semibold text-[#E3E8EF]">Konta pracowników WMS</h3>
            <p className="text-[11px] text-[#8896AA] mt-0.5">Oddzielny login dla każdej osoby, wspólne dane Firestore na każdym urządzeniu.</p>
          </div>
          <button type="button" onClick={() => setCreateOpen((v) => !v)} className="min-h-[40px] px-3 rounded-lg bg-[#6B9EC8] text-[#0B0E12] text-[12px] font-bold flex items-center gap-1.5">
            <Plus className="w-4 h-4" aria-hidden="true" /> Dodaj
          </button>
        </div>
        {createOpen && (
          <form onSubmit={createAccount} className="rounded-xl bg-[#0F1318] border border-[#313E50] p-3 space-y-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] text-[#8896AA] font-semibold">IMIĘ I NAZWISKO</span>
              <input required minLength={2} maxLength={80} value={form.displayName} onChange={(e) => setForm((v) => ({ ...v, displayName: e.target.value }))} className="w-full min-h-[42px] px-3 rounded-lg bg-[#141920] border border-[#313E50] text-[13px] text-[#E3E8EF]" placeholder="np. Jan Kowalski" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-[#8896AA] font-semibold">LOGIN</span>
                <input required minLength={3} maxLength={24} autoCapitalize="none" autoCorrect="off" value={form.username} onChange={(e) => setForm((v) => ({ ...v, username: e.target.value.toLowerCase() }))} className="w-full min-h-[42px] px-3 rounded-lg bg-[#141920] border border-[#313E50] text-[13px] text-[#E3E8EF]" placeholder="np. jan.k" />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#8896AA] font-semibold">ROLA</span>
                <select value={form.role} onChange={(e) => setForm((v) => ({ ...v, role: e.target.value as UserRole }))} className="w-full min-h-[42px] px-2 rounded-lg bg-[#141920] border border-[#313E50] text-[12px] text-[#E3E8EF]">
                  {ROLE_OPTIONS.map((role) => <option key={role} value={role}>{getRoleLabel(role)}</option>)}
                </select>
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#8896AA] font-semibold">HASŁO STARTOWE (MIN. 10 ZNAKÓW)</span>
              <input required minLength={10} maxLength={128} type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm((v) => ({ ...v, password: e.target.value }))} className="w-full min-h-[42px] px-3 rounded-lg bg-[#141920] border border-[#313E50] text-[13px] text-[#E3E8EF]" />
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => { setCreateOpen(false); setForm(EMPTY_FORM); }} className="flex-1 min-h-[42px] rounded-lg border border-[#313E50] bg-[#1B222C] text-[12px] font-semibold text-[#E3E8EF]">Anuluj</button>
              <button type="submit" disabled={busyUid === 'CREATE'} className="flex-1 min-h-[42px] rounded-lg bg-[#6B9EC8] text-[#0B0E12] text-[12px] font-bold disabled:opacity-50">{busyUid === 'CREATE' ? 'Tworzenie…' : 'Utwórz konto'}</button>
            </div>
          </form>
        )}
      </section>

      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-[#E3E8EF]">Lista kont</h3>
          <button type="button" onClick={() => void reload()} disabled={loading} className="min-h-[34px] px-2.5 rounded-lg border border-[#313E50] bg-[#0F1318] text-[#97A3B4] text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-50">
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Odśwież
          </button>
        </div>
        {error && <div role="alert" className="rounded-lg border border-[#E06C6C]/40 bg-[#E06C6C]/10 p-2.5 text-[12px] text-[#E3E8EF]">{error}</div>}
        {loading ? <div className="py-5 text-center text-[12px] text-[#8896AA]">Ładowanie kont…</div> : accounts.length === 0 ? <div className="py-5 text-center text-[12px] text-[#8896AA]">Nie ma jeszcze kont WMS.</div> : (
          <div className="space-y-2">
            {accounts.map((account) => (
              <article key={account.uid} className="rounded-xl bg-[#0F1318] border border-[#26303D] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-[#E3E8EF]">{account.displayName} {account.uid === actorUid ? '(Ty)' : ''}</div>
                    <div className="text-[11px] text-[#8896AA] font-mono">@{account.username || 'konto historyczne'}</div>
                  </div>
                  <span className={'text-[11px] font-semibold ' + (account.deleted || !account.enabled ? 'text-[#E06C6C]' : 'text-[#3BB273]')}>{account.deleted ? 'Usunięte' : account.enabled ? 'Aktywne' : 'Zablokowane'}</span>
                </div>
                {!account.deleted && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select aria-label={'Rola ' + account.displayName} value={account.role} disabled={account.uid === actorUid || busyUid === account.uid}
                      onChange={(e) => void setRole(account, e.target.value as UserRole)} className="min-h-[36px] px-2 rounded-lg bg-[#141920] border border-[#313E50] text-[11px] text-[#E3E8EF] disabled:opacity-50">
                      {ROLE_OPTIONS.map((role) => <option key={role} value={role}>{getRoleLabel(role)}</option>)}
                    </select>
                    {account.uid !== actorUid && (
                      <>
                        <button type="button" disabled={busyUid === account.uid} onClick={() => void setAccess(account, !account.enabled)} className="min-h-[36px] px-2.5 rounded-lg border border-[#313E50] bg-[#141920] text-[11px] font-semibold text-[#E3E8EF] disabled:opacity-50">
                          {account.enabled ? <><UserX className="inline w-3.5 h-3.5 mr-1" />Zablokuj</> : <><UserCheck className="inline w-3.5 h-3.5 mr-1" />Odblokuj</>}
                        </button>
                        <button type="button" disabled={busyUid === account.uid || !account.enabled} onClick={() => { setPasswordTarget(account); setNewPassword(''); }} className="min-h-[36px] px-2.5 rounded-lg border border-[#313E50] bg-[#141920] text-[11px] font-semibold text-[#97A3B4] disabled:opacity-50">
                          <KeyRound className="inline w-3.5 h-3.5 mr-1" />Hasło
                        </button>
                        <button type="button" disabled={busyUid === account.uid} onClick={() => setDeleteTarget(account)} className="min-h-[36px] px-2.5 rounded-lg border border-[#E06C6C]/40 bg-[#141920] text-[11px] font-semibold text-[#E06C6C] disabled:opacity-50">
                          <Trash2 className="inline w-3.5 h-3.5 mr-1" />Usuń
                        </button>
                      </>
                    )}
                  </div>
                )}
                {passwordTarget?.uid === account.uid && (
                  <form onSubmit={resetPassword} className="rounded-lg border border-[#313E50] bg-[#141920] p-2.5 space-y-2">
                    <div className="text-[11px] font-semibold text-[#E3E8EF]">Nowe hasło dla @{account.username}</div>
                    <input required minLength={10} maxLength={128} type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full min-h-[40px] px-3 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF]" />
                    <div className="flex gap-2">
                      <button type="button" onClick={() => { setPasswordTarget(null); setNewPassword(''); }} className="flex-1 min-h-[36px] rounded-lg border border-[#313E50] text-[11px] text-[#97A3B4]">Anuluj</button>
                      <button type="submit" disabled={busyUid === account.uid} className="flex-1 min-h-[36px] rounded-lg bg-[#6B9EC8] text-[#0B0E12] text-[11px] font-bold disabled:opacity-50">Zmień hasło</button>
                    </div>
                  </form>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
      {deleteTarget && (
        <div role="dialog" aria-modal="true" aria-labelledby="delete-wms-user-title" className="fixed inset-0 z-[100] bg-black/70 p-4 flex items-center justify-center">
          <div className="w-full max-w-sm rounded-2xl border border-[#E06C6C]/40 bg-[#141920] p-4 space-y-3">
            <h3 id="delete-wms-user-title" className="text-[14px] font-bold text-[#E3E8EF]">Usunąć konto @{deleteTarget.username}?</h3>
            <p className="text-[12px] leading-relaxed text-[#97A3B4]">Dostęp do aplikacji zostanie odcięty, a konto Firebase usunięte. Historyczne operacje magazynowe pozostaną w bazie.</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="flex-1 min-h-[40px] rounded-lg border border-[#313E50] text-[12px] font-semibold text-[#97A3B4]">Anuluj</button>
              <button type="button" onClick={() => void deleteAccount()} disabled={busyUid === deleteTarget.uid} className="flex-1 min-h-[40px] rounded-lg bg-[#E06C6C] text-[#0B0E12] text-[12px] font-bold disabled:opacity-50">Potwierdź usunięcie</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

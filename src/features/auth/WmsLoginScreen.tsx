import { useState, type FormEvent } from 'react';
import { AlertCircle, ArrowRight, Box, Globe2, LogIn, ShieldCheck, UserPlus } from 'lucide-react';
import type { Department } from '../../types/auth';
import { isValidWmsUsername, validateWmsPassword } from '../../utils/wmsIdentity';

interface Props {
  selectedDepartment: Department;
  firebaseConfigured: boolean;
  isMockAllowed: boolean;
  loading: boolean;
  error: string | null;
  onSelectDepartment: (dept: Department) => void;
  onLogin: (username: string, password: string) => Promise<void>;
  onBootstrapAdmin: (payload: { bootstrapKey: string; username: string; displayName: string; password: string }) => Promise<void>;
  onEnterMock: () => void;
}

export function WmsLoginScreen(props: Props) {
  const [username, setUsername] = useState('piotr');
  const [password, setPassword] = useState('');
  const [bootstrapOpen, setBootstrapOpen] = useState(false);
  const [bootstrapKey, setBootstrapKey] = useState('');
  const [adminUsername, setAdminUsername] = useState('piotr');
  const [adminDisplayName, setAdminDisplayName] = useState('Piotr');
  const [adminPassword, setAdminPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);
    if (!isValidWmsUsername(username)) {
      setValidationError('Login musi mieć 3–24 znaki: litery bez polskich znaków, cyfry, kropkę, myślnik lub podkreślenie.');
      return;
    }
    if (!password) {
      setValidationError('Wpisz hasło.');
      return;
    }
    setBusy(true);
    try {
      await props.onLogin(username, password);
    } finally {
      setBusy(false);
    }
  };

  const handleBootstrap = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);
    if (!bootstrapKey.trim()) {
      setValidationError('Wpisz jednorazowy klucz pierwszego uruchomienia.');
      return;
    }
    if (!isValidWmsUsername(adminUsername)) {
      setValidationError('Login Administratora ma nieprawidłowy format.');
      return;
    }
    if (!validateWmsPassword(adminPassword)) {
      setValidationError('Hasło musi mieć od 10 do 128 znaków.');
      return;
    }
    setBusy(true);
    try {
      await props.onBootstrapAdmin({
        bootstrapKey,
        username: adminUsername,
        displayName: adminDisplayName,
        password: adminPassword,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-dvh bg-[#0B0E12] flex flex-col justify-center items-center px-4 py-8 px-safe pt-safe pb-safe">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3.5 w-14 h-14 rounded-2xl bg-[#141920] border border-[#26303D] flex items-center justify-center">
            <img src={import.meta.env.BASE_URL + 'icon.svg'} alt="KapiKluska WMS" className="w-10 h-10" />
          </div>
          <h1 className="text-[24px] font-bold tracking-tight text-[#E3E8EF]">KapiKluska WMS</h1>
          <p className="mt-1.5 text-[14px] text-[#97A3B4]">System magazynowy dla działów Paczki oraz Global (Gate CFS).</p>
        </div>

        <div className="rounded-2xl bg-[#141920] border border-[#26303D] p-5 space-y-5">
          <div>
            <div className="text-[12px] font-semibold text-[#8896AA] mb-2.5">Wybierz dział na start</div>
            <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Wybór działu">
              <button type="button" role="radio" aria-checked={props.selectedDepartment === 'GLOBAL'} onClick={() => props.onSelectDepartment('GLOBAL')}
                className={'min-h-[68px] p-3 rounded-xl border text-left transition-colors flex flex-col justify-between ' + (props.selectedDepartment === 'GLOBAL' ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]' : 'bg-[#0F1318] border-[#26303D] text-[#97A3B4] hover:border-[#465870]')}>
                <Globe2 className="w-5 h-5 text-[#6B9EC8]" aria-hidden="true" />
                <span className="text-[14px] font-semibold mt-1.5">Global</span>
              </button>
              <button type="button" role="radio" aria-checked={props.selectedDepartment === 'PACZKI'} onClick={() => props.onSelectDepartment('PACZKI')}
                className={'min-h-[68px] p-3 rounded-xl border text-left transition-colors flex flex-col justify-between ' + (props.selectedDepartment === 'PACZKI' ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]' : 'bg-[#0F1318] border-[#26303D] text-[#97A3B4] hover:border-[#465870]')}>
                <Box className="w-5 h-5 text-[#6B9EC8]" aria-hidden="true" />
                <span className="text-[14px] font-semibold mt-1.5">Paczki</span>
              </button>
            </div>
          </div>

          {props.error && (
            <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-[#E06C6C]/12 border border-[#E06C6C]/40 p-3 text-[13px] text-[#E3E8EF]">
              <AlertCircle className="w-4 h-4 text-[#E06C6C] shrink-0 mt-0.5" aria-hidden="true" />
              <span>{props.error}</span>
            </div>
          )}
          {validationError && <div role="alert" className="rounded-xl bg-[#D6983A]/10 border border-[#D6983A]/40 p-3 text-[12px] text-[#E3E8EF]">{validationError}</div>}

          {props.firebaseConfigured ? (
            <form onSubmit={handleLogin} className="space-y-3">
              <label className="block space-y-1">
                <span className="text-[11px] text-[#8896AA] font-semibold tracking-wide">LOGIN</span>
                <input required minLength={3} maxLength={24} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username"
                  value={username} onChange={(event) => setUsername(event.target.value)} placeholder="np. piotr"
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#0F1318] border border-[#313E50] focus:border-[#6B9EC8] text-[14px] text-[#E3E8EF] placeholder:text-[#6E7D92]" />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#8896AA] font-semibold tracking-wide">HASŁO</span>
                <input required type="password" autoComplete="current-password" value={password}
                  onChange={(event) => setPassword(event.target.value)} placeholder="Wpisz hasło"
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#0F1318] border border-[#313E50] focus:border-[#6B9EC8] text-[14px] text-[#E3E8EF] placeholder:text-[#6E7D92]" />
              </label>
              <button type="submit" disabled={props.loading || busy}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-60 text-[#0B0E12] text-[14px] font-bold flex items-center justify-center gap-2 transition-colors">
                <LogIn className="w-4 h-4" aria-hidden="true" />
                {props.loading || busy ? 'Logowanie…' : 'Zaloguj do WMS'}
              </button>
              <p className="text-[11px] leading-relaxed text-[#8896AA]">Każdy pracownik ma własny login. Wszystkie urządzenia korzystają ze wspólnej bazy magazynowej.</p>
            </form>
          ) : (
            <div role="alert" className="rounded-xl bg-[#E06C6C]/10 border border-[#E06C6C]/40 p-3 text-[12px] text-[#E3E8EF]">
              Brak konfiguracji Firebase. Logowanie produkcyjne jest niedostępne — lokalna atrapa kont jest wyłączona.
            </div>
          )}

          {props.isMockAllowed && (
            <button type="button" onClick={props.onEnterMock} className="w-full min-h-[42px] rounded-xl border border-[#313E50] bg-[#0F1318] text-[#97A3B4] text-[12px] font-semibold">
              Wejdź w lokalny tryb testowy (bez synchronizacji)
            </button>
          )}

          {props.firebaseConfigured && (
            <div className="pt-3 border-t border-[#26303D]">
              <button type="button" onClick={() => setBootstrapOpen((value) => !value)} aria-expanded={bootstrapOpen}
                className="w-full min-h-[38px] flex items-center justify-center gap-2 text-[12px] font-semibold text-[#97A3B4] hover:text-[#E3E8EF]">
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                {bootstrapOpen ? 'Zamknij konfigurację pierwszego Administratora' : 'Pierwsze uruchomienie — utwórz Administratora'}
                <ArrowRight className={'w-3.5 h-3.5 transition-transform ' + (bootstrapOpen ? 'rotate-90' : '')} aria-hidden="true" />
              </button>
              {bootstrapOpen && (
                <form onSubmit={handleBootstrap} className="mt-3 rounded-xl bg-[#0F1318] border border-[#313E50] p-3 space-y-2.5">
                  <div className="text-[12px] font-semibold text-[#E3E8EF]">Jednorazowy bootstrap konta Piotr / ADMIN</div>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#8896AA]">KLUCZ PIERWSZEGO URUCHOMIENIA</span>
                    <input required type="password" autoComplete="off" value={bootstrapKey} onChange={(event) => setBootstrapKey(event.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-lg bg-[#141920] border border-[#313E50] text-[13px] text-[#E3E8EF]" />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#8896AA]">LOGIN</span>
                      <input required minLength={3} maxLength={24} autoCapitalize="none" value={adminUsername}
                        onChange={(event) => setAdminUsername(event.target.value)} className="w-full min-h-[42px] px-3 rounded-lg bg-[#141920] border border-[#313E50] text-[13px] text-[#E3E8EF]" />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#8896AA]">NAZWA</span>
                      <input required minLength={2} maxLength={80} value={adminDisplayName}
                        onChange={(event) => setAdminDisplayName(event.target.value)} className="w-full min-h-[42px] px-3 rounded-lg bg-[#141920] border border-[#313E50] text-[13px] text-[#E3E8EF]" />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#8896AA]">HASŁO ADMINISTRATORA (MIN. 10 ZNAKÓW)</span>
                    <input required minLength={10} maxLength={128} type="password" autoComplete="new-password" value={adminPassword}
                      onChange={(event) => setAdminPassword(event.target.value)} className="w-full min-h-[42px] px-3 rounded-lg bg-[#141920] border border-[#313E50] text-[13px] text-[#E3E8EF]" />
                  </label>
                  <button type="submit" disabled={props.loading || busy || !bootstrapKey.trim()}
                    className="w-full min-h-[44px] rounded-lg bg-[#6B9EC8] text-[#0B0E12] text-[13px] font-bold disabled:opacity-50 flex items-center justify-center gap-2">
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    {busy ? 'Tworzenie Administratora…' : 'Utwórz konto Piotr — ADMIN'}
                  </button>
                  <p className="text-[10px] leading-relaxed text-[#8896AA]">Jednorazowa operacja wymaga klucza skonfigurowanego po stronie Firebase, poza aplikacją.</p>
                </form>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-[#26303D] flex items-center gap-2 text-[12px] text-[#8896AA]">
            <ShieldCheck className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <span>Dostęp wyłącznie dla autoryzowanych kont magazynu.</span>
          </div>
        </div>
      </div>
    </main>
  );
}

import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  Cloud,
  Globe2,
  IdCard,
  KeyRound,
  LogIn,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import type { Department } from '../../types/auth';

interface LoginScreenProps {
  selectedDepartment: Department;
  firebaseConfigured: boolean;
  needsSetup: boolean;
  statusLoading: boolean;
  loading: boolean;
  error: string | null;
  notice: string | null;
  onSelectDepartment: (dept: Department) => void;
  onGoogleLogin: () => void;
  onAnonymousLogin: (nickname?: string) => void;
  onSetupAdmin: (login: string, pass: string, displayName?: string) => void;
  onLogin: (login: string, pass: string) => void;
  onRegister: (login: string, pass: string, displayName?: string) => Promise<boolean>;
  onClearMessages: () => void;
}

export function LoginScreen({
  selectedDepartment,
  firebaseConfigured,
  needsSetup,
  statusLoading,
  loading,
  error,
  notice,
  onSelectDepartment,
  onGoogleLogin,
  onAnonymousLogin,
  onSetupAdmin,
  onLogin,
  onRegister,
  onClearMessages,
}: LoginScreenProps) {
  const [authTab, setAuthTab] = useState<'CLOUD' | 'LOCAL'>(
    firebaseConfigured ? 'CLOUD' : 'LOCAL',
  );
  const [anonNickname, setAnonNickname] = useState('');
  const [login, setLogin] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (authTab === 'CLOUD' && firebaseConfigured) {
      if (anonNickname.trim()) {
        onAnonymousLogin(anonNickname.trim());
        return;
      }
      onGoogleLogin();
      return;
    }
    if (needsSetup) {
      onSetupAdmin(login, password, displayName);
      return;
    }
    if (mode === 'REGISTER') {
      void onRegister(login, password, displayName).then((ok) => {
        if (ok) setPassword('');
      });
      return;
    }
    onLogin(login, password);
  };

  return (
    <div className="min-h-dvh bg-[#0B0E12] flex flex-col justify-center items-center px-4 py-8 px-safe pt-safe pb-safe">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3.5 w-14 h-14 rounded-2xl bg-[#141920] border border-[#26303D] flex items-center justify-center">
            <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="KapiKluska WMS" className="w-10 h-10" />
          </div>
          <h1 className="text-[24px] font-bold tracking-tight text-[#E3E8EF]">
            KapiKluska WMS
          </h1>
          <p className="mt-1.5 text-[14px] text-[#97A3B4]">
            {'System magazynowy dla działów Paczki oraz Global (Gate\u00A0CFS).'}
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-[#141920] border border-[#26303D] p-5 space-y-5"
        >
          <div>
            <div className="text-[12px] font-semibold text-[#8896AA] mb-2.5">
              Wybierz dział na start
            </div>
            <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Wybór działu">
              <button
                type="button"
                role="radio"
                aria-checked={selectedDepartment === 'GLOBAL'}
                onClick={() => onSelectDepartment('GLOBAL')}
                className={`min-h-[68px] p-3 rounded-xl border text-left transition-colors flex flex-col justify-between ${
                  selectedDepartment === 'GLOBAL'
                    ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#0F1318] border-[#26303D] text-[#97A3B4] hover:border-[#465870]'
                }`}
              >
                <Globe2
                  className={`w-5 h-5 ${
                    selectedDepartment === 'GLOBAL' ? 'text-[#6B9EC8]' : 'text-[#8896AA]'
                  }`}
                  aria-hidden="true"
                />
                <span className="text-[14px] font-semibold mt-1.5">Global</span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={selectedDepartment === 'PACZKI'}
                onClick={() => onSelectDepartment('PACZKI')}
                className={`min-h-[68px] p-3 rounded-xl border text-left transition-colors flex flex-col justify-between ${
                  selectedDepartment === 'PACZKI'
                    ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#0F1318] border-[#26303D] text-[#97A3B4] hover:border-[#465870]'
                }`}
              >
                <Box
                  className={`w-5 h-5 ${
                    selectedDepartment === 'PACZKI' ? 'text-[#6B9EC8]' : 'text-[#8896AA]'
                  }`}
                  aria-hidden="true"
                />
                <span className="text-[14px] font-semibold mt-1.5">Paczki</span>
              </button>
            </div>
          </div>

          {firebaseConfigured && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0F1318] border border-[#26303D] p-1" role="tablist" aria-label="Tryb logowania">
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'CLOUD'}
                onClick={() => {
                  setAuthTab('CLOUD');
                  onClearMessages();
                }}
                className={`min-h-[38px] px-2 rounded-lg text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  authTab === 'CLOUD'
                    ? 'bg-[#1B222C] text-[#E3E8EF] border border-[#6B9EC8]/60'
                    : 'text-[#8896AA] hover:text-[#E3E8EF]'
                }`}
              >
                <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Chmura</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'LOCAL'}
                onClick={() => {
                  setAuthTab('LOCAL');
                  onClearMessages();
                }}
                className={`min-h-[38px] px-2 rounded-lg text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  authTab === 'LOCAL'
                    ? 'bg-[#1B222C] text-[#E3E8EF] border border-[#6B9EC8]/60'
                    : 'text-[#8896AA] hover:text-[#E3E8EF]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Lokalny (Hasło)</span>
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-[#E06C6C]/12 border border-[#E06C6C]/40 p-3 text-[13px] text-[#E3E8EF]"
            >
              <AlertCircle className="w-4 h-4 text-[#E06C6C] shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl bg-[#3BB273]/12 border border-[#3BB273]/40 p-3 text-[13px] text-[#E3E8EF]"
            >
              <CheckCircle2 className="w-4 h-4 text-[#3BB273] shrink-0 mt-0.5" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          {authTab === 'CLOUD' && firebaseConfigured ? (
            <div className="space-y-3 pt-2 border-t border-[#26303D]">
              <p className="text-[12px] text-[#97A3B4] leading-snug">
                Wspólna baza <strong className="text-[#E3E8EF]">Firebase Firestore</strong> z nasłuchem na żywo między wieloma telefonami i komputerami.
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={onGoogleLogin}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-60 text-[#0B0E12] text-[14px] font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <Cloud className="w-4 h-4" aria-hidden="true" />
                <span>{loading ? 'Łączenie...' : 'Zaloguj się przez Google'}</span>
              </button>

              <div className="pt-2.5 border-t border-[#26303D] space-y-2">
                <div className="text-[12px] font-semibold text-[#8896AA]">Wejście anonimowe (stanowisko / gość)</div>
                <div className="relative">
                  <IdCard className="w-4 h-4 text-[#8896AA] absolute left-3 top-3.5" aria-hidden="true" />
                  <input
                    id="wms-anon-nickname"
                    type="text"
                    value={anonNickname}
                    onChange={(e) => setAnonNickname(e.target.value)}
                    placeholder="Podpis lub nazwa stanowiska (opcjonalnie)"
                    aria-label="Podpis lub nazwa stanowiska"
                    className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[#E3E8EF] text-[13px] focus:border-[#6B9EC8] outline-none"
                  />
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => onAnonymousLogin(anonNickname.trim() || undefined)}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-[#1B222C] hover:bg-[#242E3B] border border-[#313E50] disabled:opacity-60 text-[#E3E8EF] text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <User className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
                  <span>Wejdź anonimowo</span>
                </button>
              </div>
            </div>
          ) : statusLoading ? (
            <div className="py-6 text-center text-[13px] text-[#8896AA]">
              Sprawdzam konfigurację logowania...
            </div>
          ) : (
            <div className="space-y-3 pt-2 border-t border-[#26303D]">
              {needsSetup ? (
                <div className="space-y-1">
                  <div className="text-[14px] font-semibold text-[#E3E8EF]">
                    Pierwsze uruchomienie — konto Administratora
                  </div>
                  <p className="text-[12px] text-[#97A3B4] leading-snug">
                    Ustaw własny login i hasło administratora. Po utworzeniu formularz konfiguracji zostanie trwale zablokowany.
                  </p>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#8896AA]">Login i hasło</span>
                  <div className="flex rounded-lg bg-[#0F1318] border border-[#26303D] p-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('LOGIN');
                        setPassword('');
                        onClearMessages();
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                        mode === 'LOGIN'
                          ? 'bg-[#1B222C] text-[#E3E8EF]'
                          : 'text-[#8896AA] hover:text-[#E3E8EF]'
                      }`}
                    >
                      Logowanie
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('REGISTER');
                        setPassword('');
                        onClearMessages();
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                        mode === 'REGISTER'
                          ? 'bg-[#1B222C] text-[#E3E8EF]'
                          : 'text-[#8896AA] hover:text-[#E3E8EF]'
                      }`}
                    >
                      Prośba o dostęp
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                <div className="relative">
                  <User className="w-4 h-4 text-[#8896AA] absolute left-3 top-3.5" aria-hidden="true" />
                  <input
                    id="wms-login-input"
                    type="text"
                    autoComplete="username"
                    value={login}
                    onChange={(e) => setLogin(e.target.value)}
                    placeholder="Login operatora"
                    aria-label="Login operatora"
                    className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[#E3E8EF] text-[13px] focus:border-[#6B9EC8] outline-none"
                  />
                </div>

                {(needsSetup || mode === 'REGISTER') && (
                  <div className="relative">
                    <IdCard className="w-4 h-4 text-[#8896AA] absolute left-3 top-3.5" aria-hidden="true" />
                    <input
                      id="wms-display-name-input"
                      type="text"
                      autoComplete="name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Imię / podpis na zmianie (opcjonalnie)"
                      aria-label="Imię lub podpis na zmianie"
                      className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[#E3E8EF] text-[13px] focus:border-[#6B9EC8] outline-none"
                    />
                  </div>
                )}

                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#8896AA] absolute left-3 top-3.5" aria-hidden="true" />
                  <input
                    id="wms-password-input"
                    type="password"
                    autoComplete={needsSetup || mode === 'REGISTER' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Hasło (min. 4 znaki)"
                    aria-label="Hasło"
                    className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[#E3E8EF] text-[13px] focus:border-[#6B9EC8] outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-60 text-[#0B0E12] text-[14px] font-bold flex items-center justify-center gap-2 transition-colors"
              >
                {needsSetup || mode === 'REGISTER' ? (
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  {loading
                    ? 'Sprawdzam dane...'
                    : needsSetup
                      ? 'Utwórz konto administratora'
                      : mode === 'REGISTER'
                        ? 'Wyślij prośbę o dostęp'
                        : 'Zaloguj się'}
                </span>
              </button>
            </div>
          )}

          <div className="pt-3 border-t border-[#26303D] flex items-center gap-2 text-[12px] text-[#8896AA]">
            <ShieldCheck className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <span>
              {authTab === 'CLOUD' && firebaseConfigured
                ? 'Dane szyfrowane w chmurze Firestore. Administrator zarządza dostępem w zakładce ZESPÓŁ.'
                : 'Tryb lokalny (dane na tym urządzeniu). Administrator zatwierdza i blokuje konta w zakładce ZESPÓŁ.'}
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}

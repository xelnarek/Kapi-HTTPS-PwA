import { AlertCircle, ArrowRight, Box, Globe2, LogIn, ShieldCheck } from 'lucide-react';
import type { Department } from '../../types/auth';

interface LoginScreenProps {
  selectedDepartment: Department;
  isFirebaseConfigured: boolean;
  isMockAllowed: boolean;
  loading: boolean;
  error: string | null;
  onSelectDepartment: (dept: Department) => void;
  onGooglePopup: () => void;
  onGoogleRedirect: () => void;
  onEnterMock: () => void;
}

export function LoginScreen({
  selectedDepartment,
  isFirebaseConfigured,
  isMockAllowed,
  loading,
  error,
  onSelectDepartment,
  onGooglePopup,
  onGoogleRedirect,
  onEnterMock,
}: LoginScreenProps) {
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

        <div className="rounded-2xl bg-[#141920] border border-[#26303D] p-5 space-y-5">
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

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-[#E06C6C]/12 border border-[#E06C6C]/40 p-3 text-[13px] text-[#E3E8EF]"
            >
              <AlertCircle className="w-4 h-4 text-[#E06C6C] shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-2.5">
            {isFirebaseConfigured ? (
              <>
                <button
                  type="button"
                  disabled={loading}
                  onClick={onGooglePopup}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-60 text-[#0B0E12] text-[14px] font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                  <span>{loading ? 'Sprawdzam sesję…' : 'Zaloguj przez Google'}</span>
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={onGoogleRedirect}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#465870] disabled:opacity-60 text-[#E3E8EF] text-[14px] font-semibold transition-colors"
                >
                  Zaloguj przez przeglądarkę
                </button>
              </>
            ) : isMockAllowed ? (
              <>
                <button
                  type="button"
                  onClick={onEnterMock}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[14px] font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Wejdź (tryb podglądu mock)</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>

                <div className="rounded-xl bg-[#0F1318] border border-[#26303D] p-3 text-[12px] leading-relaxed text-[#97A3B4]">
                  Środowisko deweloperskie bez kluczy Firebase — dostępny jest ręczny podgląd offline.
                </div>
              </>
            ) : (
              <div
                role="alert"
                className="rounded-xl bg-[#E06C6C]/12 border border-[#E06C6C]/45 p-3.5 text-[12px] leading-relaxed text-[#E3E8EF]"
              >
                Brak konfiguracji produkcyjnej Firebase. Uzupełnij sekrety projektu przed publikacją — tryb mock został zablokowany ze względów bezpieczeństwa.
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[#26303D] flex items-center gap-2 text-[12px] text-[#8896AA]">
            <ShieldCheck className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <span>Dostęp wyłącznie dla autoryzowanych kont magazynu.</span>
          </div>
        </div>
      </div>
    </div>
  );
}

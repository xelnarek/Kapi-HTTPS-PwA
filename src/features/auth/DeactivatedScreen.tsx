import { LogOut, ShieldOff } from 'lucide-react';

interface DeactivatedScreenProps {
  onLogout: () => void;
}

export function DeactivatedScreen({ onLogout }: DeactivatedScreenProps) {
  return (
    <main className="min-h-screen bg-[#0B0E12] text-[#E3E8EF] flex items-center justify-center p-4">
      <section
        className="w-full max-w-md rounded-2xl bg-[#141920] border border-[#E06C6C]/45 p-6 space-y-4 text-center"
        aria-labelledby="deactivated-title"
      >
        <div className="mx-auto w-12 h-12 rounded-xl bg-[#E06C6C]/15 flex items-center justify-center">
          <ShieldOff className="w-6 h-6 text-[#E06C6C]" aria-hidden="true" />
        </div>
        <h1 id="deactivated-title" className="text-[20px] font-semibold text-[#E3E8EF]">
          Konto dezaktywowane
        </h1>
        <p className="text-[14px] text-[#97A3B4] leading-relaxed">
          Twój dostęp do systemu KapiKluska WMS został wyłączony przez Administratora.
          Jeśli to pomyłka, skontaktuj się z kierownikiem magazynu w celu przywrócenia konta.
        </p>
        <button
          type="button"
          onClick={onLogout}
          className="w-full min-h-[46px] px-4 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[14px] font-semibold hover:bg-[#82B0D6] flex items-center justify-center gap-2"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          <span>Wyloguj się</span>
        </button>
      </section>
    </main>
  );
}

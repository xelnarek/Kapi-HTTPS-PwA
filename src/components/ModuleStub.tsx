import { Layers } from 'lucide-react';

interface ModuleStubProps {
  title: string;
  phase: 'Krok 2' | 'Krok 3';
  summary: string;
  contractItems: readonly string[];
  onBack?: () => void;
  backLabel?: string;
}

export function ModuleStub({
  title,
  phase,
  summary,
  contractItems,
  onBack,
  backLabel = 'Wróć do głównego widoku',
}: ModuleStubProps) {
  return (
    <section className="max-w-xl mx-auto py-4">
      <div className="rounded-2xl bg-[#141920] border border-[#26303D] p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#1B222C] border border-[#313E50] flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5 text-[#6B9EC8]" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-[18px] font-bold text-[#E3E8EF]">{title}</h2>
            <p className="text-[12px] font-medium text-[#6B9EC8]">
              Moduł Kroku 2/3 — kontrakt gotowy ({phase})
            </p>
          </div>
        </div>

        <p className="mt-4 text-[14px] leading-relaxed text-[#97A3B4]">{summary}</p>

        <div className="mt-5 pt-4 border-t border-[#26303D]">
          <div className="text-[12px] font-semibold text-[#8896AA] mb-2.5">
            Gotowe kontrakty danych i bezpieczeństwa:
          </div>
          <ul className="space-y-2">
            {contractItems.map((item) => (
              <li key={item} className="text-[13px] text-[#97A3B4] flex items-start gap-2">
                <span className="text-[#6B9EC8] mt-0.5" aria-hidden="true">
                  •
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="mt-6 w-full min-h-[48px] px-4 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[14px] font-semibold text-[#E3E8EF] transition-colors"
          >
            {backLabel}
          </button>
        )}
      </div>
    </section>
  );
}

import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  kind: 'ok' | 'warn' | 'err' | 'info';
  text: string;
}

interface ToastBannerProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  if (!toast) return null;

  const icon =
    toast.kind === 'ok' ? (
      <CheckCircle2 className="w-4 h-4 text-[#3BB273] shrink-0" aria-hidden="true" />
    ) : toast.kind === 'warn' ? (
      <AlertCircle className="w-4 h-4 text-[#D6983A] shrink-0" aria-hidden="true" />
    ) : toast.kind === 'err' ? (
      <AlertCircle className="w-4 h-4 text-[#E06C6C] shrink-0" aria-hidden="true" />
    ) : (
      <Info className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
    );

  const borderClass =
    toast.kind === 'ok'
      ? 'border-[#3BB273]/40'
      : toast.kind === 'warn'
        ? 'border-[#D6983A]/40'
        : toast.kind === 'err'
          ? 'border-[#E06C6C]/40'
          : 'border-[#6B9EC8]/40';

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed left-3 right-3 top-[66px] z-50 flex justify-center pointer-events-none"
    >
      <div
        className={`pointer-events-auto max-w-md w-full flex items-center justify-between gap-2.5 rounded-xl bg-[#1B222C] border ${borderClass} px-3.5 py-2.5 shadow-2xl text-[13px] text-[#E3E8EF]`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {icon}
          <span className="break-words">{toast.text}</span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF] hover:bg-[#232C38] shrink-0"
          aria-label="Zamknij powiadomienie"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

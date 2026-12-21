import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Anuluj',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      data-hid-block="true"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {destructive && (
              <span className="w-9 h-9 rounded-lg bg-[#E06C6C]/15 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-[#E06C6C]" aria-hidden="true" />
              </span>
            )}
            <h2 id="confirm-dialog-title" className="text-[16px] font-semibold text-[#E3E8EF]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[40px] min-w-[40px] -mt-1 -mr-1 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF] hover:bg-[#232C38]"
            aria-label="Zamknij okno"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-3 text-[14px] leading-relaxed text-[#97A3B4]">{description}</p>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[46px] px-4 rounded-xl bg-[#232C38] border border-[#313E50] text-[14px] font-semibold text-[#E3E8EF] hover:bg-[#2c3746] transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[46px] px-4 rounded-xl text-[14px] font-semibold transition-colors ${
              destructive
                ? 'bg-[#E06C6C] text-[#0B0E12] hover:bg-[#e78080]'
                : 'bg-[#6B9EC8] text-[#0B0E12] hover:bg-[#82B0D6]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

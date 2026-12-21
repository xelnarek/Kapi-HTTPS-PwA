import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface ReasonDialogProps {
  open: boolean;
  title: string;
  description: string;
  placeholder?: string;
  confirmLabel?: string;
  destructive?: boolean;
  minLength?: number;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

export function ReasonDialog({
  open,
  title,
  description,
  placeholder = 'Wpisz powód (min. 5 znaków)…',
  confirmLabel = 'Zatwierdź',
  destructive = false,
  minLength = 5,
  onCancel,
  onConfirm,
}: ReasonDialogProps) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  if (!open) return null;

  const trimmed = reason.trim();
  const valid = trimmed.length >= minLength;

  return (
    <div
      className="no-print fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reason-dialog-title"
      data-hid-block="true"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 shadow-2xl space-y-3">
        <div className="flex items-start justify-between gap-2">
          <h2 id="reason-dialog-title" className="text-[16px] font-semibold text-[#E3E8EF]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[38px] min-w-[38px] -mr-1.5 -mt-1.5 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            aria-label="Zamknij"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[13px] leading-relaxed text-[#97A3B4]">{description}</p>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-[#8896AA]">
            Powód (min. {minLength} znaków)
          </span>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={placeholder}
            className="w-full rounded-xl bg-[#0F1318] border border-[#313E50] p-2.5 text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
          />
        </label>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]"
          >
            Anuluj
          </button>
          <button
            type="button"
            disabled={!valid}
            onClick={() => onConfirm(trimmed)}
            className={`min-h-[44px] rounded-xl disabled:opacity-40 text-[13px] font-bold ${
              destructive
                ? 'bg-[#E06C6C] hover:bg-[#EB8484] text-[#0B0E12]'
                : 'bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

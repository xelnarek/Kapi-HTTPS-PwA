import { CheckCircle2, Copy, Download, RefreshCw, Trash2 } from 'lucide-react';
import type { PrintQueueItem } from '../../types/gate';

interface ZebraQueueSectionProps {
  queue: PrintQueueItem[];
  onRetryJob: (id: string) => Promise<boolean>;
  onDeleteJob: (id: string) => Promise<void>;
  onRequestClear: () => void;
  onDownloadZpl: (filename: string, content: string) => void;
  onCopyZpl: (content: string) => Promise<void>;
}

export function ZebraQueueSection({
  queue,
  onRetryJob,
  onDeleteJob,
  onRequestClear,
  onDownloadZpl,
  onCopyZpl,
}: ZebraQueueSectionProps) {
  return (
    <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-[#E3E8EF]">Kolejka wydruku ({queue.length})</h3>
        {queue.length > 0 && (
          <button
            type="button"
            onClick={onRequestClear}
            className="min-h-[36px] px-2.5 rounded-lg text-[12px] font-semibold text-[#E06C6C] hover:bg-[#E06C6C]/10"
          >
            Wyczyść kolejkę
          </button>
        )}
      </div>
      {queue.length === 0 ? (
        <p className="text-[12px] text-[#8896AA]">Brak zadań w kolejce.</p>
      ) : (
        <ul className="space-y-2">
          {queue.map((job) => (
            <li key={job.id} className="rounded-lg bg-[#0F1318] border border-[#26303D] p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#E3E8EF] truncate">{job.title}</div>
                  <div className="text-[12px] text-[#8896AA] flex flex-wrap gap-x-2">
                    <span>{job.templateType}</span>
                    <span className="tabular-nums">{job.copies} szt.</span>
                    {job.isRawCustom && <span className="text-[#D6983A]">Ręczny ZPL</span>}
                  </div>
                </div>
                <span
                  className={`text-[12px] font-semibold shrink-0 flex items-center gap-1 ${
                    job.status === 'WYSŁANE'
                      ? 'text-[#3BB273]'
                      : job.status === 'BŁĄD'
                        ? 'text-[#E06C6C]'
                        : 'text-[#D6983A]'
                  }`}
                >
                  {job.status === 'WYSŁANE' && <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                  {job.status}
                </span>
              </div>
              {job.lastError && <p className="text-[12px] text-[#E06C6C]">{job.lastError}</p>}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => void onRetryJob(job.id)}
                  className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{job.status === 'WYMAGA_WERYFIKACJI' ? 'Ponów po sprawdzeniu' : 'Wyślij'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDownloadZpl(`${job.targetId || 'label'}.zpl`, job.zplPayload)}
                  className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#97A3B4] flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>.zpl</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onCopyZpl(job.zplPayload)}
                  className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#97A3B4] flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Kopiuj</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteJob(job.id)}
                  className="min-h-[38px] px-2.5 rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E06C6C] flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Usuń</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

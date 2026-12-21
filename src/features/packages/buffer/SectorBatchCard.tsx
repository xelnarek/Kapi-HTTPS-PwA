import { useState } from 'react';
import { Compass } from 'lucide-react';
import { parseSectorAssignments } from './sectorBatchParser';

interface SectorBatchCardProps {
  onApplySectorBatch: (text: string) => Promise<void>;
  disabled?: boolean;
}

export function SectorBatchCard({ onApplySectorBatch, disabled }: SectorBatchCardProps) {
  const [text, setText] = useState('');
  const [applying, setApplying] = useState(false);

  const preview = text.trim() ? parseSectorAssignments(text) : null;

  const handleApply = async () => {
    if (!text.trim()) return;
    setApplying(true);
    try {
      await onApplySectorBatch(text);
      setText('');
    } finally {
      setApplying(false);
    }
  };

  return (
    <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Compass className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF] truncate">
            2. Sektory masowo (AWB → Sektor)
          </h3>
        </div>
      </div>

      <p className="text-[11px] text-[#8896AA] leading-snug">
        Formaty: <span className="font-mono text-[#97A3B4]">AWB WC</span>,{' '}
        <span className="font-mono text-[#97A3B4]">AWB,PATON</span>,{' '}
        <span className="font-mono text-[#97A3B4]">AWB;B25</span>,{' '}
        <span className="font-mono text-[#97A3B4]">AWB|B10</span>. Słowo{' '}
        <span className="font-mono text-[#97A3B4]">ZOSTAJE</span> ustawia status, nigdy sektor.
      </p>

      <textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'1234567891 WC\n794644790138;PATON\n612999888777666,ZOSTAJE'}
        className="w-full rounded-xl bg-[#0F1318] border border-[#313E50] p-2.5 font-mono text-[12px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
      />

      {preview && (
        <p className="text-[11px] text-[#97A3B4] tabular-nums">
          Rozpoznano: <strong className="text-[#E3E8EF]">{preview.entries.length}</strong> przypisań
          {preview.invalidLines > 0 && (
            <span className="text-[#D6983A]"> · pominięto linii: {preview.invalidLines}</span>
          )}
        </p>
      )}

      <button
        type="button"
        disabled={disabled || applying || !preview || preview.entries.length === 0}
        onClick={() => void handleApply()}
        className="w-full min-h-[42px] px-3 rounded-xl bg-[#1B222C] hover:bg-[#232C38] border border-[#313E50] disabled:opacity-45 text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
      >
        <Compass className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
        <span>{applying ? 'Przypisuję…' : 'Dodaj sektory'}</span>
      </button>
    </section>
  );
}

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { ALL_SECTORS, PackageSector, PackageStatus, SECTOR_LABELS } from '../../../types/packages';

interface BufferManualAddCardProps {
  defaultSector: PackageSector;
  defaultStatus: PackageStatus;
  onAddManual: (line: string, sector: PackageSector, status: PackageStatus) => void;
}

export function BufferManualAddCard({
  defaultSector,
  defaultStatus,
  onAddManual,
}: BufferManualAddCardProps) {
  const [open, setOpen] = useState(false);
  const [awb, setAwb] = useState('');
  const [colli, setColli] = useState('1');
  const [weight, setWeight] = useState('');
  const [sector, setSector] = useState<PackageSector>(defaultSector);
  const [status, setStatus] = useState<PackageStatus>(defaultStatus);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = awb.trim();
    if (!clean) return;
    const c = Math.max(1, Math.min(999, Math.round(Number(colli) || 1)));
    const wRaw = weight.trim().replace(',', '.');
    const w = wRaw ? `;${wRaw}` : '';
    onAddManual(`${clean};${c}${w}`, sector, status);
    setAwb('');
    setColli('1');
    setWeight('');
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setSector(defaultSector);
          setStatus(defaultStatus);
          setOpen(true);
        }}
        className="w-full min-h-[42px] px-3 rounded-xl bg-[#141920] border border-[#313E50] hover:border-[#6B9EC8] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
      >
        <Plus className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
        <span>Dodaj ręcznie do bufora</span>
      </button>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-xl bg-[#141920] border border-[#6B9EC8]/50 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold uppercase tracking-wide text-[#E3E8EF]">
          Dodaj ręcznie
        </span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-[11px] font-semibold text-[#8896AA] hover:text-[#E3E8EF]"
        >
          Anuluj
        </button>
      </div>

      <input
        type="text"
        value={awb}
        onChange={(e) => setAwb(e.target.value)}
        placeholder="Numer AWB (np. 1234567891 lub 794644790138)"
        className="w-full min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] font-mono text-[12px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
        required
      />

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#8896AA]">Opakowania (colli)</span>
          <input
            type="number"
            min={1}
            max={999}
            value={colli}
            onChange={(e) => setColli(e.target.value)}
            className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] font-mono text-[12px] text-[#E3E8EF]"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#8896AA]">Waga (kg, opcj.)</span>
          <input
            type="text"
            inputMode="decimal"
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            placeholder="np. 12.5"
            className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] font-mono text-[12px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <select
          value={sector}
          onChange={(e) => setSector(e.target.value as PackageSector)}
          className="min-h-[38px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2 text-[12px] text-[#E3E8EF]"
        >
          {ALL_SECTORS.map((s) => (
            <option key={s} value={s}>{SECTOR_LABELS[s]}</option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as PackageStatus)}
          className="min-h-[38px] rounded-lg bg-[#0F1318] border border-[#313E50] px-2 text-[12px] text-[#E3E8EF]"
        >
          <option value={PackageStatus.OCZEKIWANIE}>OCZEKIWANIE</option>
          <option value={PackageStatus.ZOSTAJE}>ZOSTAJE</option>
        </select>
      </div>

      <button
        type="submit"
        className="w-full min-h-[40px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-bold"
      >
        Dodaj pozycję do bufora
      </button>
    </form>
  );
}
